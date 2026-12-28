/**
 * Ranonex Zero-Backend Futuristic UX Engine (window.RX_UX)
 * 0 Cloudflare Function calls • 0 DB calls • 100% Dynamic Store Branding
 *
 * Includes:
 *  1. Dynamic-Logo QR Renderer (ISO/IEC 18004 EC-H, store's live logo_url in center)
 *  2. 1080x1920 Shareable Story Poster Studio (Product & AI Picks) + QR-Only Modal
 *  3. Interactive Size & Fit Finder (local anthropometric formula + AI tool hook)
 *  4. 3-Tap Smart Product / Gift Finder Quiz (local catalog scoring + AI tool hook)
 *  5. Installable PWA Manifest (dynamic brand-aware Blob URL) + Offline Banner + SW
 *  6. Fly-to-Cart curved arc animation + Haptic Vibration + Pure-Canvas Confetti
 */
(function () {
    'use strict';

    if (window.RX_UX && window.RX_UX.__loaded) return;

    var QR_SCRIPT_URL = '/assets/js/qrcode-gen.js?v=20261224l';
    var _qrPromise = null;
    var _deferredInstallPrompt = null;

    // ─── Dynamic Store Info (NEVER hardcoded!) ───────────────────────────────
    function getLang() {
        try {
            var l = localStorage.getItem('rx_lang') || (document.documentElement.lang || '');
            if (String(l).toLowerCase().indexOf('bn') === 0) return 'bn';
        } catch (e) {}
        return 'en';
    }

    function readMasterCache() {
        try {
            var slug = (window.BRAND && window.BRAND.slug) ? window.BRAND.slug : 'main';
            var keys = ['__fbr_master_json_5m_' + slug, '__fbr_master_json_5m_main'];
            for (var i = 0; i < keys.length; i++) {
                var raw = sessionStorage.getItem(keys[i]) || localStorage.getItem(keys[i]);
                if (raw) {
                    var parsed = JSON.parse(raw);
                    if (parsed && parsed.data) return parsed.data;
                }
            }
        } catch (e) {}
        return null;
    }

    function getStoreMeta() {
        var cached = readMasterCache();
        var s = (window.siteSettings && typeof window.siteSettings === 'object' && Object.keys(window.siteSettings).length)
            ? window.siteSettings
            : ((cached && cached.settings) || {});
        var name = String(s.store_name || (typeof CONFIG !== 'undefined' && CONFIG.STORE_NAME) || window.location.hostname || 'Store').trim();
        var logo = String(s.logo_url || s.favicon_url || '').trim();
        var primary = '#8b1a1a';
        try {
            var cssVal = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim();
            if (cssVal) primary = cssVal;
        } catch (e) {}
        return {
            name: name,
            logoUrl: logo,
            primary: primary,
            host: window.location.host || ''
        };
    }

    function getCatalogProducts() {
        if (Array.isArray(window.allProducts) && window.allProducts.length) return window.allProducts;
        var cached = readMasterCache();
        return (cached && Array.isArray(cached.products)) ? cached.products : [];
    }

    function getCatalogCategories() {
        if (Array.isArray(window.allCategories) && window.allCategories.length) return window.allCategories;
        var cached = readMasterCache();
        return (cached && Array.isArray(cached.categories)) ? cached.categories : [];
    }

    function getProductPrice(p) {
        var base = Number((p && (p.base_price || p.price)) || 0);
        var flash = Number((p && p.flash_sale_price) || 0);
        return {
            base: base,
            flash: flash,
            final: flash > 0 ? Math.max(0, base - flash) : base,
            pct: (flash > 0 && base > 0) ? Math.round((flash / base) * 100) : 0
        };
    }

    function getProductImage(p) {
        if (!p) return '';
        if (typeof window.RX_GET_PRODUCT_IMAGES === 'function') {
            var list = window.RX_GET_PRODUCT_IMAGES(p);
            if (list && list.length) return list[0];
        }
        var g = p.gallery_images;
        if (typeof g === 'string') { try { g = JSON.parse(g); } catch (e) { g = []; } }
        if (Array.isArray(g) && g.length && g[0]) return String(g[0]).trim();
        var v = p.variants;
        if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = []; } }
        if (Array.isArray(v) && v.length) return String(v[0].imageUrl || v[0].image || '').trim();
        return '';
    }

    function extractProductSizes(p) {
        if (!p) return [];
        var sizes = [];
        var v = p.variants;
        if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = []; } }
        if (!Array.isArray(v)) return [];
        v.forEach(function (item) {
            if (!item) return;
            if (Array.isArray(item.sizes)) {
                item.sizes.forEach(function (s) {
                    var sz = String((s && s.size) || '').trim();
                    if (sz && sz.toLowerCase() !== 'std' && sz.toLowerCase() !== 'default' && sizes.indexOf(sz) === -1) sizes.push(sz);
                });
            } else if (item.sizes && typeof item.sizes === 'object') {
                Object.keys(item.sizes).forEach(function (sz) {
                    if (sz && sz.toLowerCase() !== 'std' && sz.toLowerCase() !== 'default' && sizes.indexOf(sz) === -1) sizes.push(sz);
                });
            }
        });
        return sizes;
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]);
        });
    }

    function showToast(msg) {
        var old = document.getElementById('rxUxToast');
        if (old) old.remove();
        var el = document.createElement('div');
        el.id = 'rxUxToast';
        el.className = 'rx-ux-toast';
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(function () { if (el.parentNode) el.remove(); }, 2300);
    }

    function copyText(text, okMsg) {
        var s = String(text || '');
        if (!s) return;
        function done() { showToast(okMsg || (getLang() === 'bn' ? 'লিংক কপি হয়েছে!' : 'Link copied!')); haptic('tap'); }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(s).then(done).catch(function () { fallbackCopy(s, done); });
        } else {
            fallbackCopy(s, done);
        }
    }

    function fallbackCopy(s, cb) {
        try {
            var ta = document.createElement('textarea');
            ta.value = s;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            if (cb) cb();
        } catch (e) {}
    }

    // Load an image cleanly for Canvas export:
    // 1) Direct CORS load (0 proxy calls when R2/host sends ACAO)
    // 2) wsrv.nl CORS proxy (0 Cloudflare Worker calls — keeps canvas untainted for PNG export)
    // 3) Same-origin / non-CORS visual fallback so preview is never a blank box
    function loadImageForCanvas(url) {
        return new Promise(function (resolve) {
            var u = String(url || '').trim();
            if (!u) return resolve(null);
            var full = u;
            if (!/^data:|^blob:|^https?:/i.test(u)) {
                full = window.location.origin + (u.charAt(0) === '/' ? u : '/' + u);
            }
            var step = 0;
            function attempt(src, useCors) {
                var img = new Image();
                if (useCors && !/^data:|^blob:/i.test(src)) img.crossOrigin = 'anonymous';
                img.onload = function () { resolve(img); };
                img.onerror = function () {
                    step++;
                    if (step === 1 && /^https?:/i.test(full) && full.indexOf(window.location.origin) !== 0) {
                        var proxied = 'https://wsrv.nl/?url=' + encodeURIComponent(full) + '&w=900&output=webp';
                        attempt(proxied, true);
                    } else if (step <= 2 && /^https?:/i.test(full)) {
                        attempt(full, false);
                    } else {
                        resolve(null);
                    }
                };
                img.src = src;
            }
            attempt(full, true);
        });
    }

    function ensureStyles() {
        if (document.getElementById('rxUxStyles')) return;
        var st = document.createElement('style');
        st.id = 'rxUxStyles';
        st.textContent = [
            '.rx-ux-backdrop{position:fixed;inset:0;z-index:10060;background:rgba(15,23,42,0.58);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px;animation:rxUxFade .18s ease}',
            '@keyframes rxUxFade{from{opacity:0}to{opacity:1}}',
            '@keyframes rxUxPop{0%{transform:scale(1)}40%{transform:scale(1.28)}100%{transform:scale(1)}}',
            '.rx-ux-modal{width:100%;max-width:440px;max-height:92vh;overflow-y:auto;background:#fff;color:#0f172a;border-radius:22px;border:1px solid #e2e8f0;box-shadow:0 28px 70px rgba(15,23,42,0.28);padding:20px;font-family:"DM Sans","Hind Siliguri",system-ui,sans-serif;position:relative}',
            '.rx-ux-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}',
            '.rx-ux-title{font-size:16px;font-weight:800;letter-spacing:-0.01em;color:#0f172a}',
            '.rx-ux-close{width:32px;height:32px;border-radius:10px;border:1px solid #e2e8f0;background:#f8fafc;color:#334155;font-size:18px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}',
            '.rx-ux-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:10px 14px;border-radius:12px;font-size:13px;font-weight:700;cursor:pointer;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;transition:transform .14s ease,background .14s ease;text-decoration:none}',
            '.rx-ux-btn:active{transform:scale(0.97)}',
            '.rx-ux-btn-pri{background:#0f172a;color:#fff;border-color:#0f172a}',
            '.rx-ux-btn-brand{background:var(--primary,#8b1a1a);color:#fff;border-color:var(--primary,#8b1a1a)}',
            '.rx-ux-tabs{display:flex;gap:6px;background:#f1f5f9;padding:4px;border-radius:12px;margin-bottom:14px}',
            '.rx-ux-tab{flex:1;padding:7px 10px;border-radius:9px;border:0;background:transparent;font-size:12.5px;font-weight:700;color:#475569;cursor:pointer}',
            '.rx-ux-tab.active{background:#fff;color:#0f172a;box-shadow:0 2px 6px rgba(15,23,42,0.08)}',
            '.rx-ux-preview-box{display:flex;justify-content:center;align-items:center;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:16px;padding:12px;min-height:220px}',
            '.rx-ux-preview-box canvas{max-width:100%;height:auto;border-radius:12px;background:#fff;box-shadow:0 10px 26px rgba(15,23,42,0.12)}',
            '.rx-ux-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}',
            '.rx-ux-row .rx-ux-btn{flex:1;min-width:110px}',
            '.rx-ux-social-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin-top:12px}',
            '.rx-ux-soc-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:9px 4px;border-radius:12px;border:0;color:#fff;font-size:10.5px;font-weight:700;cursor:pointer;text-decoration:none;transition:transform .14s ease,filter .14s ease}',
            '.rx-ux-soc-btn:active{transform:scale(0.95)}',
            '.rx-ux-soc-btn:hover{filter:brightness(1.06)}',
            '.rx-ux-soc-wa{background:#25D366}.rx-ux-soc-fb{background:#1877F2}.rx-ux-soc-tg{background:#229ED9}.rx-ux-soc-ig{background:linear-gradient(135deg,#f09433,#dc2743,#bc1888)}',
            '.rx-ux-toast{position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:10120;background:#0f172a;color:#fff;padding:10px 18px;border-radius:999px;font-size:13px;font-weight:700;box-shadow:0 10px 28px rgba(0,0,0,0.28);animation:rxUxFade .16s ease;white-space:nowrap}',
            '.rx-ux-slider-wrap{margin:12px 0}',
            '.rx-ux-slider-lbl{display:flex;justify-content:space-between;font-size:13px;font-weight:700;color:#334155;margin-bottom:6px}',
            '.rx-ux-slider{width:100%;accent-color:var(--primary,#8b1a1a);cursor:pointer}',
            '.rx-ux-fit-result{margin-top:14px;padding:16px;border-radius:14px;background:linear-gradient(135deg,#0f172a,#1e293b);color:#fff;text-align:center}',
            '.rx-ux-fit-size{font-size:36px;font-weight:900;letter-spacing:-0.02em;line-height:1.1;margin:4px 0}',
            '.rx-ux-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
            '.rx-ux-chip{padding:8px 13px;border-radius:999px;border:1.5px solid #e2e8f0;background:#f8fafc;color:#1e293b;font-size:12.5px;font-weight:700;cursor:pointer}',
            '.rx-ux-chip.active{border-color:var(--primary,#8b1a1a);background:rgba(139,26,26,0.08);color:var(--primary,#8b1a1a)}',
            '.rx-ux-quiz-card{display:flex;gap:12px;align-items:center;padding:10px;border:1px solid #e2e8f0;border-radius:14px;margin-top:10px;background:#fff}',
            '.rx-ux-quiz-img{width:64px;height:64px;border-radius:10px;object-fit:cover;background:#f1f5f9;flex-shrink:0}',
            '.rx-ux-match{display:inline-block;background:#dcfce7;color:#166534;font-size:10.5px;font-weight:800;padding:2px 7px;border-radius:999px;margin-bottom:3px}',
            '.rx-ux-offline{position:fixed;top:0;left:0;right:0;z-index:10110;background:#9a3412;color:#fff;text-align:center;font-size:12px;font-weight:700;padding:6px 12px;display:none}',
            '.rx-ux-install{position:fixed;left:14px;bottom:calc(78px + env(safe-area-inset-bottom,0px));z-index:9940;display:flex;align-items:center;gap:8px;padding:9px 13px;border-radius:999px;background:#0f172a;color:#fff;font-size:12px;font-weight:700;box-shadow:0 10px 26px rgba(15,23,42,0.28);border:1px solid rgba(255,255,255,0.14);cursor:pointer;animation:rxUxFade .22s ease}',
            '.rx-ux-install-x{background:transparent;border:0;color:rgba(255,255,255,0.7);font-size:15px;cursor:pointer;padding:0 2px;line-height:1}',
            '@media(min-width:1024px){.rx-ux-install{bottom:20px;left:20px}}',
            '.rx-ux-fly-img{position:fixed;z-index:10150;pointer-events:none;border-radius:12px;object-fit:cover;box-shadow:0 10px 28px rgba(15,23,42,0.32);transition:transform .68s cubic-bezier(.2,.8,.2,1),opacity .68s ease,width .68s ease,height .68s ease}',
            '.rx-ux-cart-pop{animation:rxUxPop .38s ease !important}'
        ].join('\n');
        document.head.appendChild(st);
    }

    // ─── 1. Dynamic-Logo QR Code Renderer ────────────────────────────────────
    function loadQrLib() {
        if (window.RXQrGen && typeof window.RXQrGen.encode === 'function') return Promise.resolve(window.RXQrGen);
        if (_qrPromise) return _qrPromise;
        _qrPromise = new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = QR_SCRIPT_URL;
            s.async = true;
            s.onload = function () {
                if (window.RXQrGen && typeof window.RXQrGen.encode === 'function') resolve(window.RXQrGen);
                else reject(new Error('RXQrGen unavailable'));
            };
            s.onerror = function () { _qrPromise = null; reject(new Error('Failed to load QR encoder')); };
            document.head.appendChild(s);
        });
        return _qrPromise;
    }

    function drawRoundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    function drawBrandedQr(canvas, urlText, opts) {
        opts = opts || {};
        var meta = getStoreMeta();
        var size = opts.size || 300;
        var footerH = opts.hideFooter ? 0 : 48;
        canvas.width = size;
        canvas.height = size + footerH;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#64748b';
        ctx.font = '600 13px "DM Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(getLang() === 'bn' ? 'QR তৈরি হচ্ছে...' : 'Generating QR...', size / 2, size / 2);

        return loadQrLib().then(function () {
            var qr = window.RXQrGen.encode(String(urlText || window.location.href), 'H');
            var count = qr.size;
            var quiet = 3;
            var totalMods = count + quiet * 2;
            var modPx = Math.max(2, Math.floor((size - 24) / totalMods));
            var drawSize = totalMods * modPx;
            var ox = Math.floor((size - drawSize) / 2);
            var oy = Math.floor((size - drawSize) / 2);

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = '#0f172a';
            for (var r = 0; r < count; r++) {
                for (var c = 0; c < count; c++) {
                    if (qr.modules[r][c]) {
                        ctx.fillRect(ox + (c + quiet) * modPx, oy + (r + quiet) * modPx, modPx, modPx);
                    }
                }
            }

            if (!opts.hideFooter) {
                var displayLabel = opts.footerLabel || (meta.host + (window.location.pathname || ''));
                if (displayLabel.length > 34) displayLabel = displayLabel.slice(0, 32) + '…';
                ctx.fillStyle = '#0f172a';
                ctx.font = '700 12.5px "DM Sans", system-ui, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(displayLabel, size / 2, oy + drawSize + 18);
                ctx.fillStyle = '#64748b';
                ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
                ctx.fillText(meta.name.slice(0, 34), size / 2, oy + drawSize + 36);
            }

            // Center 20% badge safely recoverable by EC Level H (30%) with live store logo
            var innerPx = count * modPx;
            var badgeSize = Math.max(34, Math.min(Math.round(size * 0.19), Math.floor(innerPx * 0.21)));
            var bx = Math.floor(ox + quiet * modPx + (innerPx - badgeSize) / 2);
            var by = Math.floor(oy + quiet * modPx + (innerPx - badgeSize) / 2);

            function drawMonogram() {
                ctx.fillStyle = '#ffffff';
                drawRoundRect(ctx, bx - 5, by - 5, badgeSize + 10, badgeSize + 10, 10);
                ctx.fill();
                ctx.fillStyle = meta.primary || '#0f172a';
                drawRoundRect(ctx, bx, by, badgeSize, badgeSize, 8);
                ctx.fill();
                ctx.fillStyle = '#ffffff';
                ctx.font = '800 ' + Math.round(badgeSize * 0.5) + 'px "DM Sans", system-ui, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText((meta.name.charAt(0) || 'S').toUpperCase(), bx + badgeSize / 2, by + badgeSize / 2 + 1);
                ctx.textBaseline = 'alphabetic';
            }

            if (meta.logoUrl) {
                return loadImageForCanvas(meta.logoUrl).then(function (img) {
                    if (!img) { drawMonogram(); return; }
                    ctx.fillStyle = '#ffffff';
                    drawRoundRect(ctx, bx - 5, by - 5, badgeSize + 10, badgeSize + 10, 10);
                    ctx.fill();
                    ctx.save();
                    drawRoundRect(ctx, bx, by, badgeSize, badgeSize, 8);
                    ctx.clip();
                    ctx.drawImage(img, bx, by, badgeSize, badgeSize);
                    ctx.restore();
                });
            }
            drawMonogram();
        }).catch(function () {
            ctx.fillStyle = '#dc2626';
            ctx.font = '600 12px "DM Sans", system-ui, sans-serif';
            ctx.fillText('QR failed', size / 2, size / 2);
        });
    }

    function openQrOnlyModal(urlText, title) {
        ensureStyles();
        var old = document.getElementById('rxUxQrModal');
        if (old) old.remove();
        var shareUrl = String(urlText || window.location.href);
        var isBn = getLang() === 'bn';

        var bd = document.createElement('div');
        bd.id = 'rxUxQrModal';
        bd.className = 'rx-ux-backdrop';
        bd.innerHTML =
            '<div class="rx-ux-modal" style="max-width:360px;text-align:center;" onclick="event.stopPropagation()">' +
                '<div class="rx-ux-head">' +
                    '<div class="rx-ux-title">' + esc(title || (isBn ? 'QR কোড শেয়ার' : 'Scan QR Code')) + '</div>' +
                    '<button type="button" class="rx-ux-close" aria-label="Close">&times;</button>' +
                '</div>' +
                '<div class="rx-ux-preview-box"><canvas id="rxUxQrOnlyCanvas"></canvas></div>' +
                '<div style="margin-top:10px;font-size:11.5px;color:#475569;word-break:break-all;font-weight:600;">' + esc(shareUrl) + '</div>' +
                '<div class="rx-ux-row">' +
                    '<button type="button" class="rx-ux-btn" id="rxUxQrCopyBtn">' + (isBn ? 'কপি লিংক' : 'Copy Link') + '</button>' +
                    '<button type="button" class="rx-ux-btn rx-ux-btn-pri" id="rxUxQrDlBtn">' + (isBn ? 'ডাউনলোড PNG' : 'Download PNG') + '</button>' +
                '</div>' +
            '</div>';
        bd.addEventListener('click', function () { bd.remove(); });
        bd.querySelector('.rx-ux-close').addEventListener('click', function () { bd.remove(); });
        bd.querySelector('#rxUxQrCopyBtn').addEventListener('click', function () { copyText(shareUrl); });
        bd.querySelector('#rxUxQrDlBtn').addEventListener('click', function () {
            var cv = document.getElementById('rxUxQrOnlyCanvas');
            if (!cv) return;
            try {
                var a = document.createElement('a');
                a.download = 'store-qr.png';
                a.href = cv.toDataURL('image/png');
                a.click();
                haptic('success');
            } catch (e) {
                showToast(isBn ? 'PNG এক্সপোর্ট করা যায়নি' : 'Could not export PNG');
            }
        });
        document.body.appendChild(bd);
        drawBrandedQr(document.getElementById('rxUxQrOnlyCanvas'), shareUrl, { size: 300 });
    }

    // ─── 2. Shareable 1080x1920 Story Poster Studio ──────────────────────────
    function wrapText(ctx, text, x, y, maxW, lineH, maxLines) {
        var words = String(text || '').split(/\s+/);
        var line = '';
        var lines = [];
        for (var i = 0; i < words.length; i++) {
            var test = line ? (line + ' ' + words[i]) : words[i];
            if (ctx.measureText(test).width > maxW && line) {
                lines.push(line);
                line = words[i];
                if (lines.length === maxLines - 1) break;
            } else {
                line = test;
            }
        }
        if (line) lines.push(line);
        for (var j = 0; j < lines.length; j++) {
            ctx.fillText(lines[j], x, y + j * lineH);
        }
        return y + lines.length * lineH;
    }

    function renderPosterCanvas(canvas, opts) {
        var meta = getStoreMeta();
        var W = 1080, H = 1920;
        canvas.width = W;
        canvas.height = H;
        var ctx = canvas.getContext('2d');

        // Sleek gradient backdrop
        var bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#0f172a');
        bg.addColorStop(0.55, '#1e293b');
        bg.addColorStop(1, meta.primary || '#8b1a1a');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        // Soft decorative orbs
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath(); ctx.arc(950, 220, 280, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(140, 1680, 320, 0, Math.PI * 2); ctx.fill();

        // Main white card
        ctx.fillStyle = '#ffffff';
        drawRoundRect(ctx, 72, 130, W - 144, H - 260, 48);
        ctx.fill();

        var qrTmp = document.createElement('canvas');
        var urlText = String(opts.url || window.location.href);
        var logoP = meta.logoUrl ? loadImageForCanvas(meta.logoUrl) : Promise.resolve(null);
        var qrP = drawBrandedQr(qrTmp, urlText, { size: 320, hideFooter: true });

        if (opts.mode === 'picks') {
            var picks = Array.isArray(opts.products) ? opts.products.slice(0, 4) : [];
            var imgPs = picks.map(function (p) { return loadImageForCanvas(getProductImage(p)); });
            return Promise.all([logoP, qrP].concat(imgPs)).then(function (results) {
                var logoImg = results[0];
                var prodImgs = results.slice(2);

                // Header brand row
                var cx = W / 2;
                if (logoImg) {
                    ctx.save();
                    drawRoundRect(ctx, cx - 54, 182, 108, 108, 26);
                    ctx.clip();
                    ctx.drawImage(logoImg, cx - 54, 182, 108, 108);
                    ctx.restore();
                }
                ctx.fillStyle = '#0f172a';
                ctx.font = '800 44px "DM Sans", system-ui, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(meta.name.slice(0, 28), cx, logoImg ? 344 : 260);
                ctx.fillStyle = meta.primary || '#8b1a1a';
                ctx.font = '700 28px "DM Sans", system-ui, sans-serif';
                ctx.fillText((opts.title || 'AI Recommended Picks').slice(0, 36), cx, logoImg ? 392 : 310);

                // 2x2 grid of picks
                var gx = 128, gy = 435, gw = 390, gh = 400, gap = 44;
                for (var i = 0; i < picks.length; i++) {
                    var col = i % 2, row = Math.floor(i / 2);
                    var x = gx + col * (gw + gap);
                    var y = gy + row * (gh + gap);
                    ctx.fillStyle = '#f8fafc';
                    drawRoundRect(ctx, x, y, gw, gh, 28);
                    ctx.fill();
                    ctx.strokeStyle = '#e2e8f0';
                    ctx.lineWidth = 3;
                    ctx.stroke();

                    var im = prodImgs[i];
                    if (im) {
                        ctx.save();
                        drawRoundRect(ctx, x + 16, y + 16, gw - 32, 260, 20);
                        ctx.clip();
                        var ratio = Math.max((gw - 32) / im.width, 260 / im.height);
                        var dw = im.width * ratio, dh = im.height * ratio;
                        ctx.drawImage(im, x + 16 + ((gw - 32) - dw) / 2, y + 16 + (260 - dh) / 2, dw, dh);
                        ctx.restore();
                    }
                    var pr = getProductPrice(picks[i]);
                    ctx.fillStyle = '#0f172a';
                    ctx.font = '700 23px "DM Sans", system-ui, sans-serif';
                    ctx.textAlign = 'left';
                    ctx.fillText(String(picks[i].name || '').slice(0, 22), x + 22, y + 318);
                    ctx.fillStyle = meta.primary || '#8b1a1a';
                    ctx.font = '800 32px "DM Sans", system-ui, sans-serif';
                    ctx.fillText('৳' + pr.final, x + 22, y + 362);
                }

                // Bottom QR section
                ctx.fillStyle = '#f8fafc';
                drawRoundRect(ctx, 128, 1340, W - 256, 370, 32);
                ctx.fill();
                ctx.drawImage(qrTmp, 168, 1370, 310, 310);
                ctx.fillStyle = '#0f172a';
                ctx.font = '800 36px "DM Sans", system-ui, sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText('Scan to Shop', 515, 1475);
                ctx.fillStyle = '#475569';
                ctx.font = '600 26px "DM Sans", system-ui, sans-serif';
                wrapText(ctx, 'Open these curated picks instantly on ' + meta.host, 515, 1530, 390, 38, 3);
            });
        }

        // Single Product Poster — prefer the currently selected color/active image if passed
        var p = opts.product || {};
        var pr = getProductPrice(p);
        var heroUrl = String(opts.activeImage || '').trim() || getProductImage(p);
        var prodImgP = loadImageForCanvas(heroUrl);
        return Promise.all([logoP, qrP, prodImgP]).then(function (results) {
            var logoImg = results[0];
            var prodImg = results[2];

            // Brand header
            var lx = 128;
            if (logoImg) {
                ctx.save();
                drawRoundRect(ctx, lx, 180, 84, 84, 20);
                ctx.clip();
                ctx.drawImage(logoImg, lx, 180, 84, 84);
                ctx.restore();
                lx += 106;
            }
            ctx.fillStyle = '#0f172a';
            ctx.font = '800 38px "DM Sans", system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(meta.name.slice(0, 26), lx, 224);
            ctx.fillStyle = '#64748b';
            ctx.font = '600 24px "DM Sans", system-ui, sans-serif';
            ctx.fillText(meta.host, lx, 258);

            // Product hero image
            var imgX = 128, imgY = 304, imgW = W - 256, imgH = 740;
            ctx.fillStyle = '#f8fafc';
            drawRoundRect(ctx, imgX, imgY, imgW, imgH, 36);
            ctx.fill();
            if (prodImg) {
                ctx.save();
                drawRoundRect(ctx, imgX, imgY, imgW, imgH, 36);
                ctx.clip();
                var r = Math.max(imgW / prodImg.width, imgH / prodImg.height);
                var dw = prodImg.width * r, dh = prodImg.height * r;
                ctx.drawImage(prodImg, imgX + (imgW - dw) / 2, imgY + (imgH - dh) / 2, dw, dh);
                ctx.restore();
            }
            if (pr.pct > 0) {
                ctx.fillStyle = '#dc2626';
                drawRoundRect(ctx, imgX + 28, imgY + 28, 210, 68, 34);
                ctx.fill();
                ctx.fillStyle = '#ffffff';
                ctx.font = '800 32px "DM Sans", system-ui, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText('-' + pr.pct + '% OFF', imgX + 133, imgY + 73);
            }

            // Title & price
            ctx.fillStyle = '#0f172a';
            ctx.font = '800 46px "DM Sans", "Hind Siliguri", system-ui, sans-serif';
            ctx.textAlign = 'left';
            var nextY = wrapText(ctx, String(p.name || 'Product'), 128, 1126, W - 256, 58, 2);

            ctx.fillStyle = meta.primary || '#8b1a1a';
            ctx.font = '900 72px "DM Sans", system-ui, sans-serif';
            ctx.fillText('৳' + pr.final, 128, Math.max(1258, nextY + 56));
            if (pr.flash > 0) {
                var priceW = ctx.measureText('৳' + pr.final).width;
                ctx.fillStyle = '#94a3b8';
                ctx.font = '700 42px "DM Sans", system-ui, sans-serif';
                var oldStr = '৳' + pr.base;
                var ox = 152 + priceW;
                var oy = Math.max(1250, nextY + 48);
                ctx.fillText(oldStr, ox, oy);
                var oldW = ctx.measureText(oldStr).width;
                ctx.strokeStyle = '#94a3b8';
                ctx.lineWidth = 4;
                ctx.beginPath(); ctx.moveTo(ox, oy - 14); ctx.lineTo(ox + oldW, oy - 14); ctx.stroke();
            }

            // Footer QR box
            ctx.fillStyle = '#f8fafc';
            drawRoundRect(ctx, 128, 1340, W - 256, 370, 32);
            ctx.fill();
            ctx.drawImage(qrTmp, 168, 1370, 310, 310);
            ctx.fillStyle = '#0f172a';
            ctx.font = '800 38px "DM Sans", system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('Scan to Order', 515, 1480);
            ctx.fillStyle = '#475569';
            ctx.font = '600 26px "DM Sans", system-ui, sans-serif';
            wrapText(ctx, 'Point your phone camera at this QR to view & order instantly.', 515, 1538, 390, 38, 3);
        });
    }

    function buildShareCaption(opts, shareUrl) {
        var meta = getStoreMeta();
        if (opts.mode === 'picks') {
            var heading = String(opts.title || 'Recommended Picks');
            return heading + ' — ' + meta.name + '\n' + shareUrl;
        }
        var p = opts.product || {};
        var pr = getProductPrice(p);
        var line = String(p.name || meta.name);
        if (pr.final > 0) {
            line += ' — ৳' + pr.final;
            if (pr.flash > 0 && pr.base > pr.final) {
                line += ' (৳' + pr.base + ', -' + pr.pct + '% OFF)';
            }
        }
        return line + '\n' + meta.name + '\n' + shareUrl;
    }

    function openShareStudio(opts) {
        opts = opts || {};
        ensureStyles();
        var old = document.getElementById('rxUxShareModal');
        if (old) old.remove();
        var isBn = getLang() === 'bn';
        var shareUrl = String(opts.url || window.location.href);
        var caption = buildShareCaption(opts, shareUrl);
        var captionNoUrl = caption.replace('\n' + shareUrl, '');
        var activeTab = opts.initialTab === 'qr' ? 'qr' : 'poster';

        var waHref = 'https://wa.me/?text=' + encodeURIComponent(caption);
        var fbHref = 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(shareUrl) + '&quote=' + encodeURIComponent(captionNoUrl);
        var tgHref = 'https://t.me/share/url?url=' + encodeURIComponent(shareUrl) + '&text=' + encodeURIComponent(captionNoUrl);

        var bd = document.createElement('div');
        bd.id = 'rxUxShareModal';
        bd.className = 'rx-ux-backdrop';
        bd.innerHTML =
            '<div class="rx-ux-modal" onclick="event.stopPropagation()">' +
                '<div class="rx-ux-head">' +
                    '<div class="rx-ux-title">' + esc(opts.modalTitle || (isBn ? 'শেয়ার স্টুডিও ও QR কার্ড' : 'Share Studio & QR Card')) + '</div>' +
                    '<button type="button" class="rx-ux-close" aria-label="Close">&times;</button>' +
                '</div>' +
                '<div class="rx-ux-tabs">' +
                    '<button type="button" class="rx-ux-tab' + (activeTab === 'poster' ? ' active' : '') + '" data-t="poster">' + (isBn ? 'পোস্টার কার্ড' : 'Story Poster') + '</button>' +
                    '<button type="button" class="rx-ux-tab' + (activeTab === 'qr' ? ' active' : '') + '" data-t="qr">' + (isBn ? 'শুধু QR কোড' : 'QR Only') + '</button>' +
                '</div>' +
                '<div class="rx-ux-preview-box">' +
                    '<canvas id="rxUxPosterCanvas" style="max-height:360px;' + (activeTab === 'poster' ? '' : 'display:none;') + '"></canvas>' +
                    '<canvas id="rxUxShareQrCanvas" style="max-width:260px;' + (activeTab === 'qr' ? '' : 'display:none;') + '"></canvas>' +
                '</div>' +
                '<div style="margin-top:10px;display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;">' +
                    '<div style="flex:1;min-width:0;font-size:11px;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;">' + esc(captionNoUrl.replace(/\n/g, ' • ')) + '</div>' +
                    '<button type="button" id="rxUxCopyCaptionBtn" style="flex-shrink:0;border:1px solid #cbd5e1;background:#fff;color:#0f172a;padding:5px 9px;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;">' + (isBn ? 'ক্যাপশন কপি' : 'Copy Text') + '</button>' +
                '</div>' +
                '<div class="rx-ux-social-row">' +
                    '<button type="button" class="rx-ux-soc-btn rx-ux-soc-wa" data-plat="wa">' +
                        '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>' +
                        '<span>WhatsApp</span>' +
                    '</button>' +
                    '<button type="button" class="rx-ux-soc-btn rx-ux-soc-fb" data-plat="fb">' +
                        '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5Z"/></svg>' +
                        '<span>Facebook</span>' +
                    '</button>' +
                    '<button type="button" class="rx-ux-soc-btn rx-ux-soc-tg" data-plat="tg">' +
                        '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>' +
                        '<span>Telegram</span>' +
                    '</button>' +
                    '<button type="button" class="rx-ux-soc-btn rx-ux-soc-ig" data-plat="ig">' +
                        '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect width="20" height="20" x="2" y="2" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" x2="17.51" y1="6.5" y2="6.5"/></svg>' +
                        '<span>IG Story</span>' +
                    '</button>' +
                '</div>' +
                '<div style="margin-top:6px;text-align:center;font-size:11px;color:#64748b;font-weight:600;">' +
                    (isBn ? 'ছবিসহ লিংক শেয়ার (মোবাইলে সরাসরি ফটো কার্ড + লিংক, পিসিতে অটো-কপি)' : 'Shares Photo Card + Clickable Link') +
                '</div>' +
                '<div class="rx-ux-row">' +
                    '<button type="button" class="rx-ux-btn" id="rxUxCopyShareBtn">' + (isBn ? 'কপি লিংক' : 'Copy Link') + '</button>' +
                    '<button type="button" class="rx-ux-btn rx-ux-btn-brand" id="rxUxNativeShareBtn">' + (isBn ? 'শেয়ার' : 'More') + '</button>' +
                    '<button type="button" class="rx-ux-btn rx-ux-btn-pri" id="rxUxDlShareBtn">' + (isBn ? 'ডাউনলোড PNG' : 'Download PNG') + '</button>' +
                '</div>' +
            '</div>';

        bd.addEventListener('click', function () { bd.remove(); });
        bd.querySelector('.rx-ux-close').addEventListener('click', function () { bd.remove(); });

        var posterCv = bd.querySelector('#rxUxPosterCanvas');
        var qrCv = bd.querySelector('#rxUxShareQrCanvas');
        var posterReady = false;
        var qrReady = false;
        var cachedPosterBlob = null;
        var cachedPosterFile = null;

        // Pre-export PNG Blob/File immediately after render so button clicks stay 100% synchronous
        // inside the user gesture (prevents blocked Telegram popups & rejected ClipboardItem writes).
        function cachePosterExport() {
            if (!posterCv || !posterCv.toBlob) return;
            try {
                posterCv.toBlob(function (blob) {
                    if (!blob) return;
                    cachedPosterBlob = blob;
                    try {
                        cachedPosterFile = new File([blob], 'share-card.png', { type: 'image/png' });
                    } catch (e) {
                        cachedPosterFile = null;
                    }
                }, 'image/png');
            } catch (e) {}
        }

        function syncTab(t) {
            activeTab = t;
            bd.querySelectorAll('.rx-ux-tab').forEach(function (b) {
                b.classList.toggle('active', b.getAttribute('data-t') === t);
            });
            posterCv.style.display = t === 'poster' ? '' : 'none';
            qrCv.style.display = t === 'qr' ? '' : 'none';
            if (t === 'poster' && !posterReady) {
                posterReady = true;
                Promise.resolve(renderPosterCanvas(posterCv, opts)).then(cachePosterExport);
            }
            if (t === 'qr' && !qrReady) {
                qrReady = true;
                drawBrandedQr(qrCv, shareUrl, { size: 320 });
            }
        }

        bd.querySelectorAll('.rx-ux-tab').forEach(function (b) {
            b.addEventListener('click', function () { syncTab(b.getAttribute('data-t')); haptic('tap'); });
        });
        bd.querySelector('#rxUxCopyShareBtn').addEventListener('click', function () { copyText(shareUrl); });
        bd.querySelector('#rxUxCopyCaptionBtn').addEventListener('click', function () {
            copyText(caption, isBn ? 'টেক্সট ও লিংক কপি হয়েছে!' : 'Text + link copied!');
        });

        function downloadPosterFallback(fileName) {
            try {
                var dl = document.createElement('a');
                dl.download = fileName || 'share-card.png';
                if (cachedPosterBlob && URL.createObjectURL) {
                    var u = URL.createObjectURL(cachedPosterBlob);
                    dl.href = u;
                    dl.click();
                    setTimeout(function () { try { URL.revokeObjectURL(u); } catch (e) {} }, 1500);
                } else {
                    dl.href = posterCv.toDataURL('image/png');
                    dl.click();
                }
            } catch (err) {}
        }

        function copyImageAndText(blob, okMsg, failMsg) {
            if (!blob || !navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === 'undefined') {
                copyText(caption, failMsg);
                downloadPosterFallback('share-card.png');
                return;
            }
            // Try writing BOTH PNG image and plain text caption together first.
            var textBlob = new Blob([caption], { type: 'text/plain' });
            var bothItem = null;
            try {
                bothItem = new ClipboardItem({ 'image/png': blob, 'text/plain': textBlob });
            } catch (e) {}
            var firstAttempt = bothItem
                ? navigator.clipboard.write([bothItem])
                : Promise.reject(new Error('no-multi'));
            firstAttempt
                .then(function () { showToast(okMsg); })
                .catch(function () {
                    // Fallback: copy image only (if browser rejects multi-type ClipboardItem)
                    navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
                        .then(function () { showToast(okMsg); })
                        .catch(function () {
                            copyText(caption, failMsg);
                            downloadPosterFallback('share-card.png');
                        });
                });
        }

        function sharePosterToPlatform(plat) {
            var meta = getStoreMeta();
            var title = (opts.product && opts.product.name) || opts.title || meta.name;
            var platUrl = plat === 'wa' ? waHref : (plat === 'fb' ? fbHref : (plat === 'tg' ? tgHref : ''));
            syncTab('poster');
            haptic('tap');

            // Case A: Mobile / OS file-share sheet — run synchronously using pre-cached File so gesture stays valid.
            if (cachedPosterFile && navigator.share && navigator.canShare && navigator.canShare({ files: [cachedPosterFile] })) {
                // Also copy caption silently in case WhatsApp/Telegram drops text when a file is attached.
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(caption).catch(function () {});
                    }
                } catch (e) {}
                navigator.share({ files: [cachedPosterFile], title: title, text: caption, url: shareUrl })
                    .catch(function () {});
                showToast(isBn ? 'ফটো কার্ড ও লিংক শেয়ার হচ্ছে (ক্যাপশন না এলে Paste করুন)' : 'Sharing photo card + link (paste caption if app omits text)');
                return;
            }

            // Case B: Instagram Story fallback
            if (plat === 'ig') {
                copyText(caption, isBn ? 'ক্যাপশন/লিংক কপি ও স্টোরি কার্ড ডাউনলোড হয়েছে — Instagram Story-তে শেয়ার করুন!' : 'Caption/link copied & Story Card downloaded — share to Instagram Story!');
                downloadPosterFallback('story-poster.png');
                return;
            }

            // Case C: Desktop / non-file-share fallback (identical reliable support for BOTH WhatsApp & Telegram).
            // Open platform URL SYNCHRONOUSLY inside click gesture so Chrome/Edge never blocks Telegram or WhatsApp.
            if (platUrl) {
                window.open(platUrl, '_blank', 'noopener,noreferrer');
            }
            copyImageAndText(
                cachedPosterBlob,
                isBn ? 'ফটো কার্ড কপি হয়েছে ও চ্যাট খোলা হয়েছে — Paste (Ctrl+V) করলে ছবিসহ লিংক যাবে!' : 'Photo card copied & chat opened — press Ctrl+V to attach photo with link!',
                isBn ? 'ফটো কার্ড ডাউনলোড হয়েছে — চ্যাটে এটাচ করে টেক্সটসহ পাঠান!' : 'Photo card downloaded — attach it in chat with the link!'
            );
        }
        bd.querySelectorAll('.rx-ux-social-row [data-plat]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                sharePosterToPlatform(btn.getAttribute('data-plat'));
            });
        });
        bd.querySelector('#rxUxDlShareBtn').addEventListener('click', function () {
            var cv = activeTab === 'qr' ? qrCv : posterCv;
            try {
                var a = document.createElement('a');
                a.download = activeTab === 'qr' ? 'store-qr.png' : 'share-poster.png';
                a.href = cv.toDataURL('image/png');
                a.click();
                haptic('success');
            } catch (e) {
                showToast(isBn ? 'PNG এক্সপোর্ট করা যায়নি' : 'Could not export PNG');
            }
        });
        bd.querySelector('#rxUxNativeShareBtn').addEventListener('click', function () {
            var cv = activeTab === 'qr' ? qrCv : posterCv;
            var meta = getStoreMeta();
            var title = (opts.product && opts.product.name) || opts.title || meta.name;
            if (navigator.share) {
                if (cv.toBlob && navigator.canShare) {
                    cv.toBlob(function (blob) {
                        var file = blob ? new File([blob], 'share-card.png', { type: 'image/png' }) : null;
                        if (file && navigator.canShare({ files: [file] })) {
                            navigator.share({ title: title, text: title + ' — ' + meta.name, url: shareUrl, files: [file] }).catch(function () {});
                        } else {
                            navigator.share({ title: title, url: shareUrl }).catch(function () {});
                        }
                    }, 'image/png');
                } else {
                    navigator.share({ title: title, url: shareUrl }).catch(function () {});
                }
            } else {
                copyText(shareUrl, isBn ? 'লিংক কপি হয়েছে — এখন পেস্ট করে শেয়ার করুন!' : 'Link copied — paste to share!');
            }
        });

        document.body.appendChild(bd);
        syncTab(activeTab);
    }

    // ─── 3. Interactive Size & Fit Finder (Local + AI Tool) ──────────────────
    function calculateSizeFit(opts) {
        opts = opts || {};
        var heightCm = Number(opts.height_cm || 0);
        if (!heightCm && (opts.height_ft || opts.height_in)) {
            heightCm = (Number(opts.height_ft || 0) * 12 + Number(opts.height_in || 0)) * 2.54;
        }
        if (!heightCm || heightCm < 120) heightCm = 170;
        var weightKg = Number(opts.weight_kg || 65);
        if (!weightKg || weightKg < 30) weightKg = 65;
        var fit = String(opts.fit_preference || 'regular').toLowerCase();

        // Standard South-Asian apparel chest/body index
        var idx = weightKg * 1.15 + (heightCm - 150) * 0.55;
        if (fit === 'slim') idx -= 4.5;
        else if (fit === 'loose' || fit === 'relaxed') idx += 5.0;

        var alphaOrder = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
        var numOrder = [36, 38, 40, 42, 44, 46, 48];
        var tier = 2; // M / 40
        if (idx < 68) tier = 0;
        else if (idx < 77) tier = 1;
        else if (idx < 87) tier = 2;
        else if (idx < 98) tier = 3;
        else if (idx < 109) tier = 4;
        else if (idx < 120) tier = 5;
        else tier = 6;

        var idealAlpha = alphaOrder[tier];
        var idealNum = numOrder[tier];
        var available = Array.isArray(opts.available_sizes) ? opts.available_sizes.map(function (s) { return String(s).trim(); }).filter(Boolean) : [];
        var recommended = idealAlpha;

        if (available.length) {
            var norm = function (s) { return s.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
            var alphaAliases = {
                XS: ['XS', 'XSMALL', '36'], S: ['S', 'SMALL', '38'], M: ['M', 'MEDIUM', '40'],
                L: ['L', 'LARGE', '42'], XL: ['XL', 'XLARGE', '44'], XXL: ['XXL', '2XL', '46'], '3XL': ['3XL', 'XXXL', '48']
            };
            var matched = null;
            var wantList = alphaAliases[idealAlpha] || [idealAlpha];
            for (var i = 0; i < available.length; i++) {
                if (wantList.indexOf(norm(available[i])) !== -1) { matched = available[i]; break; }
            }
            if (!matched) {
                var numericAv = available.map(function (s) { return { raw: s, n: parseInt(s, 10) }; }).filter(function (x) { return !isNaN(x.n) && x.n >= 30 && x.n <= 54; });
                if (numericAv.length) {
                    numericAv.sort(function (a, b) { return Math.abs(a.n - idealNum) - Math.abs(b.n - idealNum); });
                    matched = numericAv[0].raw;
                }
            }
            if (!matched) {
                for (var t = 1; t <= 3; t++) {
                    var up = alphaOrder[Math.min(6, tier + t)];
                    var dn = alphaOrder[Math.max(0, tier - t)];
                    for (var j = 0; j < available.length; j++) {
                        if ((alphaAliases[up] || []).indexOf(norm(available[j])) !== -1 || (alphaAliases[dn] || []).indexOf(norm(available[j])) !== -1) {
                            matched = available[j]; break;
                        }
                    }
                    if (matched) break;
                }
            }
            if (matched) recommended = matched;
        }

        return {
            ok: true,
            recommended_size: recommended,
            ideal_standard: idealAlpha,
            ideal_numeric: idealNum,
            height_cm: Math.round(heightCm),
            weight_kg: Math.round(weightKg),
            fit_preference: fit,
            available_sizes: available
        };
    }

    function openSizeFitModal(product, onApplySize) {
        ensureStyles();
        var old = document.getElementById('rxUxSizeModal');
        if (old) old.remove();
        var isBn = getLang() === 'bn';
        var avail = extractProductSizes(product);
        var state = { cm: 170, kg: 68, fit: 'regular' };

        var bd = document.createElement('div');
        bd.id = 'rxUxSizeModal';
        bd.className = 'rx-ux-backdrop';
        bd.innerHTML =
            '<div class="rx-ux-modal" style="max-width:400px;" onclick="event.stopPropagation()">' +
                '<div class="rx-ux-head">' +
                    '<div class="rx-ux-title">' + (isBn ? 'স্মার্ট সাইজ ও ফিট ফাইন্ডার' : 'Smart Size & Fit Finder') + '</div>' +
                    '<button type="button" class="rx-ux-close" aria-label="Close">&times;</button>' +
                '</div>' +
                '<div class="rx-ux-slider-wrap">' +
                    '<div class="rx-ux-slider-lbl"><span>' + (isBn ? 'উচ্চতা' : 'Height') + '</span><span id="rxFitHVal">5\'7" (170 cm)</span></div>' +
                    '<input type="range" class="rx-ux-slider" id="rxFitH" min="145" max="200" value="170">' +
                '</div>' +
                '<div class="rx-ux-slider-wrap">' +
                    '<div class="rx-ux-slider-lbl"><span>' + (isBn ? 'ওজন' : 'Weight') + '</span><span id="rxFitWVal">68 kg</span></div>' +
                    '<input type="range" class="rx-ux-slider" id="rxFitW" min="40" max="125" value="68">' +
                '</div>' +
                '<div class="rx-ux-slider-lbl" style="margin-top:10px;"><span>' + (isBn ? 'ফিট পছন্দ' : 'Fit Preference') + '</span></div>' +
                '<div class="rx-ux-chips" id="rxFitChips">' +
                    '<button type="button" class="rx-ux-chip" data-fit="slim">' + (isBn ? 'স্লিম' : 'Slim') + '</button>' +
                    '<button type="button" class="rx-ux-chip active" data-fit="regular">' + (isBn ? 'রেগুলার' : 'Regular') + '</button>' +
                    '<button type="button" class="rx-ux-chip" data-fit="loose">' + (isBn ? 'লুজ / কমফোর্ট' : 'Loose') + '</button>' +
                '</div>' +
                '<div class="rx-ux-fit-result">' +
                    '<div style="font-size:12px;opacity:.8;">' + (isBn ? 'আপনার জন্য সেরা সাইজ' : 'Recommended Size') + '</div>' +
                    '<div class="rx-ux-fit-size" id="rxFitBest">L</div>' +
                    '<div style="font-size:12px;opacity:.85;" id="rxFitSub"></div>' +
                '</div>' +
                '<div class="rx-ux-row">' +
                    '<button type="button" class="rx-ux-btn rx-ux-btn-brand" id="rxFitApplyBtn">' + (isBn ? 'এই সাইজ সিলেক্ট করুন' : 'Apply This Size') + '</button>' +
                '</div>' +
            '</div>';

        function fmtFt(cm) {
            var totalIn = Math.round(cm / 2.54);
            return Math.floor(totalIn / 12) + "'" + (totalIn % 12) + '" (' + cm + ' cm)';
        }
        var currentRec = 'L';
        function refresh() {
            var res = calculateSizeFit({ height_cm: state.cm, weight_kg: state.kg, fit_preference: state.fit, available_sizes: avail });
            currentRec = res.recommended_size;
            bd.querySelector('#rxFitHVal').textContent = fmtFt(state.cm);
            bd.querySelector('#rxFitWVal').textContent = state.kg + ' kg';
            bd.querySelector('#rxFitBest').textContent = res.recommended_size;
            bd.querySelector('#rxFitSub').textContent = (isBn ? 'স্ট্যান্ডার্ড: ' : 'Standard: ') + res.ideal_standard + ' / ' + res.ideal_numeric;
        }

        bd.addEventListener('click', function () { bd.remove(); });
        bd.querySelector('.rx-ux-close').addEventListener('click', function () { bd.remove(); });
        bd.querySelector('#rxFitH').addEventListener('input', function (e) { state.cm = Number(e.target.value); refresh(); });
        bd.querySelector('#rxFitW').addEventListener('input', function (e) { state.kg = Number(e.target.value); refresh(); });
        bd.querySelectorAll('#rxFitChips .rx-ux-chip').forEach(function (c) {
            c.addEventListener('click', function () {
                state.fit = c.getAttribute('data-fit');
                bd.querySelectorAll('#rxFitChips .rx-ux-chip').forEach(function (x) { x.classList.toggle('active', x === c); });
                haptic('tap');
                refresh();
            });
        });
        bd.querySelector('#rxFitApplyBtn').addEventListener('click', function () {
            haptic('success');
            if (typeof onApplySize === 'function') onApplySize(currentRec);
            showToast((isBn ? 'সাইজ সিলেক্ট করা হয়েছে: ' : 'Size applied: ') + currentRec);
            bd.remove();
        });
        document.body.appendChild(bd);
        refresh();
    }

    // ─── 4. 3-Tap Smart Product / Gift Finder Quiz (Local + AI Tool) ─────────
    function scoreProductFinder(opts) {
        opts = opts || {};
        var pool = getCatalogProducts().slice();
        var cats = getCatalogCategories();
        var catWant = String(opts.category || '').trim().toLowerCase();
        var minB = Number(opts.min_budget || 0);
        var maxB = Number(opts.max_budget || 0);
        var priority = String(opts.priority || 'popular').toLowerCase();
        var limit = Number(opts.limit || 5);
        if (limit < 1) limit = 5;

        // Match category name/id
        var targetCatIds = {};
        if (catWant && catWant !== 'all') {
            cats.forEach(function (c) {
                if (String(c.id).toLowerCase() === catWant || String(c.name || '').toLowerCase().indexOf(catWant) !== -1) {
                    targetCatIds[String(c.id)] = true;
                }
            });
        }

        var scored = pool.map(function (p) {
            var pr = getProductPrice(p);
            var score = 50;
            var cids = Array.isArray(p.category_ids) ? p.category_ids.map(String) : [];
            if (p.category_id) cids.push(String(p.category_id));
            var catHit = !catWant || catWant === 'all';
            if (!catHit) {
                if (cids.some(function (id) { return targetCatIds[id]; })) catHit = true;
                else if (String(p.name || '').toLowerCase().indexOf(catWant) !== -1 || String(p.tags || '').toLowerCase().indexOf(catWant) !== -1) catHit = true;
            }
            if (catHit) score += 24;
            else score -= 28;

            if (minB > 0 && pr.final < minB) score -= 20;
            if (maxB > 0) {
                if (pr.final <= maxB) score += 16;
                else if (pr.final <= maxB * 1.15) score += 4;
                else score -= 26;
            } else {
                score += 8;
            }

            if (priority === 'discount' || priority === 'sale') score += Math.min(20, pr.pct * 0.8);
            else if (priority === 'budget') score += pr.final > 0 ? Math.max(0, 18 - pr.final / 350) : 0;
            else if (priority === 'newest') {
                var ageDays = (Date.now() - new Date(p.created_at || 0).getTime()) / 86400000;
                score += ageDays < 30 ? 15 : 5;
            } else {
                if (Number(p.is_featured)) score += 12;
                if (pr.pct > 0) score += 6;
            }

            var pctMatch = Math.max(55, Math.min(99, Math.round(score)));
            return { product: p, price: pr, match_pct: pctMatch };
        }).filter(function (x) { return x.price.final > 0; });

        scored.sort(function (a, b) { return b.match_pct - a.match_pct || b.price.pct - a.price.pct; });
        return scored.slice(0, limit).map(function (x) {
            return {
                id: x.product.id,
                name: x.product.name,
                price: x.price.final,
                old_price: x.price.flash > 0 ? x.price.base : null,
                discount_pct: x.price.pct,
                image: getProductImage(x.product),
                match_pct: x.match_pct,
                product: x.product
            };
        });
    }

    function openProductFinderModal() {
        ensureStyles();
        var old = document.getElementById('rxUxQuizModal');
        if (old) old.remove();
        var isBn = getLang() === 'bn';
        var cats = getCatalogCategories().slice(0, 8);
        var state = { step: 1, category: 'all', min: 0, max: 0, priority: 'popular' };

        var bd = document.createElement('div');
        bd.id = 'rxUxQuizModal';
        bd.className = 'rx-ux-backdrop';
        bd.innerHTML =
            '<div class="rx-ux-modal" onclick="event.stopPropagation()">' +
                '<div class="rx-ux-head">' +
                    '<div class="rx-ux-title">' + (isBn ? 'স্মার্ট প্রোডাক্ট ফাইন্ডার' : 'Smart Product Finder') + '</div>' +
                    '<button type="button" class="rx-ux-close" aria-label="Close">&times;</button>' +
                '</div>' +
                '<div id="rxUxQuizBody"></div>' +
            '</div>';
        var body = bd.querySelector('#rxUxQuizBody');

        function render() {
            if (state.step === 1) {
                var catBtns = '<button type="button" class="rx-ux-chip active" data-cat="all">' + (isBn ? 'সব ক্যাটাগরি' : 'Any Category') + '</button>' +
                    cats.map(function (c) {
                        return '<button type="button" class="rx-ux-chip" data-cat="' + esc(c.id) + '">' + esc(c.name) + '</button>';
                    }).join('');
                body.innerHTML =
                    '<div style="font-size:13.5px;font-weight:700;color:#334155;">' + (isBn ? 'ধাপ ১/৩: কোন ক্যাটাগরি খুঁজছেন?' : 'Step 1/3: Which category?') + '</div>' +
                    '<div class="rx-ux-chips">' + catBtns + '</div>';
                body.querySelectorAll('[data-cat]').forEach(function (b) {
                    b.addEventListener('click', function () {
                        state.category = b.getAttribute('data-cat');
                        state.step = 2; haptic('tap'); render();
                    });
                });
            } else if (state.step === 2) {
                var budgets = [
                    { label: isBn ? '৳১,০০০ এর নিচে' : 'Under ৳1,000', min: 0, max: 1000 },
                    { label: isBn ? '৳১,০০০ – ৳২,৫০০' : '৳1,000 – ৳2,500', min: 1000, max: 2500 },
                    { label: isBn ? '৳২,৫০০ – ৳৫,০০০' : '৳2,500 – ৳5,000', min: 2500, max: 5000 },
                    { label: isBn ? 'যেকোনো বাজেট' : 'Any Budget', min: 0, max: 0 }
                ];
                body.innerHTML =
                    '<div style="font-size:13.5px;font-weight:700;color:#334155;">' + (isBn ? 'ধাপ ২/৩: আপনার বাজেট কত?' : 'Step 2/3: Your budget?') + '</div>' +
                    '<div class="rx-ux-chips">' + budgets.map(function (b, i) {
                        return '<button type="button" class="rx-ux-chip" data-bi="' + i + '">' + esc(b.label) + '</button>';
                    }).join('') + '</div>';
                body.querySelectorAll('[data-bi]').forEach(function (b) {
                    b.addEventListener('click', function () {
                        var pick = budgets[Number(b.getAttribute('data-bi'))];
                        state.min = pick.min; state.max = pick.max;
                        state.step = 3; haptic('tap'); render();
                    });
                });
            } else if (state.step === 3) {
                var prios = [
                    { k: 'discount', label: isBn ? 'সেরা ছাড় / অফার' : 'Best Discount' },
                    { k: 'popular', label: isBn ? 'সবচেয়ে জনপ্রিয়' : 'Most Popular' },
                    { k: 'newest', label: isBn ? 'নতুন কালেকশন' : 'Newest Arrivals' },
                    { k: 'budget', label: isBn ? 'কম দামে সেরা' : 'Best Value' }
                ];
                body.innerHTML =
                    '<div style="font-size:13.5px;font-weight:700;color:#334155;">' + (isBn ? 'ধাপ ৩/৩: কোনটি বেশি জরুরি?' : 'Step 3/3: What matters most?') + '</div>' +
                    '<div class="rx-ux-chips">' + prios.map(function (p) {
                        return '<button type="button" class="rx-ux-chip" data-pr="' + p.k + '">' + esc(p.label) + '</button>';
                    }).join('') + '</div>';
                body.querySelectorAll('[data-pr]').forEach(function (b) {
                    b.addEventListener('click', function () {
                        state.priority = b.getAttribute('data-pr');
                        state.step = 4; haptic('success'); render();
                    });
                });
            } else {
                var picks = scoreProductFinder({ category: state.category, min_budget: state.min, max_budget: state.max, priority: state.priority, limit: 3 });
                if (!picks.length) {
                    body.innerHTML = '<div style="padding:18px;text-align:center;color:#64748b;font-weight:600;">' + (isBn ? 'এই ফিল্টারে পণ্য পাওয়া যায়নি।' : 'No matching products found.') + '</div>';
                } else {
                    body.innerHTML =
                        '<div style="font-size:13px;font-weight:700;color:#334155;margin-bottom:4px;">' + (isBn ? 'আপনার জন্য সেরা ৩টি ম্যাচ' : 'Top 3 Matches For You') + '</div>' +
                        picks.map(function (item, idx) {
                            return '<div class="rx-ux-quiz-card">' +
                                (item.image ? '<img class="rx-ux-quiz-img" src="' + esc(item.image) + '" alt="">' : '<div class="rx-ux-quiz-img"></div>') +
                                '<div style="flex:1;min-width:0;">' +
                                    '<span class="rx-ux-match">' + item.match_pct + '% Match</span>' +
                                    '<div style="font-size:13px;font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(item.name) + '</div>' +
                                    '<div style="font-size:14px;font-weight:800;color:var(--primary,#8b1a1a);">৳' + item.price + '</div>' +
                                '</div>' +
                                '<div style="display:flex;flex-direction:column;gap:5px;">' +
                                    '<button type="button" class="rx-ux-btn rx-ux-btn-brand" style="padding:6px 10px;font-size:11.5px;" data-add="' + idx + '">+ Cart</button>' +
                                    '<a class="rx-ux-btn" style="padding:5px 10px;font-size:11.5px;" href="/product?id=' + esc(item.id) + '">' + (isBn ? 'দেখুন' : 'View') + '</a>' +
                                '</div>' +
                            '</div>';
                        }).join('') +
                        '<div class="rx-ux-row">' +
                            '<button type="button" class="rx-ux-btn" id="rxUxQuizShareBtn">' + (isBn ? 'শেয়ার কার্ড' : 'Share Picks') + '</button>' +
                            '<button type="button" class="rx-ux-btn rx-ux-btn-pri" id="rxUxQuizRetryBtn">' + (isBn ? 'আবার খুঁজুন' : 'Try Again') + '</button>' +
                        '</div>';

                    body.querySelectorAll('[data-add]').forEach(function (b) {
                        b.addEventListener('click', function () {
                            var it = picks[Number(b.getAttribute('data-add'))];
                            if (typeof window.RX_OPEN_VARIANT_PICKER === 'function') {
                                window.RX_OPEN_VARIANT_PICKER(it.product, {
                                    mode: 'cart',
                                    onConfirm: function (choice) {
                                        var key = (typeof CONFIG !== 'undefined' && CONFIG.CART_KEY) || 'fbr_cart';
                                        var cart = [];
                                        try { cart = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) {}
                                        var cKey = it.id + '-' + (choice.color || '') + '-' + (choice.size || '');
                                        var ex = cart.find(function (c) { return c.key === cKey; });
                                        var qty = Number(choice.quantity || 1);
                                        if (ex) ex.quantity += qty;
                                        else cart.push({ key: cKey, productId: it.id, productName: it.name, price: choice.price, color: choice.color || '', size: choice.size || '', quantity: qty, image: choice.image || it.image || '' });
                                        localStorage.setItem(key, JSON.stringify(cart));
                                        if (typeof window.updateCartBadge === 'function') window.updateCartBadge();
                                        flyToCart(b, choice.image || it.image);
                                        haptic('success');
                                    }
                                });
                            } else {
                                window.location.href = '/product?id=' + encodeURIComponent(it.id);
                            }
                        });
                    });
                    body.querySelector('#rxUxQuizShareBtn').addEventListener('click', function () {
                        var ids = picks.map(function (x) { return x.id; }).join(',');
                        openShareStudio({
                            mode: 'picks',
                            title: isBn ? 'আমার সেরা ম্যাচ' : 'My Top Matches',
                            products: picks.map(function (x) { return x.product; }),
                            url: window.location.origin + '/shop?ai_picks=' + encodeURIComponent(ids)
                        });
                    });
                    body.querySelector('#rxUxQuizRetryBtn').addEventListener('click', function () {
                        state.step = 1; render();
                    });
                }
            }
        }

        bd.addEventListener('click', function () { bd.remove(); });
        bd.querySelector('.rx-ux-close').addEventListener('click', function () { bd.remove(); });
        document.body.appendChild(bd);
        render();
    }

    // ─── 5. Installable PWA + Dynamic Brand Manifest + Offline Banner ────────
    function initPwa() {
        ensureStyles();
        // Dynamic manifest Blob hydrated strictly from live store settings (zero hardcoded brand)
        function injectManifest() {
            var meta = getStoreMeta();
            var icons = [];
            if (meta.logoUrl) {
                icons.push({ src: meta.logoUrl, sizes: '192x192', type: 'image/png', purpose: 'any' });
                icons.push({ src: meta.logoUrl, sizes: '512x512', type: 'image/png', purpose: 'any' });
            }
            var manifest = {
                name: meta.name,
                short_name: meta.name.slice(0, 14),
                start_url: '/',
                display: 'standalone',
                background_color: '#ffffff',
                theme_color: meta.primary || '#8b1a1a',
                icons: icons
            };
            var blob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
            var url = URL.createObjectURL(blob);
            var link = document.querySelector('link[rel="manifest"]');
            if (!link) {
                link = document.createElement('link');
                link.rel = 'manifest';
                document.head.appendChild(link);
            }
            link.href = url;
        }
        injectManifest();
        window.addEventListener('rx:settings-ready', injectManifest);

        if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
            navigator.serviceWorker.register('/sw.js').catch(function () {});
        }

        // Offline banner
        var bar = document.createElement('div');
        bar.className = 'rx-ux-offline';
        bar.textContent = getLang() === 'bn' ? 'অফলাইন মোড — ক্যাশ করা ক্যাটালগ দেখছেন' : 'Offline Mode — Browsing Cached Catalog';
        document.body.appendChild(bar);
        function syncOnline() { bar.style.display = navigator.onLine ? 'none' : 'block'; }
        window.addEventListener('online', syncOnline);
        window.addEventListener('offline', syncOnline);
        syncOnline();

        // Install App pill
        window.addEventListener('beforeinstallprompt', function (e) {
            e.preventDefault();
            _deferredInstallPrompt = e;
            try { if (sessionStorage.getItem('rx_pwa_dismissed') === '1') return; } catch (err) {}
            if (document.getElementById('rxUxInstallPill')) return;
            var pill = document.createElement('div');
            pill.id = 'rxUxInstallPill';
            pill.className = 'rx-ux-install';
            pill.innerHTML = '<span>' + (getLang() === 'bn' ? '📲 অ্যাপ ইনস্টল করুন' : '📲 Install App') + '</span>' +
                '<button type="button" class="rx-ux-install-x" aria-label="Dismiss">&times;</button>';
            pill.addEventListener('click', function (ev) {
                if (ev.target && ev.target.classList.contains('rx-ux-install-x')) {
                    ev.stopPropagation();
                    try { sessionStorage.setItem('rx_pwa_dismissed', '1'); } catch (err) {}
                    pill.remove();
                    return;
                }
                if (_deferredInstallPrompt) {
                    _deferredInstallPrompt.prompt();
                    _deferredInstallPrompt.userChoice.finally(function () { pill.remove(); _deferredInstallPrompt = null; });
                }
            });
            document.body.appendChild(pill);
        });
    }

    // ─── 6. Fly-to-Cart + Haptic Feedback + Confetti ─────────────────────────
    function haptic(type) {
        try {
            if (!navigator.vibrate) return;
            if (type === 'success') navigator.vibrate([18, 40, 28]);
            else navigator.vibrate(16);
        } catch (e) {}
    }

    function flyToCart(sourceEl, imgUrl) {
        try {
            ensureStyles();
            var target = document.querySelector('#cartBadge, .cart-badge-v3, #shopMbCartBadge, .v3-mb-nav a[href="/cart"], .shop-mb-nav a[href="/cart"], .cart-btn');
            if (!target) return;
            var tRect = target.getBoundingClientRect();
            var sRect = (sourceEl && sourceEl.getBoundingClientRect) ? sourceEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 44, height: 44 };

            var fly = document.createElement(imgUrl ? 'img' : 'div');
            if (imgUrl) fly.src = imgUrl;
            else fly.style.background = 'var(--primary,#8b1a1a)';
            fly.className = 'rx-ux-fly-img';
            fly.style.left = (sRect.left + sRect.width / 2 - 28) + 'px';
            fly.style.top = (sRect.top + sRect.height / 2 - 28) + 'px';
            fly.style.width = '56px';
            fly.style.height = '56px';
            document.body.appendChild(fly);

            requestAnimationFrame(function () {
                var dx = (tRect.left + tRect.width / 2) - (sRect.left + sRect.width / 2);
                var dy = (tRect.top + tRect.height / 2) - (sRect.top + sRect.height / 2);
                fly.style.transform = 'translate(' + dx + 'px, ' + dy + 'px) scale(0.28)';
                fly.style.opacity = '0.2';
            });
            setTimeout(function () {
                fly.remove();
                target.classList.remove('rx-ux-cart-pop');
                void target.offsetWidth;
                target.classList.add('rx-ux-cart-pop');
            }, 700);
        } catch (e) {}
    }

    function confetti() {
        try {
            var cv = document.createElement('canvas');
            cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:10140;';
            cv.width = window.innerWidth;
            cv.height = window.innerHeight;
            document.body.appendChild(cv);
            var ctx = cv.getContext('2d');
            var colors = ['#8b1a1a', '#f59e0b', '#10b981', '#3b82f6', '#ec4899', '#fbbf24'];
            var pieces = [];
            for (var i = 0; i < 85; i++) {
                pieces.push({
                    x: Math.random() * cv.width,
                    y: -20 - Math.random() * 140,
                    w: 6 + Math.random() * 6,
                    h: 8 + Math.random() * 8,
                    vx: (Math.random() - 0.5) * 4,
                    vy: 3 + Math.random() * 4.5,
                    rot: Math.random() * Math.PI,
                    vr: (Math.random() - 0.5) * 0.25,
                    c: colors[i % colors.length]
                });
            }
            var start = performance.now();
            function tick(now) {
                if (now - start > 2300) { cv.remove(); return; }
                ctx.clearRect(0, 0, cv.width, cv.height);
                pieces.forEach(function (p) {
                    p.x += p.vx; p.y += p.vy; p.rot += p.vr;
                    ctx.save();
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.rot);
                    ctx.fillStyle = p.c;
                    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
                    ctx.restore();
                });
                requestAnimationFrame(tick);
            }
            requestAnimationFrame(tick);
        } catch (e) {}
    }

    window.RX_UX = {
        __loaded: true,
        drawBrandedQr: drawBrandedQr,
        openQrOnlyModal: openQrOnlyModal,
        openShareStudio: openShareStudio,
        calculateSizeFit: calculateSizeFit,
        openSizeFitModal: openSizeFitModal,
        scoreProductFinder: scoreProductFinder,
        openProductFinderModal: openProductFinderModal,
        flyToCart: flyToCart,
        haptic: haptic,
        confetti: confetti
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPwa);
    } else {
        initPwa();
    }
})();
