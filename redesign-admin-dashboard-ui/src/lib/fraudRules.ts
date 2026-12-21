import type { FraudConditionResult, FraudCourierItem, FraudOverall, FraudReport } from "../types";

// ── Editable Fraud Check Configuration ──────────────────────────────────────
// Runs 100% browser-direct (ZERO Cloudflare Function calls).
// ENV keys are loaded into memory strictly AFTER verified Admin login / verify-token
// from the AlwaysData proxy (`fraud_keys`). If ENV keys are absent, manual fallback keys work.
export const MANUAL_FRAUD_KEYS_STORAGE = "rx_manual_fraud_keys";

export interface ManualFraudKeys {
  bdcourier?: string;
  fraudbd?: string;
  hoorin?: string;
}

export interface FraudEnvStatus {
  envConfigured: {
    bdcourier: boolean;
    fraudbd: boolean;
    hoorin: boolean;
  };
  hasAnyEnvKey: boolean;
}

// Held strictly in JS memory (never written to localStorage or hardcoded in bundle)
let _envFraudKeys: ManualFraudKeys = {};

export function setEnvFraudKeys(keys?: ManualFraudKeys | null): void {
  if (!keys || typeof keys !== "object") {
    _envFraudKeys = {};
    return;
  }
  _envFraudKeys = {
    bdcourier: String(keys.bdcourier || "").trim() || undefined,
    fraudbd: String(keys.fraudbd || "").trim() || undefined,
    hoorin: String(keys.hoorin || "").trim() || undefined,
  };
}

export function getEnvFraudStatus(): FraudEnvStatus {
  const envConfigured = {
    bdcourier: Boolean(_envFraudKeys.bdcourier),
    fraudbd: Boolean(_envFraudKeys.fraudbd),
    hoorin: Boolean(_envFraudKeys.hoorin),
  };
  return {
    envConfigured,
    hasAnyEnvKey: envConfigured.bdcourier || envConfigured.fraudbd || envConfigured.hoorin,
  };
}

export function getManualFraudKeys(): ManualFraudKeys {
  try {
    const raw = localStorage.getItem(MANUAL_FRAUD_KEYS_STORAGE);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object") return {};
    return {
      bdcourier: String(parsed.bdcourier || "").trim() || undefined,
      fraudbd: String(parsed.fraudbd || "").trim() || undefined,
      hoorin: String(parsed.hoorin || "").trim() || undefined,
    };
  } catch {
    return {};
  }
}

export function saveManualFraudKeys(keys: ManualFraudKeys): void {
  try {
    const clean: ManualFraudKeys = {
      bdcourier: String(keys.bdcourier || "").trim() || undefined,
      fraudbd: String(keys.fraudbd || "").trim() || undefined,
      hoorin: String(keys.hoorin || "").trim() || undefined,
    };
    localStorage.setItem(MANUAL_FRAUD_KEYS_STORAGE, JSON.stringify(clean));
  } catch {}
}

export function hasAnyManualFraudKey(): boolean {
  const k = getManualFraudKeys();
  return Boolean(k.bdcourier || k.fraudbd || k.hoorin);
}

export const FRAUD_CONFIG = {
  HIGH_ORDER_THRESHOLD: 3000, // BDT
  LOW_ORDER_THRESHOLD: 800,   // BDT
  CACHE_TTL_MS: 24 * 60 * 60 * 1000, // 24 hours
  CACHE_STORAGE_KEY: "ecom_fraud_cache_v2",
  PROVIDER_NAME: "BD Courier",
  STALE_SYNC_DAYS: 7,
  API_TIMEOUT_MS: 15000,
  COURIERS: [
    { id: "steadfast",    name: "SteadFast",    aliases: ["steadfast", "stead_fast", "sf"] },
    { id: "carrybee",     name: "CarryBee",     aliases: ["carrybee", "carry_bee", "cb"] },
    { id: "pathao",       name: "Pathao",       aliases: ["pathao"] },
    { id: "parceldex",    name: "ParcelDex",    aliases: ["parceldex", "parcel_dex", "pdex"] },
    { id: "courrierfast", name: "CourrierFast", aliases: ["courrierfast", "courierfast", "courier_fast", "courrier_fast"] },
    { id: "redx",         name: "RedX",         aliases: ["redx", "red_x"] },
    { id: "paperfly",     name: "PaperFly",     aliases: ["paperfly", "paper_fly"] },
  ],
};

