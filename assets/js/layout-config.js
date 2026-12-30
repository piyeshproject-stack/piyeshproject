// Auto-synced during build from Cloudflare Env Var (TEMPLATE_VERSION)
window.THEME_LAYOUT = { 
    hero: (typeof CONFIG !== 'undefined' && CONFIG.TEMPLATE_VERSION) ? CONFIG.TEMPLATE_VERSION : 'v1' 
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
        var p = String(window.location.pathname || '/').replace(/^\/+/, '');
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
                var pairs = trimmed.replace(/:root\s*\{/, '').replace(/\}/, '').split(';');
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
