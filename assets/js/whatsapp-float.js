/**
 * RANONEX Expandable Architectural Floating Support Dock
 *
 * - Reads channel config from D1-backed 1h edge-cached /api/public-data (site_config.support_dock)
 *   with zero extra API calls on normal page loads.
 * - Includes a dismissible store-language-aware Help Nudge ("সাহায্য লাগবে?" / "Need help?") above the FAB.
 * - Hosts a dedicated #rxDockAiSlot above the expanding menu so while an AI session is active & minimized,
 *   opening the Support Dock smoothly pushes the minimized AI orb upward above WhatsApp/Telegram/IMO/Call/AI.
 * - Pure geometric vector SVGs (zero emojis) and smooth spring transitions.
 */
(function () {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    // Skip mounting inside the persistent AI stage iframe so only the top window shows the dock/panel.
    if (window.self !== window.top) return;
    var path = (window.location.pathname || '').toLowerCase();
    if (path.indexOf('/admin') !== -1) return;

    var AI_CSS_URL = '/assets/css/ai-live-copilot.css?v=20261227m';
    var AI_JS_URL = '/assets/js/ai-live-copilot.js?v=20261227m';
    var NUDGE_DISMISS_KEY = '__rx_dock_nudge_dismissed';
    var AI_CLOSED_KEY = '__rx_ai_closed';
    var aiLoading = false;
    var dockOpen = false;

    var ICONS = {
        support: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>',
        close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        closeSm: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        ai: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.2L19 10l-5.1 1.8L12 17l-1.9-5.2L5 10l5.1-1.8L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/></svg>',
        whatsapp: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.46 0 .1 5.36.1 11.96c0 2.1.55 4.16 1.6 5.97L0 24l6.24-1.64a11.93 11.93 0 0 0 5.82 1.48h.01c6.6 0 11.96-5.36 11.96-11.96 0-3.2-1.24-6.2-3.51-8.4zm-8.46 18.34h-.01a9.9 9.9 0 0 1-5.05-1.38l-.36-.22-3.7.97.99-3.61-.24-.37a9.92 9.92 0 0 1-1.52-5.25c0-5.48 4.46-9.94 9.94-9.94 2.65 0 5.15 1.03 7.03 2.91a9.88 9.88 0 0 1 2.91 7.03c0 5.48-4.46 9.94-9.94 9.94zm5.45-7.44c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.48-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.05 1.02-1.05 2.49 0 1.47 1.07 2.89 1.22 3.09.15.2 2.11 3.22 5.11 4.52.71.31 1.27.49 1.7.63.72.23 1.37.2 1.88.12.57-.09 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.13-.27-.2-.57-.35z"/></svg>',
        telegram: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
        phone: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
        imo: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><circle cx="8" cy="10" r="1" fill="currentColor"/><circle cx="12" cy="10" r="1" fill="currentColor"/><circle cx="16" cy="10" r="1" fill="currentColor"/></svg>'
    };

    function isWaFloatEnabled() {
        return typeof window.hasFeature !== 'function' || window.hasFeature('wafl');
    }

    function normalizePhone(raw) {
        var digits = String(raw || '').replace(/[^\d]/g, '');
        if (!digits) return '';
        if (digits.length === 11 && digits.indexOf('01') === 0) {
            digits = '88' + digits;
        }
        return digits.length >= 8 ? digits : '';
    }

    function resolveTelegramUrl(raw) {
        var s = String(raw || '').trim();
        if (!s) return '';
        if (/^https?:\/\//i.test(s)) return s;
        if (s.indexOf('@') === 0) return 'https://t.me/' + s.slice(1).trim();
        if (/^[+\d\s\-()]{8,}$/.test(s)) {
            var d = normalizePhone(s);
            return d ? ('https://t.me/+' + d) : '';
        }
        return 'https://t.me/' + s.replace(/^t\.me\//i, '').trim();
    }

    function readSiteConfig() {
        try {
            var raw = localStorage.getItem('rx_site_config');
            return raw ? JSON.parse(raw) : {};
        } catch (e) {
            return {};
        }
    }

    function readMasterSettings() {
        try {
            if (window.siteSettings && typeof window.siteSettings === 'object') return window.siteSettings;
            var slug = (window.BRAND && window.BRAND.slug) ? window.BRAND.slug : 'main';
            var raw = sessionStorage.getItem('__fbr_master_json_5m_' + slug) || localStorage.getItem('__fbr_master_json_5m_' + slug) || '';
            if (raw) {
                var parsed = JSON.parse(raw);
                if (parsed && parsed.data && parsed.data.settings) return parsed.data.settings;
            }
        } catch (e) {}
        return {};
    }

    function getSupportDockConfig() {
        var sc = readSiteConfig();
        var s = readMasterSettings();
        var dockFromCfg = (sc && sc.support_dock && typeof sc.support_dock === 'object') ? sc.support_dock : null;

        var aiCfg = {};
        try {
            aiCfg = (typeof s.ai_config === 'string' && s.ai_config.trim())
                ? JSON.parse(s.ai_config)
                : ((s.ai_config && typeof s.ai_config === 'object') ? s.ai_config : {});
        } catch (e) {}

        var rawWa = '';
        if (dockFromCfg && dockFromCfg.whatsapp !== undefined) {
            rawWa = dockFromCfg.whatsapp;
        } else {
            rawWa = s.whatsapp_number || (sc && sc.whatsapp_number) || '';
            if (!rawWa) {
                try { rawWa = localStorage.getItem('__rx_wa_num') || ''; } catch (e) {}
            }
        }
        if (rawWa) {
            var normW = normalizePhone(rawWa);
            if (normW) {
                try { localStorage.setItem('__rx_wa_num', normW); } catch (e) {}
            }
        }

        var localDock = (aiCfg && aiCfg.supportDock && typeof aiCfg.supportDock === 'object') ? aiCfg.supportDock : null;
        var telegram = dockFromCfg ? dockFromCfg.telegram : (localDock && localDock.telegramEnabled !== false ? localDock.telegram : '');
        var call = dockFromCfg ? dockFromCfg.call : (localDock && localDock.callEnabled !== false ? localDock.call : '');
        var imo = dockFromCfg ? dockFromCfg.imo : (localDock && localDock.imoEnabled !== false ? localDock.imo : '');

        var aiFeatureAllowed = typeof window.hasFeature !== 'function' || window.hasFeature('aic') || window.hasFeature('aiv');
        var aiEnabled = false;
        if (aiFeatureAllowed) {
            if (dockFromCfg && typeof dockFromCfg.ai_enabled === 'boolean') {
                aiEnabled = dockFromCfg.ai_enabled;
            } else if (localDock && typeof localDock.aiEnabled === 'boolean') {
                aiEnabled = localDock.aiEnabled;
            } else {
                aiEnabled = true;
            }
        }

        return {
            whatsapp: normalizePhone(rawWa),
            telegram: String(telegram || '').trim(),
            call: normalizePhone(call),
            imo: normalizePhone(imo),
            aiEnabled: Boolean(aiEnabled)
        };
    }

    function getUiLang() {
        try {
            if (window.RX_I18N && typeof window.RX_I18N.getLang === 'function') {
                return window.RX_I18N.getLang() === 'en' ? 'en' : 'bn';
            }
        } catch (e) {}
        return 'bn';
    }

    function isNudgeDismissed() {
        try { return sessionStorage.getItem(NUDGE_DISMISS_KEY) === '1'; } catch (e) { return false; }
    }

    function buildChannels(cfg) {
        var isBn = getUiLang() === 'bn';
        var list = [];
        // AI Copilot lives permanently above the Support button (Eye-Orb + mobile Direct Call);
        // keep the expandable Support Menu strictly for human/external support channels.
        if (cfg.whatsapp) {
            list.push({
                id: 'whatsapp',
                label: 'WhatsApp',
                icon: ICONS.whatsapp,
                href: 'https://wa.me/' + cfg.whatsapp,
                external: true
            });
        }
        if (cfg.telegram) {
            var tgUrl = resolveTelegramUrl(cfg.telegram);
            if (tgUrl) {
                list.push({
                    id: 'telegram',
                    label: 'Telegram',
                    icon: ICONS.telegram,
                    href: tgUrl,
                    external: true
                });
            }
        }
        if (cfg.imo) {
            list.push({
                id: 'imo',
                label: 'IMO',
                icon: ICONS.imo,
                href: 'imo://call?phone=+' + cfg.imo,
                external: false
            });
        }
        if (cfg.call) {
            list.push({
                id: 'call',
                label: isBn ? 'সরাসরি কল' : 'Direct Call',
                icon: ICONS.phone,
                href: 'tel:+' + cfg.call,
                external: false
            });
        }
        return list;
    }

    function loadAiCopilot(autoOpen, openOpts) {
        if (window.RXAiCopilot && typeof window.RXAiCopilot.open === 'function') {
            if (autoOpen) window.RXAiCopilot.open(openOpts);
            return;
        }
        if (aiLoading) return;
        aiLoading = true;

        if (!document.getElementById('rxAiCopilotCss')) {
            var lnk = document.createElement('link');
            lnk.id = 'rxAiCopilotCss';
            lnk.rel = 'stylesheet';
            lnk.href = AI_CSS_URL;
            document.head.appendChild(lnk);
        }
        var sc = document.createElement('script');
        sc.id = 'rxAiCopilotJs';
        sc.src = AI_JS_URL;
        sc.onload = function () {
            aiLoading = false;
            if (autoOpen && window.RXAiCopilot && typeof window.RXAiCopilot.open === 'function') {
                window.RXAiCopilot.open(openOpts);
            }
        };
        sc.onerror = function () {
            aiLoading = false;
        };
        document.body.appendChild(sc);
    }

    function injectStyles() {
        if (document.getElementById('rxSupportDockStyles')) return;
        var st = document.createElement('style');
        st.id = 'rxSupportDockStyles';
        st.textContent = [
            '.rx-dock-root {',
            '  position: fixed; right: 18px; bottom: 20px; z-index: 9980;',
            '  display: flex; flex-direction: column; align-items: flex-end;',
            '  gap: 8px; pointer-events: none;',
            '  font-family: "DM Sans", "Hind Siliguri", system-ui, -apple-system, sans-serif;',
            '  transition: opacity 0.2s ease, transform 0.2s ease;',
            '}',
            '/* Hosts the minimized AI session orb strictly above the expanding menu */',
            '.rx-dock-ai-slot {',
            '  display: flex; flex-direction: column; align-items: flex-end;',
            '  pointer-events: auto; transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);',
            '}',
            '.rx-dock-ai-slot:empty { display: none; }',
            '/* Grid-row accordion pushes the minimized AI orb upward smoothly when opened */',
            '.rx-dock-menu-wrap {',
            '  display: grid; grid-template-rows: 0fr;',
            '  transition: grid-template-rows 0.3s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease;',
            '  opacity: 0; pointer-events: none;',
            '}',
            '.rx-dock-root.open .rx-dock-menu-wrap {',
            '  grid-template-rows: 1fr; opacity: 1; pointer-events: auto;',
            '}',
            '.rx-dock-menu-inner { overflow: hidden; padding: 4px 2px 4px 10px; }',
            '.rx-dock-menu {',
            '  display: flex; flex-direction: column; align-items: flex-end; gap: 8px;',
            '}',
            '.rx-dock-item {',
            '  display: inline-flex; align-items: center; gap: 10px;',
            '  padding: 9px 14px 9px 11px; border-radius: 14px;',
            '  background: #ffffff; color: #0f172a;',
            '  border: 1px solid #e2e8f0;',
            '  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.11), 0 1px 2px rgba(15, 23, 42, 0.05);',
            '  text-decoration: none; cursor: pointer;',
            '  font-size: 13px; font-weight: 600; letter-spacing: -0.01em; line-height: 1;',
            '  opacity: 0; transform: translateY(14px);',
            '  transition: opacity 0.24s cubic-bezier(0.22, 1, 0.36, 1), transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s ease, background 0.18s ease;',
            '  white-space: nowrap;',
            '}',
            '.rx-dock-root.open .rx-dock-item { opacity: 1; transform: translateY(0); }',
            '.rx-dock-item:hover { background: #f8fafc; border-color: #cbd5e1; }',
            '.rx-dock-item-ic {',
            '  width: 30px; height: 30px; border-radius: 9px;',
            '  display: grid; place-items: center; flex-shrink: 0;',
            '  background: #f1f5f9; color: #0f172a; border: 1px solid #e2e8f0;',
            '}',
            '.rx-dock-item[data-ch="ai"] { background: #0f172a; color: #ffffff; border-color: #0f172a; }',
            '.rx-dock-item[data-ch="ai"]:hover { background: #1e293b; border-color: #1e293b; }',
            '.rx-dock-item[data-ch="ai"] .rx-dock-item-ic { background: rgba(255,255,255,0.12); color: #ffffff; border-color: rgba(255,255,255,0.16); }',
            '.rx-dock-item[data-ch="whatsapp"] .rx-dock-item-ic { background: #ecfdf5; color: #15803d; border-color: #bbf7d0; }',
            '.rx-dock-item[data-ch="telegram"] .rx-dock-item-ic { background: #eff6ff; color: #0284c7; border-color: #bae6fd; }',
            '.rx-dock-item[data-ch="imo"] .rx-dock-item-ic { background: #f0f9ff; color: #0369a1; border-color: #bae6fd; }',
            '.rx-dock-item[data-ch="call"] .rx-dock-item-ic { background: #f8fafc; color: #0f172a; border-color: #cbd5e1; }',
            '/* Dismissible language-aware Help Nudge popup above the main FAB */',
            '.rx-dock-nudge {',
            '  pointer-events: auto; display: inline-flex; align-items: center; gap: 6px;',
            '  padding: 7px 8px 7px 12px; border-radius: 12px;',
            '  background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1;',
            '  box-shadow: 0 10px 26px rgba(15, 23, 42, 0.14);',
            '  font-size: 12.5px; font-weight: 700; letter-spacing: -0.01em;',
            '  animation: rxDockNudgeIn 0.35s cubic-bezier(0.22, 1, 0.36, 1);',
            '}',
            '.rx-dock-nudge.hidden { display: none; }',
            '.rx-dock-nudge-btn {',
            '  border: 0; background: transparent; color: #0f172a; font: inherit;',
            '  cursor: pointer; padding: 0; line-height: 1.2; white-space: nowrap;',
            '}',
            '.rx-dock-nudge-x {',
            '  width: 20px; height: 20px; border-radius: 6px; border: 0;',
            '  background: #f1f5f9; color: #475569; cursor: pointer;',
            '  display: grid; place-items: center; flex-shrink: 0;',
            '  transition: background 0.15s ease, color 0.15s ease;',
            '}',
            '.rx-dock-nudge-x:hover { background: #e2e8f0; color: #0f172a; }',
            '.rx-dock-fab {',
            '  pointer-events: auto; width: 52px; height: 52px; border-radius: 50%;',
            '  background: #0f172a; color: #ffffff;',
            '  border: 1px solid rgba(255, 255, 255, 0.14);',
            '  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.24), 0 2px 6px rgba(15, 23, 42, 0.12);',
            '  display: grid; place-items: center; cursor: pointer;',
            '  transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), background 0.2s ease, box-shadow 0.2s ease;',
            '}',
            '.rx-dock-fab:hover { background: var(--primary, #1e293b); box-shadow: 0 16px 34px rgba(15, 23, 42, 0.28); }',
            '.rx-dock-fab:active { transform: scale(0.94); }',
            '.rx-dock-root.open .rx-dock-fab { background: #0f172a; transform: rotate(90deg); }',
            '/* Hide dock ONLY when the full AI panel is actually expanded, NOT when minimized */',
            'body.rx-ai-panel-open .rx-dock-root { opacity: 0; pointer-events: none; transform: translateY(10px) scale(0.94); }',
            '@keyframes rxDockNudgeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }',
            '@media (max-width: 768px) {',
            '  .rx-dock-root { right: 12px; bottom: 84px; }',
            '  .rx-dock-fab { width: 48px; height: 48px; border-radius: 50%; }',
            '}'
        ].join('\n');
        document.head.appendChild(st);
    }

    function syncNudgeVisibility() {
        var nudge = document.getElementById('rxDockNudge');
        if (!nudge) return;
        var directCallBtn = document.getElementById('rxAiDirectCallBtn');
        var directCallActive = Boolean(directCallBtn && directCallBtn.classList.contains('active'));
        var hide = dockOpen || isNudgeDismissed() || directCallActive;
        nudge.classList.toggle('hidden', hide);
    }

    function setOpen(nextOpen) {
        dockOpen = Boolean(nextOpen);
        var root = document.getElementById('rxSupportDockRoot');
        var fab = document.getElementById('rxSupportDockFab');
        if (!root || !fab) return;
        root.classList.toggle('open', dockOpen);
        fab.setAttribute('aria-expanded', dockOpen ? 'true' : 'false');
        fab.innerHTML = dockOpen ? ICONS.close : ICONS.support;
        syncNudgeVisibility();
    }

    function renderDock() {
        // Defensive cleanup: remove any stale single-button legacy WhatsApp circle if cached script injected it.
        var oldBtn = document.getElementById('rxWaFloatBtn');
        if (oldBtn) oldBtn.remove();
        var oldSt = document.getElementById('rxWaFloatStyles');
        if (oldSt) oldSt.remove();

        if (!document.body || !isWaFloatEnabled()) return;
        var cfg = getSupportDockConfig();
        var channels = buildChannels(cfg);
        if (!channels.length && !cfg.aiEnabled) return;

        injectStyles();

        var root = document.getElementById('rxSupportDockRoot');
        var aiSlot = document.getElementById('rxDockAiSlot');
        var preservedBubble = document.getElementById('rxAiBubbleWrap');

        if (!root) {
            root = document.createElement('div');
            root.id = 'rxSupportDockRoot';
            root.className = 'rx-dock-root';
            document.body.appendChild(root);
        }

        if (!aiSlot) {
            aiSlot = document.createElement('div');
            aiSlot.id = 'rxDockAiSlot';
            aiSlot.className = 'rx-dock-ai-slot';
        }
        if (preservedBubble && preservedBubble.parentNode !== aiSlot) {
            aiSlot.appendChild(preservedBubble);
        }

        var menuWrap = document.createElement('div');
        menuWrap.className = 'rx-dock-menu-wrap';
        var menuInner = document.createElement('div');
        menuInner.className = 'rx-dock-menu-inner';
        var menu = document.createElement('div');
        menu.className = 'rx-dock-menu';
        menu.setAttribute('role', 'menu');

        channels.forEach(function (ch, idx) {
            var delayMs = (channels.length - 1 - idx) * 32;
            var el;
            if (ch.kind === 'ai') {
                el = document.createElement('button');
                el.type = 'button';
                el.addEventListener('click', function () {
                    setOpen(false);
                    loadAiCopilot(true);
                });
            } else {
                el = document.createElement('a');
                el.href = ch.href;
                if (ch.external) {
                    el.target = '_blank';
                    el.rel = 'noopener noreferrer';
                }
                el.addEventListener('click', function () { setOpen(false); });
            }
            el.className = 'rx-dock-item';
            el.setAttribute('data-ch', ch.id);
            el.setAttribute('role', 'menuitem');
            el.style.transitionDelay = delayMs + 'ms';
            el.innerHTML = '<span class="rx-dock-item-ic">' + ch.icon + '</span><span>' + ch.label + '</span>';
            menu.appendChild(el);
        });
        menuInner.appendChild(menu);
        menuWrap.appendChild(menuInner);

        var isBn = getUiLang() === 'bn';
        var nudge = document.createElement('div');
        nudge.id = 'rxDockNudge';
        nudge.className = 'rx-dock-nudge';
        var nudgeBtn = document.createElement('button');
        nudgeBtn.type = 'button';
        nudgeBtn.className = 'rx-dock-nudge-btn';
        nudgeBtn.textContent = isBn ? 'সাহায্য লাগবে?' : 'Need help?';
        nudgeBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            setOpen(true);
        });
        var nudgeClose = document.createElement('button');
        nudgeClose.type = 'button';
        nudgeClose.className = 'rx-dock-nudge-x';
        nudgeClose.setAttribute('aria-label', 'Dismiss');
        nudgeClose.innerHTML = ICONS.closeSm;
        nudgeClose.addEventListener('click', function (e) {
            e.stopPropagation();
            try { sessionStorage.setItem(NUDGE_DISMISS_KEY, '1'); } catch (err) {}
            syncNudgeVisibility();
        });
        nudge.appendChild(nudgeBtn);
        nudge.appendChild(nudgeClose);

        var fab = document.createElement('button');
        fab.id = 'rxSupportDockFab';
        fab.type = 'button';
        fab.className = 'rx-dock-fab';
        fab.setAttribute('aria-label', isBn ? 'সাপোর্ট ও AI' : 'Support & AI');
        fab.setAttribute('aria-expanded', 'false');
        fab.innerHTML = ICONS.support;
        fab.addEventListener('click', function (e) {
            e.stopPropagation();
            setOpen(!dockOpen);
        });

        root.innerHTML = '';
        root.appendChild(aiSlot);
        if (channels.length > 0) {
            root.appendChild(menuWrap);
            root.appendChild(nudge);
            root.appendChild(fab);
            setOpen(dockOpen);
        }
    }

    document.addEventListener('click', function (e) {
        if (!dockOpen) return;
        var root = document.getElementById('rxSupportDockRoot');
        if (root && !root.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && dockOpen) setOpen(false);
    });

    function maybeResumeAiSession() {
        var cfg = getSupportDockConfig();
        if (!cfg.aiEnabled) return;

        // Always mount the permanent Eye-Orb (+ mobile 1-tap Direct Call pill) above the Support Dock
        // in idle standby mode with ZERO Gemini API/WebSocket calls until the user clicks.
        loadAiCopilot(false);

        try {
            var raw = sessionStorage.getItem('__rx_ai_session');
            if (raw) {
                var sess = JSON.parse(raw);
                if (sess && sess.active) return;
            }
        } catch (e) {}

        // On desktop (>= 1024px), open the split-screen AI panel by default in idle mode
        // with zero Gemini API/WebSocket calls until the user sends a message or starts Live Call.
        try {
            if (window.innerWidth >= 1024 && sessionStorage.getItem(AI_CLOSED_KEY) !== '1') {
                setTimeout(function () {
                    if (window.innerWidth >= 1024 && sessionStorage.getItem(AI_CLOSED_KEY) !== '1') {
                        loadAiCopilot(true, { autoConnect: false });
                    }
                }, 450);
            }
        } catch (e) {}
    }

    function boot() {
        renderDock();
        maybeResumeAiSession();
    }

    window.addEventListener('rx:langchange', renderDock);
    window.RX_DIRECT_AI_CALL = function () {
        if (window.RXAiCopilot && typeof window.RXAiCopilot.toggleLiveCall === 'function') {
            window.RXAiCopilot.toggleLiveCall();
        } else {
            loadAiCopilot(false);
            setTimeout(function () {
                if (window.RXAiCopilot && typeof window.RXAiCopilot.toggleLiveCall === 'function') {
                    window.RXAiCopilot.toggleLiveCall();
                }
            }, 600);
        }
    };
    window.RX_REFRESH_SUPPORT_DOCK = renderDock;
    window.RX_SYNC_DOCK_NUDGE = syncNudgeVisibility;
    window.RX_MOUNT_WHATSAPP = renderDock;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    setTimeout(renderDock, 1500);
    setTimeout(renderDock, 4000);
})();
