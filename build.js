const fs = require('fs');
const path = require('path');
const { parseFeatureExpression } = require('./assets/js/feature-flags.js');

const s = (val) => (val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

// ── Feature Flags from Cloudflare Env Var (FEATURE_FLAGS / PLAN_FLAGS) ──
const rawFeatureFlags = (process.env.FEATURE_FLAGS || process.env.PLAN_FLAGS || '').toString().trim();
const parsedFeatureResult = parseFeatureExpression(rawFeatureFlags);
const enabledFeatureCount = Object.values(parsedFeatureResult.flags).filter(Boolean).length;
const totalFeatureCount = Object.keys(parsedFeatureResult.flags).length;
const flagStudioPin = (process.env.FLAG_STUDIO_PIN || '2026').toString().trim();

// ── Template / Site Version from Cloudflare Env Var (v1, v2 বা v3) ──
const rawVersion = (process.env.template || process.env.TEMPLATE || process.env.TEMPLATE_VERSION || process.env.VERSION || process.env.SITE_VERSION || process.env.THEME_VERSION || 'v1').toString().trim().toLowerCase();
const templateVersion = (rawVersion === 'v3' || rawVersion === '3') ? 'v3' : ((rawVersion === 'v2' || rawVersion === '2') ? 'v2' : 'v1');

// ── Default Language from Cloudflare Env Var (LANGUAGE / DEFAULT_LANG: en বা bangla/bn) ──
const rawLang = (process.env.LANGUAGE || process.env.language || process.env.DEFAULT_LANG || process.env.SITE_LANG || 'en').toString().trim().toLowerCase();
const defaultLang = (rawLang === 'bn' || rawLang === 'bangla' || rawLang === 'bengali' || rawLang === 'বাংলা') ? 'bn' : 'en';

// ── Checkout Step Mode from Cloudflare Env Var (CHECKOUT_STEPS: 2 বা 3) ──
const rawCheckoutSteps = (process.env.CHECKOUT_STEPS || process.env.CHECKOUT_STEP_MODE || '3').toString().trim();
const checkoutSteps = (rawCheckoutSteps === '2') ? 2 : 3;

// ── Brand Colors from Cloudflare Env Var (BRAND_COLORS বা THEME_COLORS) ──
const rawBrandColors = (process.env.BRAND_COLORS || process.env.THEME_COLORS || process.env.THEME_CSS || '').toString().trim();

// ── Per-Sub-Brand Colors from Cloudflare Env Vars (BRAND_COLORS_<SLUG> বা SUB_BRAND_COLORS JSON) ──
function parseColorPaletteValue(raw) {
    if (!raw) return null;
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    try {
        if (trimmed.startsWith('{')) return JSON.parse(trimmed);
        if (trimmed.includes(':') || trimmed.includes('--')) {
            const map = {};
            trimmed.replace(/:root\s*\{/, '').replace(/\}/, '').split(';').forEach((pair) => {
                const idx = pair.indexOf(':');
                if (idx > 0) {
                    const k = pair.slice(0, idx).trim().replace(/^--/, '').replace(/-/g, '_');
                    const v = pair.slice(idx + 1).trim();
                    if (k && v) map[k] = v;
                }
            });
            return Object.keys(map).length > 0 ? map : null;
        }
    } catch (e) {
        console.warn('Could not parse sub-brand color value:', e.message);
    }
    return null;
}
function normalizeSubBrandSlugKey(slug) {
    return String(slug || '').trim().toLowerCase().replace(/^\/+|\/+$/g, '').split('/')[0].replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}
const subBrandColorsMap = {};
if (process.env.SUB_BRAND_COLORS) {
    try {
        const parsedMap = JSON.parse(String(process.env.SUB_BRAND_COLORS).trim());
        if (parsedMap && typeof parsedMap === 'object' && !Array.isArray(parsedMap)) {
            Object.keys(parsedMap).forEach((k) => {
                const nk = normalizeSubBrandSlugKey(k);
                const pal = parseColorPaletteValue(parsedMap[k]);
                if (nk && pal) subBrandColorsMap[nk] = pal;
            });
        }
    } catch (e) {
        console.warn('Could not parse SUB_BRAND_COLORS JSON map:', e.message);
    }
}
// Specific BRAND_COLORS_<SLUG> env vars override SUB_BRAND_COLORS entries for the same slug
Object.keys(process.env).forEach((envKey) => {
    const m = envKey.match(/^BRAND_COLORS_(.+)$/i);
    if (!m) return;
    const nk = normalizeSubBrandSlugKey(m[1]);
    const pal = parseColorPaletteValue(process.env[envKey]);
    if (nk && pal) subBrandColorsMap[nk] = pal;
});

// ── Site Canonical URL from Cloudflare Env Var (SITE_URL বা CANONICAL_URL) ──
const rawSiteUrl = (process.env.SITE_URL || process.env.CANONICAL_URL || '').toString().trim();

// ── Static <head> Verification & Custom Meta Tags (Google Merchant / Search Console) ──
// Supports either a raw token ("abc...") or a full <meta name="google-site-verification" content="..." /> tag.
// Injected statically before </head> during build so crawlers read it without waiting for JS.
function extractVerificationToken(raw) {
    const val = (raw || '').toString().trim();
    if (!val) return '';
    const m = val.match(/content\s*=\s*["']([^"']+)["']/i);
    if (m && m[1]) return m[1].trim();
    if (/^<meta/i.test(val)) return '';
    return val;
}
const rawGoogleVerification = (process.env.GOOGLE_SITE_VERIFICATION || process.env.GSC_VERIFICATION || process.env.GOOGLE_MERCHANT_VERIFICATION || '').toString().trim();
const googleSiteVerificationToken = extractVerificationToken(rawGoogleVerification);
const googleMetaTag = googleSiteVerificationToken
    ? `<meta name="google-site-verification" content="${googleSiteVerificationToken.replace(/"/g, '&quot;')}" />`
    : '';
const customHeadTags = (process.env.CUSTOM_HEAD_TAGS || process.env.HEAD_META_TAGS || '').toString().trim();
const envHeadTagsBlock = [googleMetaTag, customHeadTags].filter(Boolean).join('\n    ');

// ── External Proxy Hosting URL from Cloudflare Env Var (PROXY_API_URL বা HF_API_BASE) ──
let rawProxyUrl = (process.env.PROXY_API_URL || process.env.PROXY_URL || process.env.HF_API_BASE || 'https://ranonex1.alwaysdata.net').toString().trim().replace(/\/+$/, '');
if (rawProxyUrl && !rawProxyUrl.startsWith('http://') && !rawProxyUrl.startsWith('https://')) {
    rawProxyUrl = 'https://' + rawProxyUrl;
}

// ── Build-Time Gemini Live AI Config (0 Worker calls on AI sessions as requested) ──
const rawGeminiLiveKey = (process.env.GEMINI_LIVE_API_KEY || process.env.GEMINI_API_KEY || '').toString().trim();
const rawGeminiLiveModel = (process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live').toString().trim();

const configJs = `// ============================================================
// Auto-generated during Cloudflare Build
// ============================================================

var CONFIG = {
    // ── Template / Site Version (Cloudflare Env Var: v1, v2 বা v3) ──
    TEMPLATE_VERSION: '${templateVersion}',

    // ── Default Storefront Language (Cloudflare Env Var: en বা bn) ──
    DEFAULT_LANG: '${defaultLang}',

    // ── Checkout Step Count (Cloudflare Env Var: 2 বা 3) ──
    CHECKOUT_STEPS: ${checkoutSteps},

    // ── Store Brand Colors (Cloudflare Env Var: BRAND_COLORS) ──
    BRAND_COLORS: '${s(rawBrandColors)}',

    // ── Sub-Brand Colors Map (Cloudflare Env Vars: BRAND_COLORS_<SLUG> / SUB_BRAND_COLORS) ──
    SUB_BRAND_COLORS: ${JSON.stringify(subBrandColorsMap)},

    // ── Canonical / Base Site URL (Cloudflare Env Var: SITE_URL) ──
    SITE_URL: '${s(rawSiteUrl)}',

    // ── Google Site / Merchant Verification (Cloudflare Env Var: GOOGLE_SITE_VERIFICATION) ──
    GOOGLE_SITE_VERIFICATION: '${s(googleSiteVerificationToken)}',

    // ── DB Provider ──────────────────────────────────────────
    DB_PROVIDER: '${s(process.env.DB_PROVIDER) || 'cf_db'}',
    
    // ── Proxy Hosting Base URL (Cloudflare Env Var: PROXY_API_URL) ──
    PROXY_API_URL: '${s(rawProxyUrl)}',
    HF_API_BASE: '',

    // ── Supabase ─────────────────────────────────────────────
    SUPABASE_URL:      '${s(process.env.SUPABASE_URL)}',
    SUPABASE_ANON_KEY: '${s(process.env.SUPABASE_ANON_KEY)}',

    // ── Appwrite ─────────────────────────────────────────────
    APPWRITE_ENDPOINT:    '${s(process.env.APPWRITE_ENDPOINT)}',
    APPWRITE_PROJECT:     '${s(process.env.APPWRITE_PROJECT)}',
    APPWRITE_DATABASE_ID: '${s(process.env.APPWRITE_DATABASE_ID)}',

    // (Tokens are securely hidden in the Hugging Face backend)

    // ── Maintenance Mode (Cloudflare Env Var দিয়ে নিয়ন্ত্রণ) ──
    MAINTENANCE_MODE:    ${process.env.MAINTENANCE_MODE === 'true' ? 'true' : 'false'},
    MAINTENANCE_MESSAGE: '${s(process.env.MAINTENANCE_MESSAGE) || 'আমরা শীঘ্রই ফিরে আসছি। কিছু technical কাজ চলছে।'}',

    // ── Frontend Constants ───────────────────────────────────
    CART_KEY:         'fbr_cart',
    DIRECT_ORDER_KEY: 'fbr_direct_order',
    SESSION_KEY:      'fbr_session',
    ADMIN_PATH:       '/admin',

    // ── Feature Flags (Cloudflare Env Var: FEATURE_FLAGS) ─────
    FEATURE_FLAGS_RAW: '${s(rawFeatureFlags)}',
    FLAG_STUDIO_PIN:   '${s(flagStudioPin)}',
    FEATURES:          ${JSON.stringify(parsedFeatureResult.flags)},

    // ── Gemini Live AI (Baked at build time for 0 Worker calls) ──
    GEMINI_LIVE_API_KEY: '${s(rawGeminiLiveKey)}',
    GEMINI_LIVE_MODEL:   '${s(rawGeminiLiveModel)}'
};

window.hasFeature = function(code) {
    if (!code) return true;
    // Prefer runtime feature flags served by Cloudflare Functions (/api/public-data),
    // but ignore stale localStorage['rx_site_config'] if FEATURE_FLAGS_RAW changed or is missing.
    if (!window.__rxLiveFeatures) {
        try {
            var cachedCfg = JSON.parse(localStorage.getItem('rx_site_config') || 'null');
            var buildRaw = String((typeof CONFIG !== 'undefined' && CONFIG.FEATURE_FLAGS_RAW) || '').trim().toLowerCase();
            var cachedRaw = (cachedCfg && typeof cachedCfg.feature_flags_raw === 'string') ? cachedCfg.feature_flags_raw.trim().toLowerCase() : '';
            if (cachedCfg && cachedCfg.features && typeof cachedCfg.features === 'object' && (!buildRaw || cachedRaw === buildRaw)) {
                window.__rxLiveFeatures = cachedCfg.features;
            }
        } catch (e) {}
    }
    if (window.__rxLiveFeatures && Object.prototype.hasOwnProperty.call(window.__rxLiveFeatures, code)) {
        return window.__rxLiveFeatures[code] !== false;
    }
    if (!CONFIG || !CONFIG.FEATURES) return true;
    return CONFIG.FEATURES[code] !== false;
};

window.getImgMain = function(url) {
    var s = String(url || '').trim();
    var i = s.indexOf('#rx_thumb=');
    return i === -1 ? s : s.slice(0, i);
};

window.getImgThumb = function(url) {
    var s = String(url || '').trim();
    var i = s.indexOf('#rx_thumb=');
    if (i === -1) return s;
    try { return decodeURIComponent(s.slice(i + 10)) || s.slice(0, i); } catch (e) { return s.slice(0, i); }
};
`;

const configPath = path.join(__dirname, 'assets', 'js', 'config.js');
fs.writeFileSync(configPath, configJs, 'utf8');
console.log('✅ assets/js/config.js generated successfully during build with TEMPLATE_VERSION: ' + templateVersion);
console.log('✅ Feature flags resolved: ' + enabledFeatureCount + '/' + totalFeatureCount + ' enabled (mode: ' + parsedFeatureResult.baseMode + ')');

// If BRAND_COLORS provided during build, statically sync assets/css/theme.css
if (rawBrandColors) {
    try {
        let colors = null;
        if (rawBrandColors.startsWith('{')) {
            colors = JSON.parse(rawBrandColors);
        }
        if (colors && typeof colors === 'object') {
            const cssTheme = `:root { --primary: ${colors.primary || '#8b1a1a'}; --primary-light: ${colors.primary_light || '#b03535'}; --primary-dark: ${colors.primary_dark || '#680000'}; --bg: ${colors.bg || '#ffffff'}; --bg-light: ${colors.bg_light || '#fbf8f7'}; --bg-card: ${colors.bg_card || '#ffffff'}; --bg-subtle: ${colors.bg_subtle || '#f7f2f2'}; --footer-bg: ${colors.footer_bg || '#1a0808'}; --border: ${colors.border || '#e4d8d8'}; --border-light: ${colors.border_light || '#f0eaea'}; --text-dark: ${colors.text_dark || '#1a0808'}; --text-body: ${colors.text_body || '#3d2a2a'}; --text-muted: ${colors.text_muted || '#9e7070'}; }\n`;
            fs.writeFileSync(path.join(__dirname, 'assets', 'css', 'theme.css'), cssTheme, 'utf8');
            console.log('✅ assets/css/theme.css synced from BRAND_COLORS environment variable!');
        }
    } catch (e) {
        console.warn('Could not parse BRAND_COLORS during build:', e.message);
    }
}

// Sync layout-config.js with active version and dynamic brand color engine
const layoutConfigPath = path.join(__dirname, 'assets', 'js', 'layout-config.js');
const layoutConfigJs = `// Auto-synced during build from Cloudflare Env Var (TEMPLATE_VERSION)
window.THEME_LAYOUT = { 
    hero: (typeof CONFIG !== 'undefined' && CONFIG.TEMPLATE_VERSION) ? CONFIG.TEMPLATE_VERSION : '${templateVersion}' 
};

window.initTawkTo = function(url) {
    if (typeof window.hasFeature === 'function' && !window.hasFeature('tawk')) return;
    if (!url || window.Tawk_API) return;
    window.Tawk_API = window.Tawk_API || {};
    window.Tawk_LoadStart = new Date();
    var s1 = document.createElement("script"), s0 = document.getElementsByTagName("script")[0];
    s1.async = true;
    s1.src = url;
    s1.charset = "UTF-8";
    s1.setAttribute("crossorigin","*");
    s0.parentNode.insertBefore(s1,s0);
};

// ── Dynamic Brand Color Engine (Main: BRAND_COLORS, Sub-Brand: BRAND_COLORS_<SLUG>) ──
function getActiveSubBrandSlugKey() {
    try {
        if (typeof window !== 'undefined' && window.__BRAND__ && window.__BRAND__.slug) {
            return String(window.__BRAND__.slug).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
        }
        var p = String(window.location.pathname || '/').replace(/^\\/+/, '');
        var first = (p.split('/')[0] || '').toLowerCase();
        var reserved = { '':1, 'shop':1, 'product':1, 'cart':1, 'checkout':1, 'login':1, 'register':1, 'profile':1, 'track':1, 'policies':1, 'return-policy':1, 'team':1, 'success':1, 'invoice':1, 'admin':1, 'api':1, 'assets':1, 'about':1, 'about-website':1, 'benchmark-report':1, 'forgot-password':1, 'stup-site':1 };
        if (!first || reserved[first] || first.indexOf('.') !== -1) return '';
        return first.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    } catch(e) {
        return '';
    }
}

window.applyBrandColors = function(raw, storageScopeKey) {
    if (!raw) return;
    try {
        var colors = null;
        if (typeof raw === 'object') {
            colors = raw;
        } else if (typeof raw === 'string') {
            var trimmed = raw.trim();
            if (trimmed.startsWith('{')) {
                colors = JSON.parse(trimmed);
            } else if (trimmed.includes(':') || trimmed.includes('--')) {
                var map = {};
                var pairs = trimmed.replace(/:root\\s*\\{/, '').replace(/\\}/, '').split(';');
                pairs.forEach(function(pair) {
                    var parts = pair.split(':');
                    if (parts.length === 2) {
                        var k = parts[0].trim().replace(/^--/, '').replace(/-/g, '_');
                        map[k] = parts[1].trim();
                    }
                });
                if (Object.keys(map).length > 0) colors = map;
            }
        }

        if (!colors) return;

        var root = document.documentElement;
        var styleRules = [];

        var mapping = {
            'primary': '--primary',
            'primary_light': '--primary-light',
            'primaryLight': '--primary-light',
            'primary_dark': '--primary-dark',
            'primaryDark': '--primary-dark',
            'bg': '--bg',
            'bg_light': '--bg-light',
            'bgLight': '--bg-light',
            'bg_card': '--bg-card',
            'bgCard': '--bg-card',
            'bg_subtle': '--bg-subtle',
            'bgSubtle': '--bg-subtle',
            'footer_bg': '--footer-bg',
            'footerBg': '--footer-bg',
            'border': '--border',
            'border_light': '--border-light',
            'borderLight': '--border-light',
            'text_dark': '--text-dark',
            'textDark': '--text-dark',
            'text_body': '--text-body',
            'textBody': '--text-body',
            'text_muted': '--text-muted',
            'textMuted': '--text-muted'
        };

        for (var key in colors) {
            if (colors.hasOwnProperty(key)) {
                var cssVar = mapping[key] || ('--' + key.replace(/_/g, '-'));
                var val = colors[key];
                if (val && typeof val === 'string') {
                    root.style.setProperty(cssVar, val);
                    styleRules.push(cssVar + ': ' + val + ' !important;');
                }
            }
        }

        var styleTag = document.getElementById('dynamic-brand-colors');
        if (!styleTag) {
            styleTag = document.createElement('style');
            styleTag.id = 'dynamic-brand-colors';
            document.head.appendChild(styleTag);
        }
        if (styleRules.length > 0) {
            styleTag.textContent = ':root { ' + styleRules.join(' ') + ' }';
        }

        try {
            var scope = storageScopeKey ? String(storageScopeKey).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') : '';
            var cacheKey = scope ? ('fbr_brand_colors_' + scope) : 'fbr_brand_colors';
            localStorage.setItem(cacheKey, typeof raw === 'string' ? raw : JSON.stringify(colors));
        } catch(e) {}

        if (typeof setDynamicContrast === 'function') {
            setDynamicContrast();
        }
    } catch(err) {
        console.warn('applyBrandColors error:', err);
    }
};

// Auto-run on load: sub-brand ENV overrides main store without polluting main cache
try {
    var activeSubSlug = getActiveSubBrandSlugKey();
    var subMap = (typeof CONFIG !== 'undefined' && CONFIG.SUB_BRAND_COLORS) ? CONFIG.SUB_BRAND_COLORS : null;
    if (activeSubSlug && subMap && subMap[activeSubSlug]) {
        window.applyBrandColors(subMap[activeSubSlug], activeSubSlug);
    } else if (activeSubSlug) {
        var cachedSubBrand = localStorage.getItem('fbr_brand_colors_' + activeSubSlug);
        if (cachedSubBrand) window.applyBrandColors(cachedSubBrand, activeSubSlug);
        else if (typeof CONFIG !== 'undefined' && CONFIG.BRAND_COLORS) window.applyBrandColors(CONFIG.BRAND_COLORS, '');
    } else if (typeof CONFIG !== 'undefined' && CONFIG.BRAND_COLORS) {
        window.applyBrandColors(CONFIG.BRAND_COLORS, '');
    } else {
        var cachedBrand = localStorage.getItem('fbr_brand_colors');
        if (cachedBrand) window.applyBrandColors(cachedBrand, '');
    }
} catch(e) {}
`;
fs.writeFileSync(layoutConfigPath, layoutConfigJs, 'utf8');
console.log('✅ assets/js/layout-config.js synced successfully during build!');

// ── Dynamic Proxy Routes for Cloudflare Pages (Stateless Proxy without Functions) ──
//
// ⚠️ 302 (রিডাইরেক্ট) ক্যাশ হয় না — তাই আগে প্রতিবার AlwaysData-তে হিট পড়ত।
//    200 (রিরাইট/proxy) হলে Cloudflare edge cache কাজ করে, CPU বাঁচে।
//    এজন্যই এখানে 200 ব্যবহার করা হচ্ছে।
//
// নোট: Cloudflare Pages-এর `_redirects` আসলে 200 "proxy" সাপোর্ট করে না —
//      শুধু absolute URL-এ 301/302/303/307/308 রিডাইরেক্ট করে। তাই 200 লিখলে
//      Cloudflare build-এ error দিতে পারে। নিরাপদ পথ: _redirects-এ 302 রাখুন,
//      আর ক্যাশিং হবে Cloudflare Dashboard → Rules → Cache Rules দিয়ে
//      (url.pathname in {"/public-data" "/checkout-data" "/public-reviews"}),
//      কারণ 302-এর *টার্গেট রেসপন্স*-ও ক্যাশ করা যায় Cache Rules-এ।
//      নিচের PROXY_USE_REWRITE=true দিলে 200 লেখা হবে (Cloudflare _redirects-এ
//      proxy সাপোর্ট এলে)।
const PROXY_STATUS = (process.env.PROXY_USE_REWRITE === 'true') ? 200 : 302;
const redirectsPath = path.join(__dirname, '_redirects');
if (fs.existsSync(redirectsPath)) {
    let redirectsContent = fs.readFileSync(redirectsPath, 'utf8');
    redirectsContent = redirectsContent.split('\n').filter(line => !line.includes('/public-data') && !line.includes('/checkout-data') && !line.includes('/public-reviews')).join('\n').trim();

    // ── পাবলিক ডেটা রুট এখন Cloudflare Function থেকে সার্ভ হয় ──────────────
    //    AlwaysData আর ব্রাউজারের পথে নেই। তাই _redirects-এ কোনো প্রক্সি
    //    রিডাইরেক্ট নেই — /public-data হ্যান্ডেল করে functions/api/public-data.js।
    //    (ক্যাশ হেডার ফাংশনের ভেতরেই সেট করা: s-maxage=3600)
    if (rawProxyUrl) {
        console.log('ℹ️  Public data served by Cloudflare Functions (no AlwaysData redirect).');
        console.log('    Editing/writing routes still proxied via PROXY_API_URL:', rawProxyUrl);
    }
    fs.writeFileSync(redirectsPath, redirectsContent + '\n', 'utf8');
}
const timestamp = Date.now();
const directories = [__dirname, path.join(__dirname, 'admin')];

const HEAD_TAG_PAGES = new Set(['index.html', 'shop.html', 'product.html']);
const ENV_HEAD_MARKER_RE = /\s*<!--\s*ENV_HEAD_TAGS_START\s*-->[\s\S]*?<!--\s*ENV_HEAD_TAGS_END\s*-->\s*/g;

directories.forEach((dir, dirIdx) => {
    if (!fs.existsSync(dir)) return;
    const files = fs.readdirSync(dir);
    files.forEach(file => {
        if (file.endsWith('.html')) {
            const filePath = path.join(dir, file);
            let content = fs.readFileSync(filePath, 'utf8');
            let updatedContent = content
                .replace(/assets\/js\/config\.js(\?v=\d+)?/g, `assets/js/config.js?v=${timestamp}`)
                .replace(/assets\/css\/style\.css(\?v=\d+)?/g, `assets/css/style.css?v=${timestamp}`)
                .replace(/assets\/css\/template-v3\.css(\?v=\d+)?/g, `assets/css/template-v3.css?v=${timestamp}`)
                .replace(/assets\/js\/template-v3\.js(\?v=\d+)?/g, `assets/js/template-v3.js?v=${timestamp}`)
                .replace(/assets\/js\/i18n\.js(\?v=\d+)?/g, `assets/js/i18n.js?v=${timestamp}`)
                .replace(/assets\/js\/feature-flags\.js(\?v=\d+)?/g, `assets/js/feature-flags.js?v=${timestamp}`);

            // Inject static <head> verification / custom meta tags into root storefront entry pages
            if (dirIdx === 0 && HEAD_TAG_PAGES.has(file)) {
                updatedContent = updatedContent.replace(ENV_HEAD_MARKER_RE, '\n');
                if (envHeadTagsBlock) {
                    const block = `\n    <!-- ENV_HEAD_TAGS_START -->\n    ${envHeadTagsBlock}\n    <!-- ENV_HEAD_TAGS_END -->\n`;
                    updatedContent = updatedContent.replace(/<\/head>/i, `${block}</head>`);
                }
            }

            if (content !== updatedContent) {
                fs.writeFileSync(filePath, updatedContent, 'utf8');
                console.log(`✅ Cache busted / updated ${file}`);
            }
        }
    });
});



