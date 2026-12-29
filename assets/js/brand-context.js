// ============================================================
// Ranonex Multi-Brand Frontend Context & Interceptor (brand-context.js)
// Automatically handles:
// 1. Detecting current brand from window.__BRAND__ or URL pathname
// 2. Appending ?brand=<slug> to /api/public-data & /api/checkout-data fetches
// 3. Rewriting internal links (/shop, /product, /cart, /checkout, /track, /) to stay inside the brand
// 4. Switching main-site clicks on brand products (show_on_main=1) directly to /<brand>/product?id=...
// 5. Enriching shared cart (fbr_cart) & direct order items with brand_id, brand_slug, brand_name, selected
// 6. Rendering "Our Official Brands" co-promotion section on main site & "Official Ranonex Brand" badge on brand sites
// ============================================================

(function () {
    var RESERVED = {
        'api': 1, 'admin': 1, 'assets': 1, 'functions': 1, 'migrations': 1, 'scripts': 1,
        'supabase': 1, 'worker': 1, 'wp': 1, 'stup-site': 1, 'setup-site': 1, 'proxy-hosting': 1,
        'shop': 1, 'product': 1, 'cart': 1,
        'checkout': 1, 'track': 1, 'policies': 1, 'team': 1, 'profile': 1, 'login': 1,
        'register': 1, 'forgot-password': 1, 'success': 1, 'invoice': 1, 'offline': 1,
        '404': 1, 'fraud-chack': 1, 'full-page-demo': 1, 'hero-v2-demo': 1,
        'pricing-section': 1, 'premium_e_commerce_pricing': 1, 'appwrite-schema-builder': 1,
        // Public static/system routes must never be treated as multi-brand slugs (otherwise href="/" gets rewritten to /about/ or /about-website/)
        'about': 1, 'about-website': 1, 'return-policy': 1, 'benchmark-report': 1, 'audio': 1, 'theme-studio': 1, 'rx-flag-studio': 1,
        'sitemap.xml': 1, 'robots.txt': 1, 'favicon.ico': 1, 'sw.js': 1, 'index.html': 1
    };

    function detectBrandFromUrl() {
        var path = (window.location.pathname || '/').replace(/^\/+|\/+$/g, '');
        if (!path) return null;
        var first = path.split('/')[0].toLowerCase().replace(/\.html$/, '');
        if (!first || first.indexOf('.') !== -1 || RESERVED[first]) return null;
        return first;
    }

    var ssrBrand = window.__BRAND__ || null;
    var detectedSlug = (ssrBrand && ssrBrand.slug) ? ssrBrand.slug : detectBrandFromUrl();

    var BRAND = {
        id: (ssrBrand && ssrBrand.id) ? ssrBrand.id : null,
        slug: detectedSlug || '',
        name: (ssrBrand && ssrBrand.name) ? ssrBrand.name : '',
        tagline: (ssrBrand && ssrBrand.tagline) ? ssrBrand.tagline : '',
        logo_url: (ssrBrand && ssrBrand.logo_url) ? ssrBrand.logo_url : '',
        favicon_url: (ssrBrand && ssrBrand.favicon_url) ? ssrBrand.favicon_url : '',
        prefix: detectedSlug ? ('/' + detectedSlug) : '',
        main_store_name: (ssrBrand && ssrBrand.main_store_name) ? ssrBrand.main_store_name : 'Online Store',
        allBrands: [],
        productBrandMap: {}, // productId -> { brand_id, brand_slug, brand_name }

        isBrandSite: function () {
            return !!this.slug;
        },

        url: function (path) {
            if (!path) return this.prefix ? (this.prefix + '/') : '/';
            var clean = String(path).trim();
            if (clean === '/' || clean === 'index.html' || clean === '/index.html') {
                return this.prefix ? (this.prefix + '/') : '/';
            }
            if (clean.indexOf('http://') === 0 || clean.indexOf('https://') === 0 || clean.indexOf('mailto:') === 0 || clean.indexOf('tel:') === 0 || clean.indexOf('#') === 0) {
                return clean;
            }
            clean = clean.replace(/^\.\//, '/');
            if (clean.charAt(0) !== '/') clean = '/' + clean;
            clean = clean
                .replace(/^\/shop\.html\b/, '/shop')
                .replace(/^\/product\.html\b/, '/product')
                .replace(/^\/cart\.html\b/, '/cart')
                .replace(/^\/checkout\.html\b/, '/checkout')
                .replace(/^\/success\.html\b/, '/success')
                .replace(/^\/track\.html\b/, '/track')
                .replace(/^\/policies\.html\b/, '/policies')
                .replace(/^\/team\.html\b/, '/team')
                .replace(/^\/invoice\.html\b/, '/invoice')
                .replace(/^\/profile\.html\b/, '/profile')
                .replace(/^\/login\.html\b/, '/login')
                .replace(/^\/register\.html\b/, '/register');

            if (!this.prefix) return clean;
            if (clean.indexOf(this.prefix + '/') === 0 || clean === this.prefix) return clean;

            var scoped = ['/shop', '/product', '/cart', '/checkout', '/success', '/track', '/policies', '/team', '/invoice'];
            for (var i = 0; i < scoped.length; i++) {
                var p = scoped[i];
                if (clean === p || clean.indexOf(p + '?') === 0 || clean.indexOf(p + '#') === 0) {
                    return this.prefix + clean;
                }
            }
            return clean;
        },

        productUrl: function (productOrId) {
            var pid = (typeof productOrId === 'object' && productOrId) ? productOrId.id : productOrId;
            var bSlug = '';
            var mapped = pid ? this.productBrandMap[pid] : null;
            if (typeof productOrId === 'object' && productOrId) {
                if (productOrId.canonical_url_mode === 'main') bSlug = '';
                else if (productOrId.brand_slug) bSlug = productOrId.brand_slug;
                else if (mapped && mapped.canonical_url_mode === 'main') bSlug = '';
                else if (mapped && mapped.brand_slug) bSlug = mapped.brand_slug;
                else if (this.slug) bSlug = this.slug;
            } else if (mapped) {
                if (mapped.canonical_url_mode === 'main') bSlug = '';
                else if (mapped.brand_slug) bSlug = mapped.brand_slug;
                else if (this.slug) bSlug = this.slug;
            } else if (this.slug) {
                bSlug = this.slug;
            }
            var pref = bSlug ? ('/' + bSlug) : '';
            return pref + '/product?id=' + encodeURIComponent(pid || '');
        },

        api: function (urlStr) {
            if (!this.slug || !urlStr) return urlStr;
            if (urlStr.indexOf('brand=') !== -1) return urlStr;
            var sep = urlStr.indexOf('?') === -1 ? '?' : '&';
            return urlStr + sep + 'brand=' + encodeURIComponent(this.slug);
        },

        registerPublicData: function (data) {
            if (!data) return;
            if (data.main_settings && data.main_settings.store_name) {
                this.main_store_name = data.main_settings.store_name;
            }
            if (data.brand) {
                this.id = data.brand.id || this.id;
                this.slug = data.brand.slug || this.slug;
                this.name = data.brand.name || this.name;
                this.tagline = data.brand.tagline || this.tagline;
                this.logo_url = data.brand.logo_url || this.logo_url;
                this.favicon_url = data.brand.favicon_url || this.favicon_url;
                this.prefix = this.slug ? ('/' + this.slug) : '';
                if (data.brand.theme_colors_obj) {
                    this.applyThemeColors(data.brand.theme_colors_obj);
                }
            }
            if (Array.isArray(data.brands)) {
                this.allBrands = data.brands;
                try { sessionStorage.setItem('__fbr_brands_list', JSON.stringify(data.brands)); } catch (e) {}
            }
            if (Array.isArray(data.products)) {
                this.indexProducts(data.products);
            }
            setTimeout(function () {
                BRAND.rewriteDomLinks(document.body);
                BRAND.renderBrandCoPromotion();
            }, 60);
        },

        indexProducts: function (prods) {
            if (!Array.isArray(prods)) return;
            for (var i = 0; i < prods.length; i++) {
                var p = prods[i];
                if (!p || !p.id) continue;
                this.productBrandMap[p.id] = {
                    brand_id: p.brand_id || null,
                    brand_slug: p.brand_slug || '',
                    brand_name: p.brand_name || (p.brand_id ? this.getBrandNameById(p.brand_id) : this.main_store_name),
                    canonical_url_mode: p.canonical_url_mode || (p.brand_slug ? 'brand' : 'main')
                };
            }
            try {
                sessionStorage.setItem('__fbr_prod_brand_map', JSON.stringify(this.productBrandMap));
            } catch (e) {}
        },

        getBrandNameById: function (brandId) {
            if (!brandId) return this.main_store_name || 'Online Store';
            for (var i = 0; i < this.allBrands.length; i++) {
                if (this.allBrands[i].id === brandId) return this.allBrands[i].name;
            }
            return this.name || this.main_store_name || 'Online Store';
        },

        getBrandById: function (brandId) {
            if (!brandId) return null;
            for (var i = 0; i < this.allBrands.length; i++) {
                if (this.allBrands[i].id === brandId) return this.allBrands[i];
            }
            return null;
        },

        applyThemeColors: function (tc) {
            if (!tc || typeof tc !== 'object') return;
            var root = document.documentElement;
            if (tc.primary) root.style.setProperty('--primary', tc.primary);
            if (tc.primary_dark) root.style.setProperty('--primary-dark', tc.primary_dark);
            if (tc.accent) root.style.setProperty('--accent', tc.accent);
        },

        enrichCartArray: function (items) {
            if (!Array.isArray(items)) return items;
            var self = this;
            return items.map(function (item) {
                if (!item || typeof item !== 'object') return item;
                var pid = item.productId || item.id;
                var mapped = pid ? self.productBrandMap[pid] : null;

                if (item.brand_id === undefined) {
                    if (mapped && mapped.brand_id !== undefined) {
                        item.brand_id = mapped.brand_id;
                        item.brand_slug = mapped.brand_slug || '';
                        item.brand_name = mapped.brand_name || self.main_store_name;
                    } else if (self.id) {
                        item.brand_id = self.id;
                        item.brand_slug = self.slug;
                        item.brand_name = self.name;
                    } else {
                        item.brand_id = null;
                        item.brand_slug = '';
                        item.brand_name = self.main_store_name || 'Online Store';
                    }
                } else if (!item.brand_name) {
                    item.brand_name = item.brand_id ? self.getBrandNameById(item.brand_id) : (self.main_store_name || 'Online Store');
                }

                if (item.selected === undefined) {
                    item.selected = true;
                }
                if (!item.product_url && pid) {
                    item.product_url = (item.brand_slug ? ('/' + item.brand_slug) : '') + '/product?id=' + encodeURIComponent(pid);
                }
                return item;
            });
        },

        rewriteDomLinks: function (root) {
            if (!root || !root.querySelectorAll) return;
            var self = this;
            var links = root.querySelectorAll('a[href]');
            for (var i = 0; i < links.length; i++) {
                var a = links[i];
                if (a.hasAttribute('data-brand-explicit')) continue;
                var rawHref = a.getAttribute('href');
                if (!rawHref) continue;

                // Check if this is a product card link that should point to a specific brand URL or Main Site URL (R1 + Category Share URL Mode)
                var prodMatch = rawHref.match(/^(?:\/[a-z0-9-]+)?\/product(?:\.html)?\?id=([^&#]+)/i) ||
                                rawHref.match(/^product\.html\?id=([^&#]+)/i);
                if (prodMatch && prodMatch[1]) {
                    var pid = decodeURIComponent(prodMatch[1]);
                    var pInfo = self.productBrandMap[pid];
                    if (pInfo) {
                        if (pInfo.canonical_url_mode === 'main' && !pInfo.brand_slug) {
                            var mainHref = '/product?id=' + encodeURIComponent(pid);
                            if (rawHref !== mainHref) a.setAttribute('href', mainHref);
                            a.setAttribute('data-brand-explicit', '1');
                            continue;
                        }
                        if (pInfo.brand_slug) {
                            var targetHref = '/' + pInfo.brand_slug + '/product?id=' + encodeURIComponent(pid);
                            if (rawHref !== targetHref) a.setAttribute('href', targetHref);
                            a.setAttribute('data-brand-explicit', '1');
                            // Add subtle brand badge on main site product cards when show_on_main = 1 or shared from brand
                            if (!self.slug && pInfo.brand_name && a.classList.contains('product-card')) {
                                var badgesWrap = a.querySelector('.product-badges');
                                if (badgesWrap && !badgesWrap.querySelector('.badge-brand-tag')) {
                                    var bSpan = document.createElement('span');
                                    bSpan.className = 'product-badge badge-brand-tag';
                                    bSpan.style.cssText = 'background:rgba(17,24,39,0.85);color:#fff;font-size:10px;padding:3px 8px;border-radius:6px;font-weight:700;';
                                    bSpan.textContent = '🏷️ ' + pInfo.brand_name;
                                    badgesWrap.appendChild(bSpan);
                                }
                            }
                            continue;
                        }
                    }
                }

                if (self.slug) {
                    var updated = self.url(rawHref);
                    if (updated && updated !== rawHref) {
                        a.setAttribute('href', updated);
                    }
                }
            }
        },

        renderBrandCoPromotion: function () {
            var self = this;
            var footer = document.getElementById('mainFooter') || document.querySelector('footer');

            // 1. Footer Co-Promotion Bar on Brand Storefronts
            if (this.slug && footer && !document.getElementById('brandParentPromoBar')) {
                var bar = document.createElement('div');
                bar.id = 'brandParentPromoBar';
                bar.style.cssText = 'margin-top:14px;padding-top:12px;border-top:1px dashed rgba(255,255,255,0.15);font-size:12.5px;color:#bbb;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;';
                bar.innerHTML = '<span>🏷️ <strong>' + escapeHtml(this.name || this.slug) + '</strong> is an official brand of <strong>' + escapeHtml(this.main_store_name || 'Online Store') + '</strong></span>' +
                    '<a href="/" data-brand-explicit="1" style="color:#fff;background:rgba(255,255,255,0.12);padding:5px 12px;border-radius:20px;text-decoration:none;font-weight:600;font-size:12px;">🏠 Visit ' + escapeHtml(this.main_store_name || 'Online Store') + ' Main Store ↗</a>';
                var bottom = footer.querySelector('.footer-bottom');
                if (bottom) bottom.parentNode.insertBefore(bar, bottom);
                else footer.appendChild(bar);
            }

            // Build list of shortcut items:
            // - On Main Site: all active brands
            // - On a Brand Site: Main Store + other active sibling brands
            var shortcutItems = [];
            if (this.slug) {
                shortcutItems.push({
                    name: (this.main_store_name || 'Online Store') + ' (Main Store)',
                    tagline: 'All Categories & Official Store',
                    href: '/',
                    logo_url: '',
                    isMainStore: true
                });
            }
            if (Array.isArray(this.allBrands)) {
                this.allBrands.forEach(function (b) {
                    if (!b || !b.slug) return;
                    if (self.slug && b.slug.toLowerCase() === self.slug.toLowerCase()) return;
                    shortcutItems.push({
                        name: b.name,
                        tagline: b.tagline || ('Official ' + b.name + ' Store'),
                        href: '/' + encodeURIComponent(b.slug) + '/',
                        logo_url: b.logo_url || '',
                        primary_color: b.theme_primary_color || '',
                        isMainStore: false
                    });
                });
            }

            if (!shortcutItems.length) return;

            var isBn = false;
            try { isBn = !(window.RX_I18N && typeof window.RX_I18N.getLang === 'function' && window.RX_I18N.getLang() === 'en'); } catch (e) {}
            var sectionTitle = this.slug
                ? (isBn ? 'আমাদের অন্যান্য ব্র্যান্ড' : 'Explore Our Other Brands')
                : (isBn ? 'আমাদের ব্র্যান্ডসমূহ' : 'Our Brands');

            // Inject native theme-matched styles using the storefront's live CSS variables (zero hardcoded palette)
            if (!document.getElementById('rxOurBrandsStyles')) {
                var obStyle = document.createElement('style');
                obStyle.id = 'rxOurBrandsStyles';
                obStyle.textContent = [
                    '.rx-ob-sec{max-width:var(--container-max,1280px);margin:20px auto 12px;padding:18px 16px;background:var(--v3-surface,var(--card-bg,#fff));border:1px solid var(--v3-border,var(--border,#e2e8f0));border-radius:16px;box-sizing:border-box;overflow:hidden}',
                    '.rx-ob-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;flex-wrap:wrap}',
                    '.rx-ob-title{margin:0;font-size:17px;font-weight:800;letter-spacing:-0.02em;color:var(--v3-ink,var(--text-dark,#0f172a));display:flex;align-items:center;gap:8px}',
                    '.rx-ob-accent{display:inline-block;width:4px;height:18px;border-radius:99px;background:var(--primary,#0f172a)}',
                    '.rx-ob-count{font-size:11.5px;font-weight:700;color:var(--v3-muted,#64748b);background:var(--v3-bg,#f1f5f9);border:1px solid var(--v3-border,#e2e8f0);padding:3px 10px;border-radius:999px}',
                    '.rx-ob-viewport{position:relative;width:100%;overflow:hidden;padding:2px 0 4px}',
                    '.rx-ob-track{display:flex;flex-wrap:nowrap;align-items:stretch;gap:12px;width:max-content;min-width:100%;will-change:transform}',
                    '.rx-ob-track.is-sliding{min-width:auto;animation:rxObSlide var(--rx-ob-dur,24s) linear infinite}',
                    '.rx-ob-viewport:hover .rx-ob-track.is-sliding,.rx-ob-viewport:focus-within .rx-ob-track.is-sliding,.rx-ob-viewport.is-paused .rx-ob-track.is-sliding{animation-play-state:paused}',
                    '@keyframes rxObSlide{0%{transform:translateX(0)}100%{transform:translateX(-50%)}}',
                    '.rx-ob-card{display:flex;align-items:center;gap:12px;min-width:210px;max-width:260px;padding:10px 14px 10px 10px;background:var(--v3-bg,var(--bg,#f8fafc));border:1px solid var(--v3-border,var(--border,#e2e8f0));border-radius:14px;text-decoration:none;color:var(--v3-ink,var(--text-dark,#0f172a));flex:0 0 auto;transition:border-color .18s ease,transform .18s ease,box-shadow .18s ease}',
                    '.rx-ob-card:hover{border-color:var(--primary,#0f172a);transform:translateY(-2px);box-shadow:0 8px 18px rgba(15,23,42,0.08)}',
                    '.rx-ob-logo{width:44px;height:44px;border-radius:50%;object-fit:cover;background:#fff;border:1px solid var(--v3-border,#e2e8f0);flex-shrink:0}',
                    '.rx-ob-fallback{width:44px;height:44px;border-radius:50%;background:var(--primary,#0f172a);color:#fff;display:grid;place-items:center;font-weight:800;font-size:17px;flex-shrink:0}',
                    '.rx-ob-info{min-width:0;text-align:left}',
                    '.rx-ob-name{font-weight:800;font-size:13.5px;line-height:1.25;color:var(--v3-ink,var(--text-dark,#0f172a));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
                    '.rx-ob-tag{font-size:11px;font-weight:600;color:var(--primary,#0f172a);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
                    '@media(max-width:640px){.rx-ob-sec{margin:14px 10px 10px;padding:14px 12px;border-radius:14px}.rx-ob-title{font-size:15.5px}.rx-ob-card{min-width:178px;padding:9px 12px 9px 9px}.rx-ob-logo,.rx-ob-fallback{width:38px;height:38px;font-size:15px}}'
                ].join('\n');
                document.head.appendChild(obStyle);
            }

            // Remove legacy injected top bars if present from older cached scripts
            ['exploreBrandsBarV1', 'exploreBrandsBarV2'].forEach(function (oid) {
                var oldEl = document.getElementById(oid);
                if (oldEl && oldEl.parentNode) oldEl.parentNode.removeChild(oldEl);
            });

            function buildCardHtml(item) {
                var avatarHtml = item.logo_url
                    ? '<img class="rx-ob-logo" src="' + escapeHtml(item.logo_url) + '" alt="' + escapeHtml(item.name) + '" loading="lazy">'
                    : '<div class="rx-ob-fallback">' + (item.isMainStore ? '★' : escapeHtml((item.name || 'B').charAt(0).toUpperCase())) + '</div>';
                return '<a href="' + item.href + '" data-brand-explicit="1" class="rx-ob-card">' +
                    avatarHtml +
                    '<div class="rx-ob-info">' +
                        '<div class="rx-ob-name">' + escapeHtml(item.name) + '</div>' +
                        '<div class="rx-ob-tag">' + escapeHtml(item.tagline || (isBn ? 'স্টোর ভিজিট করুন →' : 'Visit Store →')) + '</div>' +
                    '</div>' +
                '</a>';
            }

            // Place strictly ABOVE Customer Reviews section (fallback: above footer on pages without reviews)
            var anchor =
                document.getElementById('v3CustomerVideos') ||
                document.getElementById('customerVideosSection') ||
                document.querySelector('[data-section="customer-videos"]') ||
                footer;

            if (anchor && anchor.parentNode) {
                var sec = document.getElementById('rxOurBrandsSection');
                if (!sec) {
                    sec = document.createElement('section');
                    sec.id = 'rxOurBrandsSection';
                    sec.className = 'rx-ob-sec';
                    sec.setAttribute('aria-label', sectionTitle);
                }
                var cardsMarkup = shortcutItems.map(buildCardHtml).join('');
                sec.innerHTML =
                    '<div class="rx-ob-head">' +
                        '<h3 class="rx-ob-title"><span class="rx-ob-accent" aria-hidden="true"></span><span>' + escapeHtml(sectionTitle) + '</span></h3>' +
                        '<span class="rx-ob-count">' + shortcutItems.length + (isBn ? 'টি স্টোর' : (shortcutItems.length === 1 ? ' Store' : ' Stores')) + '</span>' +
                    '</div>' +
                    '<div class="rx-ob-viewport" id="rxObViewport">' +
                        '<div class="rx-ob-track" id="rxObTrack">' + cardsMarkup + '</div>' +
                    '</div>';

                if (sec.nextSibling !== anchor) {
                    anchor.parentNode.insertBefore(sec, anchor);
                }

                // Overflow-only auto-slide: stays 100% static when 1 brand or when all brands fit in one row.
                var viewport = sec.querySelector('#rxObViewport');
                var track = sec.querySelector('#rxObTrack');
                function syncOverflowSlide() {
                    if (!viewport || !track) return;
                    track.classList.remove('is-sliding');
                    track.innerHTML = cardsMarkup;
                    if (shortcutItems.length > 1 && track.scrollWidth > viewport.clientWidth + 4) {
                        track.innerHTML = cardsMarkup + cardsMarkup;
                        var dur = Math.max(16, shortcutItems.length * 4.5);
                        track.style.setProperty('--rx-ob-dur', dur + 's');
                        track.classList.add('is-sliding');
                    }
                }
                requestAnimationFrame(syncOverflowSlide);
                if (!window.__rxObResizeBound) {
                    window.__rxObResizeBound = true;
                    window.addEventListener('resize', function () {
                        var v = document.getElementById('rxObViewport');
                        var t = document.getElementById('rxObTrack');
                        if (!v || !t) return;
                        var cur = document.getElementById('rxOurBrandsSection');
                        if (cur) syncOverflowSlide();
                    });
                }
                viewport.addEventListener('touchstart', function () { viewport.classList.add('is-paused'); }, { passive: true });
                viewport.addEventListener('touchend', function () { viewport.classList.remove('is-paused'); }, { passive: true });
            }

            // Mobile Drawer Menu shortcut list
            var mmCats = document.getElementById('mMenuCats');
            if (mmCats && !document.getElementById('mMenuBrandsBlock')) {
                var mmBlock = document.createElement('div');
                mmBlock.id = 'mMenuBrandsBlock';
                mmBlock.style.cssText = 'margin-top:12px;padding-top:12px;border-top:1px solid #eee;';
                mmBlock.innerHTML = '<div style="font-size:11px;font-weight:800;color:#888;text-transform:uppercase;letter-spacing:0.6px;padding:0 10px 6px;">' + escapeHtml(sectionTitle) + '</div>' +
                    shortcutItems.map(function (item) {
                        return '<a href="' + item.href + '" data-brand-explicit="1" style="display:flex;align-items:center;gap:8px;padding:9px 10px;font-weight:700;color:var(--text-dark,#111);border-radius:10px;text-decoration:none;">' +
                            '<span class="mmenu-cat-icon">' + (item.isMainStore ? '🏠' : '🏷️') + '</span>' +
                            '<span>' + escapeHtml(item.name) + '</span>' +
                        '</a>';
                    }).join('');
                mmCats.appendChild(mmBlock);
            }
        }
    };

    function escapeHtml(s) {
        return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // Restore cached maps from sessionStorage for instant cart/link enrichment across page navigations
    try {
        var cachedBrands = sessionStorage.getItem('__fbr_brands_list');
        if (cachedBrands) BRAND.allBrands = JSON.parse(cachedBrands) || [];
        var cachedMap = sessionStorage.getItem('__fbr_prod_brand_map');
        if (cachedMap) BRAND.productBrandMap = JSON.parse(cachedMap) || {};
    } catch (e) {}

    window.BRAND = BRAND;

    // ── Intercept window.fetch to auto-append ?brand=<slug> & capture brand metadata ──
    if (typeof window.fetch === 'function') {
        var origFetch = window.fetch;
        window.fetch = function (input, init) {
            var urlStr = (typeof input === 'string') ? input : (input && input.url ? input.url : '');
            if (urlStr && (urlStr.indexOf('public-data') !== -1 || urlStr.indexOf('checkout-data') !== -1)) {
                if (BRAND.slug && urlStr.indexOf('brand=') === -1) {
                    var newUrl = BRAND.api(urlStr);
                    input = (typeof input === 'string') ? newUrl : new Request(newUrl, input);
                }
                return origFetch.call(this, input, init).then(function (response) {
                    try {
                        var clone = response.clone();
                        clone.json().then(function (json) {
                            if (json && json.success) {
                                if (json.data) BRAND.registerPublicData(json.data);
                                else if (Array.isArray(json.products)) BRAND.indexProducts(json.products);
                                else if (json.product) {
                                    BRAND.indexProducts([json.product]);
                                    if (Array.isArray(json.brands)) BRAND.allBrands = json.brands;
                                }
                            }
                        }).catch(function () {});
                    } catch (e) {}
                    return response;
                });
            }
            return origFetch.call(this, input, init);
        };
    }

    // ── Intercept localStorage.setItem to auto-tag cart & direct order items with brand info ──
    try {
        var origSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            var cartKey = (typeof CONFIG !== 'undefined' && CONFIG.CART_KEY) ? CONFIG.CART_KEY : 'fbr_cart';
            var directKey = (typeof CONFIG !== 'undefined' && CONFIG.DIRECT_ORDER_KEY) ? CONFIG.DIRECT_ORDER_KEY : 'fbr_direct_order';
            if (key === cartKey || key === directKey || key === 'fbr_checkout_items') {
                try {
                    var parsed = JSON.parse(value);
                    if (Array.isArray(parsed)) {
                        value = JSON.stringify(BRAND.enrichCartArray(parsed));
                    }
                } catch (e) {}
            }
            return origSetItem.call(this, key, value);
        };
    } catch (e) {}

    // ── Universal Instant Product Click Handoff (0ms Latency across site) ──
    document.addEventListener('click', function (e) {
        var a = e.target.closest('a');
        if (!a || !a.href) return;
        var href = a.getAttribute('href') || '';
        if (href.indexOf('/product?') !== -1 || href.indexOf('product.html?') !== -1 || href.indexOf('/product') !== -1) {
            try {
                var url = new URL(a.href, window.location.origin);
                var pid = url.searchParams.get('id') || url.searchParams.get('sku') || url.searchParams.get('slug');
                if (!pid) return;
                var pool = (window.allProducts && Array.isArray(window.allProducts)) ? window.allProducts : [];
                var pidLower = String(pid).toLowerCase();
                var found = pool.find(function (p) {
                    return String(p.id) === String(pid) ||
                        (p.sku && String(p.sku).toLowerCase() === pidLower) ||
                        (p.slug && String(p.slug).toLowerCase() === pidLower);
                });
                if (found) {
                    var serialized = JSON.stringify(found);
                    sessionStorage.setItem('__fbr_instant_product_' + pid, serialized);
                    sessionStorage.setItem('__fbr_instant_product_' + pidLower, serialized);
                    sessionStorage.setItem('__fbr_instant_product_' + found.id, serialized);
                }
            } catch (err) {}
        }
    }, true);

    // ── DOM Ready & MutationObserver to keep dynamic links inside brand context ──
    document.addEventListener('DOMContentLoaded', function () {
        BRAND.rewriteDomLinks(document.body);

        // Observe dynamic product grids and menus
        if (typeof MutationObserver !== 'undefined' && document.body) {
            var timer = null;
            var observer = new MutationObserver(function () {
                if (timer) clearTimeout(timer);
                timer = setTimeout(function () {
                    BRAND.rewriteDomLinks(document.body);
                    BRAND.renderBrandCoPromotion();
                }, 80);
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
    });
})();