// ── All 60 Deterministic Conditions (#1–#60) ────────────────────────────────
export const FRAUD_CONDITIONS: Record<string, FraudConditionResult> = {
  INVALID_PHONE: { id: 1, code: "INVALID_PHONE", group: 1, riskLevel: "high", color: "red", labelBn: "ভুল নম্বর", actionBn: "সার্চ না করে অ্যাডমিনকে সতর্ক করুন; কাস্টমারকে কল/মেসেজ করে সঠিক নম্বর নিয়ে আবার চেক করুন।" },
  API_TIMEOUT: { id: 2, code: "API_TIMEOUT", group: 1, riskLevel: "caution", color: "amber", labelBn: "সার্ভার ধীর/টাইমআউট", actionBn: 'অটো-সিদ্ধান্ত বন্ধ রাখুন; ৫–১০ মিনিট পর "আবার চেষ্টা করুন" চাপুন।' },
  API_RATE_LIMIT: { id: 3, code: "API_RATE_LIMIT", group: 1, riskLevel: "caution", color: "amber", labelBn: "লিমিট শেষ", actionBn: "সেকেন্ডারি প্রোভাইডার দিয়ে চেক করুন; নাহলে ম্যানুয়াল ফোন ভেরিফিকেশন করুন।" },
  API_AUTH_ERROR: { id: 4, code: "API_AUTH_ERROR", group: 1, riskLevel: "critical", color: "crimson", labelBn: "API অ্যাক্সেস এরর", actionBn: "ড্যাশবোর্ডে লাল অ্যালার্ট দেখান; সেটিংসে BD Courier API Key ও অ্যাকাউন্ট স্ট্যাটাস যাচাই করুন।" },
  API_SERVER_ERROR: { id: 5, code: "API_SERVER_ERROR", group: 1, riskLevel: "caution", color: "amber", labelBn: "কুরিয়ার সার্ভার ডাউন", actionBn: "আপাতত অর্ডারটি পেন্ডিং রিভিউ ট্যাগে রাখুন এবং কাস্টমারকে ফোনে ভেরিফাই করুন।" },
  PARTIAL_API_DATA: { id: 6, code: "PARTIAL_API_DATA", group: 1, riskLevel: "caution", color: "amber", labelBn: "আংশিক ডেটা", actionBn: "যে কুরিয়ারগুলো ডেটা দিয়েছে তা দেখান এবং পাশে সতর্কতা রাখুন যে অন্য কুরিয়ারে অজানা রেকর্ড থাকতে পারে।" },
  CACHE_FRESH_HIT: { id: 7, code: "CACHE_FRESH_HIT", group: 1, riskLevel: "info", color: "blue", labelBn: "ক্যাশড ডেটা", actionBn: "নতুন API কল না করে সেভ থাকা ডাটা ও সময় দেখিয়ে ২টি বাটন দিন: আগের ডাটা দেখুন / আবার সার্চ করুন।" },
  STALE_SYNC_ONLY: { id: 8, code: "STALE_SYNC_ONLY", group: 1, riskLevel: "caution", color: "amber", labelBn: "পুরোনো/অসম্পূর্ণ তথ্য", actionBn: "শুধু এই ডেটার ওপর নির্ভর করবেন না; কাস্টমারকে কল করুন ও নিজের কুরিয়ার অ্যাপে ম্যানুয়ালি মিলিয়ে নিন।" },
  EMPTY_RESPONSE: { id: 9, code: "EMPTY_RESPONSE", group: 1, riskLevel: "caution", color: "amber", labelBn: "ডেটা পাওয়া যায়নি", actionBn: "কাস্টমারকে নতুন কাস্টমার ধরে নিয়ে ভেরিফিকেশন কল দিন।" },
  RATE_MISMATCH_WARNING: { id: 10, code: "RATE_MISMATCH_WARNING", group: 1, riskLevel: "caution", color: "amber", labelBn: "রেটে বড় অসঙ্গতি", actionBn: "অ্যাভারেজ দেখানোর পাশাপাশি সবচেয়ে কম রেটের কুরিয়ারটা হাইলাইট করে কল ভেরিফিকেশন বাধ্যতামূলক করুন।" },

  ZERO_SUC_MULTI_COURIER_RET: { id: 11, code: "ZERO_SUC_MULTI_COURIER_RET", group: 2, riskLevel: "critical", color: "crimson", labelBn: "চরম ডেঞ্জার (ব্ল্যাকলিস্ট)", actionBn: "COD সম্পূর্ণ বন্ধ করুন। ১০০% অগ্রিম পেমেন্ট ছাড়া অর্ডার নেবেন না; নম্বরটি ব্ল্যাকলিস্টে ফ্ল্যাগ করুন।" },
  ZERO_SUC_HEAVY_RET: { id: 12, code: "ZERO_SUC_HEAVY_RET", group: 2, riskLevel: "critical", color: "crimson", labelBn: "চরম ডেঞ্জার", actionBn: "COD নিষিদ্ধ। অটো-হোল্ডে পাঠান; সম্পূর্ণ অগ্রিম পেমেন্ট না দিলে অর্ডার সরাসরি বাতিল করুন।" },
  ZERO_SUC_MOD_RET: { id: 13, code: "ZERO_SUC_MOD_RET", group: 2, riskLevel: "high", color: "red", labelBn: "হাই রিস্ক ডেঞ্জার", actionBn: "COD দেবেন না। ১০০% অগ্রিম অথবা প্রোডাক্ট ভ্যালুর কমপক্ষে ৭৫% অগ্রিম শর্ত দিন।" },
  ZERO_SUC_SINGLE_RET: { id: 14, code: "ZERO_SUC_SINGLE_RET", group: 2, riskLevel: "high", color: "red", labelBn: "উচ্চ ঝুঁকি", actionBn: "আগের একমাত্র রেকর্ডই রিটার্ন; কল করে কারণ জানুন এবং ডেলিভারি চার্জ অগ্রিম ছাড়া ডিসপ্যাচ করবেন না।" },
  ZERO_SUC_HIGH_BAND: { id: 15, code: "ZERO_SUC_HIGH_BAND", group: 2, riskLevel: "critical", color: "crimson", labelBn: "ক্রিটিক্যাল ডেঞ্জার", actionBn: "সম্ভাব্য ফেক/হ্যারাসমেন্ট অর্ডার; টিম ম্যানেজারকে অ্যালার্ট করুন এবং অগ্রিম পেমেন্ট ছাড়া অর্ডার রিজেক্ট করুন।" },
  ZERO_SUC_MED_BAND: { id: 16, code: "ZERO_SUC_MED_BAND", group: 2, riskLevel: "high", color: "red", labelBn: "হাই রিস্ক ডেঞ্জার", actionBn: "মাঝারি-বেশি রিটার্ন ইঙ্গিত দিচ্ছে; অর্ডার অটো-হোল্ড করুন এবং ১০০% পেমেন্ট অগ্রিম নিন।" },
  ALL_COURIERS_ONLY_CANCEL: { id: 17, code: "ALL_COURIERS_ONLY_CANCEL", group: 2, riskLevel: "high", color: "red", labelBn: "হাই রিস্ক ডেঞ্জার", actionBn: '"Do Not Ship COD" ব্যাজ বসান; ম্যানেজারের ম্যানুয়াল অনুমোদন ছাড়া অর্ডার কনফার্ম হবে না।' },
  ZERO_SUC_RET_HIGH_ORDER: { id: 18, code: "ZERO_SUC_RET_HIGH_ORDER", group: 2, riskLevel: "critical", color: "crimson", labelBn: "সর্বোচ্চ ঝুঁকি (হাই ভ্যালু)", actionBn: "প্রোডাক্ট প্যাক করবেন না; সরাসরি কাস্টমারকে ১০০% প্রিপেইড লিংক পাঠান, পেমেন্ট না পেলে বাতিল করুন।" },

  NEW_CUST_ZERO_ALL: { id: 19, code: "NEW_CUST_ZERO_ALL", group: 3, riskLevel: "caution", color: "amber", labelBn: "নতুন (একটু ঝুঁকিপূর্ণ)", actionBn: "কল করে পুরো ঠিকানা, ল্যাণ্ডমার্ক ও বিকল্প নম্বর নিন; সম্ভব হলে ডেলিভারি চার্জ অগ্রিম নিন।" },
  NEW_CUST_HIGH_VALUE: { id: 20, code: "NEW_CUST_HIGH_VALUE", group: 3, riskLevel: "moderate", color: "amber", labelBn: "নতুন (মাঝারি ঝুঁকি)", actionBn: "অর্ডারের ২০%–৩০% বা অন্তত ডাবল ডেলিভারি চার্জ অগ্রিম নিয়ে কনফার্ম করুন।" },
  NEW_CUST_LOW_VALUE: { id: 21, code: "NEW_CUST_LOW_VALUE", group: 3, riskLevel: "caution", color: "amber", labelBn: "নতুন (হালকা ঝুঁকি)", actionBn: "শর্ট কনফার্মেশন কল/WhatsApp কনফার্মেশন নিয়ে COD পাঠানো যেতে পারে; ঠিকানা অসম্পূর্ণ হলে হোল্ড করুন।" },
  NEW_CUST_PARTIAL_API: { id: 22, code: "NEW_CUST_PARTIAL_API", group: 3, riskLevel: "caution", color: "amber", labelBn: "নতুন (সতর্কতামূলক)", actionBn: "অন্য কুরিয়ারে পুরোনো রেকর্ড লুকিয়ে থাকতে পারে; কল দিয়ে আগের অনলাইন অভিজ্ঞতা যাচাই করুন ও চার্জ অগ্রিম নিন।" },
  NEW_CUST_SF_NA_ONLY: { id: 23, code: "NEW_CUST_SF_NA_ONLY", group: 3, riskLevel: "caution", color: "amber", labelBn: "নতুন (একটু ঝুঁকিপূর্ণ)", actionBn: "ডেলিভারি ম্যানের জন্য নোট লিখুন: পার্সেল নিয়ে বের হওয়ার আগে কাস্টমারকে কল করে লোকেশন নিশ্চিত করবেন।" },
  NEW_COURIER_OLD_SITE: { id: 24, code: "NEW_COURIER_OLD_SITE", group: 3, riskLevel: "safe", color: "emerald", labelBn: "নিজস্ব সাইটে পুরাতন", actionBn: "বাইরের কুরিয়ার রেকর্ড না থাকলেও আপনার সাইটে বিশ্বস্ত; সাধারণ দ্রুত কনফার্মেশন দিয়ে অর্ডার পাঠান।" },

  LOW_RATE_HIGH_BAND: { id: 25, code: "LOW_RATE_HIGH_BAND", group: 4, riskLevel: "critical", color: "crimson", labelBn: "চরম ঝুঁকি (রেগুলার রিটার্নার)", actionBn: "অনেক অর্ডারের বড় অংশই ফেরত পাঠান; COD বন্ধ করে শুধু ১০০% প্রিপেইড অর্ডার নিন।" },
  LOW_RATE_MED_BAND: { id: 26, code: "LOW_RATE_MED_BAND", group: 4, riskLevel: "high", color: "red", labelBn: "অতি উচ্চ ঝুঁকি", actionBn: "অর্ডার হোল্ড রাখুন; ৫০%+ বা কমপক্ষে ডাবল ডেলিভারি চার্জ অগ্রিম না পেলে শিপ করবেন না।" },
  LOW_RATE_MULTI_FAIL: { id: 27, code: "LOW_RATE_MULTI_FAIL", group: 4, riskLevel: "high", color: "red", labelBn: "গ্লোবাল হাই রিস্ক", actionBn: "সমস্যাটি নির্দিষ্ট কুরিয়ারের নয়; COD দেবেন না, ফুল/বড় অগ্রিম পেমেন্ট নিন।" },
  LOW_RATE_SINGLE_FAIL: { id: 28, code: "LOW_RATE_SINGLE_FAIL", group: 4, riskLevel: "high", color: "red", labelBn: "উচ্চ ঝুঁকি", actionBn: "কল করে আগের কুরিয়ারে রিটার্নের কারণ শুনুন; ডেলিভারি চার্জ অগ্রিম নিয়ে অন্য কুরিয়ারে পাঠানোর কথা ভাবুন।" },
  RATE_1_TO_19: { id: 29, code: "RATE_1_TO_19", group: 4, riskLevel: "critical", color: "crimson", labelBn: "অতি উচ্চ ঝুঁকি", actionBn: "প্রায় সব অর্ডারই বাতিল/রিটার্ন হওয়ার প্রবণতা; ১০০% অগ্রিম ছাড়া প্রসেস করবেন না।" },
  RATE_20_TO_29: { id: 30, code: "RATE_20_TO_29", group: 4, riskLevel: "high", color: "red", labelBn: "অতি উচ্চ ঝুঁকি", actionBn: "COD ঝুঁকিপূর্ণ; ১০০% অগ্রিম অথবা ন্যূনতম ৭০% অগ্রিম পেমেন্ট নিন।" },
  RATE_30_TO_39: { id: 31, code: "RATE_30_TO_39", group: 4, riskLevel: "high", color: "red", labelBn: "উচ্চ ঝুঁকি", actionBn: "প্রতি ৩টির মধ্যে প্রায় ২টিই রিটার্ন; ডেলিভারি চার্জসহ বড় অংশ অগ্রিম নিন।" },
  RATE_40_TO_49: { id: 32, code: "RATE_40_TO_49", group: 4, riskLevel: "high", color: "red", labelBn: "উচ্চ ঝুঁকি", actionBn: "অর্ধেকের বেশি রিটার্ন; ডেলিভারি চার্জ + আংশিক অগ্রিম না দিলে অর্ডার হোল্ড রাখুন।" },

  MID_RATE_HIGH_BAND: { id: 33, code: "MID_RATE_HIGH_BAND", group: 5, riskLevel: "moderate", color: "amber", labelBn: "মিশ্র-রেকর্ড বড় ক্রেতা", actionBn: "কল করে প্রোডাক্টের সাইজ/কালার/দাম পরিষ্কারভাবে কনফার্ম করুন—এতে রিটার্ন অনেক কমবে।" },
  MID_RATE_LOW_BAND: { id: 34, code: "MID_RATE_LOW_BAND", group: 5, riskLevel: "caution", color: "amber", labelBn: "সতর্কতামূলক (সীমিত হিস্ট্রি)", actionBn: "কম অর্ডারের মধ্যে ১–২টি রিটার্নের কারণে রেট কমেছে; ফোনে কথা বলে দ্রুত ডেলিভারির সময় ঠিক করে নিন।" },
  MID_RATE_ONE_BAD_COURIER: { id: 35, code: "MID_RATE_ONE_BAD_COURIER", group: 5, riskLevel: "moderate", color: "amber", labelBn: "কুরিয়ার সতর্কতা", actionBn: "খারাপ রেটের ওই কুরিয়ারটি এড়িয়ে চলুন; ভালো রেটের কুরিয়ারে ডিসপ্যাচ করুন।" },
  MID_RATE_MULTI_RETURN: { id: 36, code: "MID_RATE_MULTI_RETURN", group: 5, riskLevel: "moderate", color: "amber", labelBn: "মাঝারি সতর্কতা", actionBn: "শিপ করার পর WhatsApp/SMS ট্র্যাকিং ও রাইডার কল রিসিভ করার রিমাইন্ডার পাঠান।" },
  RATE_50_TO_59: { id: 37, code: "RATE_50_TO_59", group: 5, riskLevel: "moderate", color: "amber", labelBn: "ঝুঁকিপূর্ণ", actionBn: "প্রায় অর্ধেক অর্ডার রিটার্ন; অবশ্যই ডেলিভারি চার্জ অগ্রিম নিয়ে কনফার্ম করুন।" },
  RATE_60_TO_69: { id: 38, code: "RATE_60_TO_69", group: 5, riskLevel: "moderate", color: "amber", labelBn: "মাঝারি-উচ্চ ঝুঁকি", actionBn: "ডেলিভারি চার্জ অগ্রিম নিন এবং ঠিকানার স্পষ্ট ল্যাণ্ডমার্ক যাচাই করুন।" },
  RATE_70_TO_74: { id: 39, code: "RATE_70_TO_74", group: 5, riskLevel: "caution", color: "amber", labelBn: "মাঝারি ঝুঁকি", actionBn: "কল দিয়ে কনফার্ম করুন; বেশি দামের অর্ডার হলে ডেলিভারি চার্জ অগ্রিম চাওয়া নিরাপদ।" },
  RATE_75_TO_79: { id: 40, code: "RATE_75_TO_79", group: 5, riskLevel: "caution", color: "amber", labelBn: "হালকা-মাঝারি সতর্কতা", actionBn: "৩–৫ দিন কাস্টমার লোকেশনে থাকবেন কি না ফোনে জেনে নিন; সাধারণ অর্ডারে COD দেওয়া যাবে।" },

  RATE_100_MULTI_COURIER: { id: 41, code: "RATE_100_MULTI_COURIER", group: 6, riskLevel: "vip", color: "emerald", labelBn: "সর্বোচ্চ বিশ্বস্ত (VIP)", actionBn: "যেকোনো কুরিয়ারেই চমৎকার রেকর্ড; প্রায়োরিটি প্যাকিং ও এক্সপ্রেস ডিসপ্যাচ দিন।" },
  RATE_100_HIGH_BAND: { id: 42, code: "RATE_100_HIGH_BAND", group: 6, riskLevel: "vip", color: "emerald", labelBn: "VIP ক্রেতা", actionBn: "কোনো অগ্রিম লাগবে না; চাইলে পরবর্তী অর্ডারের জন্য থ্যাংক ইউ কুপন/ডিসকাউন্ট অফার করতে পারেন।" },
  RATE_100_MED_BAND: { id: 43, code: "RATE_100_MED_BAND", group: 6, riskLevel: "safe", color: "emerald", labelBn: "অত্যন্ত বিশ্বস্ত", actionBn: "নিশ্চিন্তে স্ট্যান্ডার্ড COD-তে পাঠান; শর্ট SMS কনফার্মেশনই যথেষ্ট।" },
  RATE_100_LOW_BAND: { id: 44, code: "RATE_100_LOW_BAND", group: 6, riskLevel: "safe", color: "emerald", labelBn: "ভালো (সীমিত রেকর্ড)", actionBn: "আগের অভিজ্ঞতা দারুণ, তবে হিস্ট্রি অল্প; ১টি সাধারণ কল/SMS দিয়ে কনফার্ম করুন।" },
  RATE_95_TO_99: { id: 45, code: "RATE_95_TO_99", group: 6, riskLevel: "vip", color: "emerald", labelBn: "চমৎকার রেকর্ড", actionBn: "প্রায় সব অর্ডারই রিসিভ করেন; দ্রুত কনফার্ম করে ডিসপ্যাচ করুন।" },
  RATE_90_TO_94: { id: 46, code: "RATE_90_TO_94", group: 6, riskLevel: "safe", color: "emerald", labelBn: "খুবই নিরাপদ", actionBn: "নিয়মিত নির্ভরযোগ্য কাস্টমার; নর্মাল COD-তে কোনো ঝামেলা ছাড়াই পাঠাতে পারেন।" },
  RATE_85_TO_89: { id: 47, code: "RATE_85_TO_89", group: 6, riskLevel: "safe", color: "emerald", labelBn: "কম ঝুঁকি (নিরাপদ)", actionBn: "সাধারণভাবে নিরাপদ; দ্রুত অর্ডার কনফার্ম করে স্ট্যান্ডার্ড ডেলিভারিতে দিন।" },
  RATE_80_TO_84: { id: 48, code: "RATE_80_TO_84", group: 6, riskLevel: "safe", color: "emerald", labelBn: "মোটামুটি ভালো", actionBn: "সংক্ষিপ্ত কনফার্মেশন কল দিয়ে নিশ্চিন্তে COD-তে পাঠানো যাবে।" },

  SF_ONLY_GOOD: { id: 49, code: "SF_ONLY_GOOD", group: 7, riskLevel: "safe", color: "emerald", labelBn: "SteadFast প্রেফার্ড", actionBn: "SteadFast দিয়েই পার্সেলটি বুক করুন—সফল ডেলিভারির সম্ভাবনা বেশি।" },
  SF_ONLY_BAD: { id: 50, code: "SF_ONLY_BAD", group: 7, riskLevel: "high", color: "red", labelBn: "SteadFast এড়িয়ে যান", actionBn: "SteadFast-এ ঝুঁকিপূর্ণ; ডেলিভারি চার্জ অগ্রিম নিয়ে বিকল্প কুরিয়ার বিবেচনা করুন।" },
  PATHAO_STRONG_SF_BAD: { id: 51, code: "PATHAO_STRONG_SF_BAD", group: 7, riskLevel: "safe", color: "emerald", labelBn: "Pathao অগ্রাধিকার", actionBn: "ওই এলাকায় SteadFast-এ সমস্যা থাকতে পারে; Pathao দিয়ে পাঠান।" },
  SF_STRONG_PATHAO_BAD: { id: 52, code: "SF_STRONG_PATHAO_BAD", group: 7, riskLevel: "safe", color: "emerald", labelBn: "SteadFast অগ্রাধিকার", actionBn: "Pathao বাদ দিয়ে SteadFast দিয়ে পাঠান।" },
  REDX_OR_CARRYBEE_STRONG: { id: 53, code: "REDX_OR_CARRYBEE_STRONG", group: 7, riskLevel: "safe", color: "emerald", labelBn: "নির্দিষ্ট কুরিয়ার সেফ", actionBn: "যেটিতে ভালো রেট আছে (RedX অথবা CarryBee), সেটিতেই বুক করুন।" },
  NICHE_COURIER_ONLY_GOOD: { id: 54, code: "NICHE_COURIER_ONLY_GOOD", group: 7, riskLevel: "caution", color: "amber", labelBn: "বিকল্প কুরিয়ার রেকর্ড", actionBn: "মূলধারার কুরিয়ারে হিস্ট্রি নেই; ফোনে কনফার্ম করে ওই ভালো কুরিয়ার বা আপনার পছন্দের কুরিয়ারে পাঠান।" },
  MULTI_COURIER_VOLATILE: { id: 55, code: "MULTI_COURIER_VOLATILE", group: 7, riskLevel: "moderate", color: "amber", labelBn: "এরিয়া-সেন্সিটিভ ক্রেতা", actionBn: "নির্দিষ্ট রাইডারের ইস্যু হতে পারে; কাস্টমারকে জিজ্ঞেস করে তার এলাকার সেরা কুরিয়ারে পাঠান।" },

  HIGH_BAND_NO_RATE: { id: 56, code: "HIGH_BAND_NO_RATE", group: 8, riskLevel: "caution", color: "amber", labelBn: "অ্যাক্টিভ (রেট অজানা)", actionBn: "নিয়মিত অনলাইন ক্রেতা, কিন্তু সাকসেস রেট নেই; কল দিয়ে কনফার্ম করুন ও বড় অর্ডারে চার্জ অগ্রিম নিন।" },
  MED_BAND_NO_RATE: { id: 57, code: "MED_BAND_NO_RATE", group: 8, riskLevel: "caution", color: "amber", labelBn: "মাঝারি (রেট অজানা)", actionBn: "আগে অর্ডার করেছেন কিন্তু রেট পাওয়া যায়নি; সাধারণ ভেরিফিকেশন কল দিন।" },
  LOW_BAND_NO_RATE: { id: 58, code: "LOW_BAND_NO_RATE", group: 8, riskLevel: "caution", color: "amber", labelBn: "অল্প অ্যাক্টিভিটি (রেট অজানা)", actionBn: "নতুন/অনিয়মিত ক্রেতার মতোই ট্রিট করুন; ফোনে ঠিকানা ভালোভাবে যাচাই করুন।" },
  SF_STALE_COUNT_LIVE_RATE: { id: 59, code: "SF_STALE_COUNT_LIVE_RATE", group: 8, riskLevel: "info", color: "blue", labelBn: "বিশ্বস্ত (লাইভ রেট ভিত্তিক)", actionBn: "পুরোনো সিঙ্ক তারিখে বিভ্রান্ত হবেন না; বর্তমান লাইভ রেট ধরেই অর্ডার কনফার্ম করুন।" },
  UNKNOWN_FALLBACK: { id: 60, code: "UNKNOWN_FALLBACK", group: 8, riskLevel: "caution", color: "amber", labelBn: "ম্যানুয়াল রিভিউ", actionBn: "অটো-ডিসিশন আটকে রাখুন; অ্যাডমিনকে ম্যানুয়ালি কাস্টমারের নম্বর চেক ও কল করার নির্দেশ দিন।" },
};

