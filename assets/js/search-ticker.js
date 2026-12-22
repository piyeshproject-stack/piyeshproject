/* ==========================================================================
 * Search Bar Animated Demo Product-Name Ticker (Purely Decorative)
 * --------------------------------------------------------------------------
 * Rotates truncated product names inside empty, unfocused search bars
 * (e.g. "Premium Pakistani Gija...") every 2.8s with a smooth slide-up motion.
 * Clicking/focusing or typing immediately stops the demo ticker and restores
 * the native search placeholder ("Search products..." / "প্রোডাক্ট খুঁজুন...").
 * ========================================================================== */
(function () {
    if (window.RX_SEARCH_TICKER) return;

    var DEFAULT_MAX_LEN = 26;
    var ROTATE_MS = 2800;
    var SELECTORS = ['#searchInput', '#mobileSearchInput', '#v3SearchInput'];
    var pool = [];
    var instances = new WeakMap();
    var trackedInputs = [];

    function injectStyles() {
        if (document.getElementById('rx-search-ticker-style')) return;
        var css = '' +
            '.rx-ticker-overlay {' +
                'position: absolute;' +
                'top: 0;' +
                'bottom: 0;' +
                'pointer-events: none;' +
                'user-select: none;' +
                '-webkit-user-select: none;' +
                'overflow: hidden;' +
                'display: flex;' +
                'align-items: center;' +
                'z-index: 2;' +
                'opacity: 1;' +
                'transition: opacity 0.16s ease;' +
            '}' +
            '.rx-ticker-overlay.rx-ticker-hidden {' +
                'opacity: 0;' +
                'visibility: hidden;' +
            '}' +
            '.rx-ticker-item {' +
                'display: block;' +
                'width: 100%;' +
                'white-space: nowrap;' +
                'overflow: hidden;' +
                'text-overflow: ellipsis;' +
                'color: #94a3b8;' +
                'line-height: 1.2;' +
                'transform: translateY(0);' +
                'opacity: 1;' +
                'transition: transform 0.34s cubic-bezier(0.22, 0.61, 0.36, 1), opacity 0.28s ease;' +
            '}' +
            '.rx-ticker-item.rx-ticker-out {' +
                'transform: translateY(-90%);' +
                'opacity: 0;' +
            '}' +
            '.rx-ticker-item.rx-ticker-in {' +
                'transform: translateY(90%);' +
                'opacity: 0;' +
                'transition: none;' +
            '}';
        var style = document.createElement('style');
        style.id = 'rx-search-ticker-style';
        style.textContent = css;
        (document.head || document.documentElement).appendChild(style);
    }

    function truncateName(name, maxLen) {
        var clean = String(name || '').replace(/\s+/g, ' ').trim();
        if (!clean) return '';
        var limit = maxLen || DEFAULT_MAX_LEN;
        if (clean.length <= limit) return clean + '...';
        return clean.slice(0, limit).replace(/\s+$/, '') + '...';
    }

    function shuffleCopy(list) {
        var arr = list.slice();
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    function normalizeNames(productsOrNames) {
        if (!Array.isArray(productsOrNames)) return [];
        var seen = {};
        var out = [];
        for (var i = 0; i < productsOrNames.length; i++) {
            var item = productsOrNames[i];
            var raw = typeof item === 'string'
                ? item
                : (item && (item.name || item.title || item.productName)) || '';
            var shortName = truncateName(raw, DEFAULT_MAX_LEN);
            if (!shortName) continue;
            var key = shortName.toLowerCase();
            if (seen[key]) continue;
            seen[key] = true;
            out.push(shortName);
            if (out.length >= 24) break;
        }
        return shuffleCopy(out);
    }

    function getFallbackNames() {
        var isBn = window.RX_I18N && typeof window.RX_I18N.getLang === 'function' && window.RX_I18N.getLang() === 'bn';
        if (isBn) {
            return ['প্রিমিয়াম পাঞ্জাবি...', 'নতুন কালেকশন...', 'সেরা ফ্ল্যাশ ডিল...', 'স্মার্ট গ্যাজেট...'];
        }
        return ['Premium Panjabi...', 'New Arrivals...', 'Best Flash Deals...', 'Smart Gadgets...'];
    }

    function getBasePlaceholder(inputEl) {
        var saved = inputEl.getAttribute('data-rx-base-ph');
        if (saved) return saved;
        if (window.RX_I18N && typeof window.RX_I18N.t === 'function') {
            return window.RX_I18N.t('search_placeholder', 'Search products...');
        }
        return 'Search products...';
    }

    function positionOverlay(inputEl, overlay) {
        var parent = overlay.parentNode;
        if (!parent) return;
        var cs = window.getComputedStyle(inputEl);
        var pRect = parent.getBoundingClientRect();
        var iRect = inputEl.getBoundingClientRect();
        var padLeft = parseFloat(cs.paddingLeft) || 14;
        var padRight = parseFloat(cs.paddingRight) || 14;
        var left = (iRect.left - pRect.left) + padLeft;
        var width = Math.max(40, iRect.width - padLeft - padRight);
        overlay.style.left = left + 'px';
        overlay.style.width = width + 'px';
        overlay.style.top = (iRect.top - pRect.top) + 'px';
        overlay.style.height = iRect.height + 'px';
        overlay.style.fontSize = cs.fontSize || '14px';
        overlay.style.fontFamily = cs.fontFamily || 'inherit';
        overlay.style.fontWeight = cs.fontWeight || '400';
    }

    function attach(inputEl, productNames) {
        if (!inputEl || !inputEl.parentNode) return;
        injectStyles();

        if (Array.isArray(productNames) && productNames.length) {
            var incoming = normalizeNames(productNames);
            if (incoming.length) pool = incoming;
        }

        if (instances.has(inputEl)) {
            var existing = instances.get(inputEl);
            existing.refresh();
            return;
        }

        // Save original native placeholder before temporarily hiding it during idle ticker mode
        var initialPh = inputEl.getAttribute('placeholder') || '';
        if (initialPh) inputEl.setAttribute('data-rx-base-ph', initialPh);

        var parent = inputEl.parentNode;
        var parentPos = window.getComputedStyle(parent).position;
        if (parentPos === 'static') parent.style.position = 'relative';

        var overlay = document.createElement('div');
        overlay.className = 'rx-ticker-overlay rx-ticker-hidden';
        overlay.setAttribute('aria-hidden', 'true');
        var itemSpan = document.createElement('span');
        itemSpan.className = 'rx-ticker-item';
        overlay.appendChild(itemSpan);
        parent.appendChild(overlay);

        var state = {
            idx: 0,
            timer: null,
            active: false,
            input: inputEl,
            overlay: overlay,
            item: itemSpan
        };

        function getActiveList() {
            return pool.length ? pool : getFallbackNames();
        }

        function stopTicker() {
            if (state.timer) {
                clearInterval(state.timer);
                state.timer = null;
            }
            state.active = false;
            overlay.classList.add('rx-ticker-hidden');
            inputEl.setAttribute('placeholder', getBasePlaceholder(inputEl));
        }

        function showCurrent(instant) {
            var list = getActiveList();
            if (!list.length) return;
            var nextText = list[state.idx % list.length];
            state.idx = (state.idx + 1) % list.length;

            if (instant) {
                itemSpan.className = 'rx-ticker-item';
                itemSpan.textContent = nextText;
                return;
            }

            itemSpan.classList.add('rx-ticker-out');
            setTimeout(function () {
                if (!state.active) return;
                itemSpan.className = 'rx-ticker-item rx-ticker-in';
                itemSpan.textContent = nextText;
                void itemSpan.offsetWidth;
                itemSpan.className = 'rx-ticker-item';
            }, 260);
        }

        function startTicker() {
            if (document.activeElement === inputEl || inputEl.value.trim().length > 0) {
                stopTicker();
                return;
            }
            var curPh = inputEl.getAttribute('placeholder');
            if (curPh) inputEl.setAttribute('data-rx-base-ph', curPh);
            inputEl.setAttribute('placeholder', '');

            positionOverlay(inputEl, overlay);
            overlay.classList.remove('rx-ticker-hidden');

            if (!state.active) {
                state.active = true;
                showCurrent(true);
                state.timer = setInterval(function () {
                    if (!document.body.contains(inputEl)) {
                        stopTicker();
                        return;
                    }
                    if (document.activeElement === inputEl || inputEl.value.trim().length > 0) {
                        stopTicker();
                        return;
                    }
                    positionOverlay(inputEl, overlay);
                    showCurrent(false);
                }, ROTATE_MS);
            }
        }

        state.refresh = function () {
            if (!document.body.contains(inputEl)) {
                stopTicker();
                return;
            }
            if (document.activeElement === inputEl || inputEl.value.trim().length > 0) {
                stopTicker();
            } else {
                startTicker();
            }
        };

        inputEl.addEventListener('focus', stopTicker);
        inputEl.addEventListener('mousedown', stopTicker);
        inputEl.addEventListener('input', function () {
            if (inputEl.value.trim().length > 0 || document.activeElement === inputEl) {
                stopTicker();
            }
        });
        inputEl.addEventListener('blur', function () {
            if (inputEl.value.trim().length === 0) {
                setTimeout(startTicker, 40);
            }
        });

        instances.set(inputEl, state);
        trackedInputs.push(inputEl);
        setTimeout(startTicker, 120);
    }

    function autoAttachAll() {
        for (var i = 0; i < SELECTORS.length; i++) {
            var el = document.querySelector(SELECTORS[i]);
            if (el) attach(el);
        }
    }

    function updateProducts(productsOrNames) {
        var next = normalizeNames(productsOrNames);
        if (next.length) pool = next;
        autoAttachAll();
        trackedInputs = trackedInputs.filter(function (el) { return document.body.contains(el); });
        trackedInputs.forEach(function (el) {
            var st = instances.get(el);
            if (st) st.refresh();
        });
    }

    function refreshAll() {
        autoAttachAll();
        trackedInputs.forEach(function (el) {
            if (!document.body.contains(el)) return;
            var st = instances.get(el);
            if (st) st.refresh();
        });
    }

    window.addEventListener('resize', function () {
        trackedInputs.forEach(function (el) {
            if (!document.body.contains(el)) return;
            var st = instances.get(el);
            if (st && st.active) positionOverlay(el, st.overlay);
        });
    });

    window.addEventListener('rx:langchange', function () {
        setTimeout(refreshAll, 60);
    });

    document.addEventListener('DOMContentLoaded', function () {
        if (Array.isArray(window.allProducts) && window.allProducts.length) {
            pool = normalizeNames(window.allProducts);
        }
        autoAttachAll();
    });

    window.RX_SEARCH_TICKER = {
        attach: attach,
        updateProducts: updateProducts,
        refreshAll: refreshAll
    };
})();
