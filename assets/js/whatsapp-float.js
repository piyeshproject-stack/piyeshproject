/**
 * RANONEX Floating WhatsApp Support Button
 * Reads owner's WhatsApp number directly from D1-backed 1h edge-cached /api/public-data
 * settings / site_config (0 extra DB queries and 0 extra API calls).
 */
(function () {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    var path = (window.location.pathname || '').toLowerCase();
    if (path.indexOf('/admin') !== -1 || path.indexOf('/checkout') !== -1) return;

    function isWaFloatEnabled() {
        return typeof window.hasFeature !== 'function' || window.hasFeature('wafl');
    }

    function normalizeWaPhone(raw) {
        var digits = String(raw || '').replace(/[^\d]/g, '');
        if (!digits) return '';
        // Normalize BD local 01XXXXXXXXX -> 8801XXXXXXXXX
        if (digits.length === 11 && digits.indexOf('01') === 0) {
            digits = '88' + digits;
        }
        return digits.length >= 8 ? digits : '';
    }

    function rememberWaNumber(digits) {
        if (!digits) return;
        try { localStorage.setItem('__rx_wa_num', digits); } catch (e) {}
    }

    function findCachedWhatsAppNumber() {
        try {
            // 1. Check live in-memory settings objects populated by public-data call
            var candidates = [
                window.siteSettings && window.siteSettings.whatsapp_number,
                window.settings && window.settings.whatsapp_number,
                window.shopSettings && window.shopSettings.whatsapp_number,
                window.BRAND && window.BRAND.settings && window.BRAND.settings.whatsapp_number,
                window.BRAND && window.BRAND.whatsapp_number
            ];
            for (var i = 0; i < candidates.length; i++) {
                var n = normalizeWaPhone(candidates[i]);
                if (n) {
                    rememberWaNumber(n);
                    return n;
                }
            }

            // 2. Check rx_site_config populated from public-data site_config (works across cart/track/policies too)
            try {
                var scRaw = localStorage.getItem('rx_site_config');
                if (scRaw) {
                    var sc = JSON.parse(scRaw);
                    var nSc = normalizeWaPhone(sc && sc.whatsapp_number);
                    if (nSc) {
                        rememberWaNumber(nSc);
                        return nSc;
                    }
                }
            } catch (e) {}

            // 3. Check 5m cached master JSON payload
            var slug = (window.BRAND && window.BRAND.slug) ? window.BRAND.slug : 'main';
            var mKey = '__fbr_master_json_5m_' + slug;
            var raw = '';
            try { raw = sessionStorage.getItem(mKey) || localStorage.getItem(mKey) || ''; } catch (e) {}
            if (raw) {
                var parsed = JSON.parse(raw);
                var s = parsed && parsed.data && parsed.data.settings;
                if (s && s.whatsapp_number) {
                    var n2 = normalizeWaPhone(s.whatsapp_number);
                    if (n2) {
                        rememberWaNumber(n2);
                        return n2;
                    }
                }
            }

            // 4. Fallback to last remembered WhatsApp number in localStorage
            var saved = localStorage.getItem('__rx_wa_num');
            if (saved) return normalizeWaPhone(saved);
        } catch (e) {}
        return '';
    }

    function mountWhatsAppButton(waDigits) {
        if (!waDigits || !isWaFloatEnabled()) return;
        if (!document.body) return;
        var existing = document.getElementById('rxWaFloatBtn');
        var href = 'https://wa.me/' + waDigits;
        if (existing) {
            existing.href = href;
            return;
        }
        if (!document.getElementById('rxWaFloatStyles')) {
            var st = document.createElement('style');
            st.id = 'rxWaFloatStyles';
            st.textContent = [
                '.rx-wa-float {',
                '  position: fixed; right: 16px; bottom: 20px; z-index: 9990;',
                '  width: 50px; height: 50px; border-radius: 50%;',
                '  background: linear-gradient(135deg, #25D366, #128C7E);',
                '  color: #fff; display: flex; align-items: center; justify-content: center;',
                '  box-shadow: 0 8px 24px rgba(18, 140, 126, 0.38);',
                '  border: 2px solid rgba(255, 255, 255, 0.85);',
                '  text-decoration: none; cursor: pointer;',
                '  transition: transform 0.18s ease, box-shadow 0.18s ease;',
                '}',
                '.rx-wa-float:hover { transform: translateY(-2px) scale(1.06); box-shadow: 0 12px 28px rgba(18, 140, 126, 0.5); }',
                '.rx-wa-float:active { transform: scale(0.94); }',
                '@media (max-width: 768px) {',
                '  .rx-wa-float { right: 12px; bottom: 86px; width: 44px; height: 44px; }',
                '}'
            ].join('\n');
            document.head.appendChild(st);
        }

        var a = document.createElement('a');
        a.id = 'rxWaFloatBtn';
        a.className = 'rx-wa-float';
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.setAttribute('aria-label', 'Chat on WhatsApp');
        a.title = 'WhatsApp Support';
        a.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.82 14.08c-.24.68-1.41 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.8-4.18-4.94-4.37-.15-.19-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.59.83 2.03.9 2.18.07.15.12.32.02.51-.1.19-.15.31-.29.48-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.3 2.33 1.44.29.15.46.12.63-.07.17-.19.73-.85.92-1.14.19-.29.39-.24.66-.15.27.1 1.7.8 1.99.95.29.15.48.22.55.34.07.12.07.7-.17 1.38z"/></svg>';
        document.body.appendChild(a);
    }

    // Public hook called immediately when /api/public-data delivers D1 settings
    window.RX_MOUNT_WHATSAPP = function (rawNum) {
        if (!isWaFloatEnabled()) {
            var existing = document.getElementById('rxWaFloatBtn');
            if (existing) existing.remove();
            return;
        }
        var digits = normalizeWaPhone(rawNum) || findCachedWhatsAppNumber();
        if (digits) {
            rememberWaNumber(digits);
            mountWhatsAppButton(digits);
        }
    };

    window.addEventListener('rx:settings-ready', function (ev) {
        var detailNum = ev && ev.detail && ev.detail.whatsapp_number;
        window.RX_MOUNT_WHATSAPP(detailNum);
    });

    function init() {
        var num = findCachedWhatsAppNumber();
        if (num) mountWhatsAppButton(num);

        // Light fallback sweep while initial public-data settles (0 network calls)
        var tries = 0;
        var timer = setInterval(function () {
            tries++;
            var latest = findCachedWhatsAppNumber();
            if (latest) mountWhatsAppButton(latest);
            if (tries >= 10) clearInterval(timer);
        }, 600);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