const cloneCond = (code: string, extra?: Partial<FraudConditionResult>): FraudConditionResult => ({
  ...(FRAUD_CONDITIONS[code] || FRAUD_CONDITIONS.UNKNOWN_FALLBACK),
  ...(extra || {}),
});

export function normalizeBDPhone(raw: string): string {
  let digits = String(raw || "").replace(/[^0-9]/g, "");
  if (digits.startsWith("880") && digits.length === 13) digits = digits.slice(2);
  else if (digits.startsWith("88") && digits.length > 11) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("1")) digits = "0" + digits;
  return digits;
}

export function isValidBDPhone(phone: string): boolean {
  return /^01[3-9]\d{8}$/.test(normalizeBDPhone(phone));
}

export function toBnDigits(num: number | string): string {
  const map = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
  return String(num).replace(/\d/g, (d) => map[Number(d)]);
}

const parseBand = (raw: unknown): "HIGH" | "MEDIUM" | "LOW" | null => {
  if (!raw) return null;
  const s = String(raw).toUpperCase().trim();
  if (s.includes("HIGH")) return "HIGH";
  if (s.includes("MED")) return "MEDIUM";
  if (s.includes("LOW")) return "LOW";
  return null;
};

const bandRank = (b: "HIGH" | "MEDIUM" | "LOW" | null): number => (b === "HIGH" ? 3 : b === "MEDIUM" ? 2 : b === "LOW" ? 1 : 0);

const toFiniteNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const isStaleSyncTimestamp = (ts: unknown): boolean => {
  if (!ts) return false;
  const parsed = Date.parse(String(ts));
  if (!Number.isFinite(parsed)) return String(ts).trim().length > 0;
  return (Date.now() - parsed) / 86400000 >= FRAUD_CONFIG.STALE_SYNC_DAYS;
};

interface InternalSignal {
  id: string;
  name: string;
  status: FraudCourierItem["status"];
  total: number;
  delivered: number;
  cancelled: number;
  rate: number | null;
  band: "HIGH" | "MEDIUM" | "LOW" | null;
  hasReturnSignal: boolean;
  hasStaleSync: boolean;
  hasLiveRate: boolean;
}

function findRawCourier(rawData: Record<string, any>, aliases: string[]): any {
  for (const k of Object.keys(rawData)) {
    if (k === "summary" || k === "reports") continue;
    const kl = k.toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (aliases.includes(kl)) return rawData[k];
  }
  return null;
}

function buildErrorResult(phone: string, code: string): FraudReport {
  return {
    phone: normalizeBDPhone(phone) || phone,
    overall: {
      successRate: null,
      returnRate: null,
      calculationSource: "none",
      calculationNoteBn: "API রেসপন্স সম্পন্ন হয়নি",
      activeCourierNames: [],
      activeCourierCount: 0,
      customerType: "new",
      hasHistory: false,
      primaryBand: null,
    },
    couriers: FRAUD_CONFIG.COURIERS.map((s) => ({
      id: s.id,
      name: s.name,
      status: "OFFLINE",
      successRate: null,
      returnRate: null,
      band: null,
      logo: null,
      rateSourceLabelBn: "অফলাইন",
      staleSyncNote: false,
      syncedAtLabel: null,
    })),
    primaryCondition: cloneCond(code),
    routingTags: [],
    flags: [],
    reports: [],
    providerName: FRAUD_CONFIG.PROVIDER_NAME,
    checkedAt: new Date().toISOString(),
    expiresAt: 0,
    fromCache: false,
  };
}

