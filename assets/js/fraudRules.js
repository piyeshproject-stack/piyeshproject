/**
 * FraudShield Deterministic 60-Condition Rule Engine & 24h Cache Helper
 * --------------------------------------------------------------------
 * Editable configuration lives at the top of this file:
 *   - FRAUD_CONFIG.HIGH_ORDER_THRESHOLD  (default 3000 BDT)
 *   - FRAUD_CONFIG.LOW_ORDER_THRESHOLD   (default 800 BDT)
 *   - FRAUD_CONFIG.CACHE_TTL_MS          (default 24 hours)
 *   - FRAUD_CONDITIONS                   (all 60 exact codes, labels & actions in Bangla)
 *
 * Raw parcel counts (total / delivered / cancelled) are inspected INTERNALLY
 * inside evaluateFraudPayload() only and are NEVER exposed in the returned JSON
 * or cached in localStorage.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.FraudRuleEngine = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // ── Editable Thresholds & Runtime Config ────────────────────────────────
    var FRAUD_CONFIG = {
        HIGH_ORDER_THRESHOLD: 3000,         // BDT — adjust high-value order cutoff here
        LOW_ORDER_THRESHOLD: 800,           // BDT — adjust low-value order cutoff here
        CACHE_TTL_MS: 24 * 60 * 60 * 1000,  // 24 hours
        CACHE_STORAGE_KEY: 'ecom_fraud_cache_v2',
        PROVIDER_NAME: 'BD Courier',
        STALE_SYNC_DAYS: 7,                 // counts_cached_at older than this flags stale sync
        COURIERS: [
            { id: 'steadfast',    name: 'SteadFast',    aliases: ['steadfast', 'stead_fast', 'sf'] },
            { id: 'carrybee',     name: 'CarryBee',     aliases: ['carrybee', 'carry_bee', 'cb'] },
            { id: 'pathao',       name: 'Pathao',       aliases: ['pathao'] },
            { id: 'parceldex',    name: 'ParcelDex',    aliases: ['parceldex', 'parcel_dex', 'pdex'] },
            { id: 'courrierfast', name: 'CourrierFast', aliases: ['courrierfast', 'courierfast', 'courier_fast', 'courrier_fast'] },
            { id: 'redx',         name: 'RedX',         aliases: ['redx', 'red_x'] },
            { id: 'paperfly',     name: 'PaperFly',     aliases: ['paperfly', 'paper_fly'] }
        ]
    };

    // ── All 60 Editable Conditions (exact ID, code, risk level, Bangla text) ─
    var FRAUD_CONDITIONS = {
        // Group 1 — API / Validation / Cache
        INVALID_PHONE: {
            id: 1, code: 'INVALID_PHONE', group: 1, riskLevel: 'high', color: 'red',
            labelBn: 'ভুল নম্বর',
            actionBn: 'সার্চ না করে অ্যাডমিনকে সতর্ক করুন; কাস্টমারকে কল/মেসেজ করে সঠিক নম্বর নিয়ে আবার চেক করুন।'
        },
        API_TIMEOUT: {
            id: 2, code: 'API_TIMEOUT', group: 1, riskLevel: 'caution', color: 'amber',
            labelBn: 'সার্ভার ধীর/টাইমআউট',
            actionBn: 'অটো-সিদ্ধান্ত বন্ধ রাখুন; ৫–১০ মিনিট পর "আবার চেষ্টা করুন" চাপুন।'
        },
        API_RATE_LIMIT: {
            id: 3, code: 'API_RATE_LIMIT', group: 1, riskLevel: 'caution', color: 'amber',
            labelBn: 'লিমিট শেষ',
            actionBn: 'সেকেন্ডারি প্রোভাইডার দিয়ে চেক করুন; নাহলে ম্যানুয়াল ফোন ভেরিফিকেশন করুন।'
        },
        API_AUTH_ERROR: {
            id: 4, code: 'API_AUTH_ERROR', group: 1, riskLevel: 'critical', color: 'crimson',
            labelBn: 'API অ্যাক্সেস এরর',
            actionBn: 'ড্যাশবোর্ডে লাল অ্যালার্ট দেখান; সেটিংসে BD Courier API Key ও অ্যাকাউন্ট স্ট্যাটাস যাচাই করুন।'
        },
        API_SERVER_ERROR: {
            id: 5, code: 'API_SERVER_ERROR', group: 1, riskLevel: 'caution', color: 'amber',
            labelBn: 'কুরিয়ার সার্ভার ডাউন',
            actionBn: 'আপাতত অর্ডারটি পেন্ডিং রিভিউ ট্যাগে রাখুন এবং কাস্টমারকে ফোনে ভেরিফাই করুন।'
        },
        PARTIAL_API_DATA: {
            id: 6, code: 'PARTIAL_API_DATA', group: 1, riskLevel: 'caution', color: 'amber',
            labelBn: 'আংশিক ডেটা',
            actionBn: 'যে কুরিয়ারগুলো ডেটা দিয়েছে তা দেখান এবং পাশে সতর্কতা রাখুন যে অন্য কুরিয়ারে অজানা রেকর্ড থাকতে পারে।'
        },
        CACHE_FRESH_HIT: {
            id: 7, code: 'CACHE_FRESH_HIT', group: 1, riskLevel: 'info', color: 'blue',
            labelBn: 'ক্যাশড ডেটা',
            actionBn: 'নতুন API কল না করে সেভ থাকা ডাটা ও সময় দেখিয়ে ২টি বাটন দিন: আগের ডাটা দেখুন / আবার সার্চ করুন।'
        },
        STALE_SYNC_ONLY: {
            id: 8, code: 'STALE_SYNC_ONLY', group: 1, riskLevel: 'caution', color: 'amber',
            labelBn: 'পুরোনো/অসম্পূর্ণ তথ্য',
            actionBn: 'শুধু এই ডেটার ওপর নির্ভর করবেন না; কাস্টমারকে কল করুন ও নিজের কুরিয়ার অ্যাপে ম্যানুয়ালি মিলিয়ে নিন।'
        },
        EMPTY_RESPONSE: {
            id: 9, code: 'EMPTY_RESPONSE', group: 1, riskLevel: 'caution', color: 'amber',
            labelBn: 'ডেটা পাওয়া যায়নি',
            actionBn: 'কাস্টমারকে নতুন কাস্টমার ধরে নিয়ে ভেরিফিকেশন কল দিন।'
        },
        RATE_MISMATCH_WARNING: {
            id: 10, code: 'RATE_MISMATCH_WARNING', group: 1, riskLevel: 'caution', color: 'amber',
            labelBn: 'রেটে বড় অসঙ্গতি',
            actionBn: 'অ্যাভারেজ দেখানোর পাশাপাশি সবচেয়ে কম রেটের কুরিয়ারটা হাইলাইট করে কল ভেরিফিকেশন বাধ্যতামূলক করুন।'
        },

        // Group 2 — 0% Success WITH Returns (High Risk Danger)
        ZERO_SUC_MULTI_COURIER_RET: {
            id: 11, code: 'ZERO_SUC_MULTI_COURIER_RET', group: 2, riskLevel: 'critical', color: 'crimson',
            labelBn: 'চরম ডেঞ্জার (ব্ল্যাকলিস্ট)',
            actionBn: 'COD সম্পূর্ণ বন্ধ করুন। ১০০% অগ্রিম পেমেন্ট ছাড়া অর্ডার নেবেন না; নম্বরটি ব্ল্যাকলিস্টে ফ্ল্যাগ করুন।'
        },
        ZERO_SUC_HEAVY_RET: {
            id: 12, code: 'ZERO_SUC_HEAVY_RET', group: 2, riskLevel: 'critical', color: 'crimson',
            labelBn: 'চরম ডেঞ্জার',
            actionBn: 'COD নিষিদ্ধ। অটো-হোল্ডে পাঠান; সম্পূর্ণ অগ্রিম পেমেন্ট না দিলে অর্ডার সরাসরি বাতিল করুন।'
        },
        ZERO_SUC_MOD_RET: {
            id: 13, code: 'ZERO_SUC_MOD_RET', group: 2, riskLevel: 'high', color: 'red',
            labelBn: 'হাই রিস্ক ডেঞ্জার',
            actionBn: 'COD দেবেন না। ১০০% অগ্রিম অথবা প্রোডাক্ট ভ্যালুর কমপক্ষে ৭৫% অগ্রিম শর্ত দিন।'
        },
        ZERO_SUC_SINGLE_RET: {
            id: 14, code: 'ZERO_SUC_SINGLE_RET', group: 2, riskLevel: 'high', color: 'red',
            labelBn: 'উচ্চ ঝুঁকি',
            actionBn: 'আগের একমাত্র রেকর্ডই রিটার্ন; কল করে কারণ জানুন এবং ডেলিভারি চার্জ অগ্রিম ছাড়া ডিসপ্যাচ করবেন না।'
        },
        ZERO_SUC_HIGH_BAND: {
            id: 15, code: 'ZERO_SUC_HIGH_BAND', group: 2, riskLevel: 'critical', color: 'crimson',
            labelBn: 'ক্রিটিক্যাল ডেঞ্জার',
            actionBn: 'সম্ভাব্য ফেক/হ্যারাসমেন্ট অর্ডার; টিম ম্যানেজারকে অ্যালার্ট করুন এবং অগ্রিম পেমেন্ট ছাড়া অর্ডার রিজেক্ট করুন।'
        },
        ZERO_SUC_MED_BAND: {
            id: 16, code: 'ZERO_SUC_MED_BAND', group: 2, riskLevel: 'high', color: 'red',
            labelBn: 'হাই রিস্ক ডেঞ্জার',
            actionBn: 'মাঝারি-বেশি রিটার্ন ইঙ্গিত দিচ্ছে; অর্ডার অটো-হোল্ড করুন এবং ১০০% পেমেন্ট অগ্রিম নিন।'
        },
        ALL_COURIERS_ONLY_CANCEL: {
            id: 17, code: 'ALL_COURIERS_ONLY_CANCEL', group: 2, riskLevel: 'high', color: 'red',
            labelBn: 'হাই রিস্ক ডেঞ্জার',
            actionBn: '"Do Not Ship COD" ব্যাজ বসান; ম্যানেজারের ম্যানুয়াল অনুমোদন ছাড়া অর্ডার কনফার্ম হবে না।'
        },
        ZERO_SUC_RET_HIGH_ORDER: {
            id: 18, code: 'ZERO_SUC_RET_HIGH_ORDER', group: 2, riskLevel: 'critical', color: 'crimson',
            labelBn: 'সর্বোচ্চ ঝুঁকি (হাই ভ্যালু)',
            actionBn: 'প্রোডাক্ট প্যাক করবেন না; সরাসরি কাস্টমারকে ১০০% প্রিপেইড লিংক পাঠান, পেমেন্ট না পেলে বাতিল করুন।'
        },

        // Group 3 — New Customer (0 history, 0 returns, no rate, no band)
        NEW_CUST_ZERO_ALL: {
            id: 19, code: 'NEW_CUST_ZERO_ALL', group: 3, riskLevel: 'caution', color: 'amber',
            labelBn: 'নতুন (একটু ঝুঁকিপূর্ণ)',
            actionBn: 'কল করে পুরো ঠিকানা, ল্যাণ্ডমার্ক ও বিকল্প নম্বর নিন; সম্ভব হলে ডেলিভারি চার্জ অগ্রিম নিন।'
        },
        NEW_CUST_HIGH_VALUE: {
            id: 20, code: 'NEW_CUST_HIGH_VALUE', group: 3, riskLevel: 'moderate', color: 'amber',
            labelBn: 'নতুন (মাঝারি ঝুঁকি)',
            actionBn: 'অর্ডারের ২০%–৩০% বা অন্তত ডাবল ডেলিভারি চার্জ অগ্রিম নিয়ে কনফার্ম করুন।'
        },
        NEW_CUST_LOW_VALUE: {
            id: 21, code: 'NEW_CUST_LOW_VALUE', group: 3, riskLevel: 'caution', color: 'amber',
            labelBn: 'নতুন (হালকা ঝুঁকি)',
            actionBn: 'শর্ট কনফার্মেশন কল/WhatsApp কনফার্মেশন নিয়ে COD পাঠানো যেতে পারে; ঠিকানা অসম্পূর্ণ হলে হোল্ড করুন।'
        },
        NEW_CUST_PARTIAL_API: {
            id: 22, code: 'NEW_CUST_PARTIAL_API', group: 3, riskLevel: 'caution', color: 'amber',
            labelBn: 'নতুন (সতর্কতামূলক)',
            actionBn: 'অন্য কুরিয়ারে পুরোনো রেকর্ড লুকিয়ে থাকতে পারে; কল দিয়ে আগের অনলাইন অভিজ্ঞতা যাচাই করুন ও চার্জ অগ্রিম নিন।'
        },
        NEW_CUST_SF_NA_ONLY: {
            id: 23, code: 'NEW_CUST_SF_NA_ONLY', group: 3, riskLevel: 'caution', color: 'amber',
            labelBn: 'নতুন (একটু ঝুঁকিপূর্ণ)',
            actionBn: 'ডেলিভারি ম্যানের জন্য নোট লিখুন: পার্সেল নিয়ে বের হওয়ার আগে কাস্টমারকে কল করে লোকেশন নিশ্চিত করবেন।'
        },
        NEW_COURIER_OLD_SITE: {
            id: 24, code: 'NEW_COURIER_OLD_SITE', group: 3, riskLevel: 'safe', color: 'emerald',
            labelBn: 'নিজস্ব সাইটে পুরাতন',
            actionBn: 'বাইরের কুরিয়ার রেকর্ড না থাকলেও আপনার সাইটে বিশ্বস্ত; সাধারণ দ্রুত কনফার্মেশন দিয়ে অর্ডার পাঠান।'
        },

        // Group 4 — 1%–49% Success Rate (High Risk)
        LOW_RATE_HIGH_BAND: {
            id: 25, code: 'LOW_RATE_HIGH_BAND', group: 4, riskLevel: 'critical', color: 'crimson',
            labelBn: 'চরম ঝুঁকি (রেগুলার রিটার্নার)',
            actionBn: 'অনেক অর্ডারের বড় অংশই ফেরত পাঠান; COD বন্ধ করে শুধু ১০০% প্রিপেইড অর্ডার নিন।'
        },
        LOW_RATE_MED_BAND: {
            id: 26, code: 'LOW_RATE_MED_BAND', group: 4, riskLevel: 'high', color: 'red',
            labelBn: 'অতি উচ্চ ঝুঁকি',
            actionBn: 'অর্ডার হোল্ড রাখুন; ৫০%+ বা কমপক্ষে ডাবল ডেলিভারি চার্জ অগ্রিম না পেলে শিপ করবেন না।'
        },
        LOW_RATE_MULTI_FAIL: {
            id: 27, code: 'LOW_RATE_MULTI_FAIL', group: 4, riskLevel: 'high', color: 'red',
            labelBn: 'গ্লোবাল হাই রিস্ক',
            actionBn: 'সমস্যাটি নির্দিষ্ট কুরিয়ারের নয়; COD দেবেন না, ফুল/বড় অগ্রিম পেমেন্ট নিন।'
        },
        LOW_RATE_SINGLE_FAIL: {
            id: 28, code: 'LOW_RATE_SINGLE_FAIL', group: 4, riskLevel: 'high', color: 'red',
            labelBn: 'উচ্চ ঝুঁকি',
            actionBn: 'কল করে আগের কুরিয়ারে রিটার্নের কারণ শুনুন; ডেলিভারি চার্জ অগ্রিম নিয়ে অন্য কুরিয়ারে পাঠানোর কথা ভাবুন।'
        },
        RATE_1_TO_19: {
            id: 29, code: 'RATE_1_TO_19', group: 4, riskLevel: 'critical', color: 'crimson',
            labelBn: 'অতি উচ্চ ঝুঁকি',
            actionBn: 'প্রায় সব অর্ডারই বাতিল/রিটার্ন হওয়ার প্রবণতা; ১০০% অগ্রিম ছাড়া প্রসেস করবেন না।'
        },
        RATE_20_TO_29: {
            id: 30, code: 'RATE_20_TO_29', group: 4, riskLevel: 'high', color: 'red',
            labelBn: 'অতি উচ্চ ঝুঁকি',
            actionBn: 'COD ঝুঁকিপূর্ণ; ১০০% অগ্রিম অথবা ন্যূনতম ৭০% অগ্রিম পেমেন্ট নিন।'
        },
        RATE_30_TO_39: {
            id: 31, code: 'RATE_30_TO_39', group: 4, riskLevel: 'high', color: 'red',
            labelBn: 'উচ্চ ঝুঁকি',
            actionBn: 'প্রতি ৩টির মধ্যে প্রায় ২টিই রিটার্ন; ডেলিভারি চার্জসহ বড় অংশ অগ্রিম নিন।'
        },
        RATE_40_TO_49: {
            id: 32, code: 'RATE_40_TO_49', group: 4, riskLevel: 'high', color: 'red',
            labelBn: 'উচ্চ ঝুঁকি',
            actionBn: 'অর্ধেকের বেশি রিটার্ন; ডেলিভারি চার্জ + আংশিক অগ্রিম না দিলে অর্ডার হোল্ড রাখুন।'
        },

        // Group 5 — 50%–79% Success Rate (Risky to Moderate)
        MID_RATE_HIGH_BAND: {
            id: 33, code: 'MID_RATE_HIGH_BAND', group: 5, riskLevel: 'moderate', color: 'amber',
            labelBn: 'মিশ্র-রেকর্ড বড় ক্রেতা',
            actionBn: 'কল করে প্রোডাক্টের সাইজ/কালার/দাম পরিষ্কারভাবে কনফার্ম করুন—এতে রিটার্ন অনেক কমবে।'
        },
        MID_RATE_LOW_BAND: {
            id: 34, code: 'MID_RATE_LOW_BAND', group: 5, riskLevel: 'caution', color: 'amber',
            labelBn: 'সতর্কতামূলক (সীমিত হিস্ট্রি)',
            actionBn: 'কম অর্ডারের মধ্যে ১–২টি রিটার্নের কারণে রেট কমেছে; ফোনে কথা বলে দ্রুত ডেলিভারির সময় ঠিক করে নিন।'
        },
        MID_RATE_ONE_BAD_COURIER: {
            id: 35, code: 'MID_RATE_ONE_BAD_COURIER', group: 5, riskLevel: 'moderate', color: 'amber',
            labelBn: 'কুরিয়ার সতর্কতা',
            actionBn: 'খারাপ রেটের ওই কুরিয়ারটি এড়িয়ে চলুন; ভালো রেটের কুরিয়ারে ডিসপ্যাচ করুন।'
        },
        MID_RATE_MULTI_RETURN: {
            id: 36, code: 'MID_RATE_MULTI_RETURN', group: 5, riskLevel: 'moderate', color: 'amber',
            labelBn: 'মাঝারি সতর্কতা',
            actionBn: 'শিপ করার পর WhatsApp/SMS ট্র্যাকিং ও রাইডার কল রিসিভ করার রিমাইন্ডার পাঠান।'
        },
        RATE_50_TO_59: {
            id: 37, code: 'RATE_50_TO_59', group: 5, riskLevel: 'moderate', color: 'amber',
            labelBn: 'ঝুঁকিপূর্ণ',
            actionBn: 'প্রায় অর্ধেক অর্ডার রিটার্ন; অবশ্যই ডেলিভারি চার্জ অগ্রিম নিয়ে কনফার্ম করুন।'
        },
        RATE_60_TO_69: {
            id: 38, code: 'RATE_60_TO_69', group: 5, riskLevel: 'moderate', color: 'amber',
            labelBn: 'মাঝারি-উচ্চ ঝুঁকি',
            actionBn: 'ডেলিভারি চার্জ অগ্রিম নিন এবং ঠিকানার স্পষ্ট ল্যাণ্ডমার্ক যাচাই করুন।'
        },
        RATE_70_TO_74: {
            id: 39, code: 'RATE_70_TO_74', group: 5, riskLevel: 'caution', color: 'amber',
            labelBn: 'মাঝারি ঝুঁকি',
            actionBn: 'কল দিয়ে কনফার্ম করুন; বেশি দামের অর্ডার হলে ডেলিভারি চার্জ অগ্রিম চাওয়া নিরাপদ।'
        },
        RATE_75_TO_79: {
            id: 40, code: 'RATE_75_TO_79', group: 5, riskLevel: 'caution', color: 'amber',
            labelBn: 'হালকা-মাঝারি সতর্কতা',
            actionBn: '৩–৫ দিন কাস্টমার লোকেশনে থাকবেন কি না ফোনে জেনে নিন; সাধারণ অর্ডারে COD দেওয়া যাবে।'
        },

        // Group 6 — 80%–100% Success Rate (Safe / VIP)
        RATE_100_MULTI_COURIER: {
            id: 41, code: 'RATE_100_MULTI_COURIER', group: 6, riskLevel: 'vip', color: 'emerald',
            labelBn: 'সর্বোচ্চ বিশ্বস্ত (VIP)',
            actionBn: 'যেকোনো কুরিয়ারেই চমৎকার রেকর্ড; প্রায়োরিটি প্যাকিং ও এক্সপ্রেস ডিসপ্যাচ দিন।'
        },
        RATE_100_HIGH_BAND: {
            id: 42, code: 'RATE_100_HIGH_BAND', group: 6, riskLevel: 'vip', color: 'emerald',
            labelBn: 'VIP ক্রেতা',
            actionBn: 'কোনো অগ্রিম লাগবে না; চাইলে পরবর্তী অর্ডারের জন্য থ্যাংক ইউ কুপন/ডিসকাউন্ট অফার করতে পারেন।'
        },
        RATE_100_MED_BAND: {
            id: 43, code: 'RATE_100_MED_BAND', group: 6, riskLevel: 'safe', color: 'emerald',
            labelBn: 'অত্যন্ত বিশ্বস্ত',
            actionBn: 'নিশ্চিন্তে স্ট্যান্ডার্ড COD-তে পাঠান; শর্ট SMS কনফার্মেশনই যথেষ্ট।'
        },
        RATE_100_LOW_BAND: {
            id: 44, code: 'RATE_100_LOW_BAND', group: 6, riskLevel: 'safe', color: 'emerald',
            labelBn: 'ভালো (সীমিত রেকর্ড)',
            actionBn: 'আগের অভিজ্ঞতা দারুণ, তবে হিস্ট্রি অল্প; ১টি সাধারণ কল/SMS দিয়ে কনফার্ম করুন।'
        },
        RATE_95_TO_99: {
            id: 45, code: 'RATE_95_TO_99', group: 6, riskLevel: 'vip', color: 'emerald',
            labelBn: 'চমৎকার রেকর্ড',
            actionBn: 'প্রায় সব অর্ডারই রিসিভ করেন; দ্রুত কনফার্ম করে ডিসপ্যাচ করুন।'
        },
        RATE_90_TO_94: {
            id: 46, code: 'RATE_90_TO_94', group: 6, riskLevel: 'safe', color: 'emerald',
            labelBn: 'খুবই নিরাপদ',
            actionBn: 'নিয়মিত নির্ভরযোগ্য কাস্টমার; নর্মাল COD-তে কোনো ঝামেলা ছাড়াই পাঠাতে পারেন।'
        },
        RATE_85_TO_89: {
            id: 47, code: 'RATE_85_TO_89', group: 6, riskLevel: 'safe', color: 'emerald',
            labelBn: 'কম ঝুঁকি (নিরাপদ)',
            actionBn: 'সাধারণভাবে নিরাপদ; দ্রুত অর্ডার কনফার্ম করে স্ট্যান্ডার্ড ডেলিভারিতে দিন।'
        },
        RATE_80_TO_84: {
            id: 48, code: 'RATE_80_TO_84', group: 6, riskLevel: 'safe', color: 'emerald',
            labelBn: 'মোটামুটি ভালো',
            actionBn: 'সংক্ষিপ্ত কনফার্মেশন কল দিয়ে নিশ্চিন্তে COD-তে পাঠানো যাবে।'
        },

        // Group 7 — Secondary Courier Routing Recommendations (routingTags[])
        SF_ONLY_GOOD: {
            id: 49, code: 'SF_ONLY_GOOD', group: 7, riskLevel: 'safe', color: 'emerald',
            labelBn: 'SteadFast প্রেফার্ড',
            actionBn: 'SteadFast দিয়েই পার্সেলটি বুক করুন—সফল ডেলিভারির সম্ভাবনা বেশি।'
        },
        SF_ONLY_BAD: {
            id: 50, code: 'SF_ONLY_BAD', group: 7, riskLevel: 'high', color: 'red',
            labelBn: 'SteadFast এড়িয়ে যান',
            actionBn: 'SteadFast-এ ঝুঁকিপূর্ণ; ডেলিভারি চার্জ অগ্রিম নিয়ে বিকল্প কুরিয়ার বিবেচনা করুন।'
        },
        PATHAO_STRONG_SF_BAD: {
            id: 51, code: 'PATHAO_STRONG_SF_BAD', group: 7, riskLevel: 'safe', color: 'emerald',
            labelBn: 'Pathao অগ্রাধিকার',
            actionBn: 'ওই এলাকায় SteadFast-এ সমস্যা থাকতে পারে; Pathao দিয়ে পাঠান।'
        },
        SF_STRONG_PATHAO_BAD: {
            id: 52, code: 'SF_STRONG_PATHAO_BAD', group: 7, riskLevel: 'safe', color: 'emerald',
            labelBn: 'SteadFast অগ্রাধিকার',
            actionBn: 'Pathao বাদ দিয়ে SteadFast দিয়ে পাঠান।'
        },
        REDX_OR_CARRYBEE_STRONG: {
            id: 53, code: 'REDX_OR_CARRYBEE_STRONG', group: 7, riskLevel: 'safe', color: 'emerald',
            labelBn: 'নির্দিষ্ট কুরিয়ার সেফ',
            actionBn: 'যেটিতে ভালো রেট আছে (RedX অথবা CarryBee), সেটিতেই বুক করুন।'
        },
        NICHE_COURIER_ONLY_GOOD: {
            id: 54, code: 'NICHE_COURIER_ONLY_GOOD', group: 7, riskLevel: 'caution', color: 'amber',
            labelBn: 'বিকল্প কুরিয়ার রেকর্ড',
            actionBn: 'মূলধারার কুরিয়ারে হিস্ট্রি নেই; ফোনে কনফার্ম করে ওই ভালো কুরিয়ার বা আপনার পছন্দের কুরিয়ারে পাঠান।'
        },
        MULTI_COURIER_VOLATILE: {
            id: 55, code: 'MULTI_COURIER_VOLATILE', group: 7, riskLevel: 'moderate', color: 'amber',
            labelBn: 'এরিয়া-সেন্সিটিভ ক্রেতা',
            actionBn: 'নির্দিষ্ট রাইডারের ইস্যু হতে পারে; কাস্টমারকে জিজ্ঞেস করে তার এলাকার সেরা কুরিয়ারে পাঠান।'
        },

        // Group 8 — Band-Only & Edge Cases
        HIGH_BAND_NO_RATE: {
            id: 56, code: 'HIGH_BAND_NO_RATE', group: 8, riskLevel: 'caution', color: 'amber',
            labelBn: 'অ্যাক্টিভ (রেট অজানা)',
            actionBn: 'নিয়মিত অনলাইন ক্রেতা, কিন্তু সাকসেস রেট নেই; কল দিয়ে কনফার্ম করুন ও বড় অর্ডারে চার্জ অগ্রিম নিন।'
        },
        MED_BAND_NO_RATE: {
            id: 57, code: 'MED_BAND_NO_RATE', group: 8, riskLevel: 'caution', color: 'amber',
            labelBn: 'মাঝারি (রেট অজানা)',
            actionBn: 'আগে অর্ডার করেছেন কিন্তু রেট পাওয়া যায়নি; সাধারণ ভেরিফিকেশন কল দিন।'
        },
        LOW_BAND_NO_RATE: {
            id: 58, code: 'LOW_BAND_NO_RATE', group: 8, riskLevel: 'caution', color: 'amber',
            labelBn: 'অল্প অ্যাক্টিভিটি (রেট অজানা)',
            actionBn: 'নতুন/অনিয়মিত ক্রেতার মতোই ট্রিট করুন; ফোনে ঠিকানা ভালোভাবে যাচাই করুন।'
        },
        SF_STALE_COUNT_LIVE_RATE: {
            id: 59, code: 'SF_STALE_COUNT_LIVE_RATE', group: 8, riskLevel: 'info', color: 'blue',
            labelBn: 'বিশ্বস্ত (লাইভ রেট ভিত্তিক)',
            actionBn: 'পুরোনো সিঙ্ক তারিখে বিভ্রান্ত হবেন না; বর্তমান লাইভ রেট ধরেই অর্ডার কনফার্ম করুন।'
        },
        UNKNOWN_FALLBACK: {
            id: 60, code: 'UNKNOWN_FALLBACK', group: 8, riskLevel: 'caution', color: 'amber',
            labelBn: 'ম্যানুয়াল রিভিউ',
            actionBn: 'অটো-ডিসিশন আটকে রাখুন; অ্যাডমিনকে ম্যানুয়ালি কাস্টমারের নম্বর চেক ও কল করার নির্দেশ দিন।'
        }
    };

    function cloneCond(code, extra) {
        var base = FRAUD_CONDITIONS[code] || FRAUD_CONDITIONS.UNKNOWN_FALLBACK;
        var obj = {
            id: base.id,
            code: base.code,
            group: base.group,
            labelBn: base.labelBn,
            riskLevel: base.riskLevel,
            color: base.color,
            actionBn: base.actionBn
        };
        if (extra) {
            for (var k in extra) {
                if (Object.prototype.hasOwnProperty.call(extra, k)) obj[k] = extra[k];
            }
        }
        return obj;
    }

    function normalizeBDPhone(raw) {
        var digits = String(raw || '').replace(/[^0-9]/g, '');
        if (digits.indexOf('880') === 0 && digits.length === 13) digits = digits.slice(2);
        else if (digits.indexOf('88') === 0 && digits.length > 11) digits = digits.slice(2);
        if (digits.length === 10 && digits.charAt(0) === '1') digits = '0' + digits;
        return digits;
    }

    function isValidBDPhone(phone) {
        return /^01[3-9]\d{8}$/.test(normalizeBDPhone(phone));
    }

    function parseBand(raw) {
        if (!raw) return null;
        var s = String(raw).toUpperCase().trim();
        if (s.indexOf('HIGH') !== -1) return 'HIGH';
        if (s.indexOf('MED') !== -1) return 'MEDIUM';
        if (s.indexOf('LOW') !== -1) return 'LOW';
        return null;
    }

    function bandRank(band) {
        if (band === 'HIGH') return 3;
        if (band === 'MEDIUM') return 2;
        if (band === 'LOW') return 1;
        return 0;
    }

    function toBnDigits(num) {
        var map = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
        return String(num).replace(/\d/g, function (d) { return map[Number(d)]; });
    }

    function toFiniteNum(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return Number.isFinite(n) ? n : null;
    }

    function isStaleSyncTimestamp(ts) {
        if (!ts) return false;
        var parsed = Date.parse(String(ts));
        if (!Number.isFinite(parsed)) {
            // Non-ISO human date text still counts as an older synced snapshot label
            return String(ts).trim().length > 0;
        }
        var ageDays = (Date.now() - parsed) / (24 * 60 * 60 * 1000);
        return ageDays >= FRAUD_CONFIG.STALE_SYNC_DAYS;
    }

    function findRawCourierEntry(rawData, spec) {
        if (!rawData || typeof rawData !== 'object') return null;
        var keys = Object.keys(rawData);
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            if (k === 'summary' || k === 'reports') continue;
            var kl = k.toLowerCase().replace(/[^a-z0-9_]/g, '');
            for (var a = 0; a < spec.aliases.length; a++) {
                if (kl === spec.aliases[a]) return rawData[k];
            }
        }
        return null;
    }

    /**
     * Normalizes all 7 canonical couriers.
     * Returns { publicCouriers, signals } where signals hold internal count metrics
     * strictly for rule evaluation and are NEVER attached to the final output.
     */
    function normalizeCouriers(rawData) {
        var publicCouriers = [];
        var signals = [];

        for (var i = 0; i < FRAUD_CONFIG.COURIERS.length; i++) {
            var spec = FRAUD_CONFIG.COURIERS[i];
            var raw = findRawCourierEntry(rawData, spec);

            if (!raw || typeof raw !== 'object') {
                publicCouriers.push({
                    id: spec.id,
                    name: spec.name,
                    status: 'NO_DATA',
                    successRate: null,
                    returnRate: null,
                    band: null,
                    logo: null,
                    rateSourceLabelBn: 'রেকর্ড নেই',
                    staleSyncNote: false,
                    syncedAtLabel: null
                });
                signals.push({
                    id: spec.id, name: spec.name, status: 'NO_DATA',
                    total: 0, delivered: 0, cancelled: 0, rate: null, band: null,
                    hasReturnSignal: false, hasStaleSync: false, hasLiveRate: false,
                    isOffline: false
                });
                continue;
            }

            var isOffline = Boolean(
                raw.error ||
                raw.offline ||
                raw.timedOut ||
                String(raw.status || '').toLowerCase() === 'error' ||
                String(raw.status || '').toLowerCase() === 'timeout' ||
                String(raw.status || '').toLowerCase() === 'offline'
            );

            var delivered = Math.max(0, Number(raw.success_parcel ?? raw.delivered ?? raw.success ?? 0) || 0);
            var cancelled = Math.max(0, Number(raw.cancelled_parcel ?? raw.cancelled ?? raw.returned ?? raw.cancel ?? 0) || 0);
            var totalRaw = Math.max(0, Number(raw.total_parcel ?? raw.total ?? 0) || 0);
            var total = totalRaw > 0 ? totalRaw : (delivered + cancelled);

            var band = parseBand(raw.volume_band || raw.band || raw.activity_band);
            var syncedAt = raw.counts_cached_at || raw.syncedDate || raw.synced_at || null;
            var hasStaleSync = Boolean(syncedAt && isStaleSyncTimestamp(syncedAt));

            var providerRateRaw = toFiniteNum(raw.success_ratio !== undefined ? raw.success_ratio : raw.successRate);
            var hasProviderRate = providerRateRaw !== null && providerRateRaw >= 0 && providerRateRaw <= 100 &&
                (total > 0 || raw.has_live_rate || raw.is_live_rate || providerRateRaw > 0 || cancelled > 0 || Boolean(band) || (raw.success_ratio !== undefined && raw.success_ratio !== null && raw.success_ratio !== ''));

            // If provider sent success_ratio: 0 with zero parcels, zero band, zero returns, treat as NO_DATA (never fake 0%)
            if (providerRateRaw === 0 && total === 0 && delivered === 0 && cancelled === 0 && !band && !raw.has_live_rate) {
                hasProviderRate = false;
            }

            var status = 'NO_DATA';
            var successRate = null;
            var returnRate = null;
            var rateSourceLabelBn = 'রেকর্ড নেই';
            var hasLiveRate = false;

            if (isOffline && !hasProviderRate && (delivered + cancelled === 0)) {
                status = 'OFFLINE';
                rateSourceLabelBn = 'অফলাইন';
            } else if (hasProviderRate || (delivered + cancelled > 0)) {
                status = 'ACTIVE';
                if (hasProviderRate) {
                    successRate = Math.min(100, Math.max(0, Math.round(providerRateRaw)));
                    hasLiveRate = true;
                    rateSourceLabelBn = 'লাইভ রেট';
                } else {
                    successRate = Math.min(100, Math.max(0, Math.round((delivered / (delivered + cancelled)) * 100)));
                    rateSourceLabelBn = 'কুরিয়ার রিপোর্ট';
                }
                returnRate = Math.max(0, 100 - successRate);
                if (hasStaleSync && hasProviderRate) {
                    rateSourceLabelBn = 'লাইভ রেট';
                }
            } else if (band) {
                status = 'BAND_ONLY';
                rateSourceLabelBn = 'রেট অজানা';
            }

            // Never show raw count-only stale snapshot if marked stale without live rate
            var hasReturnSignal = cancelled > 0 || (status === 'ACTIVE' && successRate === 0 && (total > 0 || Boolean(band)));
            var staleSyncNote = Boolean(spec.id === 'steadfast' && syncedAt && status === 'ACTIVE' && hasProviderRate);

            publicCouriers.push({
                id: spec.id,
                name: spec.name,
                status: status,
                successRate: successRate,
                returnRate: returnRate,
                band: band,
                logo: raw.logo || null,
                rateSourceLabelBn: rateSourceLabelBn,
                staleSyncNote: staleSyncNote,
                syncedAtLabel: syncedAt ? String(syncedAt) : null
            });

            signals.push({
                id: spec.id,
                name: spec.name,
                status: status,
                total: total,
                delivered: delivered,
                cancelled: cancelled,
                rate: successRate,
                band: band,
                hasReturnSignal: hasReturnSignal,
                hasStaleSync: hasStaleSync,
                hasLiveRate: hasLiveRate,
                isOffline: isOffline
            });
        }

        return { publicCouriers: publicCouriers, signals: signals };
    }

    function computeOverall(publicCouriers, signals, rawSummary) {
        var active = [];
        var primaryBand = null;

        for (var i = 0; i < publicCouriers.length; i++) {
            var c = publicCouriers[i];
            if (c.status === 'ACTIVE' && c.successRate !== null) {
                active.push(c);
            }
            if (c.band && bandRank(c.band) > bandRank(primaryBand)) {
                primaryBand = c.band;
            }
        }
        var sumBand = rawSummary ? parseBand(rawSummary.volume_band || rawSummary.band) : null;
        if (sumBand && bandRank(sumBand) > bandRank(primaryBand)) primaryBand = sumBand;

        var activeNames = active.map(function (c) { return c.name; });
        var activeCount = active.length;

        if (activeCount === 0) {
            return {
                successRate: null,
                returnRate: null,
                calculationSource: 'none',
                calculationNoteBn: 'কোনো সক্রিয় কুরিয়ার হিস্ট্রি পাওয়া যায়নি',
                activeCourierNames: [],
                activeCourierCount: 0,
                customerType: primaryBand ? 'old' : 'new',
                hasHistory: Boolean(primaryBand),
                primaryBand: primaryBand
            };
        }

        var apiSummaryRate = rawSummary ? toFiniteNum(rawSummary.success_ratio !== undefined ? rawSummary.success_ratio : rawSummary.successRate) : null;
        var sumDelivered = 0;
        var sumCancelled = 0;
        for (var s = 0; s < signals.length; s++) {
            if (signals[s].status === 'ACTIVE') {
                sumDelivered += signals[s].delivered;
                sumCancelled += signals[s].cancelled;
            }
        }

        var successRate;
        var calculationSource;
        var calculationNoteBn;
        var joinedNames = activeNames.join(', ');

        if (apiSummaryRate !== null && apiSummaryRate >= 0 && apiSummaryRate <= 100 && (sumDelivered + sumCancelled > 0 || apiSummaryRate > 0 || primaryBand)) {
            successRate = Math.min(100, Math.max(0, Math.round(apiSummaryRate)));
            calculationSource = 'api_summary';
            calculationNoteBn = toBnDigits(activeCount) + 'টি সক্রিয় কুরিয়ারের সম্মিলিত গড় (' + joinedNames + ') — API সামারি';
        } else {
            var totalRate = 0;
            for (var j = 0; j < activeCount; j++) totalRate += active[j].successRate;
            successRate = Math.round(totalRate / activeCount);
            calculationSource = 'active_average';
            calculationNoteBn = toBnDigits(activeCount) + 'টি সক্রিয় কুরিয়ারের গড় (' + joinedNames + ')';
        }

        return {
            successRate: successRate,
            returnRate: Math.max(0, 100 - successRate),
            calculationSource: calculationSource,
            calculationNoteBn: calculationNoteBn,
            activeCourierNames: activeNames,
            activeCourierCount: activeCount,
            customerType: 'old',
            hasHistory: true,
            primaryBand: primaryBand
        };
    }

    // ── Group 7 Secondary Courier Routing Recommendations (#49–#55) ──────────
    function evaluateRoutingTags(publicCouriers) {
        var tags = [];
        var byId = {};
        var active = [];

        for (var i = 0; i < publicCouriers.length; i++) {
            byId[publicCouriers[i].id] = publicCouriers[i];
            if (publicCouriers[i].status === 'ACTIVE' && publicCouriers[i].successRate !== null) {
                active.push(publicCouriers[i]);
            }
        }

        var sf = byId.steadfast;
        var pathao = byId.pathao;
        var redx = byId.redx;
        var carrybee = byId.carrybee;

        var onlySf = active.length === 1 && active[0].id === 'steadfast';
        if (onlySf && sf.successRate >= 85) tags.push(cloneCond('SF_ONLY_GOOD'));
        if (onlySf && sf.successRate < 60) tags.push(cloneCond('SF_ONLY_BAD'));

        if (pathao && pathao.status === 'ACTIVE' && sf && sf.status === 'ACTIVE') {
            if (pathao.successRate >= 85 && sf.successRate < 60) tags.push(cloneCond('PATHAO_STRONG_SF_BAD'));
            if (sf.successRate >= 85 && pathao.successRate < 60) tags.push(cloneCond('SF_STRONG_PATHAO_BAD'));
        }

        var onlyRedxOrCb = active.length > 0 && active.every(function (c) { return c.id === 'redx' || c.id === 'carrybee'; });
        if (onlyRedxOrCb && active.some(function (c) { return c.successRate >= 85; })) {
            tags.push(cloneCond('REDX_OR_CARRYBEE_STRONG'));
        }

        var nicheIds = { paperfly: true, parceldex: true, courrierfast: true };
        var onlyNiche = active.length > 0 && active.every(function (c) { return nicheIds[c.id]; });
        if (onlyNiche && active.some(function (c) { return c.successRate >= 85; })) {
            tags.push(cloneCond('NICHE_COURIER_ONLY_GOOD'));
        }

        if (active.length >= 3) {
            var rates = active.map(function (c) { return c.successRate; });
            var maxR = Math.max.apply(null, rates);
            var minR = Math.min.apply(null, rates);
            if ((maxR - minR) >= 40) tags.push(cloneCond('MULTI_COURIER_VOLATILE'));
        }

        return tags;
    }

    function buildErrorResult(phone, code, opts) {
        var now = new Date();
        var cleanPhone = normalizeBDPhone(phone);
        var couriers = FRAUD_CONFIG.COURIERS.map(function (s) {
            return {
                id: s.id, name: s.name, status: 'OFFLINE',
                successRate: null, returnRate: null, band: null, logo: null,
                rateSourceLabelBn: 'অফলাইন', staleSyncNote: false, syncedAtLabel: null
            };
        });
        return {
            phone: cleanPhone || String(phone || ''),
            overall: {
                successRate: null,
                returnRate: null,
                calculationSource: 'none',
                calculationNoteBn: 'API রেসপন্স সম্পন্ন হয়নি',
                activeCourierNames: [],
                activeCourierCount: 0,
                customerType: 'new',
                hasHistory: false,
                primaryBand: null
            },
            couriers: couriers,
            primaryCondition: cloneCond(code),
            routingTags: [],
            flags: [],
            reports: [],
            providerName: (opts && opts.providerName) || FRAUD_CONFIG.PROVIDER_NAME,
            checkedAt: now.toISOString(),
            expiresAt: 0,
            fromCache: false
        };
    }

    /**
     * Main deterministic 60-condition evaluator.
     * Priority order:
     *   Group 1 (API/Validation/Cache) ->
     *   Group 2 (0% Success WITH Returns: #18, #11, #15, #12, #16, #17, #13, #14) ->
     *   Group 3 (New Customer: #24, #22, #20, #21, #23, #19) ->
     *   Group 4 (1–49%: #25, #26, #27, #29, #30, #31, #32, #28) ->
     *   Group 5 (50–79%: #33, #35, #36, #34, #37, #38, #39, #40) ->
     *   Group 6 (80–100%: #41, #42, #43, #44, #45, #46, #47, #48) ->
     *   Group 8 (Band-only / Fallback: #56, #57, #58, #60)
     */
    function evaluateFraudPayload(rawData, opts) {
        opts = opts || {};
        var cleanPhone = normalizeBDPhone(opts.phone || '');
        var orderAmount = toFiniteNum(opts.orderAmount);
        var sitePrevSuccess = Math.max(0, Number(opts.sitePreviousSuccessCount) || 0);
        var providerName = opts.providerName || FRAUD_CONFIG.PROVIDER_NAME;

        // ── Group 1: Validation & Transport Errors ──────────────────────────
        if (!isValidBDPhone(cleanPhone)) {
            return buildErrorResult(opts.phone, 'INVALID_PHONE', opts);
        }
        if (opts.apiError === 'TIMEOUT') {
            return buildErrorResult(cleanPhone, 'API_TIMEOUT', opts);
        }
        if (opts.httpStatus === 429 || opts.apiError === 'RATE_LIMIT') {
            return buildErrorResult(cleanPhone, 'API_RATE_LIMIT', opts);
        }
        if (opts.httpStatus === 401 || opts.httpStatus === 403 || opts.apiError === 'AUTH_ERROR') {
            return buildErrorResult(cleanPhone, 'API_AUTH_ERROR', opts);
        }
        if ((opts.httpStatus && opts.httpStatus >= 500) || opts.apiError === 'SERVER_ERROR') {
            return buildErrorResult(cleanPhone, 'API_SERVER_ERROR', opts);
        }

        // Handle completely empty / null response
        var rawObj = (rawData && typeof rawData === 'object') ? rawData : null;
        if (!rawObj) {
            var emptyRes = buildErrorResult(cleanPhone, 'EMPTY_RESPONSE', opts);
            emptyRes.overall.calculationNoteBn = 'কোনো কুরিয়ার ডেটা পাওয়া যায়নি';
            return emptyRes;
        }

        var rawSummary = rawObj.summary || null;
        var reports = Array.isArray(rawObj.reports) ? rawObj.reports : [];
        var norm = normalizeCouriers(rawObj);
        var publicCouriers = norm.publicCouriers;
        var signals = norm.signals;
        var overall = computeOverall(publicCouriers, signals, rawSummary);

        // Internal signal aggregates (NEVER returned in output)
        var totalDelivered = 0;
        var totalCancelled = 0;
        var maxCancelledInOne = 0;
        var couriersWithReturns = 0;
        var activeSignals = [];
        var offlineCount = 0;
        var staleOnlyCount = 0;
        var sfSignal = null;

        for (var i = 0; i < signals.length; i++) {
            var sg = signals[i];
            totalDelivered += sg.delivered;
            totalCancelled += sg.cancelled;
            if (sg.cancelled > maxCancelledInOne) maxCancelledInOne = sg.cancelled;
            if (sg.hasReturnSignal) couriersWithReturns++;
            if (sg.status === 'ACTIVE') activeSignals.push(sg);
            if (sg.status === 'OFFLINE') offlineCount++;
            if (sg.hasStaleSync && sg.status !== 'ACTIVE') staleOnlyCount++;
            if (sg.id === 'steadfast') sfSignal = sg;
        }

        var hasAnyReturn = totalCancelled > 0 || couriersWithReturns > 0;
        var hasAnyBand = Boolean(overall.primaryBand);
        var allNullOrEmpty = activeSignals.length === 0 && !hasAnyBand && staleOnlyCount === 0 && offlineCount === 0;
        var band = overall.primaryBand;
        var rate = overall.successRate;

        // ── Companion Flags (#6, #10, #59) ──────────────────────────────────
        var flags = [];
        if (offlineCount > 0 && activeSignals.length > 0) {
            flags.push(cloneCond('PARTIAL_API_DATA'));
        }
        if (activeSignals.length >= 2 && rate !== null) {
            var worst = activeSignals[0];
            for (var w = 1; w < activeSignals.length; w++) {
                if (activeSignals[w].rate < worst.rate) worst = activeSignals[w];
            }
            if ((rate - worst.rate) > 20) {
                flags.push(cloneCond('RATE_MISMATCH_WARNING', { worstCourierName: worst.name, worstRate: worst.rate }));
            }
        }
        if (sfSignal && sfSignal.hasStaleSync && sfSignal.hasLiveRate && sfSignal.rate !== null && sfSignal.rate >= 90) {
            flags.push(cloneCond('SF_STALE_COUNT_LIVE_RATE'));
        }

        // ── Primary Condition Selection (Strict Priority Order) ─────────────
        var primary = null;

        // Group 1 edge cases: #8 STALE_SYNC_ONLY, #9 EMPTY_RESPONSE
        if (activeSignals.length === 0 && staleOnlyCount > 0 && !hasAnyBand) {
            primary = cloneCond('STALE_SYNC_ONLY');
        } else if (allNullOrEmpty && rawObj._emptyResponse) {
            primary = cloneCond('EMPTY_RESPONSE');
        }

        // Group 2: 0% Success WITH Returns (#18, #11, #15, #12, #16, #17, #13, #14)
        if (!primary && rate === 0 && totalDelivered === 0 && hasAnyReturn) {
            var allZeroOnlyCancel = activeSignals.length >= 1 && activeSignals.every(function (s) { return s.rate === 0; });
            if (orderAmount !== null && orderAmount >= FRAUD_CONFIG.HIGH_ORDER_THRESHOLD) {
                primary = cloneCond('ZERO_SUC_RET_HIGH_ORDER');
            } else if (couriersWithReturns >= 2) {
                primary = cloneCond('ZERO_SUC_MULTI_COURIER_RET');
            } else if (band === 'HIGH') {
                primary = cloneCond('ZERO_SUC_HIGH_BAND');
            } else if (maxCancelledInOne >= 5) {
                primary = cloneCond('ZERO_SUC_HEAVY_RET');
            } else if (band === 'MEDIUM') {
                primary = cloneCond('ZERO_SUC_MED_BAND');
            } else if (allZeroOnlyCancel && activeSignals.length >= 2) {
                primary = cloneCond('ALL_COURIERS_ONLY_CANCEL');
            } else if (maxCancelledInOne >= 2 && maxCancelledInOne <= 4) {
                primary = cloneCond('ZERO_SUC_MOD_RET');
            } else if (maxCancelledInOne === 1) {
                primary = cloneCond('ZERO_SUC_SINGLE_RET');
            } else if (allZeroOnlyCancel) {
                primary = cloneCond('ALL_COURIERS_ONLY_CANCEL');
            }
        }

        // Group 3: New Customer — 0 history, 0 returns, no rate, no band (#24, #22, #20, #21, #23, #19)
        if (!primary && activeSignals.length === 0 && !hasAnyReturn && !hasAnyBand && staleOnlyCount === 0) {
            if (sitePrevSuccess >= 1) {
                primary = cloneCond('NEW_COURIER_OLD_SITE');
            } else if (offlineCount > 0) {
                primary = cloneCond('NEW_CUST_PARTIAL_API');
            } else if (orderAmount !== null && orderAmount >= FRAUD_CONFIG.HIGH_ORDER_THRESHOLD) {
                primary = cloneCond('NEW_CUST_HIGH_VALUE');
            } else if (orderAmount !== null && orderAmount > 0 && orderAmount <= FRAUD_CONFIG.LOW_ORDER_THRESHOLD) {
                primary = cloneCond('NEW_CUST_LOW_VALUE');
            } else if (sfSignal && sfSignal.status === 'NO_DATA') {
                primary = cloneCond('NEW_CUST_SF_NA_ONLY');
            } else {
                primary = cloneCond('NEW_CUST_ZERO_ALL');
            }
        }

        // Group 4: 1%–49% Success Rate (#25, #26, #27, #29, #30, #31, #32, #28)
        if (!primary && rate !== null && rate >= 1 && rate <= 49) {
            var lowActiveCount = activeSignals.filter(function (s) { return s.rate !== null && s.rate < 50; }).length;
            if (band === 'HIGH') {
                primary = cloneCond('LOW_RATE_HIGH_BAND');
            } else if (band === 'MEDIUM') {
                primary = cloneCond('LOW_RATE_MED_BAND');
            } else if (lowActiveCount >= 2) {
                primary = cloneCond('LOW_RATE_MULTI_FAIL');
            } else if (rate <= 19) {
                primary = cloneCond('RATE_1_TO_19');
            } else if (rate <= 29) {
                primary = cloneCond('RATE_20_TO_29');
            } else if (rate <= 39) {
                primary = cloneCond('RATE_30_TO_39');
            } else if (rate <= 49) {
                primary = cloneCond('RATE_40_TO_49');
            } else {
                primary = cloneCond('LOW_RATE_SINGLE_FAIL');
            }
        }

        // Group 5: 50%–79% Success Rate (#33, #35, #36, #34, #37, #38, #39, #40)
        if (!primary && rate !== null && rate >= 50 && rate <= 79) {
            var anyBadCourier = activeSignals.some(function (s) { return s.rate !== null && s.rate < 50; });
            if (band === 'HIGH') {
                primary = cloneCond('MID_RATE_HIGH_BAND');
            } else if (anyBadCourier) {
                primary = cloneCond('MID_RATE_ONE_BAD_COURIER');
            } else if (couriersWithReturns >= 2) {
                primary = cloneCond('MID_RATE_MULTI_RETURN');
            } else if (band === 'LOW') {
                primary = cloneCond('MID_RATE_LOW_BAND');
            } else if (rate <= 59) {
                primary = cloneCond('RATE_50_TO_59');
            } else if (rate <= 69) {
                primary = cloneCond('RATE_60_TO_69');
            } else if (rate <= 74) {
                primary = cloneCond('RATE_70_TO_74');
            } else {
                primary = cloneCond('RATE_75_TO_79');
            }
        }

        // Group 6: 80%–100% Success Rate (#41, #42, #43, #44, #45, #46, #47, #48)
        if (!primary && rate !== null && rate >= 80 && rate <= 100) {
            if (rate === 100 && activeSignals.length >= 2) {
                primary = cloneCond('RATE_100_MULTI_COURIER');
            } else if (rate === 100 && band === 'HIGH') {
                primary = cloneCond('RATE_100_HIGH_BAND');
            } else if (rate === 100 && band === 'MEDIUM') {
                primary = cloneCond('RATE_100_MED_BAND');
            } else if (rate === 100 && band === 'LOW') {
                primary = cloneCond('RATE_100_LOW_BAND');
            } else if (rate >= 95) {
                primary = cloneCond('RATE_95_TO_99');
            } else if (rate >= 90) {
                primary = cloneCond('RATE_90_TO_94');
            } else if (rate >= 85) {
                primary = cloneCond('RATE_85_TO_89');
            } else {
                primary = cloneCond('RATE_80_TO_84');
            }
        }

        // Group 8: Band-Only & Fallback (#56, #57, #58, #60)
        if (!primary && rate === null && hasAnyBand) {
            if (band === 'HIGH') primary = cloneCond('HIGH_BAND_NO_RATE');
            else if (band === 'MEDIUM') primary = cloneCond('MED_BAND_NO_RATE');
            else if (band === 'LOW') primary = cloneCond('LOW_BAND_NO_RATE');
        }
        if (!primary) {
            primary = cloneCond('UNKNOWN_FALLBACK');
        }

        // Layer 2: Secondary Courier Routing Tags (Group 7, #49–#55)
        var routingTags = evaluateRoutingTags(publicCouriers);

        var nowMs = Date.now();
        return {
            phone: cleanPhone,
            overall: overall,
            couriers: publicCouriers,
            primaryCondition: primary,
            routingTags: routingTags,
            flags: flags,
            reports: reports,
            providerName: providerName,
            checkedAt: new Date(nowMs).toISOString(),
            expiresAt: nowMs + FRAUD_CONFIG.CACHE_TTL_MS,
            fromCache: false
        };
    }

    // ── 24-Hour localStorage Cache (`ecom_fraud_cache_v2`) ──────────────────
    function readCacheMap() {
        try {
            if (typeof localStorage === 'undefined') return {};
            var raw = localStorage.getItem(FRAUD_CONFIG.CACHE_STORAGE_KEY);
            var parsed = raw ? JSON.parse(raw) : {};
            return (parsed && typeof parsed === 'object') ? parsed : {};
        } catch (e) {
            return {};
        }
    }

    function writeCacheMap(map) {
        try {
            if (typeof localStorage === 'undefined') return;
            localStorage.setItem(FRAUD_CONFIG.CACHE_STORAGE_KEY, JSON.stringify(map));
        } catch (e) {}
    }

    function getCachedReport(phone) {
        var clean = normalizeBDPhone(phone);
        if (!isValidBDPhone(clean)) return null;
        var map = readCacheMap();
        var entry = map[clean];
        if (!entry || !entry.expiresAt) return null;
        if (Date.now() > Number(entry.expiresAt)) {
            delete map[clean];
            writeCacheMap(map);
            return null;
        }
        var copy = JSON.parse(JSON.stringify(entry));
        copy.fromCache = true;
        return copy;
    }

    function saveCachedReport(report) {
        if (!report || !isValidBDPhone(report.phone) || !report.expiresAt) return;
        var map = readCacheMap();
        // Prune expired entries to keep storage compact
        var now = Date.now();
        var keys = Object.keys(map);
        for (var i = 0; i < keys.length; i++) {
            if (!map[keys[i]] || now > Number(map[keys[i]].expiresAt || 0)) {
                delete map[keys[i]];
            }
        }
        var stored = JSON.parse(JSON.stringify(report));
        stored.fromCache = false;
        map[report.phone] = stored;
        writeCacheMap(map);
    }

    function clearCachedReport(phone) {
        var clean = normalizeBDPhone(phone);
        var map = readCacheMap();
        if (clean && map[clean]) {
            delete map[clean];
            writeCacheMap(map);
        }
    }

    return {
        FRAUD_CONFIG: FRAUD_CONFIG,
        FRAUD_CONDITIONS: FRAUD_CONDITIONS,
        normalizeBDPhone: normalizeBDPhone,
        isValidBDPhone: isValidBDPhone,
        evaluateFraudPayload: evaluateFraudPayload,
        getCachedReport: getCachedReport,
        saveCachedReport: saveCachedReport,
        clearCachedReport: clearCachedReport,
        toBnDigits: toBnDigits
    };
}));
