/**
 * Shared Quick Variant Picker Popup + Main-First Image Helper + 5s Auto Card Slideshow
 * - Always keeps Photos & Videos gallery_images FIRST, color variant photos AFTER.
 * - Opens a clean variant selector popup (no name/phone fields) when Add to Cart is clicked
 *   on Home, Shop, or Checkout Add-Once products that have color/size choices.
 * - Smoothly cycles multi-photo product cards every 5 seconds.
 */
(function () {
    'use strict';

    function safeJson(val, fallback) {
        if (val === null || val === undefined || val === '') return fallback;
        if (typeof val !== 'string') return val;
        try { return JSON.parse(val); } catch (e) { return fallback; }
    }

    function normalizeVariants(raw) {
        var arr = safeJson(raw, []);
        if (!Array.isArray(arr)) return [];
        return arr.map(function (v) {
            var colorName = String(v && (v.colorName || v.color) || 'Default');
            var colorHex = String(v && (v.colorHex || v.hex) || '#334155');
            var imageUrl = String(v && (v.imageUrl || v.image) || '').trim();
            var sizes = [];
            if (Array.isArray(v && v.sizes)) {
                sizes = v.sizes.map(function (s) {
                    return {
                        size: String(s && s.size || 'Std'),
                        stock: s && s.stock !== undefined && s.stock !== '' ? Number(s.stock) : 99,
                        extraPrice: Number(s && s.extraPrice || 0)
                    };
                });
            } else if (v && v.sizes && typeof v.sizes === 'object') {
                Object.keys(v.sizes).forEach(function (k) {
                    sizes.push({
                        size: String(k),
                        stock: Number(v.sizes[k] || 0),
                        extraPrice: Number((v.extraPrices && v.extraPrices[k]) || 0)
                    });
                });
            }
            return { colorName: colorName, colorHex: colorHex, imageUrl: imageUrl, sizes: sizes };
        });
    }

    // Main-first ordering: gallery_images (Photos & Videos cover) ALWAYS precede color variant photos
    window.RX_GET_PRODUCT_IMAGES = function (product) {
        if (!product) return [];
        var list = [];
        var gallery = safeJson(product.gallery_images, []);
        if (Array.isArray(gallery)) {
            gallery.forEach(function (u) {
                var s = String(u || '').trim();
                if (s && list.indexOf(s) === -1) list.push(s);
            });
        }
        var variants = normalizeVariants(product.variants);
        variants.forEach(function (v) {
            if (v.imageUrl && list.indexOf(v.imageUrl) === -1) {
                list.push(v.imageUrl);
            }
        });
        return list;
    };

    window.RX_SLIDES_ATTR = function (product) {
        var imgs = window.RX_GET_PRODUCT_IMAGES(product);
        if (imgs.length <= 1) return '';
        var thumbs = imgs.slice(0, 8).map(function (u) {
            return (typeof window.getImgThumb === 'function') ? window.getImgThumb(u) : u;
        });
        var encoded = JSON.stringify(thumbs).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        return ' data-rx-slides="' + encoded + '"';
    };

    function hasSelectableVariants(variants) {
        if (!variants || !variants.length) return false;
        if (variants.length > 1) return true;
        var v0 = variants[0];
        if (v0.sizes && v0.sizes.length > 1) return true;
        if (v0.colorName && v0.colorName.toLowerCase() !== 'default') return true;
        if (v0.sizes && v0.sizes.length === 1 && v0.sizes[0].size && v0.sizes[0].size.toLowerCase() !== 'std') return true;
        return false;
    }

    function ensureStyles() {
        if (document.getElementById('rxVariantModalStyles')) return;
        var st = document.createElement('style');
        st.id = 'rxVariantModalStyles';
        st.textContent = [
            'img[data-rx-slides] { transition: opacity 0.3s ease; }',
            'img[data-rx-slides].rx-fading { opacity: 0.25; }',
            '.rx-vm-backdrop {',
            '  position: fixed; inset: 0; z-index: 10050;',
            '  background: rgba(15, 23, 42, 0.56); backdrop-filter: blur(4px);',
            '  display: flex; align-items: flex-end; justify-content: center; padding: 0;',
            '  animation: rxVmFade 0.18s ease;',
            '}',
            '@media (min-width: 640px) {',
            '  .rx-vm-backdrop { align-items: center; padding: 16px; }',
            '}',
            '@keyframes rxVmFade { from { opacity: 0; } to { opacity: 1; } }',
            '.rx-vm-card {',
            '  width: 100%; max-width: 440px; max-height: 90vh; overflow-y: auto;',
            '  background: #ffffff; color: #111827;',
            '  border-radius: 20px 20px 0 0; padding: 18px 18px 22px;',
            '  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.28);',
            '  position: relative; font-family: inherit;',
            '}',
            '@media (min-width: 640px) {',
            '  .rx-vm-card { border-radius: 20px; padding: 20px; }',
            '}',
            '.rx-vm-close {',
            '  position: absolute; top: 12px; right: 12px; width: 32px; height: 32px;',
            '  border-radius: 999px; border: 1px solid #e5e7eb; background: #f8fafc;',
            '  color: #374151; font-size: 16px; font-weight: 700; cursor: pointer;',
            '  display: flex; align-items: center; justify-content: center;',
            '}',
            '.rx-vm-head { display: flex; gap: 14px; align-items: center; padding-right: 34px; margin-bottom: 14px; }',
            '.rx-vm-preview {',
            '  width: 82px; height: 82px; border-radius: 12px; object-fit: cover;',
            '  border: 1px solid #e5e7eb; background: #f3f4f6; flex-shrink: 0;',
            '  transition: opacity 0.25s ease;',
            '}',
            '.rx-vm-title { font-size: 15px; font-weight: 700; line-height: 1.3; margin-bottom: 4px; color: #111827; }',
            '.rx-vm-price { font-size: 18px; font-weight: 800; color: var(--primary, #8b1a1a); }',
            '.rx-vm-old { font-size: 12.5px; color: #9ca3af; text-decoration: line-through; margin-left: 6px; font-weight: 500; }',
            '.rx-vm-label { font-size: 12.5px; font-weight: 700; color: #374151; margin: 12px 0 7px; display: flex; justify-content: space-between; }',
            '.rx-vm-row { display: flex; flex-wrap: wrap; gap: 8px; }',
            '.rx-vm-chip {',
            '  display: inline-flex; align-items: center; gap: 6px;',
            '  padding: 7px 12px; border-radius: 10px; font-size: 12.5px; font-weight: 600;',
            '  border: 1.5px solid #e2e8f0; background: #f8fafc; color: #1f2937; cursor: pointer;',
            '  transition: all 0.14s ease;',
            '}',
            '.rx-vm-chip.active {',
            '  border-color: var(--primary, #8b1a1a);',
            '  background: rgba(139, 26, 26, 0.08);',
            '  color: var(--primary, #8b1a1a);',
            '}',
            '.rx-vm-chip:disabled { opacity: 0.4; cursor: not-allowed; text-decoration: line-through; }',
            '.rx-vm-dot { width: 13px; height: 13px; border-radius: 999px; border: 1px solid rgba(0,0,0,0.18); flex-shrink: 0; }',
            '.rx-vm-cthumb { width: 26px; height: 26px; border-radius: 6px; object-fit: cover; border: 1px solid rgba(0,0,0,0.12); flex-shrink: 0; background: #e5e7eb; }',
            '.rx-vm-strip { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; margin: -4px 0 10px; }',
            '.rx-vm-strip img { width: 46px; height: 46px; border-radius: 8px; object-fit: cover; border: 1.5px solid #e2e8f0; cursor: pointer; flex-shrink: 0; transition: border-color 0.14s ease; }',
            '.rx-vm-strip img.active { border-color: var(--primary, #8b1a1a); }',
            '.rx-vm-toast { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); z-index: 10080; background: #0f172a; color: #fff; padding: 10px 18px; border-radius: 999px; font-size: 13px; font-weight: 700; box-shadow: 0 10px 26px rgba(0,0,0,0.28); animation: rxVmFade 0.18s ease; white-space: nowrap; }',
            '.rx-vm-qty-row { display: flex; align-items: center; justify-content: space-between; margin-top: 14px; padding-top: 12px; border-top: 1px solid #f1f5f9; }',
            '.rx-vm-qty { display: inline-flex; align-items: center; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; }',
            '.rx-vm-qty button { width: 34px; height: 32px; border: 0; background: #f8fafc; font-size: 16px; font-weight: 700; cursor: pointer; color: #111827; }',
            '.rx-vm-qty span { min-width: 34px; text-align: center; font-size: 13.5px; font-weight: 700; }',
            '.rx-vm-actions { display: flex; gap: 10px; margin-top: 16px; }',
            '.rx-vm-submit {',
            '  flex: 1; padding: 12px 16px; border: 0; border-radius: 12px;',
            '  background: var(--primary, #8b1a1a); color: #fff; font-size: 14px; font-weight: 700; cursor: pointer;',
            '}',
            '.rx-vm-link {',
            '  padding: 12px 14px; border-radius: 12px; border: 1px solid #e2e8f0;',
            '  background: #fff; color: #374151; font-size: 13px; font-weight: 600; text-decoration: none; white-space: nowrap;',
            '}'
        ].join('\n');
        document.head.appendChild(st);
    }

    /**
     * Open variant selector modal (color, size, qty only — no customer form fields).
     * If a product has no meaningful variants and opts.forceModal is false, calls onConfirm directly.
     */
    window.RX_OPEN_VARIANT_PICKER = function (product, opts) {
        if (!product) return;
        opts = opts || {};
        var onConfirm = typeof opts.onConfirm === 'function' ? opts.onConfirm : function () {};
        var mode = opts.mode || 'cart'; // 'cart' | 'add_once'
        var variants = normalizeVariants(product.variants);
        var images = window.RX_GET_PRODUCT_IMAGES(product);
        var basePrice = Number(product.base_price || product.price || 0);
        var flashDisc = Number(product.flash_sale_price || 0);
        var saleBase = flashDisc > 0 ? Math.max(0, basePrice - flashDisc) : basePrice;

        // Always open the Quick Variant Popup for Add-to-Cart so customer sees photo, name, price,
        // colors/variant photos, sizes, and quantity before confirming (even on simple products).
        var shouldSkipModal = (mode === 'add_once') ? (!hasSelectableVariants(variants) && !opts.forceModal) : Boolean(opts.skipModalIfSimple && !hasSelectableVariants(variants));
        if (shouldSkipModal) {
            var vDef = variants[0];
            var defImg = images[0] || (vDef && vDef.imageUrl) || '';
            var thumb = (typeof window.getImgThumb === 'function') ? window.getImgThumb(defImg) : defImg;
            var defExtra = (vDef && vDef.sizes && vDef.sizes[0]) ? (vDef.sizes[0].extraPrice || 0) : 0;
            onConfirm({
                product: product,
                color: vDef ? vDef.colorName : '',
                size: (vDef && vDef.sizes && vDef.sizes[0]) ? vDef.sizes[0].size : '',
                price: saleBase + defExtra,
                quantity: 1,
                image: thumb
            });
            return;
        }

        ensureStyles();
        var old = document.getElementById('rxVariantModal');
        if (old) old.remove();

        var isBn = (typeof window.RX_GET_LANG === 'function' && window.RX_GET_LANG() === 'bn');
        var vIdx = 0;
        var sIdx = 0;
        var qty = 1;
        var slideTimer = null;
        var slidePos = 0;
        var userPickedColor = false;

        function currentExtra() {
            var v = variants[vIdx];
            if (!v || !v.sizes || !v.sizes[sIdx]) return 0;
            return Number(v.sizes[sIdx].extraPrice || 0);
        }

        function currentPrice() {
            return Math.max(0, saleBase + currentExtra());
        }

        function currentPreviewImg() {
            var v = variants[vIdx];
            if (userPickedColor && v && v.imageUrl) return v.imageUrl;
            return images[slidePos] || (v && v.imageUrl) || '';
        }

        function closeModal() {
            if (slideTimer) { clearInterval(slideTimer); slideTimer = null; }
            var el = document.getElementById('rxVariantModal');
            if (el) el.remove();
        }

        var backdrop = document.createElement('div');
        backdrop.id = 'rxVariantModal';
        backdrop.className = 'rx-vm-backdrop';
        backdrop.innerHTML =
            '<div class="rx-vm-card" role="dialog" aria-modal="true">' +
                '<button type="button" class="rx-vm-close" aria-label="Close">×</button>' +
                '<div class="rx-vm-head">' +
                    '<img id="rxVmPreview" class="rx-vm-preview" src="" alt="" />' +
                    '<div style="min-width:0;">' +
                        '<div class="rx-vm-title" id="rxVmTitle"></div>' +
                        '<div>' +
                            '<span class="rx-vm-price" id="rxVmPrice"></span>' +
                            (flashDisc > 0 ? '<span class="rx-vm-old">৳' + basePrice + '</span>' : '') +
                        '</div>' +
                    '</div>' +
                '</div>' +
                '<div id="rxVmStripWrap"></div>' +
                '<div id="rxVmColorsWrap"></div>' +
                '<div id="rxVmSizesWrap"></div>' +
                (mode === 'cart'
                    ? '<div class="rx-vm-qty-row">' +
                        '<span style="font-size:13px;font-weight:700;color:#374151;">' + (isBn ? 'পরিমাণ' : 'Quantity') + '</span>' +
                        '<div class="rx-vm-qty">' +
                            '<button type="button" id="rxVmQtyDec">−</button>' +
                            '<span id="rxVmQtyVal">1</span>' +
                            '<button type="button" id="rxVmQtyInc">+</button>' +
                        '</div>' +
                      '</div>'
                    : '') +
                '<div class="rx-vm-actions">' +
                    '<button type="button" class="rx-vm-submit" id="rxVmConfirm">' +
                        (mode === 'add_once'
                            ? (isBn ? 'অর্ডারে যুক্ত করুন' : 'Add to Order')
                            : (isBn ? 'কার্টে যোগ করুন' : 'Add to Cart')) +
                    '</button>' +
                    (mode === 'cart'
                        ? '<a class="rx-vm-link" href="/product?id=' + encodeURIComponent(product.id) + '">' + (isBn ? 'বিস্তারিত' : 'Details') + '</a>'
                        : '') +
                '</div>' +
            '</div>';

        document.body.appendChild(backdrop);
        backdrop.querySelector('#rxVmTitle').textContent = product.name || '';
        backdrop.querySelector('.rx-vm-close').addEventListener('click', closeModal);
        backdrop.addEventListener('click', function (ev) { if (ev.target === backdrop) closeModal(); });

        function renderState() {
            var pImg = backdrop.querySelector('#rxVmPreview');
            var rawSrc = currentPreviewImg();
            var thumb = (typeof window.getImgThumb === 'function') ? window.getImgThumb(rawSrc) : rawSrc;
            if (thumb) { pImg.src = thumb; pImg.style.display = 'block'; }
            else { pImg.style.display = 'none'; }

            backdrop.querySelector('#rxVmPrice').textContent = '৳' + currentPrice();

            // Photo thumbnail strip (shows main gallery + variant photos inside popup)
            var stripWrap = backdrop.querySelector('#rxVmStripWrap');
            if (stripWrap && images.length > 1) {
                stripWrap.innerHTML = '<div class="rx-vm-strip">' + images.slice(0, 8).map(function (u, idx) {
                    var tu = (typeof window.getImgThumb === 'function') ? window.getImgThumb(u) : u;
                    var isAct = (!userPickedColor && idx === slidePos) || (userPickedColor && variants[vIdx] && variants[vIdx].imageUrl === u);
                    return '<img src="' + String(tu).replace(/"/g, '&quot;') + '" data-pidx="' + idx + '" class="' + (isAct ? 'active' : '') + '" alt="" />';
                }).join('') + '</div>';
                stripWrap.querySelectorAll('[data-pidx]').forEach(function (im) {
                    im.addEventListener('click', function () {
                        slidePos = Number(im.getAttribute('data-pidx'));
                        userPickedColor = false;
                        renderState();
                    });
                });
            } else if (stripWrap) {
                stripWrap.innerHTML = '';
            }

            // Colors (with color variant photo thumbnail when available)
            var cw = backdrop.querySelector('#rxVmColorsWrap');
            if (variants.length) {
                cw.innerHTML =
                    '<div class="rx-vm-label"><span>' + (isBn ? 'কালার / ভ্যারিয়েন্ট' : 'Color / Variant') + '</span>' +
                    '<span style="color:var(--primary,#8b1a1a);">' + String(variants[vIdx].colorName || '') + '</span></div>' +
                    '<div class="rx-vm-row">' +
                    variants.map(function (v, i) {
                        var active = i === vIdx ? ' active' : '';
                        var cThumbUrl = v.imageUrl ? ((typeof window.getImgThumb === 'function') ? window.getImgThumb(v.imageUrl) : v.imageUrl) : '';
                        var thumbHtml = cThumbUrl
                            ? '<img class="rx-vm-cthumb" src="' + String(cThumbUrl).replace(/"/g, '&quot;') + '" alt="" />'
                            : '<span class="rx-vm-dot" style="background:' + String(v.colorHex || '#334155') + ';"></span>';
                        return '<button type="button" class="rx-vm-chip' + active + '" data-vidx="' + i + '">' +
                            thumbHtml +
                            '<span>' + String(v.colorName || 'Variant') + '</span>' +
                        '</button>';
                    }).join('') +
                    '</div>';
                cw.querySelectorAll('[data-vidx]').forEach(function (b) {
                    b.addEventListener('click', function () {
                        vIdx = Number(b.getAttribute('data-vidx'));
                        userPickedColor = true;
                        var nextSizes = variants[vIdx].sizes || [];
                        var firstAvail = nextSizes.findIndex(function (s) { return s.stock > 0; });
                        sIdx = firstAvail >= 0 ? firstAvail : 0;
                        renderState();
                    });
                });
            } else {
                cw.innerHTML = '';
            }

            // Sizes
            var sw = backdrop.querySelector('#rxVmSizesWrap');
            var sizes = (variants[vIdx] && variants[vIdx].sizes) ? variants[vIdx].sizes : [];
            if (sizes.length) {
                var activeSize = sizes[sIdx] || sizes[0];
                sw.innerHTML =
                    '<div class="rx-vm-label"><span>' + (isBn ? 'সাইজ' : 'Size') + '</span>' +
                    '<span style="color:var(--primary,#8b1a1a);">' + String(activeSize.size || '') + '</span></div>' +
                    '<div class="rx-vm-row">' +
                    sizes.map(function (s, i) {
                        var active = i === sIdx ? ' active' : '';
                        var dis = s.stock <= 0 ? ' disabled' : '';
                        var extra = s.extraPrice > 0 ? ' (+৳' + s.extraPrice + ')' : '';
                        return '<button type="button" class="rx-vm-chip' + active + '" data-sidx="' + i + '"' + dis + '>' +
                            String(s.size) + extra +
                        '</button>';
                    }).join('') +
                    '</div>';
                sw.querySelectorAll('[data-sidx]').forEach(function (b) {
                    b.addEventListener('click', function () {
                        sIdx = Number(b.getAttribute('data-sidx'));
                        renderState();
                    });
                });
            } else {
                sw.innerHTML = '';
            }

            var qVal = backdrop.querySelector('#rxVmQtyVal');
            if (qVal) qVal.textContent = String(qty);
        }

        if (mode === 'cart') {
            backdrop.querySelector('#rxVmQtyDec').addEventListener('click', function () {
                if (qty > 1) { qty--; renderState(); }
            });
            backdrop.querySelector('#rxVmQtyInc').addEventListener('click', function () {
                qty++; renderState();
            });
        }

        var confirmBtn = backdrop.querySelector('#rxVmConfirm');
        confirmBtn.addEventListener('click', function () {
            var v = variants[vIdx];
            var sz = (v && v.sizes && v.sizes[sIdx]) ? v.sizes[sIdx] : null;
            var chosenImg = (v && v.imageUrl) || images[0] || '';
            var thumb = (typeof window.getImgThumb === 'function') ? window.getImgThumb(chosenImg) : chosenImg;
            if (window.RX_UX) {
                window.RX_UX.flyToCart(confirmBtn, thumb);
                window.RX_UX.haptic('success');
            }
            closeModal();
            onConfirm({
                product: product,
                color: v ? v.colorName : '',
                size: sz ? sz.size : '',
                price: currentPrice(),
                quantity: qty,
                image: thumb
            });
        });

        renderState();

        // Auto-cycle preview photo every 5s until customer clicks a specific color swatch
        if (images.length > 1) {
            slideTimer = setInterval(function () {
                if (userPickedColor || document.hidden) return;
                slidePos = (slidePos + 1) % images.length;
                var pImg = backdrop.querySelector('#rxVmPreview');
                if (!pImg) return;
                pImg.classList.add('rx-fading');
                setTimeout(function () {
                    var src = (typeof window.getImgThumb === 'function') ? window.getImgThumb(images[slidePos]) : images[slidePos];
                    pImg.src = src;
                    pImg.classList.remove('rx-fading');
                }, 160);
            }, 5000);
        }
    };

    // Single lightweight 5-second slideshow driver for all product cards across Home/Shop/Checkout
    window.RX_INIT_CARD_SLIDESHOW = function () {
        ensureStyles();
        if (window.__rxCardSlideTimer) return;
        window.__rxCardSlideTimer = setInterval(function () {
            if (document.hidden) return;
            var imgs = document.querySelectorAll('img[data-rx-slides]');
            for (var i = 0; i < imgs.length; i++) {
                var img = imgs[i];
                var parent = img.closest ? img.closest('a, .add-once-card, .v3-card, .product-card') : null;
                if (parent && parent.matches && parent.matches(':hover')) continue;
                var slides = safeJson(img.getAttribute('data-rx-slides'), []);
                if (!Array.isArray(slides) || slides.length <= 1) continue;
                var idx = (Number(img.getAttribute('data-rx-sidx') || 0) + 1) % slides.length;
                img.setAttribute('data-rx-sidx', String(idx));
                (function (el, nextUrl) {
                    el.classList.add('rx-fading');
                    setTimeout(function () {
                        el.src = nextUrl;
                        el.classList.remove('rx-fading');
                    }, 180);
                })(img, slides[idx]);
            }
        }, 5000);
    };

    function showVmToast(name) {
        var old = document.querySelector('.rx-vm-toast');
        if (old) old.remove();
        var isBn = (typeof window.RX_GET_LANG === 'function' && window.RX_GET_LANG() === 'bn');
        var el = document.createElement('div');
        el.className = 'rx-vm-toast';
        el.textContent = isBn ? ('✓ কার্টে যোগ হয়েছে: ' + String(name || '').slice(0, 28)) : ('✓ Added to cart: ' + String(name || '').slice(0, 28));
        document.body.appendChild(el);
        setTimeout(function () { if (el.parentNode) el.remove(); }, 2200);
    }

    function defaultCommitToCart(choice) {
        var p = choice && choice.product;
        if (!p) return;
        var cartKey = (typeof CONFIG !== 'undefined' && CONFIG.CART_KEY) ? CONFIG.CART_KEY : 'fbr_cart';
        var cart = safeJson(localStorage.getItem(cartKey), []);
        if (!Array.isArray(cart)) cart = [];
        var qty = Math.max(1, Number(choice.quantity || 1));
        var key = String(p.id) + '-' + String(choice.color || '') + '-' + String(choice.size || '');
        var existing = cart.find(function (i) { return i.key === key; });
        if (existing) existing.quantity = (Number(existing.quantity) || 1) + qty;
        else {
            cart.push({
                key: key,
                productId: p.id,
                productName: p.name,
                sku: p.sku || '',
                price: Number(choice.price || 0),
                color: choice.color || '',
                size: choice.size || '',
                quantity: qty,
                image: choice.image || '',
                product_url: '/product?id=' + encodeURIComponent(p.id)
            });
        }
        try { localStorage.setItem(cartKey, JSON.stringify(cart)); } catch (e) {}
        try { if (typeof window.updateCartBadge === 'function') window.updateCartBadge(); } catch (e) {}
        if (typeof window.showCartToast === 'function') window.showCartToast(p.name);
        else showVmToast(p.name);
        try {
            if (typeof window.fireTrackingEvent === 'function') {
                window.fireTrackingEvent('AddToCart', { content_ids: [p.id], content_name: p.name, currency: 'BDT', value: Number(choice.price || 0) * qty });
            }
        } catch (e) {}
    }

    function resolveProductById(pid) {
        if (!pid) return null;
        var target = String(pid);
        if (Array.isArray(window.allProducts)) {
            var found = window.allProducts.find(function (p) { return String(p.id) === target; });
            if (found) return found;
        }
        try {
            var slug = (window.BRAND && window.BRAND.slug) ? window.BRAND.slug : 'main';
            var raw = sessionStorage.getItem('__fbr_master_json_5m_' + slug) || localStorage.getItem('__fbr_master_json_5m_' + slug) || '';
            if (raw) {
                var parsed = JSON.parse(raw);
                var list = parsed && parsed.data && Array.isArray(parsed.data.products) ? parsed.data.products : [];
                var f2 = list.find(function (p) { return String(p.id) === target; });
                if (f2) return f2;
            }
        } catch (e) {}
        return null;
    }

    function extractProductIdFromCard(card) {
        if (!card) return '';
        var dId = card.getAttribute('data-product-id') || card.getAttribute('data-id');
        if (dId) return dId;
        var href = card.getAttribute('href') || '';
        if (!href) {
            var a = card.querySelector && card.querySelector('a[href*="/product?id="], a[href*="product.html?id="]');
            if (a) href = a.getAttribute('href') || '';
        }
        if (href) {
            var m = /[?&]id=([^&#]+)/.exec(href);
            if (m) return decodeURIComponent(m[1]);
        }
        var addBtn = card.querySelector && card.querySelector('[onclick*="quickAddToCart"]');
        if (addBtn) {
            var oc = addBtn.getAttribute('onclick') || '';
            var m2 = /quickAddToCart\([^,]+,\s*['"]([^'"]+)['"]/.exec(oc);
            if (m2) return m2[1];
        }
        return '';
    }

    // Global 450ms Long-Press on any product card across Home/Shop/Product/Cart opens the Quick Variant Popup.
    function initCardLongPress() {
        if (window.__rxCardLpBound) return;
        window.__rxCardLpBound = true;
        var lpTimer = null;
        var startX = 0;
        var startY = 0;
        var firedLongPress = false;

        function cancelLp() {
            if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
        }

        function onDown(ev) {
            if (ev.button !== undefined && ev.button !== 0) return;
            var target = ev.target;
            if (!target || !target.closest) return;
            if (target.closest('#rxVariantModal, #rxAiPanel, #rxSupportDockRoot, button, input, select, textarea')) return;
            var card = target.closest('.product-card, .v3-card, .v3-mega-card, a[href*="/product?id="], a[href*="product.html?id="]');
            if (!card) return;
            var pid = extractProductIdFromCard(card);
            if (!pid) return;
            var pt = (ev.touches && ev.touches[0]) ? ev.touches[0] : ev;
            startX = pt.clientX || 0;
            startY = pt.clientY || 0;
            firedLongPress = false;
            cancelLp();
            lpTimer = setTimeout(function () {
                var prod = resolveProductById(pid);
                if (!prod) return;
                firedLongPress = true;
                try { if (navigator.vibrate) navigator.vibrate(18); } catch (e) {}
                window.RX_OPEN_VARIANT_PICKER(prod, { mode: 'cart', forceModal: true, onConfirm: defaultCommitToCart });
            }, 450);
        }

        function onMove(ev) {
            if (!lpTimer) return;
            var pt = (ev.touches && ev.touches[0]) ? ev.touches[0] : ev;
            if (Math.abs((pt.clientX || 0) - startX) > 10 || Math.abs((pt.clientY || 0) - startY) > 10) {
                cancelLp();
            }
        }

        document.addEventListener('pointerdown', onDown, { passive: true });
        document.addEventListener('pointermove', onMove, { passive: true });
        document.addEventListener('pointerup', cancelLp, { passive: true });
        document.addEventListener('pointercancel', cancelLp, { passive: true });
        document.addEventListener('touchstart', onDown, { passive: true });
        document.addEventListener('touchmove', onMove, { passive: true });
        document.addEventListener('touchend', cancelLp, { passive: true });
        document.addEventListener('touchcancel', cancelLp, { passive: true });
        // Suppress accidental link navigation immediately after a successful long-press.
        document.addEventListener('click', function (ev) {
            if (firedLongPress) {
                firedLongPress = false;
                ev.preventDefault();
                ev.stopPropagation();
            }
        }, true);
        // Suppress native context menu on mobile long-press over product cards.
        document.addEventListener('contextmenu', function (ev) {
            var card = ev.target && ev.target.closest ? ev.target.closest('.product-card, .v3-card, .v3-mega-card, a[href*="/product?id="]') : null;
            if (card && extractProductIdFromCard(card)) ev.preventDefault();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            window.RX_INIT_CARD_SLIDESHOW();
            initCardLongPress();
        });
    } else {
        window.RX_INIT_CARD_SLIDESHOW();
        initCardLongPress();
    }
})();