export interface EvaluateOptions {
  phone: string;
  orderAmount?: number | null;
  sitePreviousSuccessCount?: number;
  httpStatus?: number;
  apiError?: "TIMEOUT" | "RATE_LIMIT" | "AUTH_ERROR" | "SERVER_ERROR";
}

export function evaluateFraudPayload(rawData: any, opts: EvaluateOptions): FraudReport {
  const cleanPhone = normalizeBDPhone(opts.phone);
  const orderAmount = toFiniteNum(opts.orderAmount);
  const sitePrevSuccess = Math.max(0, Number(opts.sitePreviousSuccessCount) || 0);

  if (!isValidBDPhone(cleanPhone)) return buildErrorResult(opts.phone, "INVALID_PHONE");
  if (opts.apiError === "TIMEOUT") return buildErrorResult(cleanPhone, "API_TIMEOUT");
  if (opts.httpStatus === 429 || opts.apiError === "RATE_LIMIT") return buildErrorResult(cleanPhone, "API_RATE_LIMIT");
  if (opts.httpStatus === 401 || opts.httpStatus === 403 || opts.apiError === "AUTH_ERROR") return buildErrorResult(cleanPhone, "API_AUTH_ERROR");
  if ((opts.httpStatus && opts.httpStatus >= 500) || opts.apiError === "SERVER_ERROR") return buildErrorResult(cleanPhone, "API_SERVER_ERROR");

  const rawObj = rawData && typeof rawData === "object" ? rawData : null;
  if (!rawObj) return buildErrorResult(cleanPhone, "EMPTY_RESPONSE");

  const rawSummary = rawObj.summary || null;
  const reports = Array.isArray(rawObj.reports) ? rawObj.reports : [];

  const publicCouriers: FraudCourierItem[] = [];
  const signals: InternalSignal[] = [];

  for (const spec of FRAUD_CONFIG.COURIERS) {
    const raw = findRawCourier(rawObj, spec.aliases);
    if (!raw || typeof raw !== "object") {
      publicCouriers.push({ id: spec.id, name: spec.name, status: "NO_DATA", successRate: null, returnRate: null, band: null, logo: null, rateSourceLabelBn: "রেকর্ড নেই", staleSyncNote: false, syncedAtLabel: null });
      signals.push({ id: spec.id, name: spec.name, status: "NO_DATA", total: 0, delivered: 0, cancelled: 0, rate: null, band: null, hasReturnSignal: false, hasStaleSync: false, hasLiveRate: false });
      continue;
    }

    const isOffline = Boolean(raw.error || raw.offline || raw.timedOut || ["error", "timeout", "offline"].includes(String(raw.status || "").toLowerCase()));
    const delivered = Math.max(0, Number(raw.success_parcel ?? raw.delivered ?? raw.success ?? 0) || 0);
    const cancelled = Math.max(0, Number(raw.cancelled_parcel ?? raw.cancelled ?? raw.returned ?? raw.cancel ?? 0) || 0);
    const totalRaw = Math.max(0, Number(raw.total_parcel ?? raw.total ?? 0) || 0);
    const total = totalRaw > 0 ? totalRaw : delivered + cancelled;
    const band = parseBand(raw.volume_band || raw.band || raw.activity_band);
    const syncedAt = raw.counts_cached_at || raw.syncedDate || raw.synced_at || null;
    const hasStaleSync = Boolean(syncedAt && isStaleSyncTimestamp(syncedAt));

    const providerRateRaw = toFiniteNum(raw.success_ratio !== undefined ? raw.success_ratio : raw.successRate);
    let hasProviderRate = providerRateRaw !== null && providerRateRaw >= 0 && providerRateRaw <= 100 && (total > 0 || raw.has_live_rate || providerRateRaw > 0 || cancelled > 0 || Boolean(band));
    if (providerRateRaw === 0 && total === 0 && delivered === 0 && cancelled === 0 && !band && !raw.has_live_rate) hasProviderRate = false;

    let status: FraudCourierItem["status"] = "NO_DATA";
    let successRate: number | null = null;
    let returnRate: number | null = null;
    let rateSourceLabelBn = "রেকর্ড নেই";
    let hasLiveRate = false;

    if (isOffline && !hasProviderRate && delivered + cancelled === 0) {
      status = "OFFLINE";
      rateSourceLabelBn = "অফলাইন";
    } else if (hasProviderRate || delivered + cancelled > 0) {
      status = "ACTIVE";
      if (hasProviderRate && providerRateRaw !== null) {
        successRate = Math.min(100, Math.max(0, Math.round(providerRateRaw)));
        hasLiveRate = true;
        rateSourceLabelBn = "লাইভ রেট";
      } else {
        successRate = Math.min(100, Math.max(0, Math.round((delivered / (delivered + cancelled)) * 100)));
        rateSourceLabelBn = "কুরিয়ার রিপোর্ট";
      }
      returnRate = Math.max(0, 100 - successRate);
    } else if (band) {
      status = "BAND_ONLY";
      rateSourceLabelBn = "রেট অজানা";
    }

    const hasReturnSignal = cancelled > 0 || (status === "ACTIVE" && successRate === 0 && (total > 0 || Boolean(band)));
    const staleSyncNote = Boolean(spec.id === "steadfast" && syncedAt && status === "ACTIVE" && hasProviderRate);

    publicCouriers.push({ id: spec.id, name: spec.name, status, successRate, returnRate, band, logo: raw.logo || null, rateSourceLabelBn, staleSyncNote, syncedAtLabel: syncedAt ? String(syncedAt) : null });
    signals.push({ id: spec.id, name: spec.name, status, total, delivered, cancelled, rate: successRate, band, hasReturnSignal, hasStaleSync, hasLiveRate });
  }

  // Compute transparent overall average
  const active = publicCouriers.filter((c) => c.status === "ACTIVE" && c.successRate !== null);
  let primaryBand: "HIGH" | "MEDIUM" | "LOW" | null = null;
  for (const c of publicCouriers) if (c.band && bandRank(c.band) > bandRank(primaryBand)) primaryBand = c.band;
  const sumBand = rawSummary ? parseBand(rawSummary.volume_band || rawSummary.band) : null;
  if (sumBand && bandRank(sumBand) > bandRank(primaryBand)) primaryBand = sumBand;

  let overall: FraudOverall;
  if (active.length === 0) {
    overall = {
      successRate: null,
      returnRate: null,
      calculationSource: "none",
      calculationNoteBn: "কোনো সক্রিয় কুরিয়ার হিস্ট্রি পাওয়া যায়নি",
      activeCourierNames: [],
      activeCourierCount: 0,
      customerType: primaryBand ? "old" : "new",
      hasHistory: Boolean(primaryBand),
      primaryBand,
    };
  } else {
    const names = active.map((c) => c.name);
    const sumDel = signals.filter((s) => s.status === "ACTIVE").reduce((a, b) => a + b.delivered, 0);
    const sumCan = signals.filter((s) => s.status === "ACTIVE").reduce((a, b) => a + b.cancelled, 0);
    const apiSumRate = rawSummary ? toFiniteNum(rawSummary.success_ratio !== undefined ? rawSummary.success_ratio : rawSummary.successRate) : null;
    let sRate: number;
    let src: "api_summary" | "active_average";
    let note: string;
    if (apiSumRate !== null && apiSumRate >= 0 && apiSumRate <= 100 && (sumDel + sumCan > 0 || apiSumRate > 0 || primaryBand)) {
      sRate = Math.min(100, Math.max(0, Math.round(apiSumRate)));
      src = "api_summary";
      note = `${toBnDigits(active.length)}টি সক্রিয় কুরিয়ারের সম্মিলিত গড় (${names.join(", ")}) — API সামারি`;
    } else {
      sRate = Math.round(active.reduce((a, c) => a + (c.successRate || 0), 0) / active.length);
      src = "active_average";
      note = `${toBnDigits(active.length)}টি সক্রিয় কুরিয়ারের গড় (${names.join(", ")})`;
    }
    overall = {
      successRate: sRate,
      returnRate: Math.max(0, 100 - sRate),
      calculationSource: src,
      calculationNoteBn: note,
      activeCourierNames: names,
      activeCourierCount: active.length,
      customerType: "old",
      hasHistory: true,
      primaryBand,
    };
  }

  const totalDelivered = signals.reduce((a, s) => a + s.delivered, 0);
  const totalCancelled = signals.reduce((a, s) => a + s.cancelled, 0);
  const maxCancelledInOne = signals.reduce((a, s) => Math.max(a, s.cancelled), 0);
  const couriersWithReturns = signals.filter((s) => s.hasReturnSignal).length;
  const activeSignals = signals.filter((s) => s.status === "ACTIVE");
  const offlineCount = signals.filter((s) => s.status === "OFFLINE").length;
  const staleOnlyCount = signals.filter((s) => s.hasStaleSync && s.status !== "ACTIVE").length;
  const sfSignal = signals.find((s) => s.id === "steadfast");
  const hasAnyReturn = totalCancelled > 0 || couriersWithReturns > 0;
  const hasAnyBand = Boolean(overall.primaryBand);
  const band = overall.primaryBand;
  const rate = overall.successRate;

  const flags: FraudConditionResult[] = [];
  if (offlineCount > 0 && activeSignals.length > 0) flags.push(cloneCond("PARTIAL_API_DATA"));
  if (activeSignals.length >= 2 && rate !== null) {
    const worst = activeSignals.reduce((a, b) => ((b.rate ?? 100) < (a.rate ?? 100) ? b : a));
    if (rate - (worst.rate ?? 0) > 20) flags.push(cloneCond("RATE_MISMATCH_WARNING", { worstCourierName: worst.name, worstRate: worst.rate ?? 0 }));
  }
  if (sfSignal && sfSignal.hasStaleSync && sfSignal.hasLiveRate && (sfSignal.rate ?? 0) >= 90) {
    flags.push(cloneCond("SF_STALE_COUNT_LIVE_RATE"));
  }

  let primary: FraudConditionResult | null = null;
  if (activeSignals.length === 0 && staleOnlyCount > 0 && !hasAnyBand) primary = cloneCond("STALE_SYNC_ONLY");
  else if (rawObj._emptyResponse && activeSignals.length === 0 && !hasAnyBand) primary = cloneCond("EMPTY_RESPONSE");

  if (!primary && rate === 0 && totalDelivered === 0 && hasAnyReturn) {
    const allZero = activeSignals.length >= 1 && activeSignals.every((s) => s.rate === 0);
    if (orderAmount !== null && orderAmount >= FRAUD_CONFIG.HIGH_ORDER_THRESHOLD) primary = cloneCond("ZERO_SUC_RET_HIGH_ORDER");
    else if (couriersWithReturns >= 2) primary = cloneCond("ZERO_SUC_MULTI_COURIER_RET");
    else if (band === "HIGH") primary = cloneCond("ZERO_SUC_HIGH_BAND");
    else if (maxCancelledInOne >= 5) primary = cloneCond("ZERO_SUC_HEAVY_RET");
    else if (band === "MEDIUM") primary = cloneCond("ZERO_SUC_MED_BAND");
    else if (allZero && activeSignals.length >= 2) primary = cloneCond("ALL_COURIERS_ONLY_CANCEL");
    else if (maxCancelledInOne >= 2 && maxCancelledInOne <= 4) primary = cloneCond("ZERO_SUC_MOD_RET");
    else if (maxCancelledInOne === 1) primary = cloneCond("ZERO_SUC_SINGLE_RET");
    else if (allZero) primary = cloneCond("ALL_COURIERS_ONLY_CANCEL");
  }

  if (!primary && activeSignals.length === 0 && !hasAnyReturn && !hasAnyBand && staleOnlyCount === 0) {
    if (sitePrevSuccess >= 1) primary = cloneCond("NEW_COURIER_OLD_SITE");
    else if (offlineCount > 0) primary = cloneCond("NEW_CUST_PARTIAL_API");
    else if (orderAmount !== null && orderAmount >= FRAUD_CONFIG.HIGH_ORDER_THRESHOLD) primary = cloneCond("NEW_CUST_HIGH_VALUE");
    else if (orderAmount !== null && orderAmount > 0 && orderAmount <= FRAUD_CONFIG.LOW_ORDER_THRESHOLD) primary = cloneCond("NEW_CUST_LOW_VALUE");
    else if (sfSignal && sfSignal.status === "NO_DATA") primary = cloneCond("NEW_CUST_SF_NA_ONLY");
    else primary = cloneCond("NEW_CUST_ZERO_ALL");
  }

  if (!primary && rate !== null && rate >= 1 && rate <= 49) {
    const lowCnt = activeSignals.filter((s) => (s.rate ?? 100) < 50).length;
    if (band === "HIGH") primary = cloneCond("LOW_RATE_HIGH_BAND");
    else if (band === "MEDIUM") primary = cloneCond("LOW_RATE_MED_BAND");
    else if (lowCnt >= 2) primary = cloneCond("LOW_RATE_MULTI_FAIL");
    else if (rate <= 19) primary = cloneCond("RATE_1_TO_19");
    else if (rate <= 29) primary = cloneCond("RATE_20_TO_29");
    else if (rate <= 39) primary = cloneCond("RATE_30_TO_39");
    else if (rate <= 49) primary = cloneCond("RATE_40_TO_49");
    else primary = cloneCond("LOW_RATE_SINGLE_FAIL");
  }

  if (!primary && rate !== null && rate >= 50 && rate <= 79) {
    const anyBad = activeSignals.some((s) => (s.rate ?? 100) < 50);
    if (band === "HIGH") primary = cloneCond("MID_RATE_HIGH_BAND");
    else if (anyBad) primary = cloneCond("MID_RATE_ONE_BAD_COURIER");
    else if (couriersWithReturns >= 2) primary = cloneCond("MID_RATE_MULTI_RETURN");
    else if (band === "LOW") primary = cloneCond("MID_RATE_LOW_BAND");
    else if (rate <= 59) primary = cloneCond("RATE_50_TO_59");
    else if (rate <= 69) primary = cloneCond("RATE_60_TO_69");
    else if (rate <= 74) primary = cloneCond("RATE_70_TO_74");
    else primary = cloneCond("RATE_75_TO_79");
  }

  if (!primary && rate !== null && rate >= 80 && rate <= 100) {
    if (rate === 100 && activeSignals.length >= 2) primary = cloneCond("RATE_100_MULTI_COURIER");
    else if (rate === 100 && band === "HIGH") primary = cloneCond("RATE_100_HIGH_BAND");
    else if (rate === 100 && band === "MEDIUM") primary = cloneCond("RATE_100_MED_BAND");
    else if (rate === 100 && band === "LOW") primary = cloneCond("RATE_100_LOW_BAND");
    else if (rate >= 95) primary = cloneCond("RATE_95_TO_99");
    else if (rate >= 90) primary = cloneCond("RATE_90_TO_94");
    else if (rate >= 85) primary = cloneCond("RATE_85_TO_89");
    else primary = cloneCond("RATE_80_TO_84");
  }

  if (!primary && rate === null && hasAnyBand) {
    if (band === "HIGH") primary = cloneCond("HIGH_BAND_NO_RATE");
    else if (band === "MEDIUM") primary = cloneCond("MED_BAND_NO_RATE");
    else primary = cloneCond("LOW_BAND_NO_RATE");
  }
  if (!primary) primary = cloneCond("UNKNOWN_FALLBACK");

  // Group 7 routing tags
  const routingTags: FraudConditionResult[] = [];
  const byId = Object.fromEntries(publicCouriers.map((c) => [c.id, c]));
  const sf = byId.steadfast;
  const pathao = byId.pathao;
  if (active.length === 1 && active[0].id === "steadfast") {
    if ((sf.successRate ?? 0) >= 85) routingTags.push(cloneCond("SF_ONLY_GOOD"));
    if ((sf.successRate ?? 0) < 60) routingTags.push(cloneCond("SF_ONLY_BAD"));
  }
  if (pathao?.status === "ACTIVE" && sf?.status === "ACTIVE") {
    if ((pathao.successRate ?? 0) >= 85 && (sf.successRate ?? 0) < 60) routingTags.push(cloneCond("PATHAO_STRONG_SF_BAD"));
    if ((sf.successRate ?? 0) >= 85 && (pathao.successRate ?? 0) < 60) routingTags.push(cloneCond("SF_STRONG_PATHAO_BAD"));
  }
  if (active.length > 0 && active.every((c) => c.id === "redx" || c.id === "carrybee") && active.some((c) => (c.successRate ?? 0) >= 85)) {
    routingTags.push(cloneCond("REDX_OR_CARRYBEE_STRONG"));
  }
  if (active.length > 0 && active.every((c) => ["paperfly", "parceldex", "courrierfast"].includes(c.id)) && active.some((c) => (c.successRate ?? 0) >= 85)) {
    routingTags.push(cloneCond("NICHE_COURIER_ONLY_GOOD"));
  }
  if (active.length >= 3) {
    const rates = active.map((c) => c.successRate ?? 0);
    if (Math.max(...rates) - Math.min(...rates) >= 40) routingTags.push(cloneCond("MULTI_COURIER_VOLATILE"));
  }

  const nowMs = Date.now();
  return {
    phone: cleanPhone,
    overall,
    couriers: publicCouriers,
    primaryCondition: primary,
    routingTags,
    flags,
    reports,
    providerName: FRAUD_CONFIG.PROVIDER_NAME,
    checkedAt: new Date(nowMs).toISOString(),
    expiresAt: nowMs + FRAUD_CONFIG.CACHE_TTL_MS,
    fromCache: false,
  };
}

