// Shared EN / BN Storefront UI Translation & Toggle Engine
// Translates hardcoded storefront UI labels into natural Bangladeshi colloquial Bangla (চলিত ভাষা);
// database product/category/brand names and descriptions stay untouched.
(function() {
    var STORAGE_KEY = 'rx_site_lang';
    var SITE_CFG_KEY = 'rx_site_config';

    var DICT = {
        search_placeholder: { en: 'Search products...', bn: 'প্রোডাক্ট খুঁজুন...' },
        search_btn: { en: 'Search', bn: 'খুঁজুন' },
        home: { en: 'Home', bn: 'হোম' },
        shop: { en: 'Shop', bn: 'শপ' },
        categories: { en: 'Categories', bn: 'ক্যাটাগরি' },
        categories_sub: { en: 'Browse what you need in one tap', bn: 'যা খুঁজছেন, এক চাপে' },
        all: { en: 'All', bn: 'সব' },
        all_products: { en: 'All Products', bn: 'সব প্রোডাক্ট' },
        view_all: { en: 'View All', bn: 'সব দেখুন' },
        flash_deals: { en: 'Flash Deals', bn: 'ফ্ল্যাশ ডিল' },
        mega_sale_live: { en: 'Mega Sale Live', bn: 'মেগা সেল চলছে' },
        mega_sale_sub: { en: 'Limited-time savings on top picks', bn: 'সেরা প্রোডাক্টে বিশেষ ছাড় চলছে' },
        mega_deal: { en: 'Mega Deal', bn: 'মেগা ডিল' },
        hot_deal: { en: 'Hot Deal', bn: 'হট ডিল' },
        ends_in: { en: 'Ends', bn: 'শেষ হবে' },
        ended: { en: 'Ended!', bn: 'সময় শেষ!' },
        add_to_cart: { en: '+ Add to Cart', bn: '+ কার্টে যোগ করুন' },
        add_to_cart_plain: { en: 'Add to Cart', bn: 'কার্টে যোগ করুন' },
        buy_now: { en: 'Order Now', bn: 'অর্ডার করুন' },
        buy_now_bolt: { en: '⚡ Buy Now', bn: '⚡ এখনই কিনুন' },
        order_by_msg: { en: '💬 Order by Message', bn: '💬 মেসেজে অর্ডার করুন' },
        pickup_store: { en: '🚶 Pickup from Store', bn: '🚶 দোকান থেকে নেবেন' },
        added_toast: { en: 'added to cart!', bn: 'কার্টে যোগ হয়েছে!' },
        view_cart: { en: 'View Cart', bn: 'কার্ট দেখুন' },
        cart: { en: 'Cart', bn: 'কার্ট' },
        track_order: { en: 'Track Order', bn: 'অর্ডার ট্র্যাক' },
        track_your_order: { en: 'Track Your Order', bn: 'অর্ডার ট্র্যাক করুন' },
        track_desc: { en: 'Enter your Order ID and phone number to see status.', bn: 'অর্ডার আইডি আর ফোন নম্বর দিয়ে বর্তমান অবস্থা দেখুন।' },
        account: { en: 'Account', bn: 'অ্যাকাউন্ট' },
        menu: { en: 'Menu', bn: 'মেনু' },
        offers: { en: 'Offers', bn: 'অফার' },
        live_badge: { en: 'LIVE', bn: 'লাইভ' },
        new_badge: { en: 'NEW', bn: 'নতুন' },
        off_label: { en: 'OFF', bn: 'ছাড়' },
        live_coupon_vault: { en: 'Live Coupon Vault', bn: 'লাইভ কুপন ভল্ট' },
        vip_perks: { en: 'VIP Store Perks', bn: 'ভিআইপি স্টোর সুবিধা' },
        copy_code: { en: 'Copy Code', bn: 'কোড কপি' },
        copied: { en: '✓ Copied!', bn: '✓ কপি হয়েছে!' },
        shop_now: { en: 'Shop Now', bn: 'শপ করুন' },
        quick_tracker: { en: 'Quick Order Tracker', bn: 'দ্রুত অর্ডার ট্র্যাক' },
        live_status: { en: 'Live status', bn: 'লাইভ স্ট্যাটাস' },
        order_id_ph: { en: 'Order ID', bn: 'অর্ডার আইডি' },
        phone_ph: { en: 'Phone (01...)', bn: 'ফোন (01...)' },
        track_btn: { en: 'Track', bn: 'ট্র্যাক' },
        cod: { en: 'Cash on Delivery', bn: 'ক্যাশ অন ডেলিভারি' },
        cod_sub: { en: 'Pay when you receive', bn: 'পণ্য হাতে পেয়ে টাকা দিন' },
        fast_delivery: { en: 'Fast Delivery', bn: 'দ্রুত ডেলিভারি' },
        fast_delivery_sub: { en: 'Nationwide parcel service', bn: 'সারা দেশে দ্রুত পৌঁছে যায়' },
        easy_return: { en: 'Easy Return', bn: 'সহজ রিটার্ন' },
        easy_exchange: { en: 'Easy Exchange', bn: 'সহজ এক্সচেঞ্জ' },
        easy_exchange_sub: { en: 'Keep unboxing video ready', bn: 'আনবক্সিং ভিডিও রাখুন' },
        secure_payment: { en: 'Secure Payment', bn: 'নিরাপদ পেমেন্ট' },
        chat_support: { en: 'Chat Support', bn: 'চ্যাটে সাপোর্ট' },
        chat_support_sub: { en: 'Message anytime for help', bn: 'যেকোনো সময় মেসেজ দিন' },
        for_you: { en: 'For You', bn: 'আপনার জন্য' },
        best_price: { en: 'Best Price', bn: 'বেস্ট প্রাইস' },
        new_arrivals: { en: 'New Arrivals', bn: 'নতুন এসেছে' },
        deals: { en: 'Deals', bn: 'ডিলস' },
        vouchers: { en: 'Vouchers', bn: 'ভাউচার' },
        free_delivery_chip: { en: 'Free Delivery', bn: 'ফ্রি ডেলিভারি' },
        explore_brands: { en: 'Explore Our Brands', bn: 'আমাদের ব্র্যান্ডসমূহ' },
        no_products: { en: 'No products found.', bn: 'কোনো প্রোডাক্ট পাওয়া যায়নি।' },
        pages: { en: 'Pages', bn: 'পেজসমূহ' },
        social: { en: 'Social', bn: 'সোশ্যাল' },
        support: { en: 'Support', bn: 'সাপোর্ট' },
        policies: { en: 'Policies & Terms', bn: 'নীতিমালা ও শর্তাবলী' },
        store_location: { en: 'Store Location', bn: 'দোকানের ঠিকানা' },
        visit_store: { en: 'Visit Our Store', bn: 'আমাদের শোরুম দেখুন' },
        hero_fallback_title: { en: 'Best Quality Products at Best Prices!', bn: 'সেরা মানের পণ্য, সবচেয়ে সাশ্রয়ী দামে!' },
        hero_fallback_sub: { en: 'Order directly with trusted nationwide Cash on Delivery.', bn: 'সারা দেশে বিশ্বস্ত ক্যাশ অন ডেলিভারিতে সরাসরি অর্ডার করুন।' },
        items_showing: { en: 'items', bn: 'টি পণ্য' },
        clear_filter: { en: 'Show All', bn: 'সব দেখান' },
        load_more: { en: 'Load More Products', bn: 'আরো প্রোডাক্ট দেখুন' },
        remaining: { en: 'remaining', bn: 'টি বাকি' },
        return_policy: { en: 'Return Policy', bn: 'রিটার্ন পলিসি' },
        mega_sale_badge: { en: 'MEGA SALE', bn: 'মেগা সেল' },
        save_badge: { en: 'OFF', bn: 'ছাড়' },
        flash_sale: { en: 'Flash Sale', bn: 'ফ্ল্যাশ সেল' },
        secure_payment_sub: { en: 'COD & verified checkout', bn: 'ক্যাশ অন ডেলিভারি ও নিরাপদ পেমেন্ট' },
        easy_return_sub: { en: 'Hassle-free return & exchange', bn: 'সহজ রিটার্ন ও এক্সচেঞ্জ সুবিধা' },
        full_bd_delivery: { en: 'Full Bangladesh Delivery', bn: 'সারা বাংলাদেশে ডেলিভারি' },
        full_bd_delivery_sub: { en: '64 districts doorstep parcel', bn: '৬৪ জেলায় হোম ডেলিভারি' },
        explore_categories: { en: 'Explore Categories', bn: 'ক্যাটাগরি অনুযায়ী দেখুন' },
        on_sale: { en: 'On Sale', bn: 'ছাড়ের পণ্য' },
        under_500: { en: 'Under ৳500', bn: '৳৫০০ এর নিচে' },
        price_500_1500: { en: '৳500 – ৳1500', bn: '৳৫০০ – ৳১৫০০' },
        above_1500: { en: '৳1500+', bn: '৳১৫০০+' },
        reset: { en: 'Reset', bn: 'রিসেট' },
        price_range: { en: 'Price Range', bn: 'দামের সীমা' },
        sort_by: { en: 'Sort By', bn: 'সাজিয়ে দেখুন' },
        sort_newest: { en: 'Newest First', bn: 'নতুন আগে' },
        sort_price_low: { en: 'Price: Low to High', bn: 'দাম: কম থেকে বেশি' },
        sort_price_high: { en: 'Price: High to Low', bn: 'দাম: বেশি থেকে কম' },
        sort_sale: { en: 'On Sale First', bn: 'ছাড়ের পণ্য আগে' },
        flash_deals_only: { en: 'Flash Deals Only', bn: 'শুধু ফ্ল্যাশ ডিল' },
        product_details: { en: 'Product Details', bn: 'প্রোডাক্টের বিবরণ' },
        customer_reviews: { en: 'Customer Reviews', bn: 'কাস্টমার রিভিউ' },
        customer_videos: { en: 'Customer Reviews', bn: 'কাস্টমার রিভিউ' },
        no_videos_yet: { en: 'Currently no video published yet', bn: 'এখনো কোনো ভিডিও পাবলিশ করা হয়নি' },
        watch_video: { en: 'Watch Video', bn: 'ভিডিও দেখুন' },
        write_review: { en: 'Write a Review', bn: 'রিভিউ লিখুন' },
        submit_review: { en: '📤 Submit Review', bn: '📤 রিভিউ দিন' },
        size_guide: { en: 'Size / Variant Guide', bn: 'সাইজ / ভ্যারিয়েন্ট গাইড' },
        your_cart: { en: 'Your Cart', bn: 'আপনার কার্ট' },
        cart_summary: { en: 'Master Cart Summary', bn: 'কার্টের হিসাব' },
        cart_summary_sub: { en: 'Selected items will be checked out together', bn: 'সিলেক্ট করা পণ্যগুলো একসাথে অর্ডার হবে' },
        selected_items: { en: 'Selected Items', bn: 'সিলেক্ট করা পণ্য' },
        selected_subtotal: { en: 'Selected Subtotal', bn: 'মোট দাম (সাবটোটাল)' },
        discount: { en: 'Discount', bn: 'ছাড়' },
        delivery: { en: 'Delivery', bn: 'ডেলিভারি' },
        calc_at_checkout: { en: 'Calculated at checkout', bn: 'চেকআউটে হিসাব হবে' },
        total_selected: { en: 'Total Selected', bn: 'সর্বমোট' },
        proceed_checkout: { en: 'Master Checkout (Selected)', bn: 'অর্ডার করতে এগিয়ে যান' },
        continue_shopping: { en: '← Continue Shopping', bn: '← শপিং চালিয়ে যান' },
        step_info_title: { en: '👤 Step 1: Customer Information', bn: '👤 ধাপ ১: আপনার তথ্য' },
        step_delivery_title: { en: 'Step 2: Delivery Details', bn: 'ধাপ ২: ডেলিভারির ঠিকানা' },
        step_payment_title: { en: 'Step 3: Payment Method', bn: 'ধাপ ৩: পেমেন্টের মাধ্যম' },
        full_name_lbl: { en: 'Full Name *', bn: 'আপনার পুরো নাম *' },
        full_name_ph: { en: 'Your full name', bn: 'আপনার নাম লিখুন' },
        phone_lbl: { en: 'Phone Number *', bn: 'মোবাইল নম্বর *' },
        secondary_phone_lbl: { en: 'Secondary Phone (optional)', bn: 'বিকল্প মোবাইল নম্বর (ঐচ্ছিক)' },
        secondary_phone_ph: { en: '01XXXXXXXXX (optional)', bn: '০১XXXXXXXXX (ঐচ্ছিক)' },
        email_lbl: { en: 'Email (optional)', bn: 'ইমেইল (ঐচ্ছিক)' },
        division_lbl: { en: 'Division *', bn: 'বিভাগ *' },
        district_lbl: { en: 'District *', bn: 'জেলা *' },
        upazila_lbl: { en: 'Upazila / Area *', bn: 'উপজেলা / এলাকা *' },
        address_lbl: { en: 'Full Address *', bn: 'সম্পূর্ণ ঠিকানা *' },
        address_ph: { en: 'House #, Road #, Area...', bn: 'বাসা নং, রোড নং, এলাকা...' },
        cont_delivery: { en: 'Continue to Delivery →', bn: 'ডেলিভারি ধাপে যান →' },
        cont_payment: { en: 'Continue to Payment →', bn: 'পেমেন্ট ধাপে যান →' },
        back_btn: { en: '← Back', bn: '← পেছনে' },
        place_order: { en: 'Place Order', bn: 'অর্ডার কনফার্ম করুন' },
        order_summary: { en: 'Order Summary', bn: 'অর্ডারের হিসাব' },
        subtotal: { en: 'Subtotal', bn: 'সাবটোটাল' },
        addons: { en: 'Add-ons', bn: 'অতিরিক্ত আইটেম' },
        promo_discount: { en: 'Promo Discount', bn: 'কুপন ছাড়' },
        total: { en: 'Total', bn: 'মোট টাকা' },
        promo_ph: { en: 'Promo code (optional)', bn: 'কুপন কোড (যদি থাকে)' },
        apply_btn: { en: 'Apply', bn: 'প্রয়োগ করুন' },
        coupons_btn: { en: '🎟️ Coupons', bn: '🎟️ কুপন দেখুন' },
        national_tab: { en: '🇧🇩 National Transfer', bn: '🇧🇩 দেশীয় পেমেন্ট' },
        intl_tab: { en: '🌐 International Transfer', bn: '🌐 আন্তর্জাতিক পেমেন্ট' },
        order_confirmed: { en: 'Order Confirmed! 🎉', bn: 'অর্ডার কনফার্ম হয়েছে! 🎉' },
        order_confirmed_sub: { en: 'Thank you! Your order has been placed successfully.', bn: 'ধন্যবাদ! আপনার অর্ডারটি সফলভাবে নেওয়া হয়েছে।' },
        download_invoice: { en: '📥 Download Invoice', bn: '📥 ইনভয়েস ডাউনলোড' },
        secure_badge: { en: '🔒 Secure', bn: '🔒 নিরাপদ' }
    };

    function normalizeLang(raw) {
        var s = String(raw || '').trim().toLowerCase();
        return (s === 'bn' || s === 'bangla' || s === 'bengali' || s === 'বাংলা') ? 'bn' : 'en';
    }

    function readCachedDefaultLang() {
        try {
            var raw = localStorage.getItem(SITE_CFG_KEY);
            if (raw) {
                var cfg = JSON.parse(raw);
                if (cfg && cfg.default_lang) return normalizeLang(cfg.default_lang);
            }
        } catch (e) {}
        return null;
    }

    function getLang() {
        try {
            var stored = localStorage.getItem(STORAGE_KEY);
            if (stored === 'bn' || stored === 'en') return stored;
            var cachedCfg = readCachedDefaultLang();
            if (cachedCfg) return cachedCfg;
            var cfgDefault = (typeof CONFIG !== 'undefined' && CONFIG.DEFAULT_LANG) ? CONFIG.DEFAULT_LANG : 'en';
            return normalizeLang(cfgDefault);
        } catch (e) {
            return 'en';
        }
    }

    function syncToggleButtons(lang) {
        var cur = lang || getLang();
        document.querySelectorAll('.lsw').forEach(function(btn) {
            var isEn = (cur === 'en');
            btn.classList.toggle('en', isEn);
            btn.setAttribute('aria-pressed', isEn ? 'true' : 'false');
            btn.setAttribute('aria-label', isEn ? 'Switch to Bangla' : 'Switch to English');
            btn.title = isEn ? 'বাংলা ভাষায় দেখুন' : 'View in English';
            var l = btn.querySelector('.l');
            var r = btn.querySelector('.r');
            var knob = btn.querySelector('i');
            if (l) l.style.opacity = isEn ? '1' : '0';
            if (r) r.style.opacity = isEn ? '0' : '1';
            if (knob) knob.textContent = isEn ? 'EN' : 'বাং';
        });
    }

    function t(key, fallback) {
        var lang = getLang();
        var entry = DICT[key];
        if (entry && entry[lang]) return entry[lang];
        return fallback !== undefined ? fallback : key;
    }

    // Updates an element's visible text while keeping leading Lucide/SVG icons intact.
    // Supports both raw text nodes AND wrapped text <span>s (e.g. V3 trust strip / tracker title)
    // so translated labels overwrite the existing node instead of appending duplicate overlapping text.
    function setTextKeepIcon(el, text) {
        if (!el) return;
        for (var i = 0; i < el.childNodes.length; i++) {
            var n = el.childNodes[i];
            if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim() !== '') {
                n.nodeValue = ' ' + text;
                return;
            }
        }
        for (var j = 0; j < el.children.length; j++) {
            var ch = el.children[j];
            if (ch.tagName !== 'SPAN') continue;
            var cls = (ch.className || '').toString();
            if (/(^|\s)(lucide-icon|icon|dot|badge)(\s|$)/.test(cls)) continue;
            if (ch.querySelector && ch.querySelector('svg')) continue;
            ch.textContent = text;
            return;
        }
        el.appendChild(document.createTextNode(text));
    }

    function applyTable(entries) {
        for (var i = 0; i < entries.length; i++) {
            var row = entries[i];
            var el = document.querySelector(row[0]);
            if (!el) continue;
            var val = t(row[1]);
            var mode = row[2] || 'text';
            if (mode === 'ph') el.placeholder = val;
            else if (mode === 'icon') setTextKeepIcon(el, val);
            else el.textContent = val;
        }
    }

    function applyStorefrontTranslations() {
        var lang = getLang();
        document.documentElement.setAttribute('data-rx-lang', lang);
        syncToggleButtons(lang);

        // Shared search inputs (homepage / shop / product mobile search)
        var si = document.getElementById('searchInput');
        if (si) si.placeholder = t('search_placeholder');
        var msi = document.getElementById('mobileSearchInput');
        if (msi) msi.placeholder = t('search_placeholder');

        // Footer (shared across index, shop, product)
        var fTitles = document.querySelectorAll('#mainFooter .footer-title');
        if (fTitles.length >= 3) {
            fTitles[0].textContent = t('pages');
            fTitles[1].textContent = t('social');
            fTitles[2].textContent = t('support');
        }
        applyTable([
            ['#mainFooter a[href="/"]', 'home'],
            ['#mainFooter a[href="/shop"]', 'shop'],
            ['#mainFooter a[href="/cart"]', 'cart'],
            ['#mainFooter a[href="/track"]', 'track_order'],
            ['#mainFooter a[href="/policies"]', 'policies'],
            ['#mainFooter a[href="/return-policy"]', 'return_policy'],
            ['#cartToast a[href="/cart"]', 'view_cart']
        ]);

        // V1 Home-specific nodes
        var mBrand = document.getElementById('mMenuBrand');
        if (mBrand) mBrand.textContent = t('menu');
        var allCatLabel = document.querySelector('#catRow a[href="/shop"] span');
        if (allCatLabel) allCatLabel.textContent = t('all');
        var mmAll = document.querySelector('#mMenuCats a[href="/shop"]');
        if (mmAll) mmAll.textContent = '🌟 ' + t('all_products');
        var pt = document.getElementById('productsTitle');
        if (pt && !(si && si.value.trim())) {
            pt.innerHTML = '<i data-lucide="shopping-bag" class="lucide-icon icon-pulse"></i> ' + t('all_products') +
                ' <span><a href="/shop" style="color:var(--primary);">' + t('view_all') + ' →</a></span>';
        }
        var flashH2 = document.querySelector('#flashSection .section-title');
        if (flashH2) {
            var timerEl = document.getElementById('flashTimer');
            var timerTxt = timerEl ? timerEl.textContent : (t('ends_in') + ': --:--:--');
            flashH2.innerHTML = '⚡ ' + t('flash_deals') + ' <span id="flashTimer" class="flash-timer">' + timerTxt + '</span>';
        }
        document.querySelectorAll('#homeSectionsWrap .section-title span a').forEach(function(a) {
            a.textContent = t('view_all') + ' →';
        });
        document.querySelectorAll('.product-add-btn').forEach(function(btn) {
            btn.textContent = t('add_to_cart');
        });
        var vBadge = document.querySelector('#couponVaultCard .vault-live-badge');
        if (vBadge) {
            var isPerks = vBadge.textContent.toLowerCase().includes('perk') || vBadge.textContent.includes('ভিআইপি');
            vBadge.innerHTML = '<span class="vault-live-dot"></span> ' + (isPerks ? t('vip_perks') : t('live_coupon_vault'));
        }
        var copyBtn = document.getElementById('vaultCopyBtn');
        if (copyBtn && !copyBtn.classList.contains('copied')) copyBtn.textContent = t('copy_code');
        applyTable([
            ['.quick-track-title', 'quick_tracker', 'icon'],
            ['.quick-track-sub', 'live_status'],
            ['#quickTrackId', 'order_id_ph', 'ph'],
            ['#quickTrackPhone', 'phone_ph', 'ph'],
            ['.v1-side-cats-head a', 'view_all']
        ]);
        var qtBtn = document.querySelector('.quick-track-form .quick-track-btn');
        if (qtBtn) qtBtn.innerHTML = t('track_btn') + ' <span class="qt-arrow">→</span>';
        var trustItems = document.querySelectorAll('.quick-trust-strip .quick-trust-item');
        if (trustItems.length === 3) {
            ['cod', 'fast_delivery', 'easy_return'].forEach(function(k, i) { setTextKeepIcon(trustItems[i], t(k)); });
        }
        var sideCatSpan = document.querySelector('.v1-side-cats-head span');
        if (sideCatSpan) sideCatSpan.textContent = '🧭 ' + t('categories');

        // Shop page static UI labels
        applyTable([
            ['#shopCatHeading', 'categories'],
            ['#shopResetCatBtn', 'reset'],
            ['.shop-filter-btn', 'categories', 'icon']
        ]);
        var filterH3s = document.querySelectorAll('.sidebar-desktop-filters h3');
        if (filterH3s.length >= 2) {
            setTextKeepIcon(filterH3s[0], t('price_range'));
            setTextKeepIcon(filterH3s[1], t('sort_by'));
        }
        var sortSel = document.getElementById('sortBy');
        if (sortSel && sortSel.options && sortSel.options.length >= 4) {
            sortSel.options[0].textContent = t('sort_newest');
            sortSel.options[1].textContent = t('sort_price_low');
            sortSel.options[2].textContent = t('sort_price_high');
            sortSel.options[3].textContent = t('sort_sale');
        }
        var presets = document.querySelectorAll('#shopPricePresets .shop-qpill');
        if (presets.length >= 3) {
            presets[0].textContent = t('under_500');
            presets[1].textContent = t('price_500_1500');
            presets[2].textContent = t('above_1500');
        }
        var flashLbl = document.querySelector('#onlyFlash + svg + span, #onlyFlash ~ span');
        if (flashLbl) flashLbl.textContent = t('flash_deals_only');

        // Gate extended multi-page colloquial Bangla storefront UI via `ibn` feature flag
        if (typeof window.hasFeature === 'function' && !window.hasFeature('ibn')) {
            if (typeof lucide !== 'undefined') lucide.createIcons();
            return;
        }

        // Product page UI labels (never touches #pName, #pDesc, or reviews/categories)
        applyTable([
            ['.product-info-col .navbar-search input', 'search_placeholder', 'ph'],
            ['.navbar .navbar-search input', 'search_placeholder', 'ph'],
            ['#addToCartBtn', 'add_to_cart_plain', 'icon'],
            ['#buyNowBtn', 'buy_now_bolt'],
            ['#msgOrderBtn', 'order_by_msg'],
            ['#pickupBtn', 'pickup_store'],
            ['#sizeGuideBtn span', 'size_guide'],
            ['#reviewsSection h2', 'customer_reviews', 'icon'],
            ['#reviewsSection h3', 'write_review'],
            ['#reviewForm .btn-primary', 'submit_review']
        ]);
        var prodMetaItems = document.querySelectorAll('.product-info-col > div:last-child div[style*="display:flex"] > div');
        if (prodMetaItems.length >= 3) {
            setTextKeepIcon(prodMetaItems[0], t('fast_delivery'));
            prodMetaItems[1].textContent = '🔒 ' + t('secure_payment');
            prodMetaItems[2].textContent = '↩️ ' + t('easy_return');
        }
        var prodDetailsH3 = document.querySelector('#productPage > div[style*="grid-column"] > h3');
        if (prodDetailsH3) prodDetailsH3.textContent = t('product_details');

        // Cart page UI labels
        if (document.getElementById('cartItemsWrap')) {
            applyTable([
                ['.order-summary > div:first-child', 'cart_summary', 'icon'],
                ['#selectedMetaLabel', 'cart_summary_sub'],
                ['#checkoutBtn', 'proceed_checkout', 'icon'],
                ['.order-summary a[href="/shop"]', 'continue_shopping']
            ]);
            var cartH1 = document.querySelector('.container > div:first-child > div:first-child');
            if (cartH1) setTextKeepIcon(cartH1, t('your_cart'));
        }

        // Checkout page UI labels
        if (document.getElementById('step1') && document.getElementById('step3')) {
            applyTable([
                ['#step1 .section-card-title', 'step_info_title'],
                ['#step1ContinueBtn', 'cont_delivery'],
                ['#step2 .section-card-title', 'step_delivery_title', 'icon'],
                ['#backBtn', 'back_btn'],
                ['#step2ContinueBtn', 'cont_payment'],
                ['#step3 .section-card-title', 'step_payment_title', 'icon'],
                ['#step3BackBtn', 'back_btn'],
                ['#placeOrderBtn', 'place_order', 'icon'],
                ['#tabNational', 'national_tab'],
                ['#tabInternational', 'intl_tab'],
                ['#promoInput', 'promo_ph', 'ph'],
                ['#promoBoxWrap .btn-ghost', 'apply_btn'],
                ['#promoBoxWrap .btn-outline', 'coupons_btn'],
                ['#custName', 'full_name_ph', 'ph'],
                ['#custPhone2', 'secondary_phone_ph', 'ph'],
                ['#custAddress', 'address_ph', 'ph']
            ]);
            var s1Labels = document.querySelectorAll('#step1 .form-label');
            if (s1Labels.length >= 4) {
                s1Labels[0].textContent = t('full_name_lbl');
                s1Labels[1].textContent = t('email_lbl');
                s1Labels[2].textContent = t('phone_lbl');
                s1Labels[3].textContent = t('secondary_phone_lbl');
            } else if (s1Labels.length >= 3) {
                s1Labels[0].textContent = t('full_name_lbl');
                s1Labels[1].textContent = t('phone_lbl');
                s1Labels[2].textContent = t('email_lbl');
            }
            var s2Labels = document.querySelectorAll('#step2 .form-label');
            if (s2Labels.length >= 4) {
                s2Labels[0].textContent = t('division_lbl');
                s2Labels[1].textContent = t('district_lbl');
                s2Labels[2].textContent = t('upazila_lbl');
                s2Labels[3].textContent = t('address_lbl');
            }
            var sumTitle = document.querySelector('.checkout-layout > div:last-child .section-card-title');
            if (sumTitle) setTextKeepIcon(sumTitle, t('order_summary'));
            var sumSpans = document.querySelectorAll('.checkout-layout .summary-line > span:first-child');
            if (sumSpans.length >= 5) {
                sumSpans[0].textContent = t('subtotal');
                sumSpans[1].textContent = t('addons');
                sumSpans[2].textContent = t('delivery');
                sumSpans[3].textContent = t('promo_discount');
                sumSpans[4].textContent = t('total');
            }
            if (typeof window.applyCheckoutStepMode === 'function') {
                window.applyCheckoutStepMode();
            }
        }

        // Track page UI labels
        if (document.getElementById('trackForm')) {
            applyTable([
                ['#trackForm h1', 'track_your_order'],
                ['#trackForm p', 'track_desc'],
                ['#trackBtn', 'track_your_order', 'icon']
            ]);
        }

        // Success page UI labels
        if (document.getElementById('invoiceContent')) {
            applyTable([
                ['.success-hero h1', 'order_confirmed'],
                ['.success-hero p', 'order_confirmed_sub'],
                ['#invoiceContent a[href*="shop"]', 'continue_shopping', 'icon'],
                ['#trackLink', 'track_your_order', 'icon']
            ]);
        }

        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function setLang(next) {
        var lang = normalizeLang(next);
        try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) {}
        applyStorefrontTranslations();
        try {
            window.dispatchEvent(new CustomEvent('rx:langchange', { detail: { lang: lang } }));
        } catch (e) {}
        return lang;
    }

    function toggleLang() {
        return setLang(getLang() === 'en' ? 'bn' : 'en');
    }

    // Applies server-configured default_lang from cached /api/public-data when visitor has not overridden it.
    function syncFromSiteConfig(cfg) {
        if (!cfg || !cfg.default_lang) return;
        try {
            var manual = localStorage.getItem(STORAGE_KEY);
            if (manual === 'bn' || manual === 'en') return;
        } catch (e) {}
        applyStorefrontTranslations();
        try {
            window.dispatchEvent(new CustomEvent('rx:langchange', { detail: { lang: getLang() } }));
        } catch (e) {}
    }

    function renderToggleButtonHtml(extraClass) {
        var lang = getLang();
        var isEn = (lang === 'en');
        return '<button type="button" class="lsw notranslate' + (isEn ? ' en' : '') + (extraClass ? ' ' + extraClass : '') + '" translate="no" onclick="window.RX_I18N && window.RX_I18N.toggleLang()" aria-pressed="' + (isEn ? 'true' : 'false') + '" aria-label="' + (isEn ? 'Switch to Bangla' : 'Switch to English') + '" title="' + (isEn ? 'বাংলা ভাষায় দেখুন' : 'View in English') + '">' +
            '<span class="l" style="opacity:' + (isEn ? '1' : '0') + '">বাং</span>' +
            '<span class="r" style="opacity:' + (isEn ? '0' : '1') + '">EN</span>' +
            '<i>' + (isEn ? 'EN' : 'বাং') + '</i>' +
        '</button>';
    }

    window.RX_I18N = {
        getLang: getLang,
        setLang: setLang,
        toggleLang: toggleLang,
        t: t,
        renderToggleButtonHtml: renderToggleButtonHtml,
        applyV1Translations: applyStorefrontTranslations,
        applyStorefrontTranslations: applyStorefrontTranslations,
        syncToggleButtons: syncToggleButtons,
        syncFromSiteConfig: syncFromSiteConfig
    };

    document.addEventListener('DOMContentLoaded', function() {
        applyStorefrontTranslations();
    });
})();
