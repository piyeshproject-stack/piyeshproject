/**
 * RANONEX Live AI Copilot — Persistent Zero-Cut Storefront Agent
 *
 * Implements:
 * 1. Persistent #rxAiLiveStage iframe navigation so changing pages NEVER resets chat, WebSocket, or Live Call.
 * 2. Manual Start/Stop voice recording (#rxAiVoiceBtn, continuous: true until user taps Stop -> sends 1 clean message).
 * 3. Separate continuous Live Call (#rxAiCallBtn) running even when minimized; ending call keeps session alive.
 * 4. Full catalog context injected into setup + bilingual Bangla<->English synonym search (never falsely says "no watch").
 * 5. Private local rolling memory across sessions (localStorage['__rx_ai_memory_v1']).
 * 6. Live page metadata awareness (exact product, variants/has_variants, checkout steps) pushed on setup & route changes.
 * 7. Variant-safe, natural purchase flow (checks has_variants before asking color/size; offers cart+more vs direct checkout).
 */
(function (window) {
    'use strict';
    if (window.self !== window.top) return;
    if (window.RXAiCopilot) return;

    var SESSION_KEY = '__rx_ai_session';
    var MEMORY_KEY = '__rx_ai_memory_v1';
    var PICKS_KEY = '__rx_ai_picks';
    var DEFAULT_WS_KEY = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
    var DEFAULT_WS_EPH = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';

    var ICONS = {
        spark: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.2L19 10l-5.1 1.8L12 17l-1.9-5.2L5 10l5.1-1.8L12 3z"/></svg>',
        close: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        min: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
        phone: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
        mic: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',
        stop: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
        send: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>'
    };

    var TXT = {
        bn: {
            title: 'লাইভ AI',
            idle: 'প্রস্তুত',
            connecting: 'সংযুক্ত হচ্ছে...',
            connected: 'সংযুক্ত',
            error: 'সংযোগ ব্যর্থ হয়েছে',
            missingKey: 'GEMINI_LIVE_API_KEY সেট করা হয়নি',
            liveCall: 'লাইভ কল',
            endCall: 'কল শেষ',
            mute: 'মিউট',
            unmute: 'আনমিউট',
            callLiveLabel: 'লাইভ কল চালু',
            callListening: 'শুনছি... সরাসরি কথা বলুন',
            callSpeaking: 'উত্তর বলছে...',
            welcomeTitle: 'কীভাবে সাহায্য করতে পারি?',
            welcomeBody: 'প্রোডাক্ট খোঁজা, তুলনা, পেজে দেখানো বা চেকআউট ফর্ম পূরণ — লিখে, মাইকে রেকর্ড করে, অথবা লাইভ কলে কথা বলুন।',
            placeholder: 'লিখুন বা মাইক চেপে রেকর্ড করুন...',
            q1: 'সেরা ডিসকাউন্ট প্রোডাক্ট দেখাও',
            q2: 'কার্ট ও চেকআউটে সাহায্য করো',
            stThinking: 'উত্তর তৈরি হচ্ছে...',
            stRecording: 'রেকর্ড হচ্ছে... শেষ হলে স্টপ বাটনে চাপুন',
            stNoSpeech: 'এই ব্রাউজারে ভয়েস রেকর্ডিং সাপোর্ট নেই',
            stSearch: 'স্টোরের সব প্রোডাক্ট যাচাই করা হচ্ছে...',
            stShow: 'সাজেস্ট করা প্রোডাক্টগুলো দেখানো হচ্ছে...',
            stHighlight: 'নির্বাচিত প্রোডাক্টগুলো হাইলাইট করা হচ্ছে...',
            stOpen: 'প্রোডাক্ট পেজ খোলা হচ্ছে...',
            stCompare: 'প্রোডাক্টগুলোর তুলনা তৈরি হচ্ছে...',
            stVariant: 'ভ্যারিয়েন্ট ও পরিমাণ সেট করা হচ্ছে...',
            stCart: 'কার্টে যোগ বা অর্ডার প্রস্তুত হচ্ছে...',
            stLocation: 'বিভাগ, জেলা ও উপজেলা মেলানো হচ্ছে...',
            stCheckout: 'চেকআউট ফর্ম পূরণ ও ডেলিভারি চার্জ হিসাব হচ্ছে...',
            stStep: 'চেকআউটের পরবর্তী ধাপে যাওয়া হচ্ছে...',
            stNav: 'পেজ পরিবর্তন হচ্ছে (চ্যাট ও কল চালু থাকবে)...',
            stVoiceErr: 'মাইক্রোফোন পারমিশন পাওয়া যায়নি'
        },
        en: {
            title: 'Live AI',
            idle: 'Ready',
            connecting: 'Connecting...',
            connected: 'Connected',
            error: 'Connection failed',
            missingKey: 'GEMINI_LIVE_API_KEY not configured',
            liveCall: 'Live Call',
            endCall: 'End Call',
            mute: 'Mute',
            unmute: 'Unmute',
            callLiveLabel: 'Live call active',
            callListening: 'Listening... speak naturally',
            callSpeaking: 'Speaking reply...',
            welcomeTitle: 'How can I help?',
            welcomeBody: 'Search, compare, open products, or complete checkout via text, manual mic recording, or continuous Live Call.',
            placeholder: 'Type or tap mic to record...',
            q1: 'Show top discounted items',
            q2: 'Help with checkout',
            stThinking: 'Preparing response...',
            stRecording: 'Recording... tap Stop when finished',
            stNoSpeech: 'Voice dictation is not supported in this browser',
            stSearch: 'Checking full store catalog...',
            stShow: 'Opening recommended products...',
            stHighlight: 'Highlighting selected products...',
            stOpen: 'Opening product page...',
            stCompare: 'Building comparison...',
            stVariant: 'Setting variant & quantity...',
            stCart: 'Updating cart / preparing checkout...',
            stLocation: 'Matching division, district & upazila...',
            stCheckout: 'Filling checkout form & computing delivery...',
            stStep: 'Advancing checkout step...',
            stNav: 'Switching page (session stays alive)...',
            stVoiceErr: 'Microphone permission denied'
        }
    };

    var SYNONYMS = [
        ['ঘড়ি', 'watch'], ['ঘড়ি', 'watch'], ['ওয়াচ', 'watch'], ['ওয়াচ', 'watch'], ['হাতঘড়ি', 'watch'],
        ['পাঞ্জাবি', 'panjabi'], ['পাঞ্জাবী', 'panjabi'],
        ['পাজামা', 'payjama'], ['পায়জামা', 'payjama'],
        ['হুডি', 'hoodie'], ['টি-শার্ট', 't-shirt'], ['টিশার্ট', 't-shirt'], ['শার্ট', 'shirt'],
        ['পাওয়ার ব্যাংক', 'power bank'], ['পাওয়ার ব্যাংক', 'power bank'], ['চার্জার', 'charger'],
        ['ইয়ারফোন', 'earphone'], ['ইয়ারফোন', 'earphone'], ['হেডফোন', 'headphone'], ['এয়ারবাড', 'buds'],
        ['কুলার', 'cooler'], ['ফ্যান', 'cooler'],
        ['লাইট', 'light'], ['নিয়ন', 'neon'], ['রোপ', 'rope'],
        ['গেম', 'game'], ['কনসোল', 'console'],
        ['মাইক্রোফোন', 'mic'], ['মাইক', 'mic'],
        ['ব্যাগ', 'bag'], ['জুতা', 'shoe'], ['রোলেক্স', 'rolex'], ['হুবলট', 'hublot']
    ];

    var state = {
        open: false,
        active: false,
        lang: (window.RX_I18N && window.RX_I18N.getLang && window.RX_I18N.getLang() === 'en') ? 'en' : 'bn',
        messages: [],
        ws: null,
        wsReady: false,
        connecting: false,
        connectPromise: null,
        callActive: false,
        muted: false,
        dictating: false,
        dictatedFinal: '',
        recognition: null,
        inputCtx: null,
        outputCtx: null,
        stream: null,
        processor: null,
        nextPlayTime: 0,
        activeAudioNodes: [],
        streamingBuf: '',
        pendingTextQueue: [],
        catalogCache: [],
        lastMetaSent: '',
        stageFrame: null,
        linkInterceptBound: false
    };

    function t(key) {
        return (TXT[state.lang] && TXT[state.lang][key]) || TXT.en[key] || key;
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function cleanDisplayText(raw) {
        var s = String(raw || '');
        s = s.replace(/\*\*(.*?)\*\*/g, '$1');
        s = s.replace(/`([^`]*)`/g, '$1');
        s = s.replace(/^\s{0,3}#{1,6}\s*/gm, '');
        s = s.replace(/^\s*[\*\-•]\s+/gm, '');
        s = s.replace(/[\*#`]+/g, '');
        s = s.replace(/[ \t]{2,}/g, ' ').trim();
        if (s.length >= 2 && s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') {
            s = s.slice(1, -1).trim();
        }
        return s;
    }

    // ─── Active Viewport Helpers (Top Window OR Persistent Stage Iframe) ───
    function getActiveWin() {
        try {
            if (state.stageFrame && state.stageFrame.contentWindow && state.stageFrame.contentWindow.location.origin === window.location.origin) {
                return state.stageFrame.contentWindow;
            }
        } catch (e) {}
        return window;
    }

    function getActiveDoc() {
        try {
            if (state.stageFrame && state.stageFrame.contentDocument) {
                return state.stageFrame.contentDocument;
            }
        } catch (e) {}
        return document;
    }

    function isInterceptableUrl(href) {
        if (!href) return false;
        var low = String(href).trim().toLowerCase();
        if (!low || low.charAt(0) === '#' || low.indexOf('javascript:') === 0 || low.indexOf('tel:') === 0 ||
            low.indexOf('mailto:') === 0 || low.indexOf('imo:') === 0 || low.indexOf('wa.me') !== -1 ||
            low.indexOf('t.me') !== -1 || low.indexOf('/admin') !== -1) {
            return false;
        }
        try {
            var u = new URL(href, getActiveWin().location.href);
            return u.origin === window.location.origin;
        } catch (e) {
            return false;
        }
    }

    function bindLinkInterceptor(doc) {
        if (!doc || doc.__rxAiLinkBound) return;
        doc.__rxAiLinkBound = true;
        doc.addEventListener('click', function (e) {
            if (!state.active) return;
            if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
            if (!a) return;
            if (a.closest('#rxAiPanel, #rxSupportDockRoot, #rxAiBubbleWrap')) return;
            if (a.getAttribute('target') === '_blank' || a.hasAttribute('download')) return;
            var href = a.getAttribute('href') || '';
            if (!isInterceptableUrl(href)) return;
            e.preventDefault();
            navigateWithoutReload(href);
        }, true);
    }

    function ensureStageFrame() {
        if (state.stageFrame && state.stageFrame.parentNode) return state.stageFrame;
        var frame = document.createElement('iframe');
        frame.id = 'rxAiLiveStage';
        frame.className = 'rx-ai-live-stage';
        frame.title = 'Storefront View';
        frame.addEventListener('load', function () {
            try {
                var fw = frame.contentWindow;
                var fd = frame.contentDocument;
                if (fw && fd) {
                    bindLinkInterceptor(fd);
                    if (window.history && window.history.replaceState) {
                        window.history.replaceState({}, '', fw.location.pathname + fw.location.search + fw.location.hash);
                    }
                    // Give product/shop/checkout pages a brief moment to hydrate state before pushing metadata to AI
                    setTimeout(function () {
                        pushLivePageContext(true);
                    }, 650);
                }
            } catch (e) {}
        });
        document.body.appendChild(frame);
        document.body.classList.add('rx-ai-stage-active');
        state.stageFrame = frame;
        return frame;
    }

    function navigateWithoutReload(rawUrl) {
        var resolved = rawUrl;
        try {
            var u = new URL(rawUrl, getActiveWin().location.href);
            resolved = u.pathname + u.search + u.hash;
        } catch (e) {}
        var finalUrl = (window.BRAND && window.BRAND.url) ? window.BRAND.url(resolved) : resolved;
        setStatus(t('stNav'), 'busy');
        state.active = true;
        saveSession();
        var frame = ensureStageFrame();
        frame.src = finalUrl;
        if (window.history && window.history.replaceState) {
            try { window.history.replaceState({}, '', finalUrl); } catch (e) {}
        }
        return finalUrl;
    }

    // ─── Private Local Rolling Memory (Session 1 + 2 -> Session 3 Summary) ─
    function loadMemory() {
        try {
            var raw = localStorage.getItem(MEMORY_KEY);
            if (!raw) return { summary: '', sessions: [] };
            var m = JSON.parse(raw);
            return (m && typeof m === 'object') ? { summary: String(m.summary || ''), sessions: Array.isArray(m.sessions) ? m.sessions : [] } : { summary: '', sessions: [] };
        } catch (e) {
            return { summary: '', sessions: [] };
        }
    }

    function updateMemoryFromMessages() {
        try {
            var mem = loadMemory();
            var snippetLines = state.messages
                .filter(function (m) { return (m.role === 'user' || m.role === 'assistant') && m.text; })
                .slice(-14)
                .map(function (m) { return (m.role === 'user' ? 'User: ' : 'AI: ') + String(m.text).slice(0, 140); });
            if (!snippetLines.length) return;
            var currentDigest = snippetLines.join(' | ');
            var sessions = mem.sessions.slice(-5);
            var last = sessions[sessions.length - 1];
            var nowId = state.sessionStartId || (state.sessionStartId = String(Date.now()));
            if (last && last.id === nowId) {
                last.digest = currentDigest;
            } else {
                sessions.push({ id: nowId, ts: new Date().toISOString().slice(0, 10), digest: currentDigest });
            }
            var rolling = sessions.map(function (s, i) { return 'S' + (i + 1) + '(' + s.ts + '): ' + s.digest; }).join('\n');
            if (rolling.length > 1800) rolling = rolling.slice(-1800);
            localStorage.setItem(MEMORY_KEY, JSON.stringify({ summary: rolling, sessions: sessions.slice(-5) }));
        } catch (e) {}
    }

    function saveSession() {
        try {
            sessionStorage.setItem(SESSION_KEY, JSON.stringify({
                active: state.active,
                open: state.open,
                lang: state.lang,
                messages: state.messages.slice(-40)
            }));
        } catch (e) {}
        updateMemoryFromMessages();
    }

    function loadSession() {
        try {
            var raw = sessionStorage.getItem(SESSION_KEY);
            if (!raw) return;
            var s = JSON.parse(raw);
            if (!s) return;
            if (s.lang === 'en' || s.lang === 'bn') state.lang = s.lang;
            if (Array.isArray(s.messages)) state.messages = s.messages;
            state.active = Boolean(s.active);
            state.open = Boolean(s.open && window.innerWidth > 768);
        } catch (e) {}
    }

    // ─── UI Rendering ──────────────────────────────────────────────────────
    function setStatus(text, mode) {
        var bar = document.getElementById('rxAiStatusBar');
        var barTx = document.getElementById('rxAiStatusText');
        var dot = document.getElementById('rxAiConnDot');
        var subTx = document.getElementById('rxAiConnText');
        var bPill = document.getElementById('rxAiBubbleStatus');
        var bBtn = document.getElementById('rxAiBubbleBtn');

        if (dot && mode) dot.className = 'rx-ai-dot ' + (mode === 'live' ? 'live' : mode === 'busy' ? 'busy' : mode === 'err' ? 'err' : '');
        if (subTx && mode) subTx.textContent = mode === 'live' ? t('connected') : mode === 'busy' ? t('connecting') : mode === 'err' ? t('error') : t('idle');
        if (bar && barTx) {
            if (text) { barTx.textContent = text; bar.classList.remove('hidden'); }
            else { bar.classList.add('hidden'); }
        }
        if (bPill) {
            if (text && !state.open) { bPill.textContent = text; bPill.classList.remove('hidden'); }
            else { bPill.classList.add('hidden'); }
        }
        if (bBtn) bBtn.classList.toggle('speaking', state.callActive);
    }

    function renderMessages() {
        var body = document.getElementById('rxAiBody');
        if (!body) return;
        if (!state.messages.length) {
            body.innerHTML =
                '<div class="rx-ai-welcome">' +
                    '<h4>' + esc(t('welcomeTitle')) + '</h4>' +
                    '<p>' + esc(t('welcomeBody')) + '</p>' +
                    '<div class="rx-ai-quick-row">' +
                        '<button type="button" class="rx-ai-quick-btn" data-q="' + esc(t('q1')) + '">' + esc(t('q1')) + '</button>' +
                        '<button type="button" class="rx-ai-quick-btn" data-q="' + esc(t('q2')) + '">' + esc(t('q2')) + '</button>' +
                    '</div>' +
                '</div>';
            body.querySelectorAll('.rx-ai-quick-btn').forEach(function (btn) {
                btn.addEventListener('click', function () { sendUserText(btn.getAttribute('data-q') || ''); });
            });
            return;
        }
        body.innerHTML = state.messages.map(function (m) {
            if (m.html) return '<div class="rx-ai-msg ' + esc(m.role) + '">' + m.html + '</div>';
            return '<div class="rx-ai-msg ' + esc(m.role) + '">' + esc(m.text).replace(/\n/g, '<br>') + '</div>';
        }).join('');
        body.scrollTop = body.scrollHeight;
    }

    function pushMessage(role, text, html) {
        var cleaned = html ? '' : (role === 'assistant' ? cleanDisplayText(text) : String(text || '').trim());
        if (!html && !cleaned) return;
        state.messages.push({ role: role, text: cleaned, html: html || '' });
        saveSession();
        renderMessages();
    }

    function updateLiveBubble(id, role, text) {
        var cleaned = cleanDisplayText(text);
        if (!cleaned) return;
        var body = document.getElementById('rxAiBody');
        if (!body) return;
        var el = document.getElementById(id);
        if (!el) {
            el = document.createElement('div');
            el.id = id;
            el.className = 'rx-ai-msg ' + role;
            body.appendChild(el);
        }
        el.innerHTML = esc(cleaned).replace(/\n/g, '<br>');
        body.scrollTop = body.scrollHeight;
    }

    function finalizeStreamingAssistant() {
        var el = document.getElementById('rxAiLiveStream');
        if (el) el.remove();
        var clean = cleanDisplayText(state.streamingBuf);
        state.streamingBuf = '';
        if (clean && !state.callActive) pushMessage('assistant', clean);
    }

    function syncCallUi() {
        var callBtn = document.getElementById('rxAiCallBtn');
        var callBtnTx = document.getElementById('rxAiCallBtnText');
        var voiceBtn = document.getElementById('rxAiVoiceBtn');
        var callBar = document.getElementById('rxAiCallBar');
        var muteBtn = document.getElementById('rxAiMuteBtn');
        var endBtn = document.getElementById('rxAiEndCallBtn');
        var callBarLbl = document.getElementById('rxAiCallBarLabel');
        var bBtn = document.getElementById('rxAiBubbleBtn');

        if (callBtn) callBtn.classList.toggle('active', state.callActive);
        if (callBtnTx) callBtnTx.textContent = state.callActive ? t('endCall') : t('liveCall');
        if (voiceBtn) {
            voiceBtn.classList.toggle('recording', state.dictating);
            voiceBtn.innerHTML = state.dictating ? ICONS.stop : ICONS.mic;
            voiceBtn.title = state.dictating ? 'Stop & send recording' : 'Record voice message';
        }
        if (callBar) callBar.classList.toggle('hidden', !state.callActive);
        if (callBarLbl) callBarLbl.textContent = state.callActive ? t('callLiveLabel') : '';
        if (muteBtn) { muteBtn.textContent = state.muted ? t('unmute') : t('mute'); muteBtn.classList.toggle('muted', state.muted); }
        if (endBtn) endBtn.textContent = t('endCall');
        if (bBtn) bBtn.classList.toggle('speaking', state.callActive);
    }

    function syncLanguageLabels() {
        var ttl = document.getElementById('rxAiTitle');
        var inp = document.getElementById('rxAiInput');
        if (ttl) ttl.textContent = t('title');
        if (inp) inp.placeholder = t('placeholder');
        document.querySelectorAll('.rx-ai-lang-btn').forEach(function (b) {
            b.classList.toggle('active', b.getAttribute('data-lang') === state.lang);
        });
        syncCallUi();
        renderMessages();
        setStatus(state.callActive ? t('callListening') : '', state.wsReady ? 'live' : 'idle');
    }

    function mountBubbleIntoDock() {
        var bubbleWrap = document.getElementById('rxAiBubbleWrap');
        if (!bubbleWrap) return;
        var slot = document.getElementById('rxDockAiSlot');
        if (slot) {
            bubbleWrap.classList.remove('floating-fallback');
            if (bubbleWrap.parentNode !== slot) slot.appendChild(bubbleWrap);
        } else {
            bubbleWrap.classList.add('floating-fallback');
            if (bubbleWrap.parentNode !== document.body) document.body.appendChild(bubbleWrap);
        }
    }

    function buildDom() {
        if (document.getElementById('rxAiPanel')) { mountBubbleIntoDock(); return; }

        var backdrop = document.createElement('div');
        backdrop.id = 'rxAiBackdrop';
        backdrop.className = 'rx-ai-backdrop';
        backdrop.addEventListener('click', minimize);
        document.body.appendChild(backdrop);

        var panel = document.createElement('aside');
        panel.id = 'rxAiPanel';
        panel.className = 'rx-ai-panel';
        panel.setAttribute('aria-label', 'Live AI Copilot');
        panel.innerHTML =
            '<div class="rx-ai-grab"></div>' +
            '<div class="rx-ai-head">' +
                '<div class="rx-ai-brand">' +
                    '<div class="rx-ai-mark">' + ICONS.spark + '</div>' +
                    '<div>' +
                        '<div class="rx-ai-title" id="rxAiTitle">' + esc(t('title')) + '</div>' +
                        '<div class="rx-ai-sub"><span class="rx-ai-dot" id="rxAiConnDot"></span><span id="rxAiConnText">' + esc(t('idle')) + '</span></div>' +
                    '</div>' +
                '</div>' +
                '<div class="rx-ai-head-actions">' +
                    '<button type="button" class="rx-ai-call-btn" id="rxAiCallBtn">' + ICONS.phone + '<span id="rxAiCallBtnText">' + esc(t('liveCall')) + '</span></button>' +
                    '<div class="rx-ai-lang-switch">' +
                        '<button type="button" class="rx-ai-lang-btn" data-lang="bn">বাং</button>' +
                        '<button type="button" class="rx-ai-lang-btn" data-lang="en">EN</button>' +
                    '</div>' +
                    '<button type="button" class="rx-ai-icon-btn" id="rxAiMinBtn" title="Minimize">' + ICONS.min + '</button>' +
                    '<button type="button" class="rx-ai-icon-btn" id="rxAiCloseBtn" title="Close">' + ICONS.close + '</button>' +
                '</div>' +
            '</div>' +
            '<div class="rx-ai-call-bar hidden" id="rxAiCallBar">' +
                '<span class="rx-ai-call-meta"><span class="rx-ai-call-dot"></span><span id="rxAiCallBarLabel">' + esc(t('callLiveLabel')) + '</span></span>' +
                '<span class="rx-ai-call-actions">' +
                    '<button type="button" class="rx-ai-call-chip" id="rxAiMuteBtn">' + esc(t('mute')) + '</button>' +
                    '<button type="button" class="rx-ai-call-chip end" id="rxAiEndCallBtn">' + esc(t('endCall')) + '</button>' +
                '</span>' +
            '</div>' +
            '<div class="rx-ai-status-bar hidden" id="rxAiStatusBar"><span class="rx-ai-spinner"></span><span id="rxAiStatusText"></span></div>' +
            '<div class="rx-ai-body" id="rxAiBody"></div>' +
            '<div class="rx-ai-foot">' +
                '<div class="rx-ai-composer">' +
                    '<input type="text" class="rx-ai-input" id="rxAiInput" placeholder="' + esc(t('placeholder')) + '">' +
                    '<button type="button" class="rx-ai-act-btn" id="rxAiVoiceBtn" title="Record voice message">' + ICONS.mic + '</button>' +
                    '<button type="button" class="rx-ai-act-btn send" id="rxAiSendBtn" title="Send">' + ICONS.send + '</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(panel);

        var bubbleWrap = document.createElement('div');
        bubbleWrap.id = 'rxAiBubbleWrap';
        bubbleWrap.className = 'rx-ai-bubble-wrap';
        bubbleWrap.innerHTML =
            '<div class="rx-ai-bubble-status hidden" id="rxAiBubbleStatus"></div>' +
            '<button type="button" class="rx-ai-bubble-btn" id="rxAiBubbleBtn" aria-label="Open AI Session">' + ICONS.spark + '</button>';
        document.body.appendChild(bubbleWrap);
        mountBubbleIntoDock();

        panel.querySelectorAll('.rx-ai-lang-btn').forEach(function (b) {
            b.addEventListener('click', function () {
                state.lang = b.getAttribute('data-lang') === 'en' ? 'en' : 'bn';
                saveSession();
                syncLanguageLabels();
                if (state.ws && state.wsReady) {
                    sendClientTextNow('Please reply strictly in ' + (state.lang === 'bn' ? 'natural Bangladeshi Bengali' : 'plain English') + ' with zero markdown symbols.');
                }
            });
        });

        document.getElementById('rxAiMinBtn').addEventListener('click', minimize);
        document.getElementById('rxAiCloseBtn').addEventListener('click', closeSession);
        document.getElementById('rxAiBubbleBtn').addEventListener('click', open);
        document.getElementById('rxAiCallBtn').addEventListener('click', toggleLiveCall);
        document.getElementById('rxAiVoiceBtn').addEventListener('click', toggleManualVoiceRecord);
        document.getElementById('rxAiEndCallBtn').addEventListener('click', stopLiveCall);
        document.getElementById('rxAiMuteBtn').addEventListener('click', function () { state.muted = !state.muted; syncCallUi(); });
        document.getElementById('rxAiSendBtn').addEventListener('click', function () {
            var inp = document.getElementById('rxAiInput');
            if (inp && inp.value.trim()) {
                var v = inp.value.trim();
                inp.value = '';
                sendUserText(v);
            }
        });
        document.getElementById('rxAiInput').addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.getElementById('rxAiSendBtn').click(); }
        });

        bindLinkInterceptor(document);
        syncLanguageLabels();
    }

    // ─── Full Store Catalog & Bilingual Search ─────────────────────────────
    function getProductFinalPrice(p) {
        var base = Number(p.base_price || 0);
        var disc = Number(p.flash_sale_price || 0);
        return disc > 0 ? Math.max(0, base - disc) : base;
    }

    function normalizeVariants(rawVars) {
        var list = rawVars;
        if (typeof list === 'string') {
            try { list = JSON.parse(list); } catch (e) { list = []; }
        }
        if (!Array.isArray(list)) return [];
        return list.map(function (v) {
            var color = String((v && (v.colorName || v.color)) || '').trim();
            var sizes = [];
            if (v && Array.isArray(v.sizes)) {
                sizes = v.sizes.map(function (s) { return typeof s === 'string' ? s.trim() : String((s && (s.size || s.name)) || '').trim(); }).filter(Boolean);
            } else if (v && v.sizes && typeof v.sizes === 'object') {
                sizes = Object.keys(v.sizes).filter(Boolean);
            }
            return { color: color, sizes: sizes };
        }).filter(function (v) { return v.color || v.sizes.length; });
    }

    function hasRealVariants(rawVars) {
        var vars = normalizeVariants(rawVars);
        if (!vars.length) return false;
        if (vars.length > 1) return true;
        var only = vars[0];
        if (only.sizes.length > 1) return true;
        var isDefaultColor = !only.color || /^(default|standard|std|n\/a|none)$/i.test(only.color);
        var isDefaultSize = !only.sizes.length || /^(default|standard|std|free|one size|n\/a|none)$/i.test(only.sizes[0]);
        return !(isDefaultColor && isDefaultSize);
    }

    async function loadFullCatalog() {
        var aw = getActiveWin();
        if (Array.isArray(aw.allProducts) && aw.allProducts.length) {
            state.catalogCache = aw.allProducts;
            return state.catalogCache;
        }
        if (state.catalogCache.length) return state.catalogCache;
        try {
            var res = await fetch('/api/public-data').then(function (r) { return r.json(); });
            if (res && res.success && res.data && Array.isArray(res.data.products)) {
                state.catalogCache = res.data.products;
                return state.catalogCache;
            }
        } catch (e) {}
        return [];
    }

    function buildCatalogDigest(catalog) {
        if (!Array.isArray(catalog) || !catalog.length) return '';
        return catalog.slice(0, 80).map(function (p) {
            var price = getProductFinalPrice(p);
            var disc = Number(p.flash_sale_price || 0);
            var hv = hasRealVariants(p.variants) ? 'variants:yes' : 'variants:no';
            return '[' + p.id + '] ' + String(p.name || '').slice(0, 55) + ' — ৳' + price + (disc > 0 ? ' (-৳' + disc + ')' : '') + ' (' + hv + ')';
        }).join('\n');
    }

    function expandQueryTokens(qRaw) {
        var q = String(qRaw || '').trim().toLowerCase();
        var terms = [];
        if (q) terms.push(q);
        SYNONYMS.forEach(function (pair) {
            if (q.indexOf(pair[0]) !== -1) terms.push(pair[1]);
            if (q.indexOf(pair[1]) !== -1) terms.push(pair[0]);
        });
        q.split(/\s+/).forEach(function (tok) {
            if (tok.length >= 2) terms.push(tok);
        });
        return Array.from(new Set(terms));
    }

    // ─── Rich Live Page Metadata Snapshot ──────────────────────────────────
    function inspectActivePageMetadata() {
        var w = getActiveWin();
        var d = getActiveDoc();
        var path = (w.location.pathname || '/').toLowerCase();
        var search = w.location.search || '';
        var pageType = path.indexOf('/product') !== -1 ? 'product'
            : path.indexOf('/shop') !== -1 ? 'shop'
            : path.indexOf('/checkout') !== -1 ? 'checkout'
            : path.indexOf('/cart') !== -1 ? 'cart'
            : path.indexOf('/track') !== -1 ? 'track' : 'home';

        var meta = {
            page_type: pageType,
            path: path + search,
            store_name: (typeof CONFIG !== 'undefined' && CONFIG.STORE_NAME) ? CONFIG.STORE_NAME : 'Store',
            checkout_steps_mode: (typeof w.getCheckoutSteps === 'function') ? w.getCheckoutSteps() : (typeof CONFIG !== 'undefined' && CONFIG.CHECKOUT_STEPS === 2 ? 2 : 3)
        };

        try {
            var cartRaw = JSON.parse(localStorage.getItem((typeof CONFIG !== 'undefined' && CONFIG.CART_KEY) || 'fbr_cart') || '[]');
            meta.cart_count = Array.isArray(cartRaw) ? cartRaw.reduce(function (s, i) { return s + (Number(i.quantity) || 1); }, 0) : 0;
            meta.cart_items = Array.isArray(cartRaw) ? cartRaw.slice(0, 8).map(function (i) {
                return { id: i.productId || i.id, name: i.productName || i.name, qty: i.quantity || 1, price: i.price, color: i.color || '', size: i.size || '' };
            }) : [];
        } catch (e) {}

        if (pageType === 'product') {
            var prod = w.product || null;
            if (prod) {
                var normVars = normalizeVariants(prod.variants);
                meta.current_product = {
                    id: String(prod.id),
                    name: String(prod.name || ''),
                    price: getProductFinalPrice(prod),
                    base_price: Number(prod.base_price || 0),
                    discount: Number(prod.flash_sale_price || 0),
                    has_variants: hasRealVariants(prod.variants),
                    variants: normVars,
                    selected_color: w.selectedColor ? (w.selectedColor.colorName || w.selectedColor.color || '') : '',
                    selected_size: w.selectedSize ? (w.selectedSize.size || w.selectedSize.name || '') : '',
                    selected_qty: Number(w.currentQty || 1)
                };
            } else {
                var titleEl = d.querySelector('#productName, h1');
                if (titleEl) meta.current_product_heading = titleEl.textContent.trim();
            }
        } else if (pageType === 'shop' && Array.isArray(w.__aiPickIds) && w.__aiPickIds.length) {
            meta.active_ai_picks = w.__aiPickIds;
        } else if (pageType === 'checkout') {
            var g = function (id) { var el = d.getElementById(id); return el ? el.value : ''; };
            meta.checkout_form = {
                name: g('custName'), phone: g('custPhone'), division: g('divSelect'),
                district: g('distSelect'), upazila: g('upaSelect'), address: g('custAddress')
            };
        }

        return meta;
    }

    function pushLivePageContext(force) {
        if (!state.ws || !state.wsReady) return;
        var meta = inspectActivePageMetadata();
        var serialized = JSON.stringify(meta);
        if (!force && serialized === state.lastMetaSent) return;
        state.lastMetaSent = serialized;
        sendClientTextNow('[LIVE PAGE METADATA — silent context update, do not reply until user speaks] ' + serialized);
    }

    // ─── Tool Declarations ─────────────────────────────────────────────────
    var TOOL_DECLARATIONS = [
        { name: 'get_page_context', description: 'Read exact live page metadata: current product details, whether it has real variants (has_variants), cart items, and checkout mode/fields.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'search_products', description: 'Search full store catalog (supports Bangla & English terms like ঘড়ি/watch).', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } } } },
        { name: 'show_products', description: 'Show recommended products cleanly. 1 item opens /product?id=...; 2+ items opens curated /shop?ai_picks=... view (0 Worker calls).', parameters: { type: 'OBJECT', properties: { product_ids: { type: 'ARRAY', items: { type: 'STRING' } }, title: { type: 'STRING' } }, required: ['product_ids'] } },
        { name: 'highlight_products', description: 'Spotlight product cards on the active page with #1, #2, #3 badges.', parameters: { type: 'OBJECT', properties: { product_ids: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['product_ids'] } },
        { name: 'open_product', description: 'Open a product detail page inside the persistent stage without resetting chat or Live Call.', parameters: { type: 'OBJECT', properties: { product_id: { type: 'STRING' } }, required: ['product_id'] } },
        { name: 'compare_products', description: 'Show a side-by-side comparison card for 2 products inside the chat.', parameters: { type: 'OBJECT', properties: { product_ids: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['product_ids'] } },
        { name: 'select_variant', description: 'Select color, size, and quantity on the active product page ONLY when has_variants is true.', parameters: { type: 'OBJECT', properties: { color: { type: 'STRING' }, size: { type: 'STRING' }, quantity: { type: 'NUMBER' } } } },
        { name: 'buy_now_or_add_to_cart', description: 'Click Buy Now or Add to Cart on the active product page after user confirms whether they want only this item or more items.', parameters: { type: 'OBJECT', properties: { mode: { type: 'STRING' }, color: { type: 'STRING' }, size: { type: 'STRING' }, quantity: { type: 'NUMBER' } }, required: ['mode'] } },
        { name: 'get_bd_locations', description: 'Match Bangladesh division, district & upazila from local JSON (Bangla or English).', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } }, required: ['query'] } },
        { name: 'fill_checkout_form', description: 'Fill checkout customer/address fields on the active checkout page and compute delivery charge.', parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' }, phone: { type: 'STRING' }, secondary_phone: { type: 'STRING' }, email: { type: 'STRING' }, division: { type: 'STRING' }, district: { type: 'STRING' }, upazila: { type: 'STRING' }, address: { type: 'STRING' } } } },
        { name: 'advance_checkout_step', description: 'Move checkout forward (respecting 2-step vs 3-step mode). Never submit final payment automatically.', parameters: { type: 'OBJECT', properties: { target_step: { type: 'NUMBER' } } } },
        { name: 'navigate_page', description: 'Navigate to another route (/shop, /cart, /checkout, /track, /) inside the persistent stage.', parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' } }, required: ['path'] } }
    ];

    function normLoc(s) {
        return String(s || '').toLowerCase()
            .replace(/কুমিল্লা/g, 'cumilla').replace(/সদর/g, 'sadar')
            .replace(/ঢাকা/g, 'dhaka').replace(/চট্টগ্রাম/g, 'chattogram')
            .replace(/সিলেট/g, 'sylhet').replace(/রাজশাহী/g, 'rajshahi')
            .replace(/খুলনা/g, 'khulna').replace(/বরিশাল/g, 'barishal')
            .replace(/রংপুর/g, 'rangpur').replace(/ময়মনসিংহ|ময়মনসিংহ/g, 'mymensingh')
            .replace(/chittagong/g, 'chattogram').replace(/comilla/g, 'cumilla')
            .replace(/bogra/g, 'bogura').replace(/jessore/g, 'jashore')
            .replace(/barisal/g, 'barishal')
            .replace(/[^a-z0-9]/g, '');
    }

    async function executeTool(name, args) {
        args = args || {};
        var w = getActiveWin();
        var d = getActiveDoc();

        if (name === 'get_page_context') {
            return inspectActivePageMetadata();
        }

        if (name === 'search_products') {
            setStatus(t('stSearch'), 'busy');
            var pool = (await loadFullCatalog()).slice();
            var qRaw = String(args.query || '').trim();
            var terms = expandQueryTokens(qRaw);
            if (qRaw && qRaw.length >= 2) {
                var apiBase = (typeof CONFIG !== 'undefined' ? (CONFIG.PROXY_API_URL || CONFIG.HF_API_BASE || '') : '').replace(/\/+$/, '');
                if (apiBase) {
                    try {
                        var remoteQ = terms.find(function (tk) { return /^[a-z0-9 ]+$/i.test(tk); }) || qRaw;
                        var remote = await fetch(apiBase + '/search-products?q=' + encodeURIComponent(remoteQ)).then(function (r) { return r.json(); });
                        if (remote && remote.success && Array.isArray(remote.products) && remote.products.length) {
                            var seen = {};
                            pool.forEach(function (x) { seen[String(x.id)] = true; });
                            remote.products.forEach(function (x) { if (x && x.id && !seen[String(x.id)]) pool.push(x); });
                        }
                    } catch (e) {}
                }
            }
            var matches = terms.length
                ? pool.filter(function (p) {
                    var hay = (String(p.name || '') + ' ' + String(p.description || '') + ' ' + String(p.tags || '') + ' ' + String(p.slug || '')).toLowerCase();
                    return terms.some(function (tk) { return hay.indexOf(tk) !== -1; });
                })
                : pool.sort(function (a, b) { return Number(b.flash_sale_price || 0) - Number(a.flash_sale_price || 0); });
            return {
                count: matches.length,
                items: matches.slice(0, 10).map(function (p) {
                    return {
                        id: String(p.id),
                        name: String(p.name || ''),
                        price: getProductFinalPrice(p),
                        base_price: Number(p.base_price || 0),
                        discount: Number(p.flash_sale_price || 0),
                        has_variants: hasRealVariants(p.variants),
                        variants: normalizeVariants(p.variants)
                    };
                })
            };
        }

        if (name === 'show_products') {
            setStatus(t('stShow'), 'busy');
            var ids = Array.isArray(args.product_ids) ? args.product_ids.map(String).filter(Boolean) : [];
            var title = cleanDisplayText(args.title || '');
            if (!ids.length) return { ok: false, reason: 'No product IDs supplied.' };
            if (ids.length === 1) {
                navigateWithoutReload('/product?id=' + encodeURIComponent(ids[0]));
                return { ok: true, mode: 'single_product', product_id: ids[0] };
            }
            try { sessionStorage.setItem(PICKS_KEY, JSON.stringify({ ids: ids, title: title })); } catch (e) {}
            if (typeof w.RX_APPLY_AI_PICKS === 'function') {
                w.RX_APPLY_AI_PICKS(ids, title);
                return { ok: true, mode: 'curated_live_update', count: ids.length };
            }
            navigateWithoutReload('/shop?ai_picks=' + encodeURIComponent(ids.join(',')) + (title ? '&ai_title=' + encodeURIComponent(title) : ''));
            return { ok: true, mode: 'curated_page', count: ids.length };
        }

        if (name === 'highlight_products') {
            setStatus(t('stHighlight'), 'busy');
            d.querySelectorAll('.rx-ai-spotlight').forEach(function (el) { el.classList.remove('rx-ai-spotlight'); });
            d.querySelectorAll('.rx-ai-spot-badge').forEach(function (el) { el.remove(); });
            var hIds = Array.isArray(args.product_ids) ? args.product_ids.map(String) : [];
            var highlighted = [];
            hIds.forEach(function (id, idx) {
                var link = d.querySelector('a[href*="id=' + id + '"]');
                var card = link ? (link.closest('.v3-card, .product-card, .v3-mega-card') || link) : null;
                if (card) {
                    card.classList.add('rx-ai-spotlight');
                    var badge = d.createElement('span');
                    badge.className = 'rx-ai-spot-badge';
                    badge.textContent = '#' + (idx + 1);
                    card.appendChild(badge);
                    if (highlighted.length === 0) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    highlighted.push(id);
                }
            });
            return { highlighted_ids: highlighted, total_requested: hIds.length };
        }

        if (name === 'open_product') {
            setStatus(t('stOpen'), 'busy');
            var pUrl = navigateWithoutReload('/product?id=' + encodeURIComponent(String(args.product_id || '')));
            return { ok: true, url: pUrl, persistent_stage: true };
        }

        if (name === 'compare_products') {
            setStatus(t('stCompare'), 'busy');
            var cat = await loadFullCatalog();
            var cIds = Array.isArray(args.product_ids) ? args.product_ids.map(String).slice(0, 2) : [];
            var picked = cIds.map(function (id) { return cat.find(function (p) { return String(p.id) === id; }); }).filter(Boolean);
            if (picked.length === 2) {
                var html = '<div class="rx-ai-compare-card">' +
                    '<div class="rx-ai-compare-row"><div class="rx-ai-compare-cell">' + esc(picked[0].name) + '</div><div class="rx-ai-compare-cell">' + esc(picked[1].name) + '</div></div>' +
                    '<div class="rx-ai-compare-row"><div class="rx-ai-compare-cell">৳' + getProductFinalPrice(picked[0]) + '</div><div class="rx-ai-compare-cell">৳' + getProductFinalPrice(picked[1]) + '</div></div>' +
                '</div>';
                pushMessage('assistant', '', html);
                return { compared: picked.map(function (p) { return { id: p.id, name: p.name, price: getProductFinalPrice(p) }; }) };
            }
            return { error: 'Need 2 valid product IDs to compare.' };
        }

        if (name === 'select_variant') {
            setStatus(t('stVariant'), 'busy');
            var clicked = [];
            if (args.color) {
                var wantC = String(args.color).toLowerCase();
                d.querySelectorAll('[data-color], .color-swatch, .variant-color-btn').forEach(function (el) {
                    var txt = (el.getAttribute('data-color') || el.getAttribute('title') || el.textContent || '').toLowerCase();
                    if (txt.indexOf(wantC) !== -1) { el.click(); clicked.push('color:' + args.color); }
                });
            }
            if (args.size) {
                var wantS = String(args.size).toLowerCase();
                d.querySelectorAll('[data-size], .size-btn, .variant-size-btn').forEach(function (el) {
                    var txt = (el.getAttribute('data-size') || el.textContent || '').trim().toLowerCase();
                    if (txt === wantS) { el.click(); clicked.push('size:' + args.size); }
                });
            }
            if (args.quantity) {
                var qInp = d.getElementById('qtyInput') || d.querySelector('input[type="number"]');
                if (qInp) { qInp.value = String(Math.max(1, Number(args.quantity) || 1)); clicked.push('qty:' + qInp.value); }
            }
            return { applied: clicked };
        }

        if (name === 'buy_now_or_add_to_cart') {
            setStatus(t('stCart'), 'busy');
            if (String(args.mode || '') === 'buy_now') {
                var buyBtn = d.querySelector('#buyNowBtn, .btn-buy-now');
                if (buyBtn) {
                    if (typeof w.buyNow === 'function') {
                        // Intercept checkout redirect into the persistent stage iframe so Live Call/Chat never cuts off
                        state.active = true;
                        saveSession();
                        buyBtn.click();
                        return { ok: true, action: 'buy_now_clicked' };
                    }
                    buyBtn.click();
                    return { ok: true, action: 'buy_now_clicked' };
                }
            }
            var addBtn = d.querySelector('#addToCartBtn, .btn-add-cart');
            if (addBtn) { addBtn.click(); return { ok: true, action: 'add_to_cart_clicked' }; }
            return { ok: false, reason: 'Open a product page first.' };
        }

        if (name === 'get_bd_locations') {
            setStatus(t('stLocation'), 'busy');
            var qNorm = normLoc(args.query);
            var map = null;
            try { map = await fetch('/assets/data/bd-locations.json', { cache: 'force-cache' }).then(function (r) { return r.json(); }); } catch (e) { return { error: 'Failed to load bd-locations.json' }; }
            var results = [];
            Object.keys(map || {}).forEach(function (divName) {
                (map[divName] || []).forEach(function (dObj) {
                    var distName = dObj.district || '';
                    var upas = dObj.upazillas || dObj.upazilla || dObj.upazila || [];
                    upas.forEach(function (uName) {
                        if (qNorm && normLoc(divName + ' ' + distName + ' ' + uName).indexOf(qNorm) !== -1) {
                            results.push({ division: divName, district: distName, upazila: uName });
                        }
                    });
                });
            });
            return { matches: results.slice(0, 10) };
        }

        if (name === 'fill_checkout_form') {
            setStatus(t('stCheckout'), 'busy');
            var setVal = function (id, val) {
                var el = d.getElementById(id);
                if (el && val !== undefined && val !== null && String(val).trim() !== '') {
                    el.value = String(val).trim();
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                    return true;
                }
                return false;
            };
            var filled = [];
            if (setVal('custName', args.name)) filled.push('name');
            if (setVal('custPhone', args.phone)) filled.push('phone');
            if (setVal('custPhone2', args.secondary_phone)) filled.push('secondary_phone');
            if (setVal('custEmail', args.email)) filled.push('email');
            if (setVal('custAddress', args.address)) filled.push('address');
            if (args.division) {
                setVal('divSelect', args.division);
                if (typeof w.loadDistricts === 'function') w.loadDistricts();
                await new Promise(function (r) { setTimeout(r, 180); });
                filled.push('division');
            }
            if (args.district) {
                var distSel = d.getElementById('distSelect');
                if (distSel) {
                    var targetD = normLoc(args.district);
                    for (var i = 0; i < distSel.options.length; i++) {
                        if (normLoc(distSel.options[i].value) === targetD) { distSel.value = distSel.options[i].value; break; }
                    }
                    if (typeof w.loadUpazilas === 'function') w.loadUpazilas();
                    if (typeof w.calcDelivery === 'function') w.calcDelivery();
                    await new Promise(function (r) { setTimeout(r, 120); });
                    filled.push('district');
                }
            }
            if (args.upazila) {
                var upaSel = d.getElementById('upaSelect');
                if (upaSel) {
                    var targetU = normLoc(args.upazila);
                    for (var j = 0; j < upaSel.options.length; j++) {
                        if (normLoc(upaSel.options[j].value).indexOf(targetU) !== -1) { upaSel.value = upaSel.options[j].value; break; }
                    }
                    filled.push('upazila');
                }
            }
            var delEl = d.getElementById('smDelivery');
            var totEl = d.getElementById('smTotal');
            return {
                filled: filled,
                checkout_steps_mode: (typeof w.getCheckoutSteps === 'function') ? w.getCheckoutSteps() : 3,
                delivery_charge_text: delEl ? delEl.textContent : '',
                order_total_text: totEl ? totEl.textContent : ''
            };
        }

        if (name === 'advance_checkout_step') {
            setStatus(t('stStep'), 'busy');
            var stepsMode = (typeof w.getCheckoutSteps === 'function') ? w.getCheckoutSteps() : 3;
            if (stepsMode === 2 || Number(args.target_step) === 3) {
                if (typeof w.goStep3 === 'function') w.goStep3();
            } else if (typeof w.goStep2 === 'function') {
                w.goStep2();
            }
            return { ok: true, mode: stepsMode };
        }

        if (name === 'navigate_page') {
            var nUrl = navigateWithoutReload(String(args.path || '/'));
            return { ok: true, url: nUrl, persistent_stage: true };
        }

        return { error: 'Unknown tool: ' + name };
    }

    // ─── Build-Time Direct Key First (0 Worker Calls) ──────────────────────
    async function fetchLiveToken() {
        var buildKey = (typeof CONFIG !== 'undefined' && CONFIG.GEMINI_LIVE_API_KEY) ? String(CONFIG.GEMINI_LIVE_API_KEY).trim() : '';
        var buildModel = (typeof CONFIG !== 'undefined' && CONFIG.GEMINI_LIVE_MODEL) ? String(CONFIG.GEMINI_LIVE_MODEL).trim() : 'gemini-2.5-flash-native-audio-preview-12-2025';
        if (buildKey) {
            return { success: true, auth_type: 'key', token: buildKey, model: buildModel, ws_url: DEFAULT_WS_KEY };
        }
        var apiBase = (typeof CONFIG !== 'undefined' ? (CONFIG.PROXY_API_URL || '') : '').replace(/\/+$/, '');
        var urls = ['/api/ai-live-token'];
        if (apiBase) urls.push(apiBase + '/ai-live-token');
        for (var i = 0; i < urls.length; i++) {
            try {
                var r = await fetch(urls[i], { cache: 'no-store' });
                var j = await r.json();
                if (j && j.success && j.token) return j;
                if (j && j.error && /not configured/i.test(j.error)) return j;
            } catch (e) {}
        }
        return { success: false, error: 'GEMINI_LIVE_API_KEY not configured' };
    }

    function ensureConnected() {
        if (state.ws && state.wsReady) return Promise.resolve(true);
        if (state.connectPromise) return state.connectPromise;

        state.connecting = true;
        setStatus(t('connecting'), 'busy');

        state.connectPromise = (async function () {
            var [tok, catalog] = await Promise.all([fetchLiveToken(), loadFullCatalog()]);
            if (!tok || !tok.success || !tok.token) {
                state.connecting = false;
                state.connectPromise = null;
                var msg = (tok && tok.error && /not configured/i.test(tok.error)) ? t('missingKey') : (tok && tok.error) || t('error');
                setStatus(msg, 'err');
                pushMessage('system', msg);
                return false;
            }

            var isEph = tok.auth_type === 'ephemeral';
            var wsBase = tok.ws_url || (isEph ? DEFAULT_WS_EPH : DEFAULT_WS_KEY);
            if (isEph && wsBase.indexOf('BidiGenerateContentConstrained') === -1) wsBase = DEFAULT_WS_EPH;
            var paramName = isEph ? 'access_token' : 'key';
            var wsUrl = wsBase + '?' + paramName + '=' + encodeURIComponent(tok.token);
            var modelName = tok.model || 'gemini-2.5-flash-native-audio-preview-12-2025';
            if (modelName.indexOf('models/') !== 0) modelName = 'models/' + modelName;

            var catalogDigest = buildCatalogDigest(catalog);
            var pageMeta = inspectActivePageMetadata();
            var mem = loadMemory();

            return new Promise(function (resolve) {
                var settled = false;
                var done = function (ok) {
                    if (settled) return;
                    settled = true;
                    state.connecting = false;
                    state.connectPromise = null;
                    resolve(ok);
                };

                try {
                    var ws = new WebSocket(wsUrl);
                    state.ws = ws;

                    ws.onopen = function () {
                        var langRule = state.lang === 'bn'
                            ? 'Reply concisely in natural Bangladeshi Bengali.'
                            : 'Reply concisely in plain English.';
                        var sysText =
                            'You are the permanent Live Shopping Copilot inside this e-commerce storefront.\n' +
                            langRule + '\n' +
                            'RULES:\n' +
                            '1. NEVER use markdown symbols (*, #, _, backticks) or surrounding quotes. Plain natural sentences only.\n' +
                            '2. You already have the FULL STORE CATALOG below. NEVER claim a product like watches/panjabi/etc. does not exist without checking the catalog below AND calling search_products.\n' +
                            '3. Whenever recommending 1+ products, ALWAYS call show_products (1 opens product page; 2+ opens /shop?ai_picks=...).\n' +
                            '4. Always trust CURRENT PAGE METADATA below. If the user is on a product page and says "buy this", you already know which product it is — NEVER ask "which product?".\n' +
                            '5. Check has_variants before asking about color/size! If has_variants is false, NEVER ask the user to choose a variant/color/size.\n' +
                            '6. When the user wants to buy a product, ask naturally: "আপনি কি শুধু এই প্রোডাক্টটিই নিতে চান নাকি আরও কিছু দেখতে চান? আরও কিছু নিতে চাইলে আমি এটি কার্টে যোগ করে অন্য প্রোডাক্ট সাজেস্ট করতে পারি, আর শুধু এটাই নিলে এখনই অর্ডার প্রসেসে নিয়ে যাচ্ছি।" (or English equivalent).\n' +
                            '7. Never submit final payment without explicit confirmation.\n\n' +
                            'CURRENT PAGE METADATA:\n' + JSON.stringify(pageMeta) + '\n\n' +
                            (mem.summary ? ('PREVIOUS LOCAL SESSION MEMORY:\n' + mem.summary + '\n\n') : '') +
                            (catalogDigest ? ('FULL STORE CATALOG (' + catalog.length + ' items):\n' + catalogDigest) : '');

                        ws.send(JSON.stringify({
                            setup: {
                                model: modelName,
                                generationConfig: { responseModalities: ['AUDIO'] },
                                outputAudioTranscription: {},
                                systemInstruction: { parts: [{ text: sysText }] },
                                tools: [{ functionDeclarations: TOOL_DECLARATIONS }]
                            }
                        }));
                    };

                    ws.onmessage = async function (evt) {
                        var raw = evt.data;
                        if (raw instanceof Blob) raw = await raw.text();
                        var data = null;
                        try { data = JSON.parse(raw); } catch (e) { return; }

                        if (data.setupComplete) {
                            state.wsReady = true;
                            setStatus(state.callActive ? t('callListening') : '', 'live');
                            while (state.pendingTextQueue.length) sendClientTextNow(state.pendingTextQueue.shift());
                            done(true);
                            return;
                        }

                        if (data.toolCall && Array.isArray(data.toolCall.functionCalls)) {
                            var responses = [];
                            for (var i = 0; i < data.toolCall.functionCalls.length; i++) {
                                var fc = data.toolCall.functionCalls[i];
                                var out = await executeTool(fc.name, fc.args || {});
                                responses.push({ id: fc.id, name: fc.name, response: { result: out } });
                            }
                            if (state.ws && state.wsReady) {
                                state.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
                            }
                            setStatus(t('stThinking'), 'live');
                            return;
                        }

                        var sc = data.serverContent;
                        if (!sc) return;

                        if (sc.interrupted) {
                            stopAllPlayingAudio();
                            finalizeStreamingAssistant();
                            setStatus(state.callActive ? t('callListening') : '', 'live');
                            return;
                        }

                        if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
                            sc.modelTurn.parts.forEach(function (part) {
                                if (part.text && !state.callActive) {
                                    state.streamingBuf += part.text;
                                    updateLiveBubble('rxAiLiveStream', 'assistant', state.streamingBuf);
                                }
                                if (part.inlineData && part.inlineData.data && String(part.inlineData.mimeType || '').indexOf('audio/pcm') !== -1) {
                                    if (state.callActive) setStatus(t('callSpeaking'), 'live');
                                    playPcm24k(part.inlineData.data);
                                }
                            });
                        }

                        if (sc.outputTranscription && sc.outputTranscription.text && !state.callActive) {
                            state.streamingBuf += sc.outputTranscription.text;
                            updateLiveBubble('rxAiLiveStream', 'assistant', state.streamingBuf);
                        }

                        if (sc.turnComplete) {
                            finalizeStreamingAssistant();
                            setStatus(state.callActive ? t('callListening') : '', 'live');
                        }
                    };

                    ws.onerror = function () {
                        state.wsReady = false;
                        setStatus(t('error'), 'err');
                        done(false);
                    };

                    ws.onclose = function (evt) {
                        var wasReady = state.wsReady;
                        state.wsReady = false;
                        state.ws = null;
                        if (!wasReady) {
                            var reason = (evt && evt.reason) ? (' (' + evt.code + ': ' + evt.reason + ')') : (evt && evt.code ? ' (' + evt.code + ')' : '');
                            var errMsg = t('error') + reason;
                            setStatus(errMsg, 'err');
                            pushMessage('system', errMsg);
                            done(false);
                        } else if (state.active) {
                            // Stream closed — keep chat session & local memory alive; next message reconnects automatically with rolling summary!
                            stopLiveCall();
                            setStatus('', 'idle');
                        }
                    };
                } catch (e) {
                    setStatus(t('error'), 'err');
                    done(false);
                }
            });
        })();

        return state.connectPromise;
    }

    function sendClientTextNow(text) {
        if (!state.ws || !state.wsReady) return;
        state.ws.send(JSON.stringify({
            clientContent: { turns: [{ role: 'user', parts: [{ text: text }] }], turnComplete: true }
        }));
    }

    function sendUserText(text) {
        var clean = String(text || '').trim();
        if (!clean) return;
        ensureOutputAudioUnlocked();
        pushMessage('user', clean);
        setStatus(t('stThinking'), 'busy');
        if (state.ws && state.wsReady) {
            pushLivePageContext(false);
            sendClientTextNow(clean);
        } else {
            state.pendingTextQueue.push(clean);
            ensureConnected();
        }
    }

    // ─── Manual Start/Stop Voice Recording (NEVER starts Live Call) ────────
    function toggleManualVoiceRecord() {
        var inp = document.getElementById('rxAiInput');
        if (state.dictating) {
            var toSend = (state.dictatedFinal || (inp ? inp.value : '')).trim();
            state.dictating = false;
            if (state.recognition) { try { state.recognition.stop(); } catch (e) {} state.recognition = null; }
            state.dictatedFinal = '';
            if (inp) inp.value = '';
            syncCallUi();
            if (toSend) sendUserText(toSend);
            else setStatus('', state.wsReady ? 'live' : 'idle');
            return;
        }
        if (state.callActive) stopLiveCall();
        var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) { pushMessage('system', t('stNoSpeech')); return; }

        try {
            var rec = new SR();
            rec.lang = state.lang === 'bn' ? 'bn-BD' : 'en-US';
            rec.continuous = true;
            rec.interimResults = true;
            state.recognition = rec;
            state.dictating = true;
            state.dictatedFinal = '';
            syncCallUi();
            setStatus(t('stRecording'), 'busy');

            rec.onresult = function (e) {
                var interim = '';
                for (var i = e.resultIndex; i < e.results.length; i++) {
                    var txt = e.results[i][0].transcript;
                    if (e.results[i].isFinal) state.dictatedFinal += (state.dictatedFinal ? ' ' : '') + txt.trim();
                    else interim += txt;
                }
                if (inp) inp.value = (state.dictatedFinal + ' ' + interim).trim();
            };
            rec.onerror = function (ev) {
                if (ev && ev.error === 'no-speech' && state.dictating) return;
                state.dictating = false;
                syncCallUi();
                setStatus(t('stVoiceErr'), 'err');
            };
            rec.onend = function () {
                // Keep recording continuously until the user explicitly taps the Stop button!
                if (state.dictating) {
                    try { rec.start(); } catch (err) {}
                }
            };
            rec.start();
        } catch (e) {
            state.dictating = false;
            syncCallUi();
            setStatus(t('stVoiceErr'), 'err');
        }
    }

    // ─── Continuous Live Call (Ending call NEVER closes chat session) ──────
    function ensureOutputAudioUnlocked() {
        try {
            if (!state.outputCtx) {
                var AC = window.AudioContext || window.webkitAudioContext;
                state.outputCtx = new AC({ sampleRate: 24000 });
                state.nextPlayTime = state.outputCtx.currentTime;
            }
            if (state.outputCtx.state === 'suspended') state.outputCtx.resume().catch(function () {});
        } catch (e) {}
    }

    function stopAllPlayingAudio() {
        state.activeAudioNodes.forEach(function (n) { try { n.stop(); } catch (e) {} });
        state.activeAudioNodes = [];
        if (state.outputCtx) state.nextPlayTime = state.outputCtx.currentTime;
    }

    function playPcm24k(b64) {
        try {
            ensureOutputAudioUnlocked();
            if (!state.outputCtx) return;
            var bin = atob(b64);
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            var int16 = new Int16Array(bytes.buffer);
            var f32 = new Float32Array(int16.length);
            for (var j = 0; j < int16.length; j++) f32[j] = int16[j] / 32768;
            var buf = state.outputCtx.createBuffer(1, f32.length, 24000);
            buf.copyToChannel(f32, 0);
            var src = state.outputCtx.createBufferSource();
            src.buffer = buf;
            src.connect(state.outputCtx.destination);
            var start = Math.max(state.outputCtx.currentTime, state.nextPlayTime);
            src.onended = function () { state.activeAudioNodes = state.activeAudioNodes.filter(function (x) { return x !== src; }); };
            state.activeAudioNodes.push(src);
            src.start(start);
            state.nextPlayTime = start + buf.duration;
        } catch (e) {}
    }

    function downsampleTo16k(input, inRate) {
        if (inRate === 16000) {
            var exact = new Int16Array(input.length);
            for (var i = 0; i < input.length; i++) {
                var s = Math.max(-1, Math.min(1, input[i]));
                exact[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
            }
            return exact;
        }
        var ratio = inRate / 16000;
        var outLen = Math.round(input.length / ratio);
        var out = new Int16Array(outLen);
        for (var j = 0; j < outLen; j++) {
            var idx = Math.floor(j * ratio);
            var v = Math.max(-1, Math.min(1, input[idx] || 0));
            out[j] = v < 0 ? v * 0x8000 : v * 0x7FFF;
        }
        return out;
    }

    function toBase64(buf) {
        var bytes = new Uint8Array(buf);
        var bin = '';
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }

    async function toggleLiveCall() {
        ensureOutputAudioUnlocked();
        if (state.callActive) { stopLiveCall(); return; }
        if (state.dictating) toggleManualVoiceRecord();
        var ok = await ensureConnected();
        if (!ok) return;
        try {
            state.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
            var AC = window.AudioContext || window.webkitAudioContext;
            state.inputCtx = new AC();
            var src = state.inputCtx.createMediaStreamSource(state.stream);
            state.processor = state.inputCtx.createScriptProcessor(4096, 1, 1);
            state.processor.onaudioprocess = function (e) {
                if (!state.callActive || state.muted || !state.ws || !state.wsReady) return;
                var input = e.inputBuffer.getChannelData(0);
                var pcm16 = downsampleTo16k(input, state.inputCtx.sampleRate || 48000);
                state.ws.send(JSON.stringify({ realtimeInput: { mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: toBase64(pcm16.buffer) }] } }));
            };
            src.connect(state.processor);
            state.processor.connect(state.inputCtx.destination);
            state.callActive = true;
            state.muted = false;
            syncCallUi();
            setStatus(t('callListening'), 'live');
        } catch (e) {
            setStatus(t('stVoiceErr'), 'err');
            pushMessage('system', t('stVoiceErr'));
        }
    }

    function stopLiveCall() {
        // ONLY ends microphone/audio stream — WebSocket, chat history, and local memory stay alive!
        state.callActive = false;
        state.muted = false;
        stopAllPlayingAudio();
        try { if (state.processor) state.processor.disconnect(); } catch (e) {}
        try { if (state.inputCtx) state.inputCtx.close(); } catch (e) {}
        try { if (state.stream) state.stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) {}
        state.processor = null;
        state.inputCtx = null;
        state.stream = null;
        syncCallUi();
        setStatus('', state.wsReady ? 'live' : 'idle');
    }

    function syncUiVisibility() {
        var panel = document.getElementById('rxAiPanel');
        var backdrop = document.getElementById('rxAiBackdrop');
        var bubble = document.getElementById('rxAiBubbleWrap');
        if (!panel || !backdrop || !bubble) return;

        mountBubbleIntoDock();
        panel.classList.toggle('open', state.open);
        backdrop.classList.toggle('open', state.open);
        bubble.classList.toggle('visible', state.active && !state.open);
        document.body.classList.toggle('rx-ai-panel-open', state.open);
        if (typeof window.RX_SYNC_DOCK_NUDGE === 'function') window.RX_SYNC_DOCK_NUDGE();
        saveSession();
    }

    function open() {
        buildDom();
        ensureOutputAudioUnlocked();
        state.active = true;
        state.open = true;
        syncUiVisibility();
        ensureConnected();
    }

    function minimize() {
        // Minimizing keeps BOTH WebSocket and active Live Call running seamlessly!
        state.open = false;
        syncUiVisibility();
    }

    function closeSession() {
        // Even closing panel saves local rolling memory and cleanly releases stage/mic.
        updateMemoryFromMessages();
        stopLiveCall();
        if (state.dictating) toggleManualVoiceRecord();
        try { if (state.ws) state.ws.close(); } catch (e) {}
        state.ws = null;
        state.wsReady = false;
        state.active = false;
        state.open = false;
        if (state.stageFrame) {
            state.stageFrame.remove();
            state.stageFrame = null;
            document.body.classList.remove('rx-ai-stage-active');
        }
        try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
        syncUiVisibility();
    }

    window.RXAiCopilot = {
        open: open,
        minimize: minimize,
        close: closeSession,
        sendText: sendUserText,
        toggleLiveCall: toggleLiveCall,
        toggleManualVoiceRecord: toggleManualVoiceRecord,
        navigate: navigateWithoutReload
    };

    loadSession();
    if (state.active) {
        buildDom();
        syncUiVisibility();
    }
})(window);