export function getCachedReport(phone: string): FraudReport | null {
  const clean = normalizeBDPhone(phone);
  if (!isValidBDPhone(clean)) return null;
  try {
    const raw = localStorage.getItem(FRAUD_CONFIG.CACHE_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const entry = map?.[clean];
    if (!entry || !entry.expiresAt) return null;
    if (Date.now() > Number(entry.expiresAt)) {
      delete map[clean];
      localStorage.setItem(FRAUD_CONFIG.CACHE_STORAGE_KEY, JSON.stringify(map));
      return null;
    }
    return { ...entry, fromCache: true } as FraudReport;
  } catch {
    return null;
  }
}

export function saveCachedReport(report: FraudReport): void {
  if (!report || !isValidBDPhone(report.phone) || !report.expiresAt) return;
  try {
    const raw = localStorage.getItem(FRAUD_CONFIG.CACHE_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const now = Date.now();
    for (const k of Object.keys(map)) {
      if (!map[k] || now > Number(map[k].expiresAt || 0)) delete map[k];
    }
    map[report.phone] = { ...report, fromCache: false };
    localStorage.setItem(FRAUD_CONFIG.CACHE_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

function mapThirdPartyCourierKey(rawKey: string): string | null {
  const k = String(rawKey || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (k.includes("steadfast") || k === "sf") return "steadfast";
  if (k.includes("carrybee") || k === "cb") return "carrybee";
  if (k.includes("pathao")) return "pathao";
  if (k.includes("parceldex") || k === "pdex") return "parceldex";
  if (k.includes("courrierfast") || k.includes("courierfast")) return "courrierfast";
  if (k.includes("redx")) return "redx";
  if (k.includes("paperfly")) return "paperfly";
  return null;
}

function normalizeThirdPartyPayload(rawJson: any): Record<string, any> {
  const out: Record<string, any> = {
    summary: null, reports: [],
    steadfast: null, carrybee: null, pathao: null,
    parceldex: null, courrierfast: null, redx: null, paperfly: null,
  };
  const root = rawJson && typeof rawJson === "object"
    ? (rawJson.data || rawJson.Summaries || rawJson.courierData || rawJson)
    : null;
  if (!root || typeof root !== "object") return out;

  const sources = [root, root.couriers, root.courier_data, root.Summaries].filter((x) => x && typeof x === "object");
  for (const src of sources) {
    for (const [k, v] of Object.entries(src)) {
      if (!v || typeof v !== "object") continue;
      if (k.toLowerCase() === "summary") {
        out.summary = v;
        continue;
      }
      if (k.toLowerCase() === "reports" && Array.isArray(v)) {
        out.reports = v;
        continue;
      }
      const mapped = mapThirdPartyCourierKey(k);
      if (mapped && !out[mapped]) {
        const e = v as any;
        const total = toFiniteNum(e.total_parcel ?? e.total ?? e.total_order ?? e.TotalParcels ?? e["Total Parcels"]);
        const delivered = toFiniteNum(e.success_parcel ?? e.delivered ?? e.success ?? e.SuccessfulParcels ?? e["Successful Parcels"]);
        const cancelled = toFiniteNum(e.cancelled_parcel ?? e.cancelled ?? e.returned ?? e.cancel ?? e.CanceledParcels ?? e["Canceled Parcels"]);
        const ratio = toFiniteNum(e.success_ratio ?? e.successRate ?? e.success_rate ?? e.ratio);
        out[mapped] = {
          total_parcel: total ?? ((delivered || 0) + (cancelled || 0)),
          success_parcel: delivered ?? 0,
          cancelled_parcel: cancelled ?? 0,
          success_ratio: ratio !== null ? ratio : undefined,
          volume_band: e.volume_band || e.band || e.activity_band || null,
          counts_cached_at: e.counts_cached_at || e.syncedDate || e.synced_at || null,
          logo: e.logo || null,
        };
      }
    }
  }
  return out;
}

async function fetchDirectWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FRAUD_CONFIG.API_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchLiveFraudReport(
  phone: string,
  orderAmount: number | null,
  sitePreviousSuccessCount = 0,
  _envStatus?: FraudEnvStatus | null,
  manualKeysOverride?: ManualFraudKeys | null
): Promise<FraudReport & {
  needsApiKey?: boolean;
  adminUnauthorized?: boolean;
  errorDetail?: string;
  attemptedProviders?: { provider: string; ok: boolean; error?: string }[];
}> {
  const clean = normalizeBDPhone(phone);
  if (!isValidBDPhone(clean)) return evaluateFraudPayload(null, { phone, orderAmount, sitePreviousSuccessCount });

  // Priority: in-memory ENV keys from verified proxy login -> manual fallback keys
  const savedManual = manualKeysOverride ?? getManualFraudKeys();
  const candidates: {
    id: keyof ManualFraudKeys;
    name: string;
    key: string;
    run: (key: string) => Promise<{ ok: boolean; data?: any; httpStatus?: number; apiError?: "TIMEOUT" | "RATE_LIMIT" | "AUTH_ERROR" | "SERVER_ERROR"; error?: string }>;
  }[] = [
    {
      id: "bdcourier",
      name: "BD Courier",
      key: String(_envFraudKeys.bdcourier || savedManual.bdcourier || "").trim(),
      run: async (key) => {
        const res = await fetchDirectWithTimeout("https://api.bdcourier.com/courier-check", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({ phone: clean }),
        });
        if (!res.ok) {
          const txt = await res.text().catch(() => "");
          return { ok: false, httpStatus: res.status, error: `BD Courier HTTP ${res.status}${txt ? ": " + txt.slice(0, 120) : ""}` };
        }
        const json: any = await res.json().catch(() => null);
        if (json?.status === "success" && json?.data) return { ok: true, data: json.data };
        if (json?.data && typeof json.data === "object") return { ok: true, data: json.data };
        return { ok: false, httpStatus: 502, apiError: "SERVER_ERROR", error: json?.message || "BD Courier returned empty payload" };
      },
    },
    {
      id: "fraudbd",
      name: "FraudBD",
      key: String(_envFraudKeys.fraudbd || savedManual.fraudbd || "").trim(),
      run: async (key) => {
        const res = await fetchDirectWithTimeout("https://fraudbd.com/api/check-courier-info", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            api_key: key,
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({ phone: clean, phone_number: clean }),
        });
        if (!res.ok) return { ok: false, httpStatus: res.status, error: `FraudBD HTTP ${res.status}` };
        const json: any = await res.json().catch(() => null);
        if (!json || typeof json !== "object") return { ok: false, httpStatus: 502, apiError: "SERVER_ERROR", error: "FraudBD invalid JSON" };
        return { ok: true, data: normalizeThirdPartyPayload(json) };
      },
    },
    {
      id: "hoorin",
      name: "Hoorin",
      key: String(_envFraudKeys.hoorin || savedManual.hoorin || "").trim(),
      run: async (key) => {
        const url = `https://dash.hoorin.com/api/courier/search.php?apiKey=${encodeURIComponent(key)}&searchTerm=${encodeURIComponent(clean)}`;
        const res = await fetchDirectWithTimeout(url, { method: "GET" });
        if (!res.ok) return { ok: false, httpStatus: res.status, error: `Hoorin HTTP ${res.status}` };
        const json: any = await res.json().catch(() => null);
        if (!json || typeof json !== "object") return { ok: false, httpStatus: 502, apiError: "SERVER_ERROR", error: "Hoorin invalid JSON" };
        return { ok: true, data: normalizeThirdPartyPayload(json) };
      },
    },
  ].filter((p) => Boolean(p.key));

  if (candidates.length === 0) {
    const errRep = evaluateFraudPayload(null, { phone: clean, orderAmount, sitePreviousSuccessCount, apiError: "AUTH_ERROR" });
    return { ...errRep, needsApiKey: true, errorDetail: "No API key loaded from Proxy ENV or manual fallback." };
  }

  const attemptedProviders: { provider: string; ok: boolean; error?: string }[] = [];
  let lastHttpStatus = 502;
  let lastApiError: "TIMEOUT" | "RATE_LIMIT" | "AUTH_ERROR" | "SERVER_ERROR" = "SERVER_ERROR";
  let lastErrorMsg = "All providers failed.";

  for (const p of candidates) {
    try {
      const result = await p.run(p.key);
      if (result.ok && result.data) {
        attemptedProviders.push({ provider: p.name, ok: true });
        const report = evaluateFraudPayload(result.data, { phone: clean, orderAmount, sitePreviousSuccessCount });
        report.providerName = p.name;
        if (report.primaryCondition.group !== 1 || report.primaryCondition.code === "EMPTY_RESPONSE") {
          saveCachedReport(report);
        }
        return { ...report, attemptedProviders };
      }
      lastHttpStatus = result.httpStatus || 502;
      lastApiError = result.apiError || (lastHttpStatus === 429 ? "RATE_LIMIT" : lastHttpStatus === 401 || lastHttpStatus === 403 ? "AUTH_ERROR" : "SERVER_ERROR");
      lastErrorMsg = result.error || `${p.name} failed`;
      attemptedProviders.push({ provider: p.name, ok: false, error: lastErrorMsg });
    } catch (e: any) {
      const isTimeout = e?.name === "AbortError";
      lastHttpStatus = isTimeout ? 504 : 502;
      lastApiError = isTimeout ? "TIMEOUT" : "SERVER_ERROR";
      lastErrorMsg = isTimeout ? `${p.name} timed out` : `${p.name}: ${e?.message || "Network/CORS error"}`;
      attemptedProviders.push({ provider: p.name, ok: false, error: lastErrorMsg });
    }
  }

  const failRep = evaluateFraudPayload(null, {
    phone: clean,
    orderAmount,
    sitePreviousSuccessCount,
    httpStatus: lastHttpStatus,
    apiError: lastApiError,
  });
  return { ...failRep, errorDetail: lastErrorMsg, attemptedProviders };
}

export function isRiskyCondition(riskLevel?: string): boolean {
  return riskLevel === "critical" || riskLevel === "high" || riskLevel === "moderate";
}

export function getRiskTagStyle(riskLevel?: string, color?: string) {
  if (color === "crimson" || riskLevel === "critical") {
    return {
      pill: "bg-rose-600 text-white border-rose-700",
      soft: "bg-rose-50 text-rose-800 border-rose-200",
      panel: "border-rose-300 bg-rose-50/70",
      dot: "bg-rose-600",
      labelEn: "Critical Danger",
    };
  }
  if (color === "red" || riskLevel === "high") {
    return {
      pill: "bg-red-600 text-white border-red-700",
      soft: "bg-red-50 text-red-700 border-red-200",
      panel: "border-red-300 bg-red-50/70",
      dot: "bg-red-600",
      labelEn: "High Risk",
    };
  }
  if (color === "amber" || riskLevel === "moderate" || riskLevel === "caution") {
    return {
      pill: "bg-amber-500 text-white border-amber-600",
      soft: "bg-amber-50 text-amber-800 border-amber-200",
      panel: "border-amber-300 bg-amber-50/70",
      dot: "bg-amber-500",
      labelEn: riskLevel === "moderate" ? "Moderate Risk" : "Caution / New",
    };
  }
  if (color === "blue" || riskLevel === "info") {
    return {
      pill: "bg-blue-600 text-white border-blue-700",
      soft: "bg-blue-50 text-blue-700 border-blue-200",
      panel: "border-blue-300 bg-blue-50/70",
      dot: "bg-blue-600",
      labelEn: "Info",
    };
  }
  return {
    pill: "bg-emerald-600 text-white border-emerald-700",
    soft: "bg-emerald-50 text-emerald-700 border-emerald-200",
    panel: "border-emerald-300 bg-emerald-50/70",
    dot: "bg-emerald-600",
    labelEn: riskLevel === "vip" ? "VIP Safe" : "Safe",
  };
}
