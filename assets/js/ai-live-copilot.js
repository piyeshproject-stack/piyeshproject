/**
 * RANONEX Strict Dual-Live AI Copilot — gemini-3.8-live (Live Call) + gemini-4-live (Text Messages)
 *
 * Strict 2-Model Policy (ZERO fallback to any other Gemini model):
 * - Continuous Live Call uses `gemini-3.8-live` WebSocket ONLY (NO_INTERRUPTION + low-sensitivity VAD,
 *   contextWindowCompression, sessionResumption, input/outputAudioTranscription, 12s Turn Watchdog).
 * - Typed text & dictated voice messages use a fresh short-lived `gemini-4-live` WebSocket per turn
 *   for Turn-1 speed with automatic tool loop and cached TEXT/AUDIO modality.
 * - Read-aloud TTS uses browser SpeechSynthesis (zero 3rd Gemini model calls).
 * - Always persists BOTH user speech and AI replies into chat history (even when minimized as bubble).
 */
(function (window) {
    'use strict';
    if (window.self !== window.top) return;
    if (window.RXAiCopilot) return;

    var SESSION_KEY = '__rx_ai_session';
    var MEMORY_KEY = '__rx_ai_memory_v1';
    var PICKS_KEY = '__rx_ai_picks';
    var AI_CLOSED_KEY = '__rx_ai_closed';
    var TASKS_KEY = '__rx_ai_tasks_v1';
    var SESSION_CART_KEY = '__rx_ai_session_cart_v1';
    var MESSAGE_TIMEOUT_MS = 25000;
    var LIVE_CALL_MODEL = 'gemini-3.8-live';
    var MESSAGE_MODEL = 'gemini-4-live';
    var DEFAULT_WS_KEY = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
    var DEFAULT_WS_EPH = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';

    var ICONS = {
        spark: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.2L19 10l-5.1 1.8L12 17l-1.9-5.2L5 10l5.1-1.8L12 3z"/></svg>',
        close: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        min: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
        phone: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
        chat: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
        mic: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',
        stop: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
        send: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
        speaker: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
        stopSm: '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>',
        check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
        alert: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><line x1="12" y1="7" x2="12" y2="13"/><circle cx="12" cy="17" r="1" fill="currentColor"/></svg>'
    };

    var TXT = {
        bn: {
            title: 'নোভা (NOVA)',
            idle: 'প্রস্তুত',
            connecting: 'সংযুক্ত হচ্ছে...',
            reconnecting: 'পুনরায় সংযুক্ত হচ্ছে...',
            connected: 'সংযুক্ত',
            error: 'সংযোগ সমস্যা',
            missingKey: 'GEMINI_LIVE_API_KEY সেট করা হয়নি',
            liveCall: 'লাইভ কল',
            endCall: 'কল শেষ',
            mute: 'মিউট',
            unmute: 'আনমিউট',
            callLiveLabel: 'লাইভ কল চালু',
            callListening: 'শুনছি...',
            callSpeaking: 'উত্তর বলছে...',
            welcomeTitle: 'আমি নোভা — কীভাবে সাহায্য করতে পারি?',
            placeholder: 'লিখুন বা মাইক চাপুন...',
            q1: 'সেরা প্রোডাক্ট দেখাও',
            q2: 'সেরা অফার প্রোডাক্ট',
            stThinking: 'উত্তর তৈরি হচ্ছে...',
            stRecording: 'রেকর্ড হচ্ছে... শেষ হলে স্টপ চাপুন',
            stNoSpeech: 'এই ব্রাউজারে ভয়েস রেকর্ডিং সাপোর্ট নেই',
            stSearch: 'প্রোডাক্ট খোঁজা হচ্ছে...',
            stFetchAll: 'ডিভাইস থেকে সব প্রোডাক্ট ডেটা পাঠানো হচ্ছে...',
            stShow: 'সাজেস্ট করা প্রোডাক্ট দেখানো হচ্ছে...',
            stHighlight: 'নির্বাচিত প্রোডাক্ট হাইলাইট হচ্ছে...',
            stOpen: 'প্রোডাক্ট খোলা হচ্ছে...',
            stCompare: 'তুলনা তৈরি হচ্ছে...',
            stVariant: 'ভ্যারিয়েন্ট সেট হচ্ছে...',
            stCart: 'কার্ট ও অর্ডার প্রস্তুত হচ্ছে...',
            stLocation: 'ঠিকানা মেলানো হচ্ছে...',
            stCheckout: 'চেকআউট ফর্ম পূরণ হচ্ছে...',
            stStep: 'পরবর্তী ধাপে যাওয়া হচ্ছে...',
            stNav: 'পেজ পরিবর্তন হচ্ছে...',
            stVoiceErr: 'মাইক্রোফোন পারমিশন পাওয়া যায়নি'
        },
        en: {
            title: 'NOVA',
            idle: 'Ready',
            connecting: 'Connecting...',
            reconnecting: 'Reconnecting...',
            connected: 'Connected',
            error: 'Connection issue',
            missingKey: 'GEMINI_LIVE_API_KEY not configured',
            liveCall: 'Live Call',
            endCall: 'End Call',
            mute: 'Mute',
            unmute: 'Unmute',
            callLiveLabel: 'Live call active',
            callListening: 'Listening...',
            callSpeaking: 'Speaking...',
            welcomeTitle: 'I am NOVA — how can I help?',
            placeholder: 'Type or tap mic...',
            q1: 'Best products',
            q2: 'Best offer products',
            stThinking: 'Preparing reply...',
            stRecording: 'Recording... tap Stop to send',
            stNoSpeech: 'Voice dictation not supported in this browser',
            stSearch: 'Searching products...',
            stFetchAll: 'Sending full product catalog from device...',
            stShow: 'Showing recommended items...',
            stHighlight: 'Highlighting picks...',
            stOpen: 'Opening product...',
            stCompare: 'Comparing items...',
            stVariant: 'Setting variant...',
            stCart: 'Updating cart...',
            stLocation: 'Matching address...',
            stCheckout: 'Filling checkout...',
            stStep: 'Advancing checkout...',
            stNav: 'Switching page...',
            stVoiceErr: 'Microphone permission denied'
        }
    };

    var SEARCH_STOP_WORDS = {
        the: 1, a: 1, an: 1, for: 1, with: 1, and: 1, or: 1, of: 1, in: 1, to: 1, is: 1, are: 1,
        show: 1, me: 1, want: 1, buy: 1, price: 1, best: 1, good: 1, new: 1, pro: 1, original: 1,
        item: 1, product: 1, products: 1,
        'দাম': 1, 'কত': 1, 'আছে': 1, 'চাই': 1, 'দাও': 1, 'দেখাও': 1, 'ভালো': 1, 'নতুন': 1, 'প্রোডাক্ট': 1, 'পণ্য': 1, 'একটা': 1, 'কিছু': 1
    };
    var PROFILES_KEY = '__rx_customer_profiles_v1';

    var state = {
        open: false,
        active: false,
        closingManual: false,
        // Default & locked strictly to Bangladeshi Bengali (বাংলা) per store assistant policy.
        lang: 'bn',
        messages: [],
        ws: null,
        wsReady: false,
        connecting: false,
        connectPromise: null,
        resumptionHandle: null,
        reconnectTimer: null,
        reconnectAttempts: 0,
        callWatchdog: null,
        callActive: false,
        muted: false,
        dictating: false,
        dictatedFinal: '',
        recognition: null,
        inputCtx: null,
        inputAnalyser: null,
        outputCtx: null,
        outputAnalyser: null,
        stream: null,
        processor: null,
        nextPlayTime: 0,
        activeAudioNodes: [],
        streamingBuf: '',
        inputTranscriptBuf: '',
        catalogCache: [],
        lastMetaSent: '',
        stageFrame: null,
        orbRafId: null,
        aiSpeakingNow: false,
        restBusy: false,
        resumptionModel: null,
        activeLiveModel: null,
        ttsCache: {},
        ttsPlayingIdx: -1,
        ttsSource: null,
        taskErrorLogs: {},
        tasks: [],
        tasksExpanded: false,
        callInspectOpen: false,
        sessionCartAdded: [],
        lastUrlChange: null,
        pageTrail: [],
        lastTask: null,
        lastCatalogCount: 0,
        lastTelemetryUrl: '',
        telemetryTimer: null,
        orbMood: 'idle',
        orbMoodTimer: null,
        trackedOrderCache: {},
        fetchedPageCache: {}
    };

    function flashOrbMood(mood, durationMs) {
        state.orbMood = mood || 'idle';
        if (state.orbMoodTimer) clearTimeout(state.orbMoodTimer);
        state.orbMoodTimer = setTimeout(function () {
            state.orbMood = 'idle';
            state.orbMoodTimer = null;
        }, durationMs || 2200);
        syncOrbStageVisibility();
    }

    function getAiMaxDiscount() {
        function parseCap(val) {
            var n = Number(val);
            return (isFinite(n) && n >= 0) ? Math.min(5000, Math.round(n)) : null;
        }
        // 1. Live in-memory Chunk-0 site_config (0 extra requests)
        try {
            var memCap = parseCap(window.__rxSiteConfig && window.__rxSiteConfig.ai_max_discount);
            if (memCap !== null) return memCap;
        } catch (e) {}
        // 2. Cached Chunk-0 master payload (__fbr_master_json_5m_<brand>)
        try {
            var slug = (window.BRAND && window.BRAND.slug) ? window.BRAND.slug : 'main';
            var keys = ['__fbr_master_json_5m_' + slug, '__fbr_master_json_5m_main'];
            for (var i = 0; i < keys.length; i++) {
                var rawMaster = sessionStorage.getItem(keys[i]) || localStorage.getItem(keys[i]) || '';
                if (!rawMaster) continue;
                var parsed = JSON.parse(rawMaster);
                var mCap = parseCap(parsed && parsed.data && parsed.data.site_config && parsed.data.site_config.ai_max_discount);
                if (mCap !== null) return mCap;
            }
        } catch (e) {}
        // 3. Fallback localStorage['rx_site_config']
        try {
            var raw = localStorage.getItem('rx_site_config');
            if (raw) {
                var sc = JSON.parse(raw);
                var v = parseCap(sc && sc.ai_max_discount);
                if (v !== null) return v;
            }
        } catch (e) {}
        return 50;
    }

    function loadSavedProfiles() {
        try {
            var raw = localStorage.getItem(PROFILES_KEY);
            var arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr.slice(0, 5) : [];
        } catch (e) { return []; }
    }

    function saveCustomerProfile(profile) {
        if (!profile || (!profile.phone && !profile.address && !profile.name)) return;
        try {
            var clean = {
                name: String(profile.name || '').trim(),
                phone: String(profile.phone || '').trim(),
                secondary_phone: String(profile.secondary_phone || '').trim(),
                email: String(profile.email || '').trim(),
                division: String(profile.division || '').trim(),
                district: String(profile.district || '').trim(),
                upazila: String(profile.upazila || '').trim(),
                address: String(profile.address || '').trim()
            };
            var list = loadSavedProfiles();
            var matchIdx = list.findIndex(function (x) {
                return (clean.phone && x.phone === clean.phone) || (clean.name && clean.address && x.name === clean.name && x.address === clean.address);
            });
            if (matchIdx >= 0) {
                list[matchIdx] = Object.assign({}, list[matchIdx], Object.keys(clean).reduce(function (acc, k) {
                    if (clean[k]) acc[k] = clean[k];
                    return acc;
                }, {}));
            } else {
                list.unshift(clean);
            }
            localStorage.setItem(PROFILES_KEY, JSON.stringify(list.slice(0, 5)));
        } catch (e) {}
    }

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
        if (s.length >= 2 && s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') s = s.slice(1, -1).trim();
        return s;
    }

    function trackAiAction(actionName, payload) {
        try {
            var w = getActiveWin();
            var dl = w.dataLayer || window.dataLayer;
            if (Array.isArray(dl)) dl.push(Object.assign({ event: 'ai_copilot_action', ai_action: actionName }, payload || {}));
        } catch (e) {}
    }

    function getActiveWin() {
        try {
            if (state.stageFrame && state.stageFrame.contentWindow && state.stageFrame.contentWindow.location.origin === window.location.origin) {
                return state.stageFrame.contentWindow;
            }
        } catch (e) {}
        return window;
    }

    function getActiveDoc() {
        try { if (state.stageFrame && state.stageFrame.contentDocument) return state.stageFrame.contentDocument; } catch (e) {}
        return document;
    }

    function isInterceptableUrl(href) {
        if (!href) return false;
        var low = String(href).trim().toLowerCase();
        if (!low || low.charAt(0) === '#' || low.indexOf('javascript:') === 0 || low.indexOf('tel:') === 0 ||
            low.indexOf('mailto:') === 0 || low.indexOf('imo:') === 0 || low.indexOf('wa.me') !== -1 ||
            low.indexOf('t.me') !== -1 || low.indexOf('/admin') !== -1) return false;
        try { return new URL(href, getActiveWin().location.href).origin === window.location.origin; }
        catch (e) { return false; }
    }

    function bindLinkInterceptor(doc) {
        if (!doc || doc.__rxAiLinkBound) return;
        doc.__rxAiLinkBound = true;
        doc.addEventListener('click', function (e) {
            if (!state.active) return;
            if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            // Product cards nest <button class="v3-card-add / product-add-btn"> inside <a href="/product?id=...">.
            // Never intercept button/Add-to-Cart clicks in capture phase so the Quick Variant Popup opens instead of navigating.
            if (e.target && e.target.closest && e.target.closest('button, [role="button"], input, select, .v3-card-add, .product-add-btn, [onclick*="quickAdd"]')) return;
            var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
            if (!a || a.closest('#rxAiPanel, #rxSupportDockRoot, #rxAiBubbleWrap')) return;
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
                var fw = frame.contentWindow, fd = frame.contentDocument;
                if (fw && fd) {
                    bindLinkInterceptor(fd);
                    if (window.history && window.history.replaceState) {
                        window.history.replaceState({}, '', fw.location.pathname + fw.location.search + fw.location.hash);
                    }
                    setTimeout(function () { pushLivePageContext(true); }, 650);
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
        trackAiAction('navigate', { path: finalUrl });
        return finalUrl;
    }

    function waitForStageLoad(timeoutMs) {
        var maxMs = Number(timeoutMs) || 4500;
        var frame = state.stageFrame;
        if (!frame) return Promise.resolve(false);
        return new Promise(function (resolve) {
            var done = false;
            function finish(ok) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                frame.removeEventListener('load', onLoad);
                setTimeout(function () { resolve(ok); }, 220);
            }
            function onLoad() { finish(true); }
            var timer = setTimeout(function () { finish(false); }, maxMs);
            frame.addEventListener('load', onLoad);
        });
    }

    // ─── Local Memory & Session Persistence ────────────────────────────────
    function loadMemory() {
        try {
            var raw = localStorage.getItem(MEMORY_KEY);
            if (!raw) return { summary: '', sessions: [], pageTrail: [], lastTask: null, resumptionHandle: null, resumptionModel: null };
            var m = JSON.parse(raw);
            return (m && typeof m === 'object')
                ? {
                    summary: String(m.summary || ''),
                    sessions: Array.isArray(m.sessions) ? m.sessions : [],
                    pageTrail: Array.isArray(m.pageTrail) ? m.pageTrail : [],
                    lastTask: (m.lastTask && typeof m.lastTask === 'object') ? m.lastTask : null,
                    resumptionHandle: m.resumptionHandle || null,
                    resumptionModel: m.resumptionModel || null
                }
                : { summary: '', sessions: [], pageTrail: [], lastTask: null, resumptionHandle: null, resumptionModel: null };
        } catch (e) {
            return { summary: '', sessions: [], pageTrail: [], lastTask: null, resumptionHandle: null, resumptionModel: null };
        }
    }

    function saveResumptionHandle(handle, modelName) {
        if (!handle) return;
        state.resumptionHandle = handle;
        if (modelName) state.resumptionModel = modelName;
        try {
            var mem = loadMemory();
            mem.resumptionHandle = handle;
            mem.resumptionModel = modelName || state.resumptionModel || null;
            localStorage.setItem(MEMORY_KEY, JSON.stringify(mem));
        } catch (e) {}
    }

    function loadSessionCart() {
        try {
            var raw = sessionStorage.getItem(SESSION_CART_KEY);
            var arr = raw ? JSON.parse(raw) : [];
            state.sessionCartAdded = Array.isArray(arr) ? arr : [];
        } catch (e) { state.sessionCartAdded = []; }
        return state.sessionCartAdded;
    }

    function recordSessionCartItem(item) {
        if (!item || !item.id) return;
        loadSessionCart();
        var idStr = String(item.id);
        var existing = state.sessionCartAdded.find(function (x) { return String(x.id) === idStr; });
        if (existing) {
            existing.qty = Number(item.qty || existing.qty || 1);
            if (item.color) existing.color = String(item.color);
            if (item.size) existing.size = String(item.size);
        } else {
            state.sessionCartAdded.push({
                id: idStr,
                name: String(item.name || '').slice(0, 64),
                qty: Math.max(1, Number(item.qty || 1)),
                color: String(item.color || ''),
                size: String(item.size || '')
            });
        }
        try { sessionStorage.setItem(SESSION_CART_KEY, JSON.stringify(state.sessionCartAdded)); } catch (e) {}
    }

    function loadTasks() {
        try {
            var raw = sessionStorage.getItem(TASKS_KEY);
            var arr = raw ? JSON.parse(raw) : [];
            state.tasks = Array.isArray(arr) ? arr.slice(0, 20) : [];
        } catch (e) { state.tasks = []; }
    }

    function saveTasks() {
        try {
            sessionStorage.setItem(TASKS_KEY, JSON.stringify((state.tasks || []).slice(0, 20)));
        } catch (e) {}
    }

    function taskStepIcon(status) {
        if (status === 'done') return '✓';
        if (status === 'in_progress') return '●';
        if (status === 'waiting_user') return '?';
        if (status === 'failed') return '!';
        if (status === 'skipped') return '–';
        return '○';
    }

    function buildInlineTaskCardHtml(task) {
        var isBn = state.lang === 'bn';
        var steps = Array.isArray(task.steps) ? task.steps : [];
        var doneCount = steps.filter(function (s) { return s.status === 'done' || s.status === 'skipped'; }).length;
        var stepsHtml = steps.map(function (st) {
            return '<div class="rx-ai-tstep ' + esc(st.status || 'pending') + '">' +
                '<span class="rx-ai-tstep-ic">' + taskStepIcon(st.status) + '</span>' +
                '<div class="rx-ai-tstep-tx">' +
                    '<div class="rx-ai-tstep-lbl">' + esc(st.label || st.id) + '</div>' +
                    (st.detail ? '<div class="rx-ai-tstep-det">' + esc(st.detail) + '</div>' : '') +
                '</div>' +
            '</div>';
        }).join('');
        return '<div class="rx-ai-inline-task">' +
            '<div class="rx-ai-inline-task-head">' +
                '<span class="rx-ai-inline-task-title"><span class="rx-ai-taskbar-dot ' + esc(task.status || 'in_progress') + '"></span>' + esc(task.title || (isBn ? 'অর্ডার টাস্ক' : 'Order Task')) + '</span>' +
                '<span class="rx-ai-taskbar-pill">' + doneCount + '/' + steps.length + '</span>' +
            '</div>' +
            '<div class="rx-ai-tstep-list">' + stepsHtml + '</div>' +
        '</div>';
    }

    function renderTaskBar() {
        // Tasks now render inline directly inside the chat stream — keep the separate top taskbar hidden.
        var bar = document.getElementById('rxAiTaskBar');
        if (bar) {
            bar.classList.add('hidden');
            bar.innerHTML = '';
        }
    }

    function recordPageTrail(meta) {
        try {
            var p = String((meta && meta.path) || '/');
            var label = (meta && meta.product && meta.product.name) ? meta.product.name : (meta && meta.page ? meta.page : 'home');
            var last = state.pageTrail[state.pageTrail.length - 1];
            if (!last || last.path !== p) {
                if (last && last.path) {
                    state.lastUrlChange = {
                        fromPath: last.path,
                        fromLabel: last.label,
                        toPath: p,
                        toLabel: String(label).slice(0, 48),
                        ts: Date.now()
                    };
                }
                state.pageTrail.push({ path: p, label: String(label).slice(0, 48) });
                if (state.pageTrail.length > 6) state.pageTrail = state.pageTrail.slice(-6);
                updateMemoryFromMessages();
            }
        } catch (e) {}
    }

    function notifyUrlChangeNow() {
        try {
            var w = getActiveWin();
            var curUrl = String((w.location && (w.location.pathname + w.location.search)) || '/');
            if (curUrl === state.lastTelemetryUrl) return;
            state.lastTelemetryUrl = curUrl;
            var meta = inspectActivePageMetadata();
            recordPageTrail(meta);
            if (state.ws && state.wsReady) {
                state.ws.send(JSON.stringify({
                    clientContent: {
                        turns: [{
                            role: 'user',
                            parts: [{
                                text: '[URL CHANGED - DO NOT REPLY] ' + JSON.stringify({
                                    page: meta.page,
                                    path: meta.path,
                                    open_product: (meta.product && meta.product.name) || null,
                                    url_change: state.lastUrlChange
                                })
                            }]
                        }],
                        turnComplete: false
                    }
                }));
            }
        } catch (e) {}
    }

    function startDeviceTelemetryWatcher() {
        if (state.telemetryTimer) return;
        if (!window.__rxAiUrlListenersBound) {
            window.__rxAiUrlListenersBound = true;
            window.addEventListener('popstate', notifyUrlChangeNow);
            window.addEventListener('hashchange', notifyUrlChangeNow);
        }
        state.telemetryTimer = setInterval(function () {
            try {
                var w = getActiveWin();
                var curUrl = String((w.location && (w.location.pathname + w.location.search)) || '/');
                var catCount = (Array.isArray(w.allProducts) ? w.allProducts.length : 0);
                var urlChanged = curUrl !== state.lastTelemetryUrl;
                var catChanged = catCount > 0 && catCount !== state.lastCatalogCount;
                if (!urlChanged && !catChanged) return;
                state.lastTelemetryUrl = curUrl;
                if (catCount > 0) state.lastCatalogCount = catCount;
                var meta = inspectActivePageMetadata();
                if (urlChanged) recordPageTrail(meta);
                // Push silent telemetry to active Live WebSocket without triggering unsolicited AI replies
                if (state.ws && state.wsReady) {
                    var syncPayload = {
                        page: meta.page,
                        path: meta.path,
                        open_product: (meta.product && meta.product.name) || null,
                        url_change: urlChanged ? state.lastUrlChange : null,
                        catalog_count: catCount || state.catalogCache.length,
                        page_trail: state.pageTrail.slice(-4),
                        last_task: state.lastTask || null
                    };
                    if (catChanged && Array.isArray(w.allProducts)) {
                        syncPayload.new_items_sample = w.allProducts.slice(-8).map(function (p) { return String(p.id) + ':' + String(p.name || '').slice(0, 28); });
                    }
                    var tag = urlChanged ? '[URL CHANGED - DO NOT REPLY] ' : '[SILENT DEVICE SYNC - DO NOT REPLY] ';
                    state.ws.send(JSON.stringify({
                        clientContent: { turns: [{ role: 'user', parts: [{ text: tag + JSON.stringify(syncPayload) }] }], turnComplete: false }
                    }));
                }
            } catch (e) {}
        }, 1200);
    }

    // Filter out greetings/fillers/noise so memory keeps only meaningful shopping facts & task context
    function isSubstantiveMemoryLine(text) {
        var s = String(text || '').trim().toLowerCase();
        if (!s || s.length < 4) return false;
        var junk = /^(hi|hello|hey|ok|okay|hmm|hm|thx|thanks|thank you|bye|yes|no|হ্যালো|হাই|হুম|হ্যাঁ|হ্যা|না|ওকে|আচ্ছা|ঠিক আছে|ধন্যবাদ|ভালো|কেমন আছো|কেমন আছেন)[\.\!\?\s]*$/i;
        return !junk.test(s);
    }

    // Produces a compact structured summary (<= 700 chars) instead of raw full chat/call history.
    function buildCompactSummary(messagesOverride) {
        var src = Array.isArray(messagesOverride) ? messagesOverride : state.messages;
        var substantive = src.filter(function (m) {
            return (m.role === 'user' || m.role === 'assistant') && m.text && isSubstantiveMemoryLine(m.text);
        });
        var parts = [];
        if (state.pageTrail && state.pageTrail.length) {
            var pages = state.pageTrail.slice(-4).map(function (p) { return p.label; }).join(' -> ');
            if (pages) parts.push('Pages: ' + pages);
        }
        try {
            var cartRaw = JSON.parse(localStorage.getItem((typeof CONFIG !== 'undefined' && CONFIG.CART_KEY) || 'fbr_cart') || '[]');
            if (Array.isArray(cartRaw) && cartRaw.length) {
                parts.push('Cart: ' + cartRaw.length + ' item(s)');
            }
        } catch (e) {}
        if (state.lastTask && state.lastTask.action) {
            parts.push('LastTask: ' + String(state.lastTask.action).slice(0, 60));
        }
        if (substantive.length) {
            var userTopics = substantive
                .filter(function (m) { return m.role === 'user'; })
                .slice(-3)
                .map(function (m) { return String(m.text).replace(/\s+/g, ' ').trim().slice(0, 75); });
            var lastAi = substantive.slice().reverse().find(function (m) { return m.role === 'assistant'; });
            if (userTopics.length) parts.push('Asked: ' + userTopics.join('; '));
            if (lastAi && lastAi.text) parts.push('LastReply: ' + String(lastAi.text).replace(/\s+/g, ' ').trim().slice(0, 120));
        }
        var summary = parts.join(' | ');
        return summary.length > 700 ? summary.slice(-700) : summary;
    }

    function updateMemoryFromMessages() {
        try {
            var mem = loadMemory();
            var compact = buildCompactSummary(state.messages);
            var sessions = mem.sessions.slice(-4);
            if (compact) {
                var last = sessions[sessions.length - 1];
                var sid = state.sessionStartId || (state.sessionStartId = String(Date.now()));
                if (last && last.id === sid) last.digest = compact;
                else sessions.push({ id: sid, ts: new Date().toISOString().slice(0, 10), digest: compact });
            }
            var rolling = compact;
            if (!rolling && sessions.length) {
                rolling = String(sessions[sessions.length - 1].digest || '').slice(-700);
            }
            localStorage.setItem(MEMORY_KEY, JSON.stringify({
                summary: rolling.slice(-700),
                sessions: sessions.slice(-4),
                pageTrail: (state.pageTrail && state.pageTrail.length) ? state.pageTrail.slice(-6) : (mem.pageTrail || []),
                lastTask: state.lastTask || mem.lastTask || null,
                resumptionHandle: state.resumptionHandle || mem.resumptionHandle || null,
                resumptionModel: state.resumptionModel || mem.resumptionModel || null
            }));
        } catch (e) {}
    }

    function clearResumptionHandle() {
        state.resumptionHandle = null;
        state.resumptionModel = null;
        try {
            var mem = loadMemory();
            mem.resumptionHandle = null;
            mem.resumptionModel = null;
            localStorage.setItem(MEMORY_KEY, JSON.stringify(mem));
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
            else state.lang = 'bn';
            if (Array.isArray(s.messages)) state.messages = s.messages;
            state.active = Boolean(s.active);
            state.open = Boolean(s.open && window.innerWidth > 768);
        } catch (e) {}
    }

    // ─── Real FFT "Ocean-Planet Speaker" Canvas Orb + Micro-Mist Spray ─────
    function getFreqBins(analyser) {
        if (!analyser) return null;
        var bins = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(bins);
        return bins;
    }

    function avgEnergy(bins) {
        if (!bins || !bins.length) return 0;
        var sum = 0;
        for (var i = 0; i < bins.length; i++) sum += bins[i];
        return Math.min(1, (sum / bins.length) / 140);
    }

    function syncOrbStageVisibility() {
        var stage = document.getElementById('rxAiOrbStage');
        var cap = document.getElementById('rxAiOrbCaption');
        var showPanelOrb = state.open && (state.callActive || state.dictating || state.aiSpeakingNow || state.restBusy || state.orbMood !== 'idle');
        // Keep permanent Eye-Orb canvas animated whenever the chat panel is closed/minimized.
        var showBubbleOrb = !state.open;
        if (stage) stage.classList.toggle('hidden', !showPanelOrb);
        if (cap) {
            cap.textContent = state.aiSpeakingNow ? t('callSpeaking')
                : state.restBusy ? t('stThinking')
                : state.callActive ? t('callListening')
                : state.dictating ? t('stRecording') : t('idle');
        }
        if ((showPanelOrb || showBubbleOrb) && !state.orbRafId) startOrbLoop();
        if (!showPanelOrb && !showBubbleOrb && state.orbRafId) {
            cancelAnimationFrame(state.orbRafId);
            state.orbRafId = null;
        }
    }

    // ─── Reference Video 2-State Orb Animation ─────────────────────────────
    // State A (AI Speaking): Siri Glowing Sphere with iridescent rim + silky FFT sine ribbons
    // State B (Idle / User Speaking / Thinking / Success / Alert): Expressive Neon AI Robo Face
    function drawSiriSphere(ctx, cx, cy, R, bins, amp, phase) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.fillStyle = '#040710';
        ctx.fill();
        ctx.clip();

        // Soft multi-color iridescent ambient rim glow
        var rims = [
            { a: phase * 0.6, col: 'rgba(56, 189, 248, 0.55)' },
            { a: phase * 0.6 + 2.1, col: 'rgba(99, 102, 241, 0.50)' },
            { a: phase * 0.6 + 4.2, col: 'rgba(251, 146, 60, 0.42)' }
        ];
        rims.forEach(function (rm) {
            var gx = cx + Math.cos(rm.a) * R * 0.72;
            var gy = cy + Math.sin(rm.a) * R * 0.72;
            var rg = ctx.createRadialGradient(gx, gy, R * 0.05, gx, gy, R * 0.95);
            rg.addColorStop(0, rm.col);
            rg.addColorStop(1, 'rgba(4, 7, 16, 0)');
            ctx.fillStyle = rg;
            ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
        });

        // 4 additive-blended silky horizontal wave ribbons pinched to zero at left/right edges
        ctx.globalCompositeOperation = 'lighter';
        var ribbons = [
            { col: 'rgba(56, 189, 248, 0.85)', freq: 2.1, spd: 2.6, scale: 0.95, lw: Math.max(2, R * 0.14), blur: 10 },
            { col: 'rgba(251, 146, 60, 0.72)', freq: 1.8, spd: -2.1, scale: 0.80, lw: Math.max(1.8, R * 0.12), blur: 10 },
            { col: 'rgba(139, 92, 246, 0.78)', freq: 2.6, spd: 3.1, scale: 0.70, lw: Math.max(1.6, R * 0.11), blur: 8 },
            { col: 'rgba(255, 255, 255, 0.96)', freq: 2.0, spd: 2.4, scale: 0.45, lw: Math.max(1.4, R * 0.08), blur: 6 }
        ];
        var steps = 48;
        ribbons.forEach(function (rb, rIdx) {
            ctx.beginPath();
            for (var s = 0; s <= steps; s++) {
                var u = s / steps; // 0..1 left to right
                var x = (cx - R) + u * R * 2;
                // Smooth sin^2 pinch envelope so ribbons taper seamlessly to 0 at edges
                var env = Math.sin(u * Math.PI);
                env = env * env;
                var fft = 0.25;
                if (bins && bins.length && amp > 0.03) {
                    fft = bins[Math.floor(u * Math.min(bins.length, 24))] / 255;
                }
                var yOff = Math.sin(u * Math.PI * rb.freq + phase * rb.spd + rIdx * 0.9) *
                           (R * 0.42 * rb.scale * (0.28 + Math.max(amp, fft) * 0.95)) * env;
                var y = cy + yOff;
                if (s === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = rb.col;
            ctx.lineWidth = rb.lw;
            ctx.lineCap = 'round';
            ctx.shadowColor = rb.col;
            ctx.shadowBlur = rb.blur;
            ctx.stroke();
        });
        ctx.shadowBlur = 0;
        ctx.globalCompositeOperation = 'source-over';
        ctx.restore();

        // Crisp subtle outer glass rim
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
    }

    function drawRoboFace(ctx, cx, cy, R, bins, amp, mood, phase) {
        var palette = {
            idle:     ['#3b82f6', '#8b5cf6', '#38bdf8'],
            user:     ['#06b6d4', '#3b82f6', '#a855f7'],
            thinking: ['#a855f7', '#6366f1', '#22d3ee'],
            success:  ['#10b981', '#34d399', '#059669'],
            alert:    ['#ef4444', '#f59e0b', '#dc2626']
        }[mood] || ['#3b82f6', '#8b5cf6', '#38bdf8'];

        var ringR = R + Math.min(3.5, amp * 5.5);
        var lw = Math.max(2.6, R * 0.14);

        // Glowing neon outer ring (rotating gradient sweep like the reference Robo animation)
        ctx.save();
        var grad = ctx.createConicGradient ? ctx.createConicGradient(phase * (mood === 'thinking' ? 2.4 : 0.7), cx, cy) : null;
        if (grad) {
            grad.addColorStop(0, palette[0]);
            grad.addColorStop(0.45, palette[1]);
            grad.addColorStop(0.75, palette[2]);
            grad.addColorStop(1, palette[0]);
        }
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.fillStyle = '#070b14';
        ctx.fill();
        ctx.strokeStyle = grad || palette[0];
        ctx.lineWidth = lw;
        ctx.shadowColor = palette[0];
        ctx.shadowBlur = mood === 'idle' ? 8 : 14;
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Expressive blinking vertical pill eyes (| |)
        var blinkCycle = phase % 9.5;
        var isBlink = blinkCycle > 9.15;
        var eyeSpread = R * 0.28;
        var eyeW = Math.max(3, R * 0.16);
        var baseEyeH = R * 0.44;
        var eyeH = isBlink ? Math.max(2, eyeW * 0.5) : baseEyeH * (mood === 'user' ? (1 + amp * 0.28) : mood === 'success' ? 0.85 : 1);
        var lookX = mood === 'thinking' ? Math.sin(phase * 1.9) * (R * 0.18) : (mood === 'user' ? Math.sin(phase * 0.9) * (R * 0.04) : 0);
        var lookY = mood === 'success' ? -R * 0.06 : (mood === 'thinking' ? -R * 0.04 : 0);

        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = palette[2];
        ctx.shadowBlur = 8;
        [-eyeSpread, eyeSpread].forEach(function (dx) {
            var ex = cx + dx + lookX - eyeW / 2;
            var ey = cy + lookY - eyeH / 2;
            var rad = Math.min(eyeW, eyeH) / 2;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(ex, ey, eyeW, eyeH, rad);
            else ctx.rect(ex, ey, eyeW, eyeH);
            ctx.fill();
        });
        ctx.shadowBlur = 0;
        ctx.restore();
    }

    // Telegram BlobDrawable-style 2-layer organic green liquid wave.
    // Invisible when quiet, subtle faint halo on soft speech, expanding dynamically as voice gets louder.
    function drawOrganicBlobLayer(ctx, cx, cy, baseR, ampScale, pts, speed, phase, color) {
        var coords = [];
        for (var i = 0; i < pts; i++) {
            var angle = (Math.PI * 2 * i) / pts;
            var harmonic =
                Math.sin(angle * 2 + phase * speed) * 0.55 +
                Math.cos(angle * 3 - phase * (speed * 1.35)) * 0.45;
            var r = baseR + harmonic * ampScale;
            coords.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
        }
        ctx.beginPath();
        var last = coords[coords.length - 1];
        var first = coords[0];
        ctx.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
        for (var j = 0; j < coords.length; j++) {
            var cur = coords[j];
            var nxt = coords[(j + 1) % coords.length];
            ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + nxt.x) / 2, (cur.y + nxt.y) / 2);
        }
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
    }

    function drawTelegramGreenWave(canvas, logicalSize, baseR, loudness, phase) {
        if (!canvas) return;
        var ctx = canvas.getContext('2d');
        var dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== logicalSize * dpr || canvas.height !== logicalSize * dpr) {
            canvas.width = logicalSize * dpr;
            canvas.height = logicalSize * dpr;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, logicalSize, logicalSize);

        // Stay completely invisible on silence/tiny ambient noise (< 0.06).
        if (loudness < 0.06) return;
        var v = Math.min(1, (loudness - 0.06) / 0.94);
        var cx = logicalSize / 2;
        var cy = logicalSize / 2;
        var outerR = baseR + 10 + v * 28;
        var innerR = baseR + 5 + v * 19;
        var outerAlpha = Math.min(0.32, 0.08 + v * 0.24);
        var innerAlpha = Math.min(0.46, 0.14 + v * 0.30);

        drawOrganicBlobLayer(ctx, cx, cy, outerR, 3 + v * 9, 8, 1.15, phase, 'rgba(34, 197, 94, ' + outerAlpha.toFixed(3) + ')');
        drawOrganicBlobLayer(ctx, cx, cy, innerR, 2 + v * 6.5, 8, -1.65, phase + 1.2, 'rgba(16, 185, 129, ' + innerAlpha.toFixed(3) + ')');
    }

    function drawReferenceOrb(canvas, logicalW, logicalH, R, bins, amp, mode, mood, phase, voiceLoudness) {
        if (!canvas) return;
        var ctx = canvas.getContext('2d');
        var dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== logicalW * dpr || canvas.height !== logicalH * dpr) {
            canvas.width = logicalW * dpr;
            canvas.height = logicalH * dpr;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, logicalW, logicalH);

        var cx = logicalW / 2;
        var cy = logicalH / 2;
        if (mode !== 'ai' && voiceLoudness >= 0.06) {
            var v = Math.min(1, (voiceLoudness - 0.06) / 0.94);
            var outerA = Math.min(0.28, 0.07 + v * 0.21);
            var innerA = Math.min(0.40, 0.12 + v * 0.26);
            drawOrganicBlobLayer(ctx, cx, cy, R + 8 + v * 14, 2 + v * 5.5, 8, 1.15, phase, 'rgba(34, 197, 94, ' + outerA.toFixed(3) + ')');
            drawOrganicBlobLayer(ctx, cx, cy, R + 4 + v * 9, 1.5 + v * 4, 8, -1.6, phase + 1.1, 'rgba(16, 185, 129, ' + innerA.toFixed(3) + ')');
        }
        if (mode === 'ai') {
            drawSiriSphere(ctx, cx, cy, R + 4, bins, amp, phase);
        } else {
            drawRoboFace(ctx, cx, cy, R, bins, amp, mood, phase);
        }
    }

    function startOrbLoop() {
        var phase = 0;
        var smoothMic = 0;
        var smoothAi = 0;

        function tick() {
            var showPanelOrb = state.open && (state.callActive || state.dictating || state.aiSpeakingNow || state.restBusy || state.orbMood !== 'idle');
            var showBubbleOrb = !state.open;
            if (!showPanelOrb && !showBubbleOrb) { state.orbRafId = null; return; }
            phase += 0.055;

            var micBins = (state.callActive && !state.muted) ? getFreqBins(state.inputAnalyser) : null;
            var aiBins = state.aiSpeakingNow ? getFreqBins(state.outputAnalyser) : null;
            var micAmp = avgEnergy(micBins);
            var aiAmp = avgEnergy(aiBins);

            // Boost mic response with fast attack / smooth release so loudness zoom feels alive like Telegram.
            var rawMicTarget = (state.callActive && !state.muted)
                ? Math.min(1, Math.pow(micAmp * 1.9, 0.78))
                : (state.dictating ? 0.35 : 0);
            smoothMic += (rawMicTarget - smoothMic) * (rawMicTarget > smoothMic ? 0.38 : 0.16);
            if (smoothMic < 0.004) smoothMic = 0;

            var rawAiTarget = state.aiSpeakingNow ? Math.max(0.22, aiAmp) : 0;
            smoothAi += (rawAiTarget - smoothAi) * (rawAiTarget > smoothAi ? 0.32 : 0.15);
            if (smoothAi < 0.004) smoothAi = 0;

            var mode = state.aiSpeakingNow ? 'ai' : 'robo';
            var mood = state.orbMood !== 'idle'
                ? state.orbMood
                : (state.restBusy ? 'thinking' : ((smoothMic > 0.07 || state.dictating) ? 'user' : 'idle'));
            var activeBins = mode === 'ai' ? aiBins : micBins;
            var amp = mode === 'ai' ? Math.max(0.22, smoothAi) : (mood === 'user' ? Math.max(smoothMic, state.dictating ? 0.3 : 0.06) : 0.04);

            // Scale permanent Eye-Orb dynamically with user's voice loudness (1.0 -> 1.32) or gentle AI speech pulse.
            var bBtn = document.getElementById('rxAiBubbleBtn');
            if (bBtn) {
                var speakingScale = mode === 'ai'
                    ? (1 + smoothAi * 0.14)
                    : (1 + smoothMic * 0.32);
                var voiceActive = (smoothMic >= 0.06) || (mode === 'ai' && smoothAi >= 0.06);
                bBtn.classList.toggle('voice-active', voiceActive);
                bBtn.style.transform = showBubbleOrb ? ('scale(' + speakingScale.toFixed(3) + ')') : '';
            }

            if (showPanelOrb) drawReferenceOrb(document.getElementById('rxAiOrbCanvas'), 240, 118, 38, activeBins, amp, mode, mood, phase, mode === 'ai' ? 0 : smoothMic);
            if (showBubbleOrb) {
                drawTelegramGreenWave(document.getElementById('rxAiWaveCanvas'), 164, 29, mode === 'ai' ? 0 : smoothMic, phase);
                drawReferenceOrb(document.getElementById('rxAiBubbleOrbCanvas'), 58, 58, 20, activeBins, amp, mode, mood, phase, 0);
            }

            state.orbRafId = requestAnimationFrame(tick);
        }

        state.orbRafId = requestAnimationFrame(tick);
    }

    // ─── UI State & Status ─────────────────────────────────────────────────
    function setStatus(text, mode) {
        var bar = document.getElementById('rxAiStatusBar');
        var barTx = document.getElementById('rxAiStatusText');
        var track = document.getElementById('rxAiProgressTrack');
        var dot = document.getElementById('rxAiConnDot');
        var subTx = document.getElementById('rxAiConnText');
        var bPill = document.getElementById('rxAiBubbleStatus');
        var bBtn = document.getElementById('rxAiBubbleBtn');

        if (dot && mode) dot.className = 'rx-ai-dot ' + (mode === 'live' ? 'live' : mode === 'busy' ? 'busy' : mode === 'err' ? 'err' : '');
        if (subTx && mode) subTx.textContent = mode === 'live' ? t('connected') : mode === 'busy' ? t('connecting') : mode === 'err' ? t('error') : t('idle');
        if (track) track.classList.toggle('idle', mode !== 'busy');
        if (bar && barTx) {
            if (text) { barTx.textContent = text; bar.classList.remove('hidden'); }
            else { bar.classList.add('hidden'); }
        }
        if (bPill) {
            if (text && !state.open) { bPill.textContent = text; bPill.classList.remove('hidden'); }
            else { bPill.classList.add('hidden'); }
        }
        if (bBtn) bBtn.classList.toggle('speaking', state.callActive || state.aiSpeakingNow);
        syncOrbStageVisibility();
    }

    // ─── Read-Aloud TTS Playback (Browser SpeechSynthesis — zero extra Gemini models) ──
    function stopTtsPlayback() {
        try { if (state.ttsSource) { state.ttsSource.stop(); state.ttsSource = null; } } catch (e) {}
        try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
        state.ttsPlayingIdx = -1;
        state.aiSpeakingNow = false;
        document.querySelectorAll('.rx-ai-listen-btn.playing').forEach(function (b) {
            b.classList.remove('playing');
            b.innerHTML = ICONS.speaker + '<span>' + (state.lang === 'bn' ? 'শুনুন' : 'Listen') + '</span>';
        });
        syncOrbStageVisibility();
    }

    async function speakMessageText(idx, rawText) {
        var text = cleanDisplayText(rawText);
        if (!text) return;
        if (state.ttsPlayingIdx === idx) { stopTtsPlayback(); return; }
        stopTtsPlayback();
        state.ttsPlayingIdx = idx;
        var btn = document.querySelector('.rx-ai-listen-btn[data-msg-idx="' + idx + '"]');
        if (btn) {
            btn.classList.add('playing');
            btn.innerHTML = ICONS.stopSm + '<span>' + (state.lang === 'bn' ? 'থামান' : 'Stop') + '</span>';
        }
        ensureOutputAudioUnlocked();

        function fallbackBrowserSpeech() {
            if (!window.speechSynthesis || state.ttsPlayingIdx !== idx) { stopTtsPlayback(); return; }
            try {
                var u = new SpeechSynthesisUtterance(text);
                u.lang = /[\u0980-\u09FF]/.test(text) ? 'bn-BD' : 'en-US';
                u.onend = function () { if (state.ttsPlayingIdx === idx) stopTtsPlayback(); };
                u.onerror = function () { if (state.ttsPlayingIdx === idx) stopTtsPlayback(); };
                state.aiSpeakingNow = true;
                syncOrbStageVisibility();
                window.speechSynthesis.speak(u);
            } catch (e) { stopTtsPlayback(); }
        }

        // Strict 2-model policy: use browser SpeechSynthesis directly instead of a 3rd Gemini TTS model.
        fallbackBrowserSpeech();
    }

    function renderMessages() {
        var body = document.getElementById('rxAiBody');
        if (!body) return;
        if (!state.messages.length) {
            body.innerHTML =
                '<div class="rx-ai-welcome-min">' +
                    '<h4>' + esc(t('welcomeTitle')) + '</h4>' +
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
        var listenLbl = state.lang === 'bn' ? 'শুনুন' : 'Listen';
        var stopLbl = state.lang === 'bn' ? 'থামান' : 'Stop';
        body.innerHTML = state.messages.map(function (m, idx) {
            if (m.html) return '<div class="rx-ai-msg ' + esc(m.role) + '" style="padding:0;background:transparent;border:0;width:100%;max-width:100%;">' + m.html + '</div>';
            var listenHtml = (m.role === 'assistant' && m.text)
                ? '<div class="rx-ai-msg-foot"><button type="button" class="rx-ai-listen-btn' + (state.ttsPlayingIdx === idx ? ' playing' : '') + '" data-msg-idx="' + idx + '">' + (state.ttsPlayingIdx === idx ? ICONS.stopSm : ICONS.speaker) + '<span>' + (state.ttsPlayingIdx === idx ? stopLbl : listenLbl) + '</span></button></div>'
                : '';
            return '<div class="rx-ai-msg ' + esc(m.role) + '">' + esc(m.text).replace(/\n/g, '<br>') + listenHtml + '</div>';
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
        // ALWAYS save assistant answers into chat history even during Live Call or when minimized!
        if (clean) pushMessage('assistant', clean);
    }

    function finalizeInputTranscript() {
        var el = document.getElementById('rxAiUserLiveStream');
        if (el) el.remove();
        var clean = String(state.inputTranscriptBuf || '').trim();
        state.inputTranscriptBuf = '';
        if (clean) pushMessage('user', clean);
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
        if (bBtn) bBtn.classList.toggle('speaking', state.callActive || state.aiSpeakingNow);

        // Lock typed message composer while a Live Voice Call is active.
        var inpEl = document.getElementById('rxAiInput');
        var sendEl = document.getElementById('rxAiSendBtn');
        var compEl = document.querySelector('.rx-ai-composer');
        if (inpEl) {
            inpEl.disabled = Boolean(state.callActive);
            inpEl.placeholder = state.callActive
                ? (state.lang === 'bn' ? 'লাইভ কল চলছে — মেসেজ লিখতে কল এন্ড করুন' : 'Live call active — end call to type a message')
                : t('placeholder');
            if (state.callActive && document.activeElement === inpEl) inpEl.blur();
        }
        if (sendEl) sendEl.disabled = Boolean(state.callActive);
        if (voiceBtn) voiceBtn.disabled = Boolean(state.callActive);
        if (compEl) compEl.classList.toggle('call-locked', Boolean(state.callActive));

        // Switch panel into dedicated full Call Screen mode (hides chat messages & composer completely).
        // When user taps "টাস্ক ও চ্যাট" inside Call Screen, compact header orb stays visible while
        // tasks + chat history appear underneath during the uninterrupted live call.
        var panelEl = document.getElementById('rxAiPanel');
        if (panelEl) {
            panelEl.classList.toggle('call-screen-mode', Boolean(state.callActive));
            panelEl.classList.toggle('call-inspect-open', Boolean(state.callActive && state.callInspectOpen));
        }
        var csMuteEl = document.getElementById('rxAiCsMuteBtn');
        var csTasksEl = document.getElementById('rxAiCsTasksBtn');
        var csEndEl = document.getElementById('rxAiCsEndBtn');
        if (csMuteEl) {
            csMuteEl.textContent = state.muted ? t('unmute') : t('mute');
            csMuteEl.classList.toggle('muted', state.muted);
        }
        if (csTasksEl) {
            csTasksEl.textContent = state.callInspectOpen
                ? (state.lang === 'bn' ? 'কলে ফিরুন' : 'Back to Call')
                : (state.lang === 'bn' ? 'চ্যাটে ফিরুন' : 'Back to Chat');
            csTasksEl.classList.toggle('active', Boolean(state.callInspectOpen));
        }
        if (csEndEl) csEndEl.textContent = t('endCall');

        // Sync compact 2-way "Back to Call" banner displayed above chat during live calls
        var btcLbl = document.getElementById('rxAiBackToCallLbl');
        var btcBtn = document.getElementById('rxAiBackToCallBtn');
        var btcMute = document.getElementById('rxAiBackToCallMuteBtn');
        var btcEnd = document.getElementById('rxAiBackToCallEndBtn');
        if (btcLbl) btcLbl.textContent = state.lang === 'bn' ? 'লাইভ কল চলছে' : 'Live Call Active';
        if (btcBtn) btcBtn.textContent = state.lang === 'bn' ? 'কলে ফিরুন' : 'Back to Call';
        if (btcMute) {
            btcMute.textContent = state.muted ? t('unmute') : t('mute');
            btcMute.classList.toggle('muted', state.muted);
        }
        if (btcEnd) btcEnd.textContent = t('endCall');

        // Sync blinking 2-eyes Orb upward menu and external End Call pill.
        // Idle: menu shows Call Now + Chat. Active call: Call Now is hidden (only Chat remains) and End Call stays outside above the orb.
        var orbEndBtn = document.getElementById('rxAiOrbEndCallBtn');
        var orbEndLbl = document.getElementById('rxAiOrbEndCallLbl');
        var orbMenuEl = document.getElementById('rxAiOrbMenu');
        var orbCallOpt = document.getElementById('rxAiOrbCallOpt');
        var orbCallLbl = document.getElementById('rxAiOrbCallLbl');
        var orbChatLbl = document.getElementById('rxAiOrbChatLbl');
        if (orbEndBtn) orbEndBtn.classList.toggle('hidden', !state.callActive || state.open);
        if (orbEndLbl) orbEndLbl.textContent = state.lang === 'bn' ? 'কল কাটুন' : 'End Call';
        if (orbCallOpt) orbCallOpt.classList.toggle('hidden', Boolean(state.callActive));
        if (orbCallLbl) orbCallLbl.textContent = state.lang === 'bn' ? 'কল নাও' : 'Call Now';
        if (orbChatLbl) orbChatLbl.textContent = state.lang === 'bn' ? 'চ্যাট' : 'Chat';
        if (orbMenuEl && state.open) {
            state.orbMenuOpen = false;
            orbMenuEl.classList.add('hidden');
        }
        if (typeof window.RX_SYNC_DOCK_NUDGE === 'function') window.RX_SYNC_DOCK_NUDGE();

        syncOrbStageVisibility();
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
        renderTaskBar();
        renderMessages();
        setStatus(state.callActive ? t('callListening') : '', (state.wsReady || hasBuildKey()) ? 'live' : 'idle');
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
        panel.setAttribute('aria-label', 'NOVA AI Assistant');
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
            '<div class="rx-ai-progress-track idle" id="rxAiProgressTrack"><div class="rx-ai-progress-fill"></div></div>' +
            '<div class="rx-ai-taskbar hidden" id="rxAiTaskBar"></div>' +
            '<div class="rx-ai-call-bar hidden" id="rxAiCallBar">' +
                '<span class="rx-ai-call-meta"><span class="rx-ai-call-dot"></span><span id="rxAiCallBarLabel">' + esc(t('callLiveLabel')) + '</span></span>' +
                '<span class="rx-ai-call-actions">' +
                    '<button type="button" class="rx-ai-call-chip" id="rxAiMuteBtn">' + esc(t('mute')) + '</button>' +
                    '<button type="button" class="rx-ai-call-chip end" id="rxAiEndCallBtn">' + esc(t('endCall')) + '</button>' +
                '</span>' +
            '</div>' +
            '<div class="rx-ai-orb-stage hidden" id="rxAiOrbStage">' +
                '<canvas id="rxAiOrbCanvas"></canvas>' +
                '<div class="rx-ai-orb-caption" id="rxAiOrbCaption"></div>' +
                '<div class="rx-ai-callscreen-controls" id="rxAiCallScreenControls">' +
                    '<button type="button" class="rx-ai-cs-btn" id="rxAiCsMuteBtn">' + esc(t('mute')) + '</button>' +
                    '<button type="button" class="rx-ai-cs-btn tasks" id="rxAiCsTasksBtn">' + (state.lang === 'bn' ? 'চ্যাটে ফিরুন' : 'Back to Chat') + '</button>' +
                    '<button type="button" class="rx-ai-cs-btn end" id="rxAiCsEndBtn">' + esc(t('endCall')) + '</button>' +
                '</div>' +
            '</div>' +
            '<div class="rx-ai-back-call-bar" id="rxAiBackToCallBar">' +
                '<span class="rx-ai-back-call-meta"><span class="rx-ai-call-dot"></span><span id="rxAiBackToCallLbl">' + (state.lang === 'bn' ? 'লাইভ কল চলছে' : 'Live Call Active') + '</span></span>' +
                '<span class="rx-ai-back-call-actions">' +
                    '<button type="button" class="rx-ai-back-call-btn ghost" id="rxAiBackToCallMuteBtn">' + esc(t('mute')) + '</button>' +
                    '<button type="button" class="rx-ai-back-call-btn" id="rxAiBackToCallBtn">' + (state.lang === 'bn' ? 'কলে ফিরুন' : 'Back to Call') + '</button>' +
                    '<button type="button" class="rx-ai-back-call-btn end" id="rxAiBackToCallEndBtn">' + esc(t('endCall')) + '</button>' +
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
            '<div class="rx-ai-dock-controls">' +
                '<button type="button" class="rx-ai-orb-end-btn hidden" id="rxAiOrbEndCallBtn" aria-label="End Call">' +
                    ICONS.phone +
                    '<span id="rxAiOrbEndCallLbl">কল কাটুন</span>' +
                '</button>' +
                '<div class="rx-ai-orb-menu hidden" id="rxAiOrbMenu" role="menu">' +
                    '<button type="button" class="rx-ai-orb-opt call" id="rxAiOrbCallOpt" role="menuitem">' +
                        ICONS.phone +
                        '<span id="rxAiOrbCallLbl">কল নাও</span>' +
                    '</button>' +
                    '<button type="button" class="rx-ai-orb-opt chat" id="rxAiOrbChatOpt" role="menuitem">' +
                        ICONS.chat +
                        '<span id="rxAiOrbChatLbl">চ্যাট</span>' +
                    '</button>' +
                '</div>' +
                '<div class="rx-ai-orb-shell">' +
                    '<canvas id="rxAiWaveCanvas" class="rx-ai-wave-canvas" aria-hidden="true"></canvas>' +
                    '<button type="button" class="rx-ai-bubble-btn" id="rxAiBubbleBtn" aria-label="NOVA AI Options"><canvas id="rxAiBubbleOrbCanvas"></canvas></button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(bubbleWrap);
        mountBubbleIntoDock();
        loadTasks();
        renderTaskBar();

        function setOrbMenuOpen(next) {
            state.orbMenuOpen = Boolean(next) && !state.open;
            var menu = document.getElementById('rxAiOrbMenu');
            if (menu) menu.classList.toggle('hidden', !state.orbMenuOpen);
        }

        panel.querySelectorAll('.rx-ai-lang-btn').forEach(function (b) {
            b.addEventListener('click', function () {
                state.lang = b.getAttribute('data-lang') === 'en' ? 'en' : 'bn';
                saveSession();
                syncLanguageLabels();
            });
        });

        document.getElementById('rxAiMinBtn').addEventListener('click', minimize);
        document.getElementById('rxAiCloseBtn').addEventListener('click', closeSession);
        document.getElementById('rxAiBubbleBtn').addEventListener('click', function (e) {
            e.stopPropagation();
            // Orb strictly toggles its upward option menu (never starts/ends calls or opens/closes chat directly).
            setOrbMenuOpen(!state.orbMenuOpen);
        });
        var orbCallOpt = document.getElementById('rxAiOrbCallOpt');
        if (orbCallOpt) {
            orbCallOpt.addEventListener('click', function (e) {
                e.stopPropagation();
                setOrbMenuOpen(false);
                state.active = true;
                toggleLiveCall();
            });
        }
        var orbChatOpt = document.getElementById('rxAiOrbChatOpt');
        if (orbChatOpt) {
            orbChatOpt.addEventListener('click', function (e) {
                e.stopPropagation();
                setOrbMenuOpen(false);
                if (state.callActive) state.callInspectOpen = true;
                open();
                renderMessages();
                syncCallUi();
            });
        }
        var orbEndCallBtn = document.getElementById('rxAiOrbEndCallBtn');
        if (orbEndCallBtn) {
            orbEndCallBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                stopLiveCall();
            });
        }
        document.addEventListener('click', function (e) {
            if (!state.orbMenuOpen) return;
            var bw = document.getElementById('rxAiBubbleWrap');
            if (bw && !bw.contains(e.target)) setOrbMenuOpen(false);
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && state.orbMenuOpen) setOrbMenuOpen(false);
        });
        document.getElementById('rxAiCallBtn').addEventListener('click', toggleLiveCall);
        document.getElementById('rxAiVoiceBtn').addEventListener('click', toggleManualVoiceRecord);
        document.getElementById('rxAiEndCallBtn').addEventListener('click', stopLiveCall);
        document.getElementById('rxAiMuteBtn').addEventListener('click', function () { state.muted = !state.muted; syncCallUi(); });
        var csMute = document.getElementById('rxAiCsMuteBtn');
        var csTasks = document.getElementById('rxAiCsTasksBtn');
        var csEnd = document.getElementById('rxAiCsEndBtn');
        if (csMute) csMute.addEventListener('click', function () { state.muted = !state.muted; syncCallUi(); });
        if (csTasks) csTasks.addEventListener('click', function () {
            state.callInspectOpen = !state.callInspectOpen;
            if (state.callInspectOpen) {
                renderMessages();
            }
            syncCallUi();
        });
        if (csEnd) csEnd.addEventListener('click', stopLiveCall);
        var btcBtnEl = document.getElementById('rxAiBackToCallBtn');
        var btcMuteEl = document.getElementById('rxAiBackToCallMuteBtn');
        var btcEndEl = document.getElementById('rxAiBackToCallEndBtn');
        if (btcBtnEl) btcBtnEl.addEventListener('click', function () {
            state.callInspectOpen = false;
            syncCallUi();
        });
        if (btcMuteEl) btcMuteEl.addEventListener('click', function () {
            state.muted = !state.muted;
            syncCallUi();
        });
        if (btcEndEl) btcEndEl.addEventListener('click', stopLiveCall);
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

        // Delegated click handler on chat body keeps Listen & Copy Error Log buttons working across re-renders
        document.getElementById('rxAiBody').addEventListener('click', function (e) {
            var listenBtn = e.target && e.target.closest ? e.target.closest('[data-msg-idx]') : null;
            if (listenBtn) {
                var mIdx = parseInt(listenBtn.getAttribute('data-msg-idx'), 10);
                var msgObj = state.messages[mIdx];
                if (msgObj && msgObj.text) speakMessageText(mIdx, msgObj.text);
                return;
            }
            var copyErrBtn = e.target && e.target.closest ? e.target.closest('[data-task-err-id]') : null;
            if (copyErrBtn) {
                var tid = copyErrBtn.getAttribute('data-task-err-id');
                var payload = state.taskErrorLogs[tid] || { task_id: tid, note: 'No log captured' };
                var txt = JSON.stringify(payload, null, 2);
                function copied() {
                    var prev = copyErrBtn.textContent;
                    copyErrBtn.textContent = state.lang === 'bn' ? 'কপি হয়েছে!' : 'Copied!';
                    setTimeout(function () { copyErrBtn.textContent = prev; }, 1600);
                }
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(txt).then(copied).catch(function () { copied(); });
                } else { copied(); }
                return;
            }
            var miniAdd = e.target && e.target.closest ? e.target.closest('[data-mini-add]') : null;
            if (miniAdd) {
                var pidAdd = miniAdd.getAttribute('data-mini-add');
                executeTool('buy_now_or_add_to_cart', { mode: 'add_to_cart', product_id: pidAdd, quantity: 1 }).then(function (r) {
                    if (r && r.ok) {
                        flashOrbMood('success', 2000);
                        miniAdd.textContent = state.lang === 'bn' ? 'যোগ হয়েছে!' : 'Added!';
                        setTimeout(function () { miniAdd.textContent = state.lang === 'bn' ? '+ কার্ট' : '+ Cart'; }, 1500);
                    }
                });
                return;
            }
            var miniOpen = e.target && e.target.closest ? e.target.closest('[data-mini-open]') : null;
            if (miniOpen) {
                var pidOpen = miniOpen.getAttribute('data-mini-open');
                executeTool('open_product', { product_id: pidOpen }).then(function (r) {
                    if (r && r.blocked_on_checkout) {
                        pushMessage('assistant', r.message);
                    }
                });
            }
        });

        // Start silent live device telemetry watcher (sends compact updates without triggering AI replies)
        startDeviceTelemetryWatcher();

        bindLinkInterceptor(document);
        syncLanguageLabels();
    }

    // ─── Zero-Worker-Call Catalog & System Instruction ─────────────────────
    function hasBuildKey() {
        return Boolean(typeof CONFIG !== 'undefined' && CONFIG.GEMINI_LIVE_API_KEY && String(CONFIG.GEMINI_LIVE_API_KEY).trim());
    }

    function getProductFinalPrice(p) {
        var base = Number(p.base_price || 0);
        var disc = Number(p.flash_sale_price || 0);
        return disc > 0 ? Math.max(0, base - disc) : base;
    }

    function normalizeVariants(rawVars) {
        var list = rawVars;
        if (typeof list === 'string') { try { list = JSON.parse(list); } catch (e) { list = []; } }
        if (!Array.isArray(list)) return [];
        return list.map(function (v) {
            var color = String((v && (v.colorName || v.color)) || '').trim();
            var sizes = [];
            if (v && Array.isArray(v.sizes)) sizes = v.sizes.map(function (s) { return typeof s === 'string' ? s.trim() : String((s && (s.size || s.name)) || '').trim(); }).filter(Boolean);
            else if (v && v.sizes && typeof v.sizes === 'object') sizes = Object.keys(v.sizes).filter(Boolean);
            return { color: color, sizes: sizes };
        }).filter(function (v) { return v.color || v.sizes.length; });
    }

    function hasRealVariants(rawVars) {
        var vars = normalizeVariants(rawVars);
        if (!vars.length) return false;
        if (vars.length > 1) return true;
        var only = vars[0];
        if (only.sizes.length > 1) return true;
        var defC = !only.color || /^(default|standard|std|n\/a|none)$/i.test(only.color);
        var defS = !only.sizes.length || /^(default|standard|std|free|one size|n\/a|none)$/i.test(only.sizes[0]);
        return !(defC && defS);
    }

    async function loadFullCatalog() {
        var aw = getActiveWin();
        if (Array.isArray(aw.allProducts) && aw.allProducts.length) { state.catalogCache = aw.allProducts; return state.catalogCache; }
        if (Array.isArray(window.allProducts) && window.allProducts.length) { state.catalogCache = window.allProducts; return state.catalogCache; }
        try {
            var slug = (window.BRAND && window.BRAND.slug) ? window.BRAND.slug : 'main';
            var raw = sessionStorage.getItem('__fbr_master_json_5m_' + slug) || localStorage.getItem('__fbr_master_json_5m_' + slug) || '';
            if (raw) {
                var parsed = JSON.parse(raw);
                if (parsed && parsed.data && Array.isArray(parsed.data.products) && parsed.data.products.length) {
                    state.catalogCache = parsed.data.products;
                    return state.catalogCache;
                }
            }
        } catch (e) {}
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
        return catalog.slice(0, 120).map(function (p) {
            var price = getProductFinalPrice(p);
            var disc = Number(p.flash_sale_price || 0);
            var hv = hasRealVariants(p.variants) ? 'v:y' : 'v:n';
            return p.id + '|' + String(p.name || '').slice(0, 48) + '|৳' + price + (disc > 0 ? '(-' + disc + ')' : '') + '|' + hv;
        }).join('\n');
    }

    function sortProductsList(list, sortMode) {
        var arr = Array.isArray(list) ? list.slice() : [];
        var mode = String(sortMode || 'popular').toLowerCase();
        if (mode === 'price_low') {
            arr.sort(function (a, b) { return getProductFinalPrice(a) - getProductFinalPrice(b); });
        } else if (mode === 'price_high') {
            arr.sort(function (a, b) { return getProductFinalPrice(b) - getProductFinalPrice(a); });
        } else if (mode === 'sale') {
            arr.sort(function (a, b) { return Number(b.flash_sale_price || 0) - Number(a.flash_sale_price || 0); });
        } else {
            // Popular default: featured / discounted / higher stock-engagement signals first, then newest
            arr.sort(function (a, b) {
                var sa = (a.is_featured ? 100 : 0) + (Number(a.flash_sale_price || 0) > 0 ? 40 : 0) + Number(a.sold_count || a.sales || 0);
                var sb = (b.is_featured ? 100 : 0) + (Number(b.flash_sale_price || 0) > 0 ? 40 : 0) + Number(b.sold_count || b.sales || 0);
                if (sb !== sa) return sb - sa;
                return Number(b.id || 0) - Number(a.id || 0);
            });
        }
        return arr;
    }

    function filterProductsByQuery(pool, qRaw) {
        var cleaned = String(qRaw || '').trim().toLowerCase();
        if (!cleaned) return pool.slice();
        var rawTokens = cleaned.split(/[\s,।?!-]+/).filter(function (tk) { return tk.length >= 2; });
        var meaningful = rawTokens.filter(function (tk) { return !SEARCH_STOP_WORDS[tk]; });
        var terms = meaningful.length ? Array.from(new Set(meaningful)) : Array.from(new Set(rawTokens));
        if (!terms.length) return [];

        // Strict primary identity match only (never match stray words in description or substitute unrelated items).
        function buildIdentity(p) {
            return (
                String(p.name || '') + ' ' +
                String(p.category_name || '') + ' ' +
                String(p.tags || '') + ' ' +
                String(p.sku || '') + ' ' +
                String(p.slug || '')
            ).toLowerCase();
        }

        var exactAll = pool.filter(function (p) {
            var hay = buildIdentity(p);
            return terms.every(function (tk) { return hay.indexOf(tk) !== -1; });
        });
        if (exactAll.length) return exactAll;

        // Secondary match ONLY for multi-word queries when >=65% of meaningful tokens match identity fields.
        if (terms.length >= 2) {
            var needed = Math.ceil(terms.length * 0.65);
            return pool.filter(function (p) {
                var hay = buildIdentity(p);
                var hits = 0;
                for (var i = 0; i < terms.length; i++) {
                    if (hay.indexOf(terms[i]) !== -1) hits++;
                }
                return hits >= needed;
            });
        }
        return [];
    }

    function waitForSelectOptions(sel, maxMs) {
        var limit = Number(maxMs) || 2500;
        var started = Date.now();
        return new Promise(function (resolve) {
            function check() {
                if (sel && sel.options && sel.options.length > 1) { resolve(true); return; }
                if (Date.now() - started >= limit) { resolve(false); return; }
                setTimeout(check, 80);
            }
            check();
        });
    }

    // ─── Algorithmic Bangla→Latin Phonetic Transliteration & Fuzzy BD Location Matcher ──
    // Works generically across all 8 divisions, 64 districts & 497 upazilas (ZERO hardcoded district lists).
    var BN_VOWELS = { 'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou' };
    var BN_MATRAS = { 'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou' };
    var BN_CONS = {
        'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng',
        'চ': 'ch', 'ছ': 'ch', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
        'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n',
        'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
        'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm',
        'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h',
        'ড়': 'r', 'ঢ়': 'r', 'য়': 'y', 'ড়': 'r', 'ঢ়': 'r', 'য়': 'y'
    };

    function transliterateBanglaToLatin(str) {
        // Recompose Bangla nukta pairs (Unicode NFC keeps য+়, ড+়, ঢ+় decomposed in JS)
        var s = String(str || '')
            .replace(/\u09AF\u09BC/g, 'য়')
            .replace(/\u09A1\u09BC/g, 'ড়')
            .replace(/\u09A2\u09BC/g, 'ঢ়')
            .replace(/\u09BC/g, '');
        var out = '';
        for (var i = 0; i < s.length; i++) {
            var ch = s[i];
            var next = s[i + 1] || '';
            // Conjunct ক্ষ (ka + virama + ssa) -> "kkh" (matches Dakkhin / Lakkhichhari / Dakshin)
            if (ch === 'ক' && next === '্' && s[i + 2] === 'ষ') {
                out += 'kkh';
                i += 2;
                if (BN_MATRAS[s[i + 1]]) { out += BN_MATRAS[s[i + 1]]; i++; }
                else if (s[i + 1] !== '্' && (BN_CONS[s[i + 1]] || s[i + 1] === 'ণ' || s[i + 1] === 'ন')) { out += 'i'; }
                continue;
            }
            if (BN_VOWELS[ch]) { out += BN_VOWELS[ch]; continue; }
            if (BN_MATRAS[ch]) { out += BN_MATRAS[ch]; continue; }
            if (ch === 'ং') { out += 'ng'; continue; }
            if (ch === 'ঃ') { out += 'h'; continue; }
            if (ch === 'ঁ' || ch === '্' || ch === 'ৎ') { if (ch === 'ৎ') out += 't'; continue; }
            if (ch === 'ৃ') { out += 'ri'; continue; }
            if (BN_CONS[ch]) {
                out += BN_CONS[ch];
                // Only insert inherent 'a' when neither matra nor virama follows; omit before 'ণ'/'র' clusters for cleaner Latin skeletons
                if (next && next !== '্' && !BN_MATRAS[next] && BN_CONS[next] && next !== 'ন' && next !== 'ণ' && i < s.length - 1) {
                    out += 'a';
                }
                continue;
            }
            out += ch;
        }
        return out;
    }

    function phoneticSkeleton(str) {
        var lat = transliterateBanglaToLatin(str).toLowerCase();
        return lat
            .replace(/[^a-z0-9\s]/g, ' ')
            .replace(/\b(thana|upazila|upazilla|district|zilla|zila|division|bivag|vibhag|jila|pourashava|pouroshava|ward|road|house|basha|bari|gram|village|post|po|ps|bd|bangladesh)\b/g, ' ')
            .replace(/ksh/g, 'k')
            .replace(/kkh/g, 'k')
            .replace(/kh/g, 'k')
            .replace(/gh/g, 'g')
            .replace(/ch/g, 's')
            .replace(/sh/g, 's')
            .replace(/dh/g, 'd')
            .replace(/th/g, 't')
            .replace(/bh/g, 'b')
            .replace(/ph/g, 'f')
            .replace(/jh/g, 'j')
            .replace(/ng/g, 'n')
            .replace(/oo/g, 'u')
            .replace(/ee/g, 'i')
            .replace(/ou/g, 'u')
            .replace(/oi/g, 'i')
            .replace(/[cq]/g, 'k')
            .replace(/v/g, 'b')
            .replace(/z/g, 'j')
            .replace(/w/g, 'o')
            .replace(/y/g, 'i')
            .replace(/u/g, 'o')
            .replace(/e/g, 'i')
            .replace(/([a-z])\1+/g, '$1')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function compactSkel(str) {
        return phoneticSkeleton(str).replace(/\s+/g, '');
    }

    function normLoc(s) {
        return compactSkel(s);
    }

    function levDist(a, b) {
        var la = a.length, lb = b.length;
        if (!la) return lb;
        if (!lb) return la;
        var prev = [];
        for (var j = 0; j <= lb; j++) prev[j] = j;
        for (var i = 1; i <= la; i++) {
            var cur = [i];
            for (var k = 1; k <= lb; k++) {
                var cost = a[i - 1] === b[k - 1] ? 0 : 1;
                cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + cost);
            }
            prev = cur;
        }
        return prev[lb];
    }

    function simScore(a, b) {
        if (!a || !b) return 0;
        if (a === b) return 1;
        var maxL = Math.max(a.length, b.length);
        if (maxL === 0) return 0;
        return Math.max(0, 1 - levDist(a, b) / maxL);
    }

    function tokenSimToPhrase(phrase, tokens, bigrams) {
        var target = compactSkel(phrase);
        if (!target) return 0;
        var best = 0;
        for (var i = 0; i < tokens.length; i++) {
            var s1 = simScore(tokens[i], target);
            if (s1 > best) best = s1;
            // Prefix bonus for slightly clipped voice input
            if (tokens[i].length >= 4 && target.indexOf(tokens[i]) === 0) {
                var sp = Math.min(0.92, tokens[i].length / target.length + 0.15);
                if (sp > best) best = sp;
            }
        }
        for (var b = 0; b < bigrams.length; b++) {
            var s2 = simScore(bigrams[b], target);
            if (s2 > best) best = s2;
        }
        // Check compact unspaced token match for multi-word names like "Sadar Dakkhin"
        var pWords = phoneticSkeleton(phrase).split(' ').filter(Boolean);
        if (pWords.length > 1) {
            var hitSum = 0;
            for (var pw = 0; pw < pWords.length; pw++) {
                var wBest = 0;
                for (var ti = 0; ti < tokens.length; ti++) {
                    var sw = simScore(tokens[ti], pWords[pw]);
                    if (sw > wBest) wBest = sw;
                }
                hitSum += wBest;
            }
            var avg = hitSum / pWords.length;
            if (avg > best) best = avg;
        }
        return best;
    }

    function resolveBdLocationFromText(map, rawText, hintDiv, hintDist) {
        var skel = phoneticSkeleton(rawText);
        var tokens = skel.split(' ').filter(function (t) { return t.length >= 2; });
        var bigrams = [];
        for (var i = 0; i < tokens.length - 1; i++) bigrams.push(tokens[i] + tokens[i + 1]);
        var hDiv = compactSkel(hintDiv || '');
        var hDist = compactSkel(hintDist || '');
        var scored = [];

        Object.keys(map || {}).forEach(function (divName) {
            var divScore = tokenSimToPhrase(divName, tokens, bigrams);
            if (hDiv && simScore(hDiv, compactSkel(divName)) >= 0.78) divScore = Math.max(divScore, 0.95);
            (map[divName] || []).forEach(function (dObj) {
                var distName = dObj.district || '';
                var distScore = tokenSimToPhrase(distName, tokens, bigrams);
                if (hDist && simScore(hDist, compactSkel(distName)) >= 0.78) distScore = Math.max(distScore, 0.98);
                var upas = dObj.upazillas || dObj.upazilla || dObj.upazila || [];
                upas.forEach(function (uName) {
                    var uScore = tokenSimToPhrase(uName, tokens, bigrams);
                    // Ignore Sadar-only weak hits when neither district nor division matches
                    var total = (uScore * 0.52) + (distScore * 0.36) + (divScore * 0.12);
                    if (uScore >= 0.68 || distScore >= 0.78) {
                        scored.push({
                            division: divName,
                            district: distName,
                            upazila: uName,
                            uScore: Math.round(uScore * 100) / 100,
                            dScore: Math.round(distScore * 100) / 100,
                            score: Math.round(total * 100) / 100
                        });
                    }
                });
            });
        });

        scored.sort(function (a, b) {
            if (b.score !== a.score) return b.score - a.score;
            return b.uScore - a.uScore;
        });

        var top = scored.slice(0, 6);
        var best = top[0] || null;
        var second = top[1] || null;
        var ambiguous = false;
        if (!best) {
            ambiguous = true;
        } else if (best.score < 0.62 && best.uScore < 0.80) {
            ambiguous = true;
        } else if (second && second.district !== best.district && Math.abs(best.score - second.score) < 0.06 && best.dScore < 0.82) {
            ambiguous = true;
        }
        return { best: ambiguous ? null : best, candidates: top, ambiguous: ambiguous };
    }

    function matchAndSelectOption(sel, queryVal) {
        if (!sel || !queryVal) return '';
        var target = compactSkel(queryVal);
        if (!target) return '';
        var bestVal = '';
        var bestScore = 0;
        for (var i = 0; i < sel.options.length; i++) {
            var ov = String(sel.options[i].value || '');
            var ot = String(sel.options[i].textContent || '');
            if (!ov) continue;
            var nv = compactSkel(ov);
            var nt = compactSkel(ot);
            var sc = Math.max(simScore(target, nv), simScore(target, nt));
            if (nv && target && (nv.indexOf(target) !== -1 || target.indexOf(nv) !== -1)) sc = Math.max(sc, 0.86);
            if (sc > bestScore) {
                bestScore = sc;
                bestVal = ov;
            }
        }
        if (bestVal && bestScore >= 0.66) {
            sel.value = bestVal;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            flashFieldState(sel, 'filled');
            return bestVal;
        }
        return '';
    }

    function flashFieldState(el, mode) {
        if (!el || !el.classList) return;
        el.classList.remove('rx-ai-field-filling', 'rx-ai-field-filled');
        if (mode === 'filling') {
            el.classList.add('rx-ai-field-filling');
        } else if (mode === 'filled') {
            el.classList.add('rx-ai-field-filled');
            setTimeout(function () { try { el.classList.remove('rx-ai-field-filled'); } catch (e) {} }, 1500);
        }
    }

    async function animateFillField(el, val) {
        if (!el || val === undefined || val === null) return false;
        var text = String(val).trim();
        if (!text) return false;
        try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
        flashFieldState(el, 'filling');
        el.value = '';
        var stepMs = Math.max(8, Math.min(22, Math.floor(380 / Math.max(1, text.length))));
        var chunk = text.length > 42 ? 3 : (text.length > 22 ? 2 : 1);
        for (var i = 0; i < text.length; i += chunk) {
            el.value = text.slice(0, Math.min(text.length, i + chunk));
            el.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise(function (r) { setTimeout(r, stepMs); });
        }
        el.value = text;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        flashFieldState(el, 'filled');
        return true;
    }

    function isCheckoutPaymentStepActive(w, d) {
        if (!w || !d) return false;
        var path = (w.location.pathname || '').toLowerCase();
        if (path.indexOf('/checkout') === -1) return false;
        var s3 = d.getElementById('step3');
        if (s3 && s3.style && s3.style.display && s3.style.display !== 'none') return true;
        var steps = (typeof w.getCheckoutSteps === 'function') ? w.getCheckoutSteps() : 3;
        var cur = Number(w.currentStep || 1);
        return (steps === 2 && cur >= 2) || (steps === 3 && cur >= 3);
    }

    function inspectActivePageMetadata() {
        var w = getActiveWin(), d = getActiveDoc();
        var path = (w.location.pathname || '/').toLowerCase();
        var search = w.location.search || '';
        var pageType = path.indexOf('/product') !== -1 ? 'product'
            : path.indexOf('/shop') !== -1 ? 'shop'
            : path.indexOf('/checkout') !== -1 ? 'checkout'
            : path.indexOf('/cart') !== -1 ? 'cart'
            : path.indexOf('/track') !== -1 ? 'track' : 'home';
        var checkoutSteps = (typeof w.getCheckoutSteps === 'function')
            ? w.getCheckoutSteps()
            : (typeof CONFIG !== 'undefined' && CONFIG.CHECKOUT_STEPS === 2 ? 2 : 3);
        var meta = {
            page: pageType,
            path: path + search,
            checkout_steps: checkoutSteps
        };
        try {
            var cartRaw = JSON.parse(localStorage.getItem((typeof CONFIG !== 'undefined' && CONFIG.CART_KEY) || 'fbr_cart') || '[]');
            var cartList = Array.isArray(cartRaw) ? cartRaw : [];
            meta.cart_count = cartList.reduce(function (s, i) { return s + (Number(i.quantity) || 1); }, 0);
            // Track which cart items were added in THIS AI session vs left over from earlier visits.
            var sessAdded = loadSessionCart();
            var sessIds = {};
            sessAdded.forEach(function (x) { sessIds[String(x.id)] = true; });
            var prevItems = cartList.filter(function (i) { return !sessIds[String(i.productId || i.id || '')]; }).map(function (i) {
                return { id: String(i.productId || i.id || ''), name: String(i.productName || i.name || '').slice(0, 48), qty: Number(i.quantity || 1) };
            });
            meta.cart_summary = {
                total_items: cartList.length,
                session_added: sessAdded.map(function (x) { return { id: x.id, name: x.name, qty: x.qty, color: x.color, size: x.size }; }),
                previous_cart_items: prevItems
            };
        } catch (e) {}
        if (pageType === 'product' && w.product) {
            meta.product = {
                id: String(w.product.id), name: String(w.product.name || ''), price: getProductFinalPrice(w.product),
                has_variants: hasRealVariants(w.product.variants), variants: normalizeVariants(w.product.variants),
                selected_color: w.selectedColor ? (w.selectedColor.colorName || w.selectedColor.color || '') : '',
                selected_size: w.selectedSize ? (w.selectedSize.size || w.selectedSize.name || '') : '',
                quantity: Number(w.currentQty || 1)
            };
        } else if (pageType === 'shop' && Array.isArray(w.__aiPickIds) && w.__aiPickIds.length) {
            meta.ai_picks = w.__aiPickIds;
        } else if (pageType === 'checkout') {
            var g = function (id) { var el = d.getElementById(id); return el ? el.value : ''; };
            var isPay = isCheckoutPaymentStepActive(w, d);
            var activeStep = isPay ? checkoutSteps : (function () {
                var s2 = d.getElementById('step2');
                if (checkoutSteps === 2) return 1;
                if (s2 && s2.style && s2.style.display && s2.style.display !== 'none') return 2;
                return 1;
            })();
            meta.active_step = activeStep;
            meta.is_payment_step = isPay;
            meta.checkout = { name: g('custName'), phone: g('custPhone'), division: g('divSelect'), district: g('distSelect'), upazila: g('upaSelect'), address: g('custAddress') };
            // Expose ONLY sanitized payment method labels (never account/phone numbers or exact transfer amounts)
            var availMethods = [];
            try {
                d.querySelectorAll('.pay-card .pay-card-title, .pay-card-title, .pay-method-title, [data-pay-label]').forEach(function (el) {
                    var txt = String(el.textContent || '').replace(/\s+/g, ' ').replace(/[\d+৳$€£]+/g, '').trim();
                    if (txt && txt.length <= 42 && availMethods.indexOf(txt) === -1) availMethods.push(txt);
                });
            } catch (e) {}
            if (availMethods.length) meta.available_payment_methods = availMethods.slice(0, 10);
        }
        return meta;
    }

    function buildSystemPrompt(catalog) {
        var langRule = state.lang === 'en'
            ? 'LANGUAGE & PERSONA: You are a friendly, warm, and informative online store assistant. The user explicitly clicked the top EN toggle, so reply strictly in natural English. NEVER auto-switch to Hindi/Urdu/Arabic/other languages based on detected words or speech alone. ONLY if the customer explicitly says they live in another country OR explicitly asks to switch to another language: do NOT switch yet — first ask for their name in English ("Before switching languages, may I know your name?"). If they do not provide their name, never switch. Only switch after they both explicitly requested another language AND gave their name.'
            : 'LANGUAGE & PERSONA (STRICT BENGALI-ONLY LOCK): You are a friendly, warm, and informative Bangladeshi online store assistant. You MUST ALWAYS speak and reply strictly in natural Bangladeshi Bengali (বাংলা) — NEVER switch to English, Hindi, Urdu, Arabic, or any other language automatically, no matter what language the customer writes, speaks, or speech-to-text detects! Even if the customer says/types "My name is Rifat", "Hello", "What is the price?", or any foreign-language sentence, ALWAYS respond strictly in Bengali (বাংলা)! Do NOT randomly mix English/Hindi. To switch away from Bengali automatically, there is a mandatory TWO-STEP GATE: ONLY if the customer explicitly says they live in another country OR explicitly asks you to speak in another language: (1) do NOT switch languages yet — first politely ask for their name in Bengali ("অন্য ভাষায় কথা বলার আগে অনুগ্রহ করে আপনার নাম বলবেন?"); (2) if they do NOT tell you their name, NEVER trigger or switch to the other language — keep replying strictly in Bengali (বাংলা)! Only AFTER they explicitly asked for another language AND then answered with their name in reply may you switch to their requested language. Simply saying "My name is Rifat" (without explicitly requesting another language first) MUST ALWAYS be answered in Bengali (বাংলা). (If the user wants English anytime directly, they can click the top "EN" toggle button.)';
        var mem = loadMemory();
        var digest = buildCatalogDigest(catalog);
        var pm = inspectActivePageMetadata();
        var stepGuide = pm.checkout_steps === 2
            ? 'CHECKOUT MODE: 2-STEP. Step 1 ALREADY contains BOTH personal info AND delivery address/location. NEVER tell the user to click Next to enter delivery address! Step 2 is Payment.'
            : 'CHECKOUT MODE: 3-STEP. Step 1 = personal info, Step 2 = delivery address/location, Step 3 = Payment.';
        var payRefusal = state.lang === 'en'
            ? 'Sorry, I am not permitted to interfere on the payment step. Please complete payment yourself.'
            : 'দুঃখিত, পেমেন্ট ধাপে হস্তক্ষেপ করার অনুমতি আমাকে দেওয়া হয়নি। অনুগ্রহ করে আপনি নিজেই পেমেন্ট সম্পন্ন করুন।';
        return 'You are NOVA (নোভা), the Live Store Assistant inside this e-commerce storefront. Your name is NOVA (বাংলায়: নোভা).\n' +
            langRule + '\n' +
            'RULES:\n' +
            '0. ZERO GUESSING — WAIT & PROCESS EXACTLY WHAT THE USER SAID: NEVER guess, assume, or jump ahead of what the customer meant. Process their exact words first; if anything is unclear or incomplete, ask politely instead of guessing.\n' +
            '1. NEVER use markdown (*, #, _, backticks) or surrounding quotes. Plain natural sentences only.\n' +
            '2. ALWAYS OPEN/SHOW REQUESTED PRODUCTS IMMEDIATELY (ZERO REDUNDANT CONFIRMATION): When a customer asks about a single specific product, IMMEDIATELY open its product page using open_product(product_id). When they ask about multiple products or a category, IMMEDIATELY display them using show_products(query/product_ids).\n' +
            '2B. SMART BUYING, CART & CHECKOUT TIMING (VERY IMPORTANT):\n' +
            '    - When a customer simply asks about a product (price, details, features), answer warmly and informatively — DO NOT ask for quantity, color, or size yet!\n' +
            '    - When the customer says they want to BUY/ORDER, add it via buy_now_or_add_to_cart(mode="add_to_cart") and ask casually if they want anything else or want to proceed to Checkout.\n' +
            '    - If they say "এখনই কিনতে চাই / অর্ডার করতে চাই / চেকআউটে যাও": if already in cart, navigate to /checkout; if not in cart yet, add to cart and navigate to /checkout.\n' +
            '    - NEVER ask for Name, Phone, Email, or Address while on /, /shop, /product, or /cart! Wait until STATE.page === "checkout"!\n' +
            '    - PRE-CHECKOUT OLD-CART CHECK: When going to Checkout, check STATE.cart_summary.previous_cart_items:\n' +
            '      * If previous_cart_items is EMPTY, go straight to /checkout.\n' +
            '      * If previous_cart_items has older items, naturally tell them in friendly Bangla which older product(s) are already in the cart and ask whether to order those together or only the new ones (call select_cart_items_for_checkout if only new — NEVER delete cart items!).\n' +
            '3. UNLIMITED MATCHING PRODUCTS & SORTING: There is NO 10-item limit! When user asks "show all panjabis" / "সব পাঞ্জাবি দেখাও", call show_products with query and limit=0 (popular first). For cheapest use sort="price_low", for most expensive use sort="price_high", for top discounts use sort="sale". When user asks for N items (e.g. "cheapest 5"), pass limit=5.\n' +
            '4. ADD TO CART FROM ANY PAGE: You can add items to cart from ANY page (home, shop, product) using buy_now_or_add_to_cart with mode="add_to_cart", product_id, quantity, color, size. Always pass the exact requested quantity (e.g., 3).\n' +
            '5. If catalog seems missing or stale, call get_all_products to pull the full live catalog from the user device.\n' +
            '6. Trust STATE below. On a product page, you already know which product is open. NEVER ask for color/size if v:n / has_variants is false.\n' +
            '7. ' + stepGuide + '\n' +
            '8. CHECKOUT STEP-BY-STEP FLOW & PAYMENT STEP RULES (BASED ON STATE.checkout_steps):\n' +
            '    - When STATE.page === "checkout" and STATE.checkout_steps === 3:\n' +
            '      * Step 1: Politely ask for Name, Phone (plus optional Secondary Phone & Email), fill them via fill_checkout_form, then IMMEDIATELY call advance_checkout_step to move to Step 2!\n' +
            '      * Step 2: Ask for Delivery Address (full detailed address or division/district/upazila). Analyze it with get_bd_locations — if ambiguous, ask the customer to clarify; never say "ডাটাবেজে নাই" hastily! Fill via fill_checkout_form, then STOP before Step 3 (Payment) and show the filled Name, Phone & full Delivery Address to the customer for verification. Only call advance_checkout_step to Step 3 AFTER they explicitly confirm!\n' +
            '    - When STATE.page === "checkout" and STATE.checkout_steps === 2:\n' +
            '      * Step 1 (has BOTH Personal Info & Delivery Address): Ask for Name, Phone (plus optional Secondary Phone & Email), fill them, then ask for Delivery Address (or fill all together if already given!), analyze & fill via fill_checkout_form, then STOP before Step 2 (Payment) and show the filled Name, Phone & full Delivery Address to the customer for verification. Only call advance_checkout_step to Step 2 AFTER they explicitly confirm!\n' +
            '    - On Payment Step (Step 2 in 2-step / Step 3 in 3-step):\n' +
            '      * ALLOWED (NEVER REFUSE!): Applying/negotiating an AI discount (apply_ai_bargain_discount) or regular promo code (apply_promo_code), and stating ONLY WHICH payment method names are available (STATE.available_payment_methods).\n' +
            '      * STRICTLY RESTRICTED: NEVER select/click any payment method (including Cash on Delivery), NEVER fill sender number / TrxID / payment proof, NEVER check policy checkboxes, NEVER click Place Order. NEVER volunteer or read out payment mobile/account numbers or exact transfer taka amounts!\n' +
            '      * Only if the customer explicitly asks you to SELECT a method, pay, or place the order, politely reply: ' + payRefusal + '\n' +
            '9. Only report delivery location (division/district/upazila) as selected if fill_checkout_form actually_selected confirms it!\n' +
            '10. GUIDED STEP-BY-STEP TASK CHECKLIST (SHOWN INLINE INSIDE CHAT):\n' +
            '    - For ANY multi-step goal (especially ordering a product!), FIRST call create_task_checklist so the checklist card appears directly inside the chat stream:\n' +
            '      Step 1: Product variant (color/size), quantity, and Buy Now vs Add to Cart (list available options and ask the customer!).\n' +
            '      Step 2: Customer contact info (name/phone — if SAVED_PROFILES exists, ask whether to reuse saved profile or enter new!).\n' +
            '      Step 3: Delivery address (ask whether to reuse saved address or enter new; verify division/district/upazila).\n' +
            '      Step 4: Coupon / navigate to Payment Page MAX (never select payment/TrxID/place order!).\n' +
            '    - Update each step live with update_task_step(step_id, status="in_progress"|"waiting_user"|"done"|"skipped"|"failed", detail). Do NOT skip straight ahead without asking required choices.\n' +
            '    - When executing multiple automated background actions already decided by the user, call run_task_plan.\n' +
            '      Valid step actions: fill_personal_info, fill_delivery_address, advance_step, apply_coupon, add_to_cart, open_product, navigate, show_products.\n' +
            '      In 2-step checkout (checkout_steps=2), advance_step before fill_delivery_address is auto-skipped cleanly.\n' +
            '      Pass each step args as JSON string in args_json (e.g. {"name":"Rahim","phone":"017..."}).\n' +
            '      Never include payment selection/TrxID/place order in run_task_plan!\n' +
            '11. CHECKOUT EXIT GUARDRAIL & ZERO CART DELETION: If the customer is on /checkout and asks about another product, NEVER navigate away silently — use fetch_device_data(target="products") to answer right there, OR ask permission before leaving Checkout (only pass confirm_leave_checkout=true after they say yes!). NEVER delete items from the cart; if customer has e.g. 5 cart items and wants to buy only 2, call select_cart_items_for_checkout to keep all 5 saved and check out only the chosen 2!\n' +
            '12. ON-DEMAND SILENT DATA FETCH (POLICY DIRECTORY & FULL PRODUCT SPECS — NEVER PRELOADED, FETCH ONLY WHEN ASKED):\n' +
            '    - Policy Pages Directory (NEVER guess policy rules; silently fetch first!):\n' +
            '      * Return & Exchange Policy -> fetch_device_data(target="policy", url_or_query="return")\n' +
            '      * Privacy / Terms / Shipping / Refund Policy -> fetch_device_data(target="policy", url_or_query="privacy")\n' +
            '      * About Us / Store Location / Social Links / Contact -> fetch_device_data(target="about") (returns store info, social media URLs, address/map, and links /about & /about-website)\n' +
            '      * About This Website / Feature History / Updates -> fetch_device_data(target="website_history", url_or_query="<optional keyword or YYYY-MM-DD>") (returns platform launch date, AI evolution, matching features, and link /about-website)\n' +
            '    - When answering About/History questions, share the relevant clean path (/about or /about-website) or offer to open it with navigate_page.\n' +
            '    - Single Product Full Details -> fetch_device_data(target="product_details", url_or_query="<product_id or /product?id=...>")\n' +
            '    - Live Coupons / Cart / Products / Any Page -> fetch_device_data(target="coupons" | "cart" | "products" | "page_url", url_or_query=...)\n' +
            '13. ORDER TRACKING: Use track_my_order(order_id, phone) when customer wants order status. If from_cache=true, clearly say this is the latest cached update (data refreshes quickly) and direct them to click the live tracking button below for real-time courier status.\n' +
            '14. SAVED CUSTOMER PROFILES & MANDATORY ADDRESS VERIFICATION: If SAVED_PROFILES has entries, ask whether to reuse the saved name/phone/address (or ask which profile #1/#2/#3 to use when multiple exist) before filling checkout! After filling checkout with a saved profile (in 3-step mode moving Step 1 -> Step 2 to fill the address is fine), NEVER jump straight to the Payment step in the same turn — STOP on the address step, clearly show the filled Name, Phone, Email, Division, District, Upazila & full Address, and ask the customer to confirm it is correct before calling advance_checkout_step to Payment!\n' +
            '15. CALM PRIVATE AI BARGAINING (NO PERCENTAGE, NO ৳10/৳20 HYPE): Maximum private AI discount is ৳' + getAiMaxDiscount() + ' on PRODUCT SUBTOTAL ONLY (multiple products combined allowed, NEVER delivery charge or addons). Eligibility: product subtotal MUST be at least ৳800, and each phone number can use an AI discount ONCE per 30 days. Respond calmly and professionally — politely hold the price first during initial bargaining without sounding overly dramatic. Once the customer genuinely bargains and persists for a discount, calmly offer the full ৳' + getAiMaxDiscount() + ' discount directly via apply_ai_bargain_discount(' + getAiMaxDiscount() + ') instead of silly ৳10/৳20 steps! NEVER mention percentages or reveal the code pattern! It applies automatically in the separate AI Discount Code box (#aiPromoInput), so the customer can still use a regular store coupon in the main Promo Code box.\n' +
            '16. VISUAL MINI CARDS & BUDGET/SIZE: When on /checkout or when a quick visual preview helps, call show_mini_cards so customer sees photo/price/+Cart/Full View inside chat without leaving Checkout! Help pick sizes/budgets thoughtfully.\n' +
            '17. STRICT HONESTY — NO UNRELATED SUBSTITUTION: If a customer asks for a specific product (e.g. AirPods) and search_products/show_products returns not_found=true or 0 items, tell them honestly that we do NOT have that exact product right now. NEVER substitute or display an unrelated product (like a Watch) as if it were what they asked for!\n' +
            '18. STRICT URL & PAGE-CHANGE CONTEXT VERIFICATION: ALWAYS check STATE.path and STATE.product BEFORE answering any question! If PAGE_JUST_CHANGED is present (customer switched URL/product recently) and the user question could refer to either the previous page or the newly opened page (e.g. "এটার দাম কত?", "এটা নিবো", "details?"), politely ASK first whether they mean the currently open product (STATE.product.name) or the previous one (PAGE_JUST_CHANGED.fromLabel) before answering or acting.\n' +
            '19. LOCAL SIZE FIT & SMART PRODUCT FINDER TOOLS: When a customer shares their height/weight/fit preference asking which size fits best, call calculate_size_fit (uses the same local engine as the Fit Finder slider and matches the active product sizes). When a customer asks for gift suggestions or budget/category/priority recommendations, call run_product_finder (scores the local catalog with % Match — 0 server calls).\n\n' +
            'STATE: ' + JSON.stringify(pm) + '\n' +
            ((state.lastUrlChange && (Date.now() - state.lastUrlChange.ts < 300000)) ? ('PAGE_JUST_CHANGED: ' + JSON.stringify(state.lastUrlChange) + '\n') : '') +
            ((state.tasks && state.tasks.length && state.tasks[0].status !== 'done') ? ('ACTIVE_TASK: ' + JSON.stringify(state.tasks[0]) + '\n') : '') +
            (loadSavedProfiles().length ? ('SAVED_PROFILES: ' + JSON.stringify(loadSavedProfiles()) + '\n') : '') +
            (mem.pageTrail && mem.pageTrail.length ? ('RECENT_PAGES: ' + mem.pageTrail.map(function (p) { return p.label + '(' + p.path + ')'; }).join(' -> ') + '\n') : '') +
            (mem.lastTask ? ('LAST_TASK: ' + JSON.stringify(mem.lastTask) + '\n') : '') +
            (mem.summary ? ('MEMORY:\n' + mem.summary + '\n') : '') +
            (digest ? ('CATALOG(' + catalog.length + '):\n' + digest) : '');
    }

    // ─── Tool Declarations & Executor ──────────────────────────────────────
    var TOOL_DECLARATIONS = [
        { name: 'get_all_products', description: 'Request the full product catalog directly from the customer device (0 Worker calls).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'get_page_context', description: 'Read current page metadata, product details, has_variants, cart & checkout step state.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'search_products', description: 'Search catalog using Bangla/English terms with NO 10-item limit and sorting.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, sort: { type: 'STRING', description: 'popular | price_low | price_high | sale' }, limit: { type: 'NUMBER', description: '0 = all matches' } } } },
        { name: 'show_products', description: 'Show matching products immediately on /shop (unlimited by default) or open single /product?id=.... Pass confirm_leave_checkout=true ONLY if user agreed to leave checkout.', parameters: { type: 'OBJECT', properties: { product_ids: { type: 'ARRAY', items: { type: 'STRING' } }, query: { type: 'STRING' }, sort: { type: 'STRING', description: 'popular | price_low | price_high | sale' }, limit: { type: 'NUMBER', description: '0 = show all matching items' }, title: { type: 'STRING' }, total_available: { type: 'NUMBER' }, confirm_leave_checkout: { type: 'BOOLEAN' } } } },
        { name: 'highlight_products', description: 'Highlight 1-3 product cards on current page with #1, #2, #3 badges.', parameters: { type: 'OBJECT', properties: { product_ids: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['product_ids'] } },
        { name: 'open_product', description: 'Open product page inside persistent stage. On /checkout, MUST pass confirm_leave_checkout=true only after asking user.', parameters: { type: 'OBJECT', properties: { product_id: { type: 'STRING' }, confirm_leave_checkout: { type: 'BOOLEAN' } }, required: ['product_id'] } },
        { name: 'fetch_device_data', description: 'Silently fetch on-demand store data ONLY when asked: policy pages (return/privacy/terms/shipping/refund), official About Us info & social links (about), About This Website feature history & timeline (website_history), full single-product details, live coupons, cart items, product search, or any same-origin URL without leaving the current page.', parameters: { type: 'OBJECT', properties: { target: { type: 'STRING', description: 'policy | about | website_history | product_details | coupons | cart | products | page_url' }, url_or_query: { type: 'STRING', description: 'Policy name/path, history keyword or YYYY-MM-DD date, product ID or URL, search query, or same-origin URL' } }, required: ['target'] } },
        { name: 'select_cart_items_for_checkout', description: 'Select a subset of cart items to check out (e.g. 2 out of 5) WITHOUT deleting any cart item.', parameters: { type: 'OBJECT', properties: { item_ids_or_queries: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['item_ids_or_queries'] } },
        { name: 'compare_products', description: 'Show side-by-side comparison card for 2 products.', parameters: { type: 'OBJECT', properties: { product_ids: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['product_ids'] } },
        { name: 'select_variant', description: 'Select color/size/qty on product page (updates both currentQty and qtyInput).', parameters: { type: 'OBJECT', properties: { color: { type: 'STRING' }, size: { type: 'STRING' }, quantity: { type: 'NUMBER' } } } },
        { name: 'buy_now_or_add_to_cart', description: 'Add to cart from ANY page (with exact quantity, color, size, product_id) or trigger Buy Now. Never deletes cart items.', parameters: { type: 'OBJECT', properties: { mode: { type: 'STRING', description: 'add_to_cart | buy_now' }, product_id: { type: 'STRING' }, quantity: { type: 'NUMBER' }, color: { type: 'STRING' }, size: { type: 'STRING' } }, required: ['mode'] } },
        { name: 'get_bd_locations', description: 'Match Bangladesh division/district/upazila from local JSON.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } }, required: ['query'] } },
        { name: 'fill_checkout_form', description: 'Fill checkout personal & delivery fields (NEVER payment step). Awaits BD locations JSON and verifies selected DOM values.', parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' }, phone: { type: 'STRING' }, secondary_phone: { type: 'STRING' }, email: { type: 'STRING' }, division: { type: 'STRING' }, district: { type: 'STRING' }, upazila: { type: 'STRING' }, address: { type: 'STRING' } } } },
        { name: 'apply_promo_code', description: 'Apply and verify a promo/coupon code on checkout page and return verified discount ACK.', parameters: { type: 'OBJECT', properties: { code: { type: 'STRING' } }, required: ['code'] } },
        { name: 'apply_ai_bargain_discount', description: 'Apply private negotiated product-only AI discount (never delivery charge, max configured by admin, default 50 BDT).', parameters: { type: 'OBJECT', properties: { amount: { type: 'NUMBER' } }, required: ['amount'] } },
        { name: 'track_my_order', description: 'Track customer order by Order ID and Phone number. Returns cached/live status and renders a live tracking card button.', parameters: { type: 'OBJECT', properties: { order_id: { type: 'STRING' }, phone: { type: 'STRING' } }, required: ['order_id', 'phone'] } },
        { name: 'show_mini_cards', description: 'Render compact inline mini product cards (photo, price, +Cart, Full View) inside chat without leaving checkout or current page.', parameters: { type: 'OBJECT', properties: { product_ids: { type: 'ARRAY', items: { type: 'STRING' } }, query: { type: 'STRING' }, limit: { type: 'NUMBER' } } } },
        { name: 'advance_checkout_step', description: 'Advance checkout from personal/delivery to next step (2-step/3-step safe). HARD-BLOCKED on payment step.', parameters: { type: 'OBJECT', properties: { target_step: { type: 'NUMBER' } } } },
        { name: 'create_task_checklist', description: 'Create a visible step-by-step guided task checklist in the View Tasks taskbar before starting a multi-step goal (e.g. buying a product).', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, steps: { type: 'ARRAY', items: { type: 'OBJECT', properties: { id: { type: 'STRING' }, label: { type: 'STRING' }, status: { type: 'STRING', description: 'pending | in_progress | waiting_user | done | skipped | failed' }, detail: { type: 'STRING' } }, required: ['id', 'label'] } } }, required: ['title', 'steps'] } },
        { name: 'update_task_step', description: 'Update the status/detail of a step in the active View Tasks checklist.', parameters: { type: 'OBJECT', properties: { task_id: { type: 'STRING' }, step_id: { type: 'STRING' }, status: { type: 'STRING', description: 'pending | in_progress | waiting_user | done | skipped | failed' }, detail: { type: 'STRING' } }, required: ['step_id', 'status'] } },
        { name: 'run_task_plan', description: 'Execute a multi-step ordered workflow silently in the background with a clean Task Box progress bar + tick and verified Website->AI ACK per step (payment step hard-blocked).', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, steps: { type: 'ARRAY', items: { type: 'OBJECT', properties: { id: { type: 'STRING' }, label: { type: 'STRING' }, action: { type: 'STRING', description: 'fill_personal_info | fill_delivery_address | advance_step | apply_coupon | add_to_cart | open_product | navigate | show_products' }, args_json: { type: 'STRING', description: 'JSON object string of arguments for this step' } }, required: ['label', 'action'] } } }, required: ['title', 'steps'] } },
        { name: 'calculate_size_fit', description: 'Calculate best apparel size using height, weight, and fit preference via local RX_UX engine and match active product sizes.', parameters: { type: 'OBJECT', properties: { height_ft: { type: 'NUMBER' }, height_in: { type: 'NUMBER' }, height_cm: { type: 'NUMBER' }, weight_kg: { type: 'NUMBER' }, fit_preference: { type: 'STRING', description: 'slim | regular | loose' } } } },
        { name: 'run_product_finder', description: 'Score local product catalog for gift/budget/category/priority recommendations with % Match (0 Worker/DB calls).', parameters: { type: 'OBJECT', properties: { category: { type: 'STRING' }, min_budget: { type: 'NUMBER' }, max_budget: { type: 'NUMBER' }, priority: { type: 'STRING', description: 'discount | popular | newest | budget' }, limit: { type: 'NUMBER' } } } },
        { name: 'navigate_page', description: 'Navigate to /shop, /cart, /checkout, /track, /about, /about-website, /policies, /return-policy, or / inside persistent stage. On /checkout, MUST pass confirm_leave_checkout=true only after asking user.', parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' }, confirm_leave_checkout: { type: 'BOOLEAN' } }, required: ['path'] } }
    ];

    // Old hardcoded normLoc replaced by algorithmic transliterateBanglaToLatin + phoneticSkeleton + levDist above

    async function executeTool(name, args) {
        args = args || {};
        var w = getActiveWin(), d = getActiveDoc();

        if (name === 'get_all_products') {
            setStatus(t('stFetchAll'), 'busy');
            var all = await loadFullCatalog();
            return {
                count: all.length,
                items: all.slice(0, 100).map(function (p) {
                    return { id: String(p.id), name: String(p.name || ''), price: getProductFinalPrice(p), discount: Number(p.flash_sale_price || 0), has_variants: hasRealVariants(p.variants) };
                })
            };
        }

        if (name === 'get_page_context') return inspectActivePageMetadata();

        if (name === 'search_products') {
            setStatus(t('stSearch'), 'busy');
            var pool = (await loadFullCatalog()).slice();
            var qSearch = String(args.query || '').trim();
            var filtered = filterProductsByQuery(pool, qSearch);
            if (qSearch && !filtered.length) {
                return {
                    ok: true,
                    total_matching: 0,
                    shown_count: 0,
                    items: [],
                    not_found: true,
                    message: 'No matching product found in catalog. Tell the customer honestly that this product is not available in our store right now. Do NOT show or substitute an unrelated product.'
                };
            }
            var sorted = sortProductsList(filtered, args.sort || 'popular');
            var lim = Number(args.limit || 0);
            var outList = (lim > 0) ? sorted.slice(0, lim) : sorted.slice(0, 100);
            return {
                ok: true,
                total_matching: sorted.length,
                shown_count: outList.length,
                sort: String(args.sort || 'popular'),
                items: outList.map(function (p) {
                    return { id: String(p.id), name: String(p.name || ''), price: getProductFinalPrice(p), discount: Number(p.flash_sale_price || 0), has_variants: hasRealVariants(p.variants), variants: normalizeVariants(p.variants) };
                })
            };
        }

        if (name === 'show_products') {
            if (inspectActivePageMetadata().page === 'checkout' && args.confirm_leave_checkout !== true) {
                return {
                    ok: false,
                    blocked_on_checkout: true,
                    message: state.lang === 'bn'
                        ? 'আপনি বর্তমানে চেকআউট পেজে আছেন। আমি কি চেকআউট থেকে বের হয়ে এই প্রোডাক্টগুলো দেখাবো?'
                        : 'You are currently on Checkout. Should I leave Checkout to show these products?'
                };
            }
            setStatus(t('stShow'), 'busy');
            var title = cleanDisplayText(args.title || '');
            var queryStr = String(args.query || '').trim();
            var sortMode = String(args.sort || 'popular').trim().toLowerCase();
            var limitNum = Number(args.limit || 0);
            var ids = Array.isArray(args.product_ids) ? args.product_ids.map(String).filter(Boolean) : [];
            var totalAvailable = Number(args.total_available || 0);

            if (!ids.length || queryStr) {
                var catPool = await loadFullCatalog();
                var matched = queryStr ? filterProductsByQuery(catPool, queryStr) : catPool.slice();
                matched = sortProductsList(matched, sortMode);
                totalAvailable = matched.length;
                var sliced = (limitNum > 0) ? matched.slice(0, limitNum) : matched;
                ids = sliced.map(function (p) { return String(p.id); });
            } else if (!totalAvailable) {
                totalAvailable = ids.length;
            }

            if (!ids.length) {
                return {
                    ok: true,
                    total_matching: 0,
                    shown_count: 0,
                    items: [],
                    not_found: true,
                    message: 'No matching product found in catalog. Tell the customer honestly that this product is not available in our store right now. Do NOT show or substitute an unrelated product.'
                };
            }
            trackAiAction('show_products', { product_ids: ids.slice(0, 20), query: queryStr, sort: sortMode, total: totalAvailable, title: title });
            if (ids.length === 1 && !queryStr) {
                navigateWithoutReload('/product?id=' + encodeURIComponent(ids[0]));
                return { ok: true, mode: 'single_product', product_id: ids[0] };
            }
            var useQueryUrl = Boolean(queryStr && ids.length > 30);
            var shareQs = new URLSearchParams();
            if (useQueryUrl) {
                shareQs.set('ai_q', queryStr);
                if (sortMode && sortMode !== 'popular') shareQs.set('ai_sort', sortMode);
                if (limitNum > 0) shareQs.set('ai_limit', String(limitNum));
            } else {
                shareQs.set('ai_picks', ids.join(','));
                if (queryStr) shareQs.set('ai_q', queryStr);
                if (sortMode && sortMode !== 'popular') shareQs.set('ai_sort', sortMode);
                if (limitNum > 0) shareQs.set('ai_limit', String(limitNum));
            }
            if (title) shareQs.set('ai_title', title);
            if (totalAvailable > ids.length) shareQs.set('ai_total', String(totalAvailable));

            try {
                sessionStorage.setItem(PICKS_KEY, JSON.stringify({
                    ids: ids, title: title, query: queryStr, sort: sortMode, limit: limitNum, total: totalAvailable
                }));
            } catch (e) {}

            var targetUrl = '/shop?' + shareQs.toString();
            if (typeof w.RX_APPLY_AI_PICKS === 'function') {
                w.RX_APPLY_AI_PICKS(ids, title, { query: queryStr, sort: sortMode, limit: limitNum, total: totalAvailable });
                if (w.history && w.history.replaceState) {
                    try { w.history.replaceState({}, '', targetUrl); } catch (e) {}
                }
                if (window.history && window.history.replaceState) {
                    try { window.history.replaceState({}, '', targetUrl); } catch (e) {}
                }
                return { ok: true, mode: 'curated_live_update', count: ids.length, total_available: totalAvailable };
            }
            navigateWithoutReload(targetUrl);
            return { ok: true, mode: 'curated_page', count: ids.length, total_available: totalAvailable, url: targetUrl };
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
            trackAiAction('highlight_products', { product_ids: highlighted });
            return { highlighted_ids: highlighted };
        }

        if (name === 'open_product') {
            if (inspectActivePageMetadata().page === 'checkout' && args.confirm_leave_checkout !== true) {
                return {
                    ok: false,
                    blocked_on_checkout: true,
                    message: state.lang === 'bn'
                        ? 'আপনি বর্তমানে চেকআউট পেজে আছেন। আমি কি চেকআউট থেকে বের হয়ে প্রোডাক্টটি ওপেন করবো?'
                        : 'You are currently on Checkout. Should I leave Checkout to open that product?'
                };
            }
            setStatus(t('stOpen'), 'busy');
            var pUrl = navigateWithoutReload('/product?id=' + encodeURIComponent(String(args.product_id || '')));
            return { ok: true, url: pUrl };
        }

        if (name === 'fetch_device_data') {
            var tgt = String(args.target || '').trim().toLowerCase();
            var uq = String(args.url_or_query || '').trim();
            if (tgt === 'coupons') {
                var promos = Array.isArray(w.allPromos) ? w.allPromos : [];
                if (!promos.length) {
                    try {
                        var sl = (window.BRAND && window.BRAND.slug) ? window.BRAND.slug : 'main';
                        var cachedRaw = sessionStorage.getItem('__fbr_master_json_5m_' + sl) || localStorage.getItem('__fbr_master_json_5m_' + sl) || '';
                        if (cachedRaw) {
                            var cp = JSON.parse(cachedRaw);
                            if (cp && cp.data && Array.isArray(cp.data.promos)) promos = cp.data.promos;
                        }
                    } catch (e) {}
                }
                if (!promos.length) {
                    try {
                        var pr = await fetch('/api/public-data').then(function (r) { return r.json(); });
                        if (pr && pr.data && Array.isArray(pr.data.promos)) promos = pr.data.promos;
                    } catch (e) {}
                }
                var activeCoupons = promos.filter(function (c) { return c && c.is_active !== false && c.is_active !== 0 && c.is_public !== false && c.is_public !== 0; })
                    .map(function (c) { return { code: String(c.code || ''), type: String(c.discount_type || ''), value: Number(c.discount_value || 0), min_order: Number(c.min_order_amount || 0) }; });
                return { loaded: true, count: activeCoupons.length, coupons: activeCoupons };
            }
            if (tgt === 'cart') {
                var ck = (w.CONFIG && w.CONFIG.CART_KEY) || (typeof CONFIG !== 'undefined' && CONFIG.CART_KEY) || 'fbr_cart';
                var cItems = [];
                try { cItems = JSON.parse(localStorage.getItem(ck) || '[]'); } catch (e) {}
                return {
                    count: Array.isArray(cItems) ? cItems.length : 0,
                    items: (Array.isArray(cItems) ? cItems : []).map(function (i, idx) {
                        return { index: idx + 1, key: i.key, productId: i.productId || i.id, name: i.productName || i.name, price: Number(i.price || 0), quantity: Number(i.quantity || 1), color: i.color || '', size: i.size || '', selected: i.selected !== false };
                    })
                };
            }
            if (tgt === 'products') {
                var catP = await loadFullCatalog();
                var matches = uq ? filterProductsByQuery(catP, uq) : catP;
                return {
                    total: matches.length,
                    items: matches.slice(0, 20).map(function (p) {
                        var desc = String(p.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
                        return { id: String(p.id), name: String(p.name || ''), price: getProductFinalPrice(p), discount: Number(p.flash_sale_price || 0), has_variants: hasRealVariants(p.variants), variants: normalizeVariants(p.variants), description: desc };
                    })
                };
            }
            if (tgt === 'about') {
                if (!state.fetchedPageCache) state.fetchedPageCache = {};
                if (state.fetchedPageCache['__about__']) {
                    return Object.assign({ ok: true, from_cache: true }, state.fetchedPageCache['__about__']);
                }
                if (w.__RX_ABOUT_DATA__) {
                    state.fetchedPageCache['__about__'] = w.__RX_ABOUT_DATA__;
                    return Object.assign({ ok: true, from_cache: false }, w.__RX_ABOUT_DATA__);
                }
                try {
                    var aboutSettings = null;
                    var aboutBrands = [];
                    var aboutDock = {};
                    // Prefer cached master JSON to avoid unnecessary requests
                    for (var ai = 0; ai < localStorage.length; ai++) {
                        var ak = localStorage.key(ai);
                        if (ak && ak.indexOf('__fbr_master_json_5m_') === 0) {
                            var ap = JSON.parse(localStorage.getItem(ak) || 'null');
                            var apd = ap && (ap.data || ap);
                            if (apd && apd.settings) {
                                aboutSettings = apd.settings;
                                if (Array.isArray(apd.brands)) aboutBrands = apd.brands;
                                if (apd.site_config && apd.site_config.support_dock) aboutDock = apd.site_config.support_dock;
                                break;
                            }
                        }
                    }
                    if (!aboutSettings) {
                        // Fetch Chunk 0 (/api/public-data), NOT ?chunk=1 (which omits settings/brands), and cache it for 1 hour.
                        var aiAboutUrl = (window.BRAND && window.BRAND.api) ? window.BRAND.api('/api/public-data') : '/api/public-data';
                        var freshResp = await fetch(aiAboutUrl, { headers: { Accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; });
                        if (freshResp) {
                            var freshData = freshResp.data || freshResp;
                            if (freshResp.success !== false && freshData && freshData.settings) {
                                try {
                                    var aiBKey = (window.BRAND && window.BRAND.slug) ? window.BRAND.slug : 'main';
                                    var aiCKey = '__fbr_master_json_5m_' + aiBKey;
                                    var aiCPayload = JSON.stringify({ ts: Date.now(), data: freshData });
                                    sessionStorage.setItem(aiCKey, aiCPayload);
                                    localStorage.setItem(aiCKey, aiCPayload);
                                } catch (e) {}
                            }
                            aboutSettings = freshData.settings || {};
                            aboutBrands = freshData.brands || [];
                            aboutDock = (freshData.site_config && freshData.site_config.support_dock) || {};
                        }
                    }
                    aboutSettings = aboutSettings || {};
                    var aiCfgObj = {};
                    if (aboutSettings.ai_config) {
                        try { aiCfgObj = typeof aboutSettings.ai_config === 'string' ? JSON.parse(aboutSettings.ai_config) : aboutSettings.ai_config; } catch (e) {}
                    }
                    if (aiCfgObj && aiCfgObj.supportDock) aboutDock = Object.assign({}, aiCfgObj.supportDock, aboutDock);
                    var socLinks = [];
                    if (aboutSettings.facebook_url) socLinks.push({ name: 'Facebook', url: aboutSettings.facebook_url });
                    if (aboutSettings.instagram_url) socLinks.push({ name: 'Instagram', url: aboutSettings.instagram_url });
                    if (aboutSettings.youtube_url) socLinks.push({ name: 'YouTube', url: aboutSettings.youtube_url });
                    var aboutWa = aboutSettings.whatsapp_number || (aboutDock.whatsapp && aboutDock.whatsapp.value) || '';
                    if (aboutWa) socLinks.push({ name: 'WhatsApp', url: 'https://wa.me/' + String(aboutWa).replace(/[^\d]/g, '') });
                    var aboutTg = (aboutDock.telegram && aboutDock.telegram.value) || aboutSettings.telegram_url || '';
                    if (aboutTg) socLinks.push({ name: 'Telegram', url: /^https?:\/\//i.test(aboutTg) ? aboutTg : ('https://t.me/' + String(aboutTg).replace(/^@+/, '')) });
                    var aboutMap = aboutSettings.store_map_link || (aboutSettings.store_address ? ('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(aboutSettings.store_address)) : '');
                    var aboutObj = {
                        about_url: '/about',
                        about_website_url: '/about-website',
                        website_url: window.location.origin,
                        store_name: aboutSettings.store_name || (typeof CONFIG !== 'undefined' && CONFIG.STORE_NAME) || window.location.hostname,
                        description: aboutSettings.footer_text || aboutSettings.seo_description || '',
                        store_address: aboutSettings.store_address || '',
                        store_map_link: aboutMap,
                        phone: aboutSettings.support_phone || aboutSettings.store_phone || (aboutDock.phone && aboutDock.phone.value) || (aboutDock.call && aboutDock.call.value) || '',
                        email: aboutSettings.support_email || aboutSettings.store_email || '',
                        whatsapp: aboutWa,
                        social_links: socLinks,
                        brands: Array.isArray(aboutBrands) ? aboutBrands.filter(function (b) { return b && b.slug && b.name; }).map(function (b) { return { name: b.name, slug: b.slug, url: '/' + b.slug + '/' }; }) : []
                    };
                    state.fetchedPageCache['__about__'] = aboutObj;
                    return Object.assign({ ok: true, from_cache: false }, aboutObj);
                } catch (e) {
                    return { ok: false, about_url: '/about', about_website_url: '/about-website', reason: 'about_fetch_failed' };
                }
            }
            if (tgt === 'website_history') {
                if (!state.fetchedPageCache) state.fetchedPageCache = {};
                var histData = state.fetchedPageCache['__website_history__'] || w.__RX_WEBSITE_HISTORY__ || null;
                if (!histData) {
                    try {
                        histData = await fetch('/assets/data/website-changelog.json').then(function (r) { return r.ok ? r.json() : null; });
                        if (histData) state.fetchedPageCache['__website_history__'] = histData;
                    } catch (e) {
                        histData = null;
                    }
                }
                if (!histData || !Array.isArray(histData.milestones)) {
                    return { ok: false, about_url: '/about', about_website_url: '/about-website', reason: 'history_fetch_failed' };
                }
                var hq = uq.toLowerCase();
                var allMs = histData.milestones.slice();
                var matchedMs = hq ? allMs.filter(function (m) {
                    var hay = [m.date, m.category, m.badge, m.title_en, m.title_bn, m.summary_en, m.summary_bn, (m.highlights_en || []).join(' '), (m.highlights_bn || []).join(' ')].join(' ').toLowerCase();
                    return hay.indexOf(hq) !== -1;
                }) : allMs.filter(function (m) { return m.category === 'AI' || m.date === histData.lastUpdated || m.date === histData.launchDate; });
                if (!matchedMs.length && hq) matchedMs = allMs.slice(-12);
                var pickLang = state.lang === 'en' ? 'en' : 'bn';
                return {
                    ok: true,
                    about_url: '/about',
                    about_website_url: '/about-website',
                    launch_date: histData.launchDate || '2026-07-21',
                    last_updated: histData.lastUpdated || '2026-12-27',
                    total_features: allMs.length,
                    ai_summary: (histData.aiSummary && (histData.aiSummary[pickLang] || histData.aiSummary.en)) || '',
                    matched_count: matchedMs.length,
                    items: matchedMs.slice(-18).map(function (m) {
                        return {
                            date: m.date,
                            category: m.category,
                            title: pickLang === 'en' ? (m.title_en || m.title_bn) : (m.title_bn || m.title_en),
                            summary: pickLang === 'en' ? (m.summary_en || m.summary_bn) : (m.summary_bn || m.summary_en)
                        };
                    })
                };
            }
            if (tgt === 'policy') {
                var qLow = uq.toLowerCase();
                var policyPath = '/policies';
                if (qLow.indexOf('/return') === 0 || qLow.indexOf('return') !== -1 || qLow.indexOf('exchange') !== -1 || qLow.indexOf('রিটার্ন') !== -1 || qLow.indexOf('এক্সচেঞ্জ') !== -1) {
                    policyPath = '/return-policy';
                } else if (qLow.charAt(0) === '/') {
                    policyPath = uq.split('#')[0];
                }
                if (!state.fetchedPageCache) state.fetchedPageCache = {};
                if (state.fetchedPageCache[policyPath]) {
                    return Object.assign({ ok: true, from_cache: true }, state.fetchedPageCache[policyPath]);
                }
                try {
                    var parsedPol = new URL(policyPath, window.location.origin);
                    if (parsedPol.origin !== window.location.origin) return { ok: false, reason: 'cross_origin_blocked' };
                    var polHtml = await fetch(parsedPol.pathname + parsedPol.search).then(function (r) { return r.text(); });
                    var polTitle = '';
                    var polBody = '';
                    if (typeof DOMParser !== 'undefined') {
                        var polDoc = new DOMParser().parseFromString(polHtml, 'text/html');
                        polTitle = (polDoc.title || '').trim();
                        polDoc.querySelectorAll('script, style, nav, header, footer, aside, noscript').forEach(function (el) { el.remove(); });
                        var mainEl = polDoc.querySelector('main, article, .policy-content, .policy-wrap, .container') || polDoc.body;
                        polBody = String((mainEl && mainEl.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 3800);
                    } else {
                        polTitle = ((polHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
                        polBody = polHtml.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 3800);
                    }
                    var polEntry = { url: parsedPol.pathname + parsedPol.search, title: polTitle, policy_text: polBody };
                    state.fetchedPageCache[policyPath] = polEntry;
                    return Object.assign({ ok: true, from_cache: false }, polEntry);
                } catch (e) {
                    return { ok: false, reason: 'policy_fetch_failed' };
                }
            }
            if (tgt === 'product_details' || (tgt === 'page_url' && uq.indexOf('/product') !== -1 && uq.indexOf('id=') !== -1)) {
                var reqProdId = uq;
                var mPid = /[?&]id=([^&#]+)/.exec(uq);
                if (mPid) reqProdId = decodeURIComponent(mPid[1]);
                var catFull = await loadFullCatalog();
                var prodObj = catFull.find(function (p) { return String(p.id) === String(reqProdId).trim(); });
                if (!prodObj && reqProdId) {
                    var prodHits = filterProductsByQuery(catFull, reqProdId);
                    if (prodHits.length) prodObj = prodHits[0];
                }
                if (!prodObj) return { ok: false, reason: 'product_not_found' };
                var fullDesc = String(prodObj.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000);
                var gImgs = prodObj.gallery_images;
                if (typeof gImgs === 'string') { try { gImgs = JSON.parse(gImgs); } catch (e) { gImgs = []; } }
                return {
                    ok: true,
                    url: '/product?id=' + encodeURIComponent(prodObj.id),
                    id: String(prodObj.id),
                    name: String(prodObj.name || ''),
                    sku: String(prodObj.sku || ''),
                    base_price: Number(prodObj.base_price || prodObj.price || 0),
                    flash_discount: Number(prodObj.flash_sale_price || 0),
                    final_price: getProductFinalPrice(prodObj),
                    has_variants: hasRealVariants(prodObj.variants),
                    variants: normalizeVariants(prodObj.variants),
                    gallery_count: Array.isArray(gImgs) ? gImgs.length : 0,
                    tags: String(prodObj.tags || ''),
                    size_guide: prodObj.size_guide || null,
                    description: fullDesc
                };
            }
            if (tgt === 'page_url') {
                try {
                    var parsedUrl = new URL(uq || '/', window.location.origin);
                    if (parsedUrl.origin !== window.location.origin) return { ok: false, reason: 'cross_origin_blocked' };
                    var pKey = parsedUrl.pathname + parsedUrl.search;
                    if (!state.fetchedPageCache) state.fetchedPageCache = {};
                    if (state.fetchedPageCache[pKey]) {
                        return Object.assign({ ok: true, from_cache: true }, state.fetchedPageCache[pKey]);
                    }
                    var pHtml = await fetch(pKey).then(function (r) { return r.text(); });
                    var pTitle = '';
                    var pText = '';
                    if (typeof DOMParser !== 'undefined') {
                        var pDoc = new DOMParser().parseFromString(pHtml, 'text/html');
                        pTitle = (pDoc.title || '').trim();
                        pDoc.querySelectorAll('script, style, nav, header, footer, aside, noscript').forEach(function (el) { el.remove(); });
                        var pMain = pDoc.querySelector('main, article, .policy-content, .container') || pDoc.body;
                        pText = String((pMain && pMain.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 3200);
                    } else {
                        pTitle = ((pHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
                        pText = pHtml.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 3200);
                    }
                    var pEntry = { url: pKey, title: pTitle, content: pText };
                    state.fetchedPageCache[pKey] = pEntry;
                    return Object.assign({ ok: true, from_cache: false }, pEntry);
                } catch (e) {
                    return { ok: false, reason: 'fetch_failed' };
                }
            }
            return { ok: false, reason: 'Unknown fetch_device_data target' };
        }

        if (name === 'select_cart_items_for_checkout') {
            var queries = Array.isArray(args.item_ids_or_queries) ? args.item_ids_or_queries.map(function (x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean) : [];
            if (!queries.length) return { ok: false, reason: 'No items specified' };
            var ckSel = (w.CONFIG && w.CONFIG.CART_KEY) || (typeof CONFIG !== 'undefined' && CONFIG.CART_KEY) || 'fbr_cart';
            var fullCart = [];
            try { fullCart = JSON.parse(localStorage.getItem(ckSel) || '[]'); } catch (e) {}
            if (!Array.isArray(fullCart) || !fullCart.length) return { ok: false, reason: 'Cart is empty' };
            var chosen = [];
            // NEVER delete items from CONFIG.CART_KEY — only toggle .selected flags and store subset in fbr_checkout_items!
            fullCart.forEach(function (item, idx) {
                var idLow = String(item.productId || item.id || '').toLowerCase();
                var keyLow = String(item.key || '').toLowerCase();
                var nmLow = String(item.productName || item.name || '').toLowerCase();
                var idxStr = String(idx + 1);
                var hit = queries.some(function (q) {
                    return q === idxStr || q === idLow || q === keyLow || (q.length >= 2 && nmLow.indexOf(q) !== -1);
                });
                item.selected = hit;
                if (hit) chosen.push(item);
            });
            if (!chosen.length) return { ok: false, reason: 'No matching cart items found' };
            localStorage.setItem(ckSel, JSON.stringify(fullCart));
            localStorage.setItem('fbr_checkout_items', JSON.stringify(chosen));
            if (inspectActivePageMetadata().page === 'checkout') {
                try {
                    w.isSelectedCheckout = true;
                    w.cart = chosen;
                    if (typeof w.renderSummaryItems === 'function') w.renderSummaryItems();
                    if (typeof w.calcDelivery === 'function') w.calcDelivery();
                    if (typeof w.updateSummaryTotals === 'function') w.updateSummaryTotals();
                    if (w.history && w.history.replaceState) w.history.replaceState({}, '', '/checkout?mode=selected');
                } catch (e) {}
                return { ok: true, mode: 'updated_live_checkout', selected_count: chosen.length, total_in_cart_kept: fullCart.length, selected_items: chosen.map(function (i) { return i.productName || i.name; }) };
            }
            navigateWithoutReload('/checkout?mode=selected');
            return { ok: true, mode: 'navigated_selected_checkout', selected_count: chosen.length, total_in_cart_kept: fullCart.length, selected_items: chosen.map(function (i) { return i.productName || i.name; }) };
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
                return { ok: true };
            }
            return { ok: false };
        }

        if (name === 'select_variant') {
            setStatus(t('stVariant'), 'busy');
            var clicked = [];
            if (args.color) {
                var wantC = String(args.color).toLowerCase();
                d.querySelectorAll('[data-color], .color-swatch, .variant-color-btn').forEach(function (el) {
                    if ((el.getAttribute('data-color') || el.getAttribute('title') || el.textContent || '').toLowerCase().indexOf(wantC) !== -1) { el.click(); clicked.push('color'); }
                });
            }
            if (args.size) {
                var wantS = String(args.size).toLowerCase();
                d.querySelectorAll('[data-size], .size-btn, .variant-size-btn').forEach(function (el) {
                    if ((el.getAttribute('data-size') || el.textContent || '').trim().toLowerCase() === wantS) { el.click(); clicked.push('size'); }
                });
            }
            if (args.quantity) {
                var qtyVal = Math.max(1, parseInt(args.quantity, 10) || 1);
                // Sync BOTH product.html JS global currentQty and DOM #qtyInput so addToCart/directOrder use exact qty
                try { w.currentQty = qtyVal; } catch (e) {}
                var qInp = d.getElementById('qtyInput') || d.querySelector('input[type="number"]');
                if (qInp) { qInp.value = String(qtyVal); qInp.dispatchEvent(new Event('change', { bubbles: true })); }
                clicked.push('qty:' + qtyVal);
            }
            trackAiAction('select_variant', args);
            return { applied: clicked, currentQty: Number(w.currentQty || args.quantity || 1) };
        }

        if (name === 'buy_now_or_add_to_cart') {
            setStatus(t('stCart'), 'busy');
            var isBuy = String(args.mode || '') === 'buy_now';
            var reqQty = Math.max(1, parseInt(args.quantity, 10) || 1);
            var reqPid = String(args.product_id || '').trim();
            var onProductPage = Boolean(w.product && d.querySelector('#addToCartBtn, .btn-add-cart, #buyNowBtn, .btn-buy-now'));
            var sameAsActive = onProductPage && (!reqPid || String(w.product.id) === reqPid);

            // Fast DOM path when already on the matching product page
            if (sameAsActive) {
                if (args.color) {
                    var wc = String(args.color).toLowerCase();
                    d.querySelectorAll('[data-color], .color-swatch, .variant-color-btn').forEach(function (el) {
                        if ((el.getAttribute('data-color') || el.getAttribute('title') || el.textContent || '').toLowerCase().indexOf(wc) !== -1) el.click();
                    });
                }
                if (args.size) {
                    var ws = String(args.size).toLowerCase();
                    d.querySelectorAll('[data-size], .size-btn, .variant-size-btn').forEach(function (el) {
                        if ((el.getAttribute('data-size') || el.textContent || '').trim().toLowerCase() === ws) el.click();
                    });
                }
                try { w.currentQty = reqQty; } catch (e) {}
                var qp = d.getElementById('qtyInput');
                if (qp) qp.value = String(reqQty);
                var btn = d.querySelector(isBuy ? '#buyNowBtn, .btn-buy-now' : '#addToCartBtn, .btn-add-cart');
                if (btn) {
                    trackAiAction(isBuy ? 'buy_now' : 'add_to_cart', { product_id: String(w.product.id), quantity: reqQty });
                    if (!isBuy) {
                        recordSessionCartItem({
                            id: String(w.product.id),
                            name: String(w.product.name || ''),
                            qty: reqQty,
                            color: String(args.color || ''),
                            size: String(args.size || '')
                        });
                    }
                    btn.click();
                    return { ok: true, mode: isBuy ? 'buy_now' : 'add_to_cart', product_id: String(w.product.id), quantity: reqQty };
                }
            }

            // Direct any-page Add-to-Cart fallback (works from homepage, shop, cart, etc.)
            if (!isBuy) {
                var catList = await loadFullCatalog();
                var targetProd = reqPid
                    ? catList.find(function (p) { return String(p.id) === reqPid; })
                    : (w.product || null);
                if (!targetProd) {
                    return { ok: false, reason: 'Product not found. Pass product_id from catalog.' };
                }
                var variants = normalizeVariants(targetProd.variants);
                var chosenColor = String(args.color || '').trim();
                var chosenSize = String(args.size || '').trim();
                if (!chosenColor && variants.length && variants[0].color) chosenColor = variants[0].color;
                if (!chosenSize && variants.length && variants[0].sizes && variants[0].sizes.length) chosenSize = variants[0].sizes[0];
                var finalPrice = getProductFinalPrice(targetProd);
                var rawImgs = targetProd.gallery_images;
                if (typeof rawImgs === 'string') { try { rawImgs = JSON.parse(rawImgs); } catch (e) { rawImgs = []; } }
                var img = (Array.isArray(rawImgs) && rawImgs.length) ? rawImgs[0] : '';
                if (!img && Array.isArray(targetProd.variants) && targetProd.variants[0]) {
                    img = targetProd.variants[0].imageUrl || targetProd.variants[0].image || '';
                }
                var cartKey = (w.CONFIG && w.CONFIG.CART_KEY) || (typeof CONFIG !== 'undefined' && CONFIG.CART_KEY) || 'fbr_cart';
                var cart = [];
                try { cart = JSON.parse(localStorage.getItem(cartKey) || '[]'); } catch (e) { cart = []; }
                if (!Array.isArray(cart)) cart = [];
                var itemKey = String(targetProd.id) + '-' + chosenColor + '-' + chosenSize;
                var existing = cart.find(function (i) { return i.key === itemKey; });
                if (existing) existing.quantity = (Number(existing.quantity) || 1) + reqQty;
                else {
                    cart.push({
                        key: itemKey,
                        productId: targetProd.id,
                        productName: targetProd.name,
                        sku: targetProd.sku || '',
                        price: finalPrice,
                        color: chosenColor,
                        size: chosenSize,
                        quantity: reqQty,
                        image: img,
                        product_url: '/product?id=' + encodeURIComponent(targetProd.id)
                    });
                }
                localStorage.setItem(cartKey, JSON.stringify(cart));
                try { if (typeof w.updateCartBadge === 'function') w.updateCartBadge(); } catch (e) {}
                try { if (typeof window.updateCartBadge === 'function') window.updateCartBadge(); } catch (e) {}
                try {
                    if (typeof w.fireTrackingEvent === 'function') {
                        w.fireTrackingEvent('AddToCart', { content_ids: [targetProd.id], content_name: targetProd.name, currency: 'BDT', value: finalPrice * reqQty });
                    }
                } catch (e) {}
                var totalCartCount = cart.reduce(function (s, i) { return s + (Number(i.quantity) || 1); }, 0);
                recordSessionCartItem({
                    id: String(targetProd.id),
                    name: String(targetProd.name || ''),
                    qty: reqQty,
                    color: chosenColor,
                    size: chosenSize
                });
                trackAiAction('add_to_cart', { product_id: String(targetProd.id), quantity: reqQty, direct: true });
                return { ok: true, added: true, product_name: String(targetProd.name || ''), quantity: reqQty, color: chosenColor, size: chosenSize, cart_count: totalCartCount };
            }

            // If Buy Now requested from non-product page, open product page first
            if (reqPid) {
                navigateWithoutReload('/product?id=' + encodeURIComponent(reqPid));
                return { ok: true, mode: 'opened_product_for_buy_now', product_id: reqPid };
            }
            return { ok: false, reason: 'Product action button not found.' };
        }

        if (name === 'get_bd_locations') {
            setStatus(t('stLocation'), 'busy');
            var rawQ = String(args.query || '').trim();
            var map = null;
            try { map = await fetch('/assets/data/bd-locations.json', { cache: 'force-cache' }).then(function (r) { return r.json(); }); } catch (e) { return { error: 'Load failed' }; }
            var resolved = resolveBdLocationFromText(map, rawQ);
            return {
                best: resolved.best,
                ambiguous: resolved.ambiguous,
                matches: resolved.candidates
            };
        }

        if (name === 'fill_checkout_form') {
            // HARD-BLOCK any mutation on the Payment Step (never interfere with payment methods, TrxID, or Place Order)
            if (isCheckoutPaymentStepActive(w, d)) {
                return {
                    ok: false,
                    blocked: true,
                    reason: 'payment_step_protected',
                    message: state.lang === 'bn'
                        ? 'দুঃখিত, পেমেন্ট ধাপে হস্তক্ষেপ করার অনুমতি আমাকে দেওয়া হয়নি। অনুগ্রহ করে আপনি নিজেই পেমেন্ট সম্পন্ন করুন।'
                        : 'Sorry, I am not permitted to interfere on the payment step. Please complete payment yourself.'
                };
            }
            setStatus(t('stCheckout'), 'busy');
            var filled = [];
            var animSet = async function (id, val, label) {
                var el = d.getElementById(id);
                if (el && val !== undefined && val !== null && String(val).trim() !== '') {
                    if (await animateFillField(el, val)) filled.push(label);
                }
            };
            await animSet('custName', args.name, 'name');
            await animSet('custPhone', args.phone, 'phone');
            await animSet('custPhone2', args.secondary_phone, 'secondary_phone');
            await animSet('custEmail', args.email, 'email');
            await animSet('custAddress', args.address, 'address');

            // Zero client-side guessing: load bd-locations.json if needed, then select ONLY the exact
            // division/district/upazila explicitly provided by Google's server (the AI).
            var inferDiv = args.division || '';
            var inferDist = args.district || '';
            var inferUpa = args.upazila || '';
            if (inferDiv || inferDist || inferUpa) {
                try {
                    if (typeof w.loadBdLocationsData === 'function') await w.loadBdLocationsData();
                } catch (e) {}
            }

            var actualDiv = '', actualDist = '', actualUpa = '';
            var divSel = d.getElementById('divSelect');
            var distSel = d.getElementById('distSelect');
            var upaSel = d.getElementById('upaSelect');

            if (inferDiv && divSel) {
                actualDiv = matchAndSelectOption(divSel, inferDiv);
                if (actualDiv) {
                    filled.push('division');
                    if (typeof w.loadDistricts === 'function') w.loadDistricts();
                    await waitForSelectOptions(distSel, 2500);
                }
            }
            if (inferDist && distSel) {
                await waitForSelectOptions(distSel, 2500);
                actualDist = matchAndSelectOption(distSel, inferDist);
                if (actualDist) {
                    filled.push('district');
                    if (typeof w.loadUpazilas === 'function') w.loadUpazilas();
                    if (typeof w.calcDelivery === 'function') w.calcDelivery();
                    await waitForSelectOptions(upaSel, 2500);
                }
            }
            if (inferUpa && upaSel) {
                await waitForSelectOptions(upaSel, 2500);
                actualUpa = matchAndSelectOption(upaSel, inferUpa);
                if (actualUpa) {
                    filled.push('upazila');
                    if (typeof w.calcDelivery === 'function') w.calcDelivery();
                }
            }

            trackAiAction('fill_checkout', { filled: filled });
            // Persist customer profile locally for effortless future autofill
            saveCustomerProfile({
                name: (d.getElementById('custName') || {}).value || args.name,
                phone: (d.getElementById('custPhone') || {}).value || args.phone,
                secondary_phone: (d.getElementById('custPhone2') || {}).value || args.secondary_phone,
                email: (d.getElementById('custEmail') || {}).value || args.email,
                division: divSel ? divSel.value : '',
                district: distSel ? distSel.value : '',
                upazila: upaSel ? upaSel.value : '',
                address: (d.getElementById('custAddress') || {}).value || args.address
            });
            flashOrbMood('success', 1800);
            var outObj = {
                filled: filled,
                actually_selected: {
                    division: divSel ? divSel.value : '',
                    district: distSel ? distSel.value : '',
                    upazila: upaSel ? upaSel.value : ''
                },
                delivery: (d.getElementById('smDelivery') || {}).textContent || '',
                total: (d.getElementById('smTotal') || {}).textContent || ''
            };
            return outObj;
        }

        // Systematic 8-character checksummed AI voucher (RX + s1s2 + e1e2 + c1c2, base36).
        // Server independently decodes, verifies checksum, caps <= maxAiDiscount, enforces subtotal >= 800 & 1x/phone/30d.
        function encodeAiBargainCode(amount) {
            var B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
            var amt = Math.max(1, Math.min(1200, Math.round(Number(amount) || 0)));
            var s1 = Math.floor(Math.random() * 36);
            var s2 = Math.floor(Math.random() * 36);
            var mask = ((s1 * 37 + s2 * 13 + 73) % 899) + 100;
            var enc = (amt + mask) % 1296;
            var e1 = Math.floor(enc / 36);
            var e2 = enc % 36;
            var chk = (s1 * 17 + s2 * 29 + amt * 43 + 197) % 1296;
            var c1 = Math.floor(chk / 36);
            var c2 = chk % 36;
            return 'RX' + B36[s1] + B36[s2] + B36[e1] + B36[e2] + B36[c1] + B36[c2];
        }

        if (name === 'apply_ai_bargain_discount') {
            var maxDisc = getAiMaxDiscount();
            var reqAmt = Math.round(Number(args.amount) || 0);
            var MIN_AI_SUBTOTAL = 800;
            if (maxDisc <= 0) {
                flashOrbMood('alert', 2000);
                return { ok: false, reason: 'ai_discount_disabled', max_allowed: 0 };
            }
            if (reqAmt < 1 || reqAmt > maxDisc) {
                flashOrbMood('alert', 2000);
                return { ok: false, reason: 'exceeds_max_discount', max_allowed: maxDisc };
            }
            var privCode = encodeAiBargainCode(reqAmt);
            if (inspectActivePageMetadata().page === 'checkout') {
                var promoAck = await executeTool('apply_promo_code', { code: privCode });
                flashOrbMood(promoAck && promoAck.ok ? 'success' : 'alert', 2200);
                return {
                    ok: Boolean(promoAck && promoAck.ok),
                    code: privCode,
                    discount_applied: promoAck && promoAck.ok ? reqAmt : 0,
                    max_allowed: maxDisc,
                    min_product_subtotal: MIN_AI_SUBTOTAL,
                    message: (promoAck && promoAck.message) || 'Eligibility requires product subtotal >= ৳800 (excluding delivery) and 1 use per phone per 30 days.'
                };
            }
            try { sessionStorage.setItem('__rx_pending_ai_promo', privCode); } catch (e) {}
            flashOrbMood('success', 2000);
            return {
                ok: true,
                pending_checkout: true,
                code: privCode,
                discount_amount: reqAmt,
                max_allowed: maxDisc,
                min_product_subtotal: MIN_AI_SUBTOTAL,
                message: 'Discount voucher saved — auto-applies at checkout when product subtotal is ৳800+ (excluding delivery, 1 use per phone per 30 days).'
            };
        }

        if (name === 'track_my_order') {
            var oid = String(args.order_id || '').trim().toUpperCase();
            var ph = String(args.phone || '').replace(/[^\d]/g, '');
            if (!oid || ph.length < 10) {
                flashOrbMood('alert', 2000);
                return { ok: false, reason: 'Valid order_id and phone required' };
            }
            var cKey = oid + ':' + ph;
            var cachedEntry = state.trackedOrderCache[cKey] || null;
            var fromCache = Boolean(cachedEntry);
            var orderRow = cachedEntry ? cachedEntry.order : null;

            if (!orderRow) {
                setStatus(state.lang === 'bn' ? 'অর্ডার খোঁজা হচ্ছে...' : 'Tracking order...', 'busy');
                var apiBase = ((typeof CONFIG !== 'undefined' && (CONFIG.PROXY_API_URL || CONFIG.HF_API_BASE)) || '').replace(/\/+$/, '');
                try {
                    var trRes = await fetch(apiBase ? (apiBase + '/d1-query') : '/api/d1-query', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            sql: 'SELECT o.id, o.status, o.total_amount, o.payment_status, o.courier_name, o.tracking_code, o.created_at FROM orders o WHERE (o.id = ? OR o.order_group_id = ?) AND o.customer_phone = ? LIMIT 1',
                            params: [oid, oid, ph]
                        })
                    }).then(function (r) { return r.json(); });
                    if (trRes && trRes.success && trRes.result && trRes.result[0] && trRes.result[0].results && trRes.result[0].results[0]) {
                        orderRow = trRes.result[0].results[0];
                    }
                } catch (e) {}
                if (!orderRow) {
                    try {
                        var locOrders = JSON.parse(localStorage.getItem('my_orders') || '[]');
                        orderRow = locOrders.find(function (o) { return String(o.id || '').toUpperCase() === oid && String(o.customer_phone || '').replace(/[^\d]/g, '') === ph; }) || null;
                    } catch (e) {}
                }
                if (orderRow) state.trackedOrderCache[cKey] = { ts: Date.now(), order: orderRow };
            }

            if (!orderRow) {
                flashOrbMood('alert', 2000);
                return { ok: false, reason: 'Order not found for that ID and phone.' };
            }

            var trackUrl = '/track?order_id=' + encodeURIComponent(oid) + '&phone=' + encodeURIComponent(ph);
            var cardHtml = '<div class="rx-ai-track-card">' +
                '<div class="rx-ai-track-head"><span>' + esc(orderRow.id || oid) + '</span><span class="rx-ai-track-badge">' + esc(orderRow.status || 'pending') + '</span></div>' +
                '<div class="rx-ai-track-meta">' +
                    (orderRow.total_amount ? ('মোট: ৳' + esc(orderRow.total_amount) + ' • ') : '') +
                    'পেমেন্ট: ' + esc(orderRow.payment_status || 'pending') +
                    (orderRow.courier_name ? ('<br>কুরিয়ার: ' + esc(orderRow.courier_name) + (orderRow.tracking_code ? (' (' + esc(orderRow.tracking_code) + ')') : '')) : '') +
                    (fromCache ? ('<br><em>' + (state.lang === 'bn' ? 'সর্বশেষ সংরক্ষিত আপডেট — একদম লাইভ জানতে নিচে ক্লিক করুন।' : 'Latest cached update — click below for live courier status.') + '</em>') : '') +
                '</div>' +
                '<a class="rx-ai-track-link" href="' + esc(trackUrl) + '">' + (state.lang === 'bn' ? 'লাইভ ট্র্যাক পেজে দেখুন' : 'View Live Tracking') + '</a>' +
            '</div>';
            state.messages.push({ role: 'assistant', text: '', html: cardHtml });
            saveSession();
            renderMessages();
            flashOrbMood('success', 2000);
            return {
                ok: true,
                from_cache: fromCache,
                order: orderRow,
                track_url: trackUrl,
                guidance: fromCache
                    ? 'Tell user this is the latest update received so far (data updates very quickly) and for the absolute latest live courier status click the View Live Tracking button below.'
                    : 'Share the order status clearly and mention the View Live Tracking button below.'
            };
        }

        if (name === 'show_mini_cards') {
            var poolM = await loadFullCatalog();
            var mIds = Array.isArray(args.product_ids) ? args.product_ids.map(String) : [];
            var mLim = Math.max(1, Math.min(6, Number(args.limit) || 4));
            var pickedM = mIds.length
                ? mIds.map(function (id) { return poolM.find(function (p) { return String(p.id) === id; }); }).filter(Boolean)
                : sortProductsList(args.query ? filterProductsByQuery(poolM, args.query) : poolM, 'popular');
            pickedM = pickedM.slice(0, mLim);
            if (!pickedM.length) {
                return {
                    ok: true,
                    total_matching: 0,
                    shown_count: 0,
                    items: [],
                    not_found: true,
                    message: 'No matching product found in catalog. Tell the customer honestly that this product is not available in our store right now. Do NOT show or substitute an unrelated product.'
                };
            }
            var miniHtml = '<div class="rx-ai-mini-grid">' + pickedM.map(function (p) {
                var rawI = '';
                try {
                    var g = typeof p.gallery_images === 'string' ? JSON.parse(p.gallery_images) : p.gallery_images;
                    if (Array.isArray(g) && g.length) rawI = g[0];
                } catch (e) {}
                if (!rawI) {
                    try {
                        var vs = typeof p.variants === 'string' ? JSON.parse(p.variants) : p.variants;
                        if (Array.isArray(vs) && vs[0]) rawI = vs[0].imageUrl || vs[0].image || '';
                    } catch (e) {}
                }
                var priceNow = getProductFinalPrice(p);
                var oldHtml = Number(p.flash_sale_price || 0) > 0 ? '<span class="rx-ai-mini-old">৳' + esc(p.base_price) + '</span>' : '';
                return '<div class="rx-ai-mini-card">' +
                    (rawI ? '<img class="rx-ai-mini-img" src="' + esc(rawI) + '" alt="' + esc(p.name) + '" loading="lazy">' : '<div class="rx-ai-mini-img"></div>') +
                    '<div class="rx-ai-mini-info">' +
                        '<div class="rx-ai-mini-name">' + esc(p.name) + '</div>' +
                        '<div class="rx-ai-mini-price">৳' + esc(priceNow) + oldHtml + '</div>' +
                        '<div class="rx-ai-mini-actions">' +
                            '<button type="button" class="rx-ai-mini-btn primary" data-mini-add="' + esc(p.id) + '">' + (state.lang === 'bn' ? '+ কার্ট' : '+ Cart') + '</button>' +
                            '<button type="button" class="rx-ai-mini-btn" data-mini-open="' + esc(p.id) + '">' + (state.lang === 'bn' ? 'পূর্ণরূপ' : 'Full View') + '</button>' +
                        '</div>' +
                    '</div>' +
                '</div>';
            }).join('') + '</div>';
            state.messages.push({ role: 'assistant', text: '', html: miniHtml });
            saveSession();
            renderMessages();
            flashOrbMood('success', 1600);
            return { ok: true, shown: pickedM.length, ids: pickedM.map(function (p) { return String(p.id); }) };
        }

        if (name === 'apply_promo_code') {
            var code = String(args.code || '').trim().toUpperCase();
            if (!code) return { ok: false, reason: 'missing_code' };
            var pPath = (w.location.pathname || '').toLowerCase();
            if (pPath.indexOf('/checkout') === -1) {
                return { ok: false, reason: 'not_on_checkout_page' };
            }
            var isAiCode = /^(RX[0-9A-Z]{6}|RXAI\d{1,4})$/.test(code);
            if (isAiCode) {
                setStatus(state.lang === 'bn' ? 'AI কুপন কোড যাচাই হচ্ছে...' : 'Checking AI coupon code...', 'busy');
                var aiInp = d.getElementById('aiPromoInput');
                if (aiInp) {
                    aiInp.value = code;
                    aiInp.dispatchEvent(new Event('input', { bubbles: true }));
                    aiInp.dispatchEvent(new Event('change', { bubbles: true }));
                }
                if (typeof w.applyAiPromo === 'function') {
                    try { await w.applyAiPromo(code); } catch (e) {}
                } else {
                    return { ok: false, reason: 'applyAiPromo_unavailable' };
                }
                await new Promise(function (r) { setTimeout(r, 220); });
                var aiMsgEl = d.getElementById('aiPromoMsg');
                var aiMsgTxt = aiMsgEl ? String(aiMsgEl.textContent || '').trim() : '';
                var appliedAi = String(w.aiPromoCode || '').trim();
                var aiDiscVal = Number(w.aiPromoDiscount || 0);
                var smTotalAiTxt = (d.getElementById('smTotal') || {}).textContent || '';
                var aiOk = Boolean(appliedAi && appliedAi.toUpperCase() === code);
                trackAiAction('apply_ai_promo_code', { code: code, ok: aiOk, discount: aiDiscVal });
                return {
                    ok: aiOk,
                    applied_code: appliedAi,
                    discount: aiDiscVal,
                    box: 'ai_coupon_box',
                    message: aiMsgTxt,
                    total: smTotalAiTxt
                };
            }
            setStatus(state.lang === 'bn' ? 'কুপন কোড যাচাই হচ্ছে...' : 'Checking promo code...', 'busy');
            var pInp = d.getElementById('promoInput');
            if (pInp) {
                pInp.value = code;
                pInp.dispatchEvent(new Event('input', { bubbles: true }));
                pInp.dispatchEvent(new Event('change', { bubbles: true }));
            }
            if (typeof w.applyPromo === 'function') {
                try { await w.applyPromo(code); } catch (e) {}
            } else {
                return { ok: false, reason: 'applyPromo_unavailable' };
            }
            await new Promise(function (r) { setTimeout(r, 220); });
            var promoMsgEl = d.getElementById('promoMsg');
            var promoMsgTxt = promoMsgEl ? String(promoMsgEl.textContent || '').trim() : '';
            var appliedCode = String(w.promoCode || '').trim();
            var discountVal = Number(w.promoDiscount || 0);
            var smTotalTxt = (d.getElementById('smTotal') || {}).textContent || '';
            var ok = Boolean(appliedCode && appliedCode.toUpperCase() === code);
            trackAiAction('apply_promo_code', { code: code, ok: ok, discount: discountVal });
            return {
                ok: ok,
                applied_code: appliedCode,
                discount: discountVal,
                box: 'main_coupon_box',
                message: promoMsgTxt,
                total: smTotalTxt
            };
        }

        if (name === 'create_task_checklist') {
            var rawSteps = Array.isArray(args.steps) ? args.steps : [];
            if (!rawSteps.length) return { ok: false, reason: 'steps_required' };
            var newTask = {
                id: 'chk_' + Date.now(),
                title: String(args.title || (state.lang === 'bn' ? 'অর্ডার টাস্ক' : 'Order Task')).trim(),
                status: 'in_progress',
                createdAt: Date.now(),
                steps: rawSteps.slice(0, 12).map(function (st, idx) {
                    return {
                        id: String(st.id || ('s' + (idx + 1))),
                        label: String(st.label || ('Step ' + (idx + 1))),
                        status: String(st.status || (idx === 0 ? 'in_progress' : 'pending')),
                        detail: st.detail ? String(st.detail) : ''
                    };
                })
            };
            state.tasks = [newTask].concat((state.tasks || []).slice(0, 19));
            saveTasks();
            renderTaskBar();
            // Render checklist card directly inside the chat stream
            state.messages.push({ role: 'assistant', text: '', taskId: newTask.id, html: buildInlineTaskCardHtml(newTask) });
            saveSession();
            renderMessages();
            trackAiAction('create_task_checklist', { task_id: newTask.id, total_steps: newTask.steps.length });
            return { ok: true, task_id: newTask.id, total_steps: newTask.steps.length };
        }

        if (name === 'update_task_step') {
            if (!Array.isArray(state.tasks) || !state.tasks.length) loadTasks();
            var tId = String(args.task_id || '');
            var targetTask = tId
                ? state.tasks.find(function (tk) { return tk.id === tId; })
                : state.tasks[0];
            if (!targetTask) return { ok: false, reason: 'task_not_found' };
            var sId = String(args.step_id || '');
            var stepObj = (targetTask.steps || []).find(function (s) { return s.id === sId; });
            if (!stepObj) return { ok: false, reason: 'step_not_found' };
            var nextSt = String(args.status || 'in_progress');
            stepObj.status = nextSt;
            if (args.detail !== undefined) stepObj.detail = String(args.detail || '');
            var totalS = targetTask.steps.length;
            var doneS = targetTask.steps.filter(function (s) { return s.status === 'done' || s.status === 'skipped'; }).length;
            var anyFail = targetTask.steps.some(function (s) { return s.status === 'failed'; });
            if (doneS === totalS) targetTask.status = 'done';
            else if (anyFail) targetTask.status = 'failed';
            else targetTask.status = 'in_progress';
            saveTasks();
            renderTaskBar();
            // Update the matching inline task card inside chat (or append if missing)
            var foundIdx = -1;
            for (var mi = state.messages.length - 1; mi >= 0; mi--) {
                if (state.messages[mi] && state.messages[mi].taskId === targetTask.id) {
                    foundIdx = mi;
                    break;
                }
            }
            var updatedCardHtml = buildInlineTaskCardHtml(targetTask);
            if (foundIdx !== -1) state.messages[foundIdx].html = updatedCardHtml;
            else state.messages.push({ role: 'assistant', text: '', taskId: targetTask.id, html: updatedCardHtml });
            saveSession();
            renderMessages();
            var nextStepObj = (targetTask.steps || []).find(function (s) { return s.status !== 'done' && s.status !== 'skipped'; }) || null;
            return {
                ok: true,
                task_id: targetTask.id,
                step_id: stepObj.id,
                status: stepObj.status,
                completed: doneS,
                total: totalS,
                browser_ack: {
                    confirmed: true,
                    completed_step: stepObj.id,
                    next_pending_step: nextStepObj ? { id: nextStepObj.id, label: nextStepObj.label, status: nextStepObj.status } : null,
                    remaining_count: Math.max(0, totalS - doneS),
                    all_done: doneS === totalS
                }
            };
        }

        if (name === 'calculate_size_fit') {
            if (!w.RX_UX || typeof w.RX_UX.calculateSizeFit !== 'function') {
                return { ok: false, reason: 'Local Size Fit engine not loaded yet' };
            }
            var availSz = [];
            try {
                var actProd = w.product || null;
                if (actProd && actProd.variants) {
                    var pv = typeof actProd.variants === 'string' ? JSON.parse(actProd.variants) : actProd.variants;
                    if (Array.isArray(pv)) {
                        pv.forEach(function (v) {
                            if (Array.isArray(v && v.sizes)) v.sizes.forEach(function (s) { if (s && s.size && availSz.indexOf(s.size) === -1) availSz.push(s.size); });
                            else if (v && v.sizes && typeof v.sizes === 'object') Object.keys(v.sizes).forEach(function (k) { if (availSz.indexOf(k) === -1) availSz.push(k); });
                        });
                    }
                }
            } catch (e) {}
            return w.RX_UX.calculateSizeFit(Object.assign({}, args, { available_sizes: availSz }));
        }

        if (name === 'run_product_finder') {
            if (!w.RX_UX || typeof w.RX_UX.scoreProductFinder !== 'function') {
                return { ok: false, reason: 'Local Product Finder engine not loaded yet' };
            }
            var matches = w.RX_UX.scoreProductFinder(args);
            return {
                ok: true,
                count: matches.length,
                matches: matches.map(function (m) {
                    return { id: String(m.id), name: m.name, price: m.price, old_price: m.old_price, discount_pct: m.discount_pct, match_pct: m.match_pct };
                })
            };
        }

        if (name === 'run_task_plan') {
            return await executeTaskPlan(args.title || '', Array.isArray(args.steps) ? args.steps : []);
        }

        if (name === 'advance_checkout_step') {
            if (isCheckoutPaymentStepActive(w, d)) {
                return {
                    ok: false,
                    blocked: true,
                    reason: 'payment_step_protected',
                    message: state.lang === 'bn'
                        ? 'দুঃখিত, পেমেন্ট ধাপে হস্তক্ষেপ করার অনুমতি আমাকে দেওয়া হয়নি। অনুগ্রহ করে আপনি নিজেই পেমেন্ট সম্পন্ন করুন।'
                        : 'Sorry, I am not permitted to interfere on the payment step. Please complete payment yourself.'
                };
            }
            setStatus(t('stStep'), 'busy');
            var sm = (typeof w.getCheckoutSteps === 'function') ? w.getCheckoutSteps() : 3;
            if (sm === 2 || Number(args.target_step) === 3) { if (typeof w.goStep3 === 'function') w.goStep3(); }
            else if (typeof w.goStep2 === 'function') w.goStep2();
            return { ok: true, mode: sm, is_payment_step: isCheckoutPaymentStepActive(w, d) };
        }

        if (name === 'navigate_page') {
            var np = String(args.path || '/');
            if (inspectActivePageMetadata().page === 'checkout' && np.toLowerCase().indexOf('/checkout') === -1 && args.confirm_leave_checkout !== true) {
                return {
                    ok: false,
                    blocked_on_checkout: true,
                    message: state.lang === 'bn'
                        ? 'আপনি বর্তমানে চেকআউট পেজে আছেন। আমি কি চেকআউট থেকে বের হয়ে অন্য পেজে যাবো?'
                        : 'You are currently on Checkout. Should I leave Checkout and navigate away?'
                };
            }
            return { ok: true, url: navigateWithoutReload(np) };
        }
        return { error: 'Unknown tool: ' + name };
    }

    // ─── Agentic Task Box (hidden sub-steps, green tick on done, copy error log ONLY on failure) ──
    function buildTaskBoxHtml(taskId, title, statusMode, pct, statusText, hasError) {
        var iconHtml = statusMode === 'done' ? ICONS.check : (statusMode === 'error' ? ICONS.alert : '');
        var errBtnHtml = hasError
            ? '<button type="button" class="rx-ai-task-copy-err" data-task-err-id="' + esc(taskId) + '">' + (state.lang === 'bn' ? 'এরর লগ কপি করুন' : 'Copy Error Log') + '</button>'
            : '';
        return '<div class="rx-ai-task-box ' + esc(statusMode) + '">' +
            '<div class="rx-ai-task-row">' +
                '<span class="rx-ai-task-icon">' + iconHtml + '</span>' +
                '<div class="rx-ai-task-info">' +
                    '<div class="rx-ai-task-title">' + esc(title) + '</div>' +
                    '<div class="rx-ai-task-status">' + esc(statusText) + '</div>' +
                '</div>' +
                '<span class="rx-ai-task-pct">' + Math.max(0, Math.min(100, Math.round(pct))) + '%</span>' +
            '</div>' +
            '<div class="rx-ai-task-bar"><div class="rx-ai-task-bar-fill" style="width:' + Math.max(4, Math.min(100, Math.round(pct))) + '%;"></div></div>' +
            errBtnHtml +
        '</div>';
    }

    function parseStepArgs(step) {
        if (!step) return {};
        if (step.args && typeof step.args === 'object') return step.args;
        if (typeof step.args_json === 'string' && step.args_json.trim()) {
            try { return JSON.parse(step.args_json); } catch (e) { return {}; }
        }
        return {};
    }

    async function executeTaskPlan(title, rawSteps) {
        var steps = (Array.isArray(rawSteps) ? rawSteps : []).filter(function (s) { return s && s.action; }).slice(0, 10);
        if (!steps.length) return { ok: false, reason: 'No steps provided.' };

        var taskId = 'task_' + Date.now();
        var cardTitle = cleanDisplayText(title) || (state.lang === 'bn' ? 'টাস্ক চলছে...' : 'Processing Task');
        var rows = steps.map(function (s, idx) {
            return {
                id: String(s.id || ('step_' + (idx + 1))),
                label: cleanDisplayText(s.label || s.action),
                action: String(s.action || '').trim().toLowerCase(),
                args: parseStepArgs(s)
            };
        });

        var body = document.getElementById('rxAiBody');
        var liveCardWrap = null;
        if (body) {
            liveCardWrap = document.createElement('div');
            liveCardWrap.className = 'rx-ai-msg assistant';
            liveCardWrap.style.cssText = 'padding:0;background:transparent;border:0;width:100%;max-width:100%;';
            liveCardWrap.innerHTML = buildTaskBoxHtml(taskId, cardTitle, 'running', 8, state.lang === 'bn' ? 'প্রস্তুত হচ্ছে...' : 'Preparing...', false);
            body.appendChild(liveCardWrap);
            body.scrollTop = body.scrollHeight;
        }
        function repaintBox(mode, pct, stText, hasErr) {
            if (liveCardWrap) {
                liveCardWrap.innerHTML = buildTaskBoxHtml(taskId, cardTitle, mode, pct, stText, hasErr);
                if (body) body.scrollTop = body.scrollHeight;
            }
        }

        // Internal sub-steps execute silently in the background; only the clean Task Box is visible to user
        var acks = [];
        var taskLogs = [];
        var halted = false;
        var failedStep = null;
        var addressFilledInBatch = false;
        var haltedForVerification = false;

        for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (halted) {
                acks.push({
                    step_id: r.id,
                    label: r.label,
                    action: r.action,
                    status: 'skipped',
                    result: { reason: haltedForVerification ? 'awaiting_address_verification' : 'halted_by_prior_failure' }
                });
                continue;
            }

            var progressPct = Math.round((i / rows.length) * 100);
            setStatus(cardTitle + '...', 'busy');
            repaintBox('running', Math.max(10, progressPct), state.lang === 'bn' ? 'প্রসেস হচ্ছে...' : 'Processing...', false);

            var w = getActiveWin(), d = getActiveDoc();
            var stepSteps = (typeof w.getCheckoutSteps === 'function') ? w.getCheckoutSteps() : 3;
            var res = null;
            var stepStatus = 'success';
            var shouldWaitLoad = false;

            try {
                if (r.action === 'fill_personal_info') {
                    res = await executeTool('fill_checkout_form', { name: r.args.name, phone: r.args.phone, secondary_phone: r.args.secondary_phone, email: r.args.email });
                    stepStatus = (res && res.blocked) ? 'failed' : 'success';
                } else if (r.action === 'fill_delivery_address') {
                    res = await executeTool('fill_checkout_form', { division: r.args.division, district: r.args.district, upazila: r.args.upazila, address: r.args.address });
                    if (res && res.blocked) stepStatus = 'failed';
                    else if ((r.args.district && (!res.actually_selected || !res.actually_selected.district))) stepStatus = 'failed';
                    else {
                        stepStatus = 'success';
                        addressFilledInBatch = true;
                    }
                } else if (r.action === 'advance_step') {
                    var target = Number(r.args.target_step || 2);
                    var isPaymentTarget = (stepSteps === 2 && target >= 2) || (stepSteps === 3 && target >= 3);
                    if (stepSteps === 2 && target <= 1) {
                        stepStatus = 'skipped';
                        res = { ok: true, skipped: true, mode: 2, message: '2-step mode: delivery fields already on Step 1' };
                    } else if (isCheckoutPaymentStepActive(w, d)) {
                        stepStatus = 'failed';
                        res = { ok: false, blocked: true, reason: 'payment_step_protected' };
                    } else if (addressFilledInBatch && isPaymentTarget && r.args.user_confirmed_address !== true) {
                        // Guardrail: never jump from saved-profile address fill straight into Payment without customer verification.
                        stepStatus = 'skipped';
                        res = {
                            ok: true,
                            stopped_for_verification: true,
                            message: 'Address filled — ask customer to verify Name, Phone & Delivery Address before advancing to Payment.'
                        };
                        halted = true;
                        haltedForVerification = true;
                    } else {
                        res = await executeTool('advance_checkout_step', { target_step: target });
                        stepStatus = (res && res.ok !== false && !res.blocked) ? 'success' : 'failed';
                    }
                } else if (r.action === 'apply_coupon') {
                    res = await executeTool('apply_promo_code', { code: r.args.code });
                    stepStatus = (res && res.ok) ? 'success' : 'failed';
                } else if (r.action === 'add_to_cart') {
                    res = await executeTool('buy_now_or_add_to_cart', Object.assign({ mode: 'add_to_cart' }, r.args));
                    stepStatus = (res && res.ok) ? 'success' : 'failed';
                } else if (r.action === 'open_product') {
                    res = await executeTool('open_product', r.args);
                    shouldWaitLoad = Boolean(res && res.ok);
                    stepStatus = (res && res.ok) ? 'success' : 'failed';
                } else if (r.action === 'navigate') {
                    res = await executeTool('navigate_page', r.args);
                    shouldWaitLoad = Boolean(res && res.ok);
                    stepStatus = (res && res.ok) ? 'success' : 'failed';
                } else if (r.action === 'show_products') {
                    res = await executeTool('show_products', r.args);
                    shouldWaitLoad = Boolean(res && res.mode === 'curated_page');
                    stepStatus = (res && res.ok) ? 'success' : 'failed';
                } else {
                    stepStatus = 'failed';
                    res = { ok: false, reason: 'Unsupported task action: ' + r.action };
                }

                if (shouldWaitLoad && stepStatus === 'success') {
                    await waitForStageLoad(4500);
                }
            } catch (stepErr) {
                stepStatus = 'failed';
                res = { ok: false, reason: String((stepErr && stepErr.message) || stepErr) };
            }

            taskLogs.push({ ts: new Date().toISOString(), step_id: r.id, action: r.action, args: r.args, status: stepStatus, result: res });
            acks.push({ step_id: r.id, label: r.label, action: r.action, status: stepStatus, result: res, page_state_after: inspectActivePageMetadata() });

            if (stepStatus === 'failed') {
                if (!failedStep) failedStep = r.label;
                if (r.action !== 'apply_coupon') halted = true;
            }
        }

        var hasError = acks.some(function (a) { return a.status === 'failed'; });
        var completedCount = acks.filter(function (a) { return a.status === 'success' || a.status === 'skipped'; }).length;
        var finalMode = hasError ? 'error' : 'done';
        var finalPct = hasError ? Math.round((completedCount / rows.length) * 100) : 100;
        var finalStatus = hasError
            ? (state.lang === 'bn' ? 'সমস্যা পাওয়া গেছে — লগ কপি করতে পারেন' : 'Issue detected — error log available')
            : (state.lang === 'bn' ? 'সম্পন্ন হয়েছে' : 'Completed');

        if (hasError) {
            state.taskErrorLogs[taskId] = {
                task_id: taskId,
                title: cardTitle,
                url: (getActiveWin().location && getActiveWin().location.href) || window.location.href,
                checkout_steps: inspectActivePageMetadata().checkout_steps,
                failed_step: failedStep,
                logs: taskLogs
            };
        }

        state.lastTask = { title: cardTitle, status: finalMode, completed: completedCount, total: rows.length };
        // Also record automated task runs inside the persistent View Tasks taskbar history.
        state.tasks = [{
            id: taskId,
            title: cardTitle,
            status: hasError ? 'failed' : 'done',
            createdAt: Date.now(),
            steps: rows.map(function (rw, ri) {
                var aObj = acks[ri];
                return {
                    id: String(rw.id || ('r' + (ri + 1))),
                    label: String(rw.label || rw.action || ('Step ' + (ri + 1))),
                    status: aObj ? (aObj.status === 'success' ? 'done' : (aObj.status === 'skipped' ? 'skipped' : 'failed')) : 'pending',
                    detail: aObj && aObj.message ? String(aObj.message).slice(0, 80) : ''
                };
            })
        }].concat((state.tasks || []).slice(0, 19));
        saveTasks();
        renderTaskBar();
        var finalHtml = buildTaskBoxHtml(taskId, cardTitle, finalMode, finalPct, finalStatus, hasError);
        if (liveCardWrap) liveCardWrap.remove();
        state.messages.push({ role: 'assistant', text: '', html: finalHtml });
        saveSession();
        renderMessages();

        trackAiAction('run_task_plan', { title: cardTitle, completed: completedCount, total: rows.length, has_error: hasError });
        return {
            ok: !hasError,
            completed_count: completedCount,
            total_steps: rows.length,
            acks: acks,
            final_page_state: inspectActivePageMetadata()
        };
    }

    // ─── Strict 2-Model Token Resolver + Message Engine (gemini-4-live WS) ──
    async function fetchLiveToken(targetModel) {
        var enforcedModel = (targetModel === MESSAGE_MODEL) ? MESSAGE_MODEL : LIVE_CALL_MODEL;
        var buildKey = (typeof CONFIG !== 'undefined' && CONFIG.GEMINI_LIVE_API_KEY) ? String(CONFIG.GEMINI_LIVE_API_KEY).trim() : '';
        // Ignore CONFIG.GEMINI_LIVE_MODEL so ENV never accidentally swaps Live Call and Message models.
        if (buildKey) return { success: true, auth_type: 'key', token: buildKey, model: enforcedModel, ws_url: DEFAULT_WS_KEY };
        var apiBase = (typeof CONFIG !== 'undefined' ? (CONFIG.PROXY_API_URL || '') : '').replace(/\/+$/, '');
        var qs = '?model=' + encodeURIComponent(enforcedModel);
        var urls = ['/api/ai-live-token' + qs];
        if (apiBase) urls.push(apiBase + '/ai-live-token' + qs);
        for (var i = 0; i < urls.length; i++) {
            try {
                var r = await fetch(urls[i], { cache: 'no-store' });
                var j = await r.json();
                if (j && j.success && j.token) {
                    j.model = enforcedModel;
                    return j;
                }
            } catch (e) {}
        }
        return { success: false, error: 'GEMINI_LIVE_API_KEY not configured', model: enforcedModel };
    }

    async function runGemini4MessageTask(tok, sysPrompt, turns) {
        var isEph = tok.auth_type === 'ephemeral';
        var wsBase = tok.ws_url || (isEph ? DEFAULT_WS_EPH : DEFAULT_WS_KEY);
        if (isEph && wsBase.indexOf('BidiGenerateContentConstrained') === -1) wsBase = DEFAULT_WS_EPH;
        var wsUrl = wsBase + '?' + (isEph ? 'access_token' : 'key') + '=' + encodeURIComponent(tok.token);

        function attempt(modalities) {
            return new Promise(function (resolve, reject) {
                var settled = false;
                var gotSetup = false;
                var draftText = '';
                var toolRounds = 0;
                var awaitingPostToolAnswer = false;
                var msgWs = null;
                var timer = setTimeout(function () {
                    finish(new Error('gemini-4-live timeout'));
                }, MESSAGE_TIMEOUT_MS);

                function clearStreamEl() {
                    var el = document.getElementById('rxAiLiveStream');
                    if (el) el.remove();
                }

                function finish(err, finalText) {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    try { if (msgWs && msgWs.readyState <= 1) msgWs.close(1000, 'done'); } catch (e) {}
                    if (err) {
                        clearStreamEl();
                        reject(err);
                    } else {
                        clearStreamEl();
                        resolve(cleanDisplayText(finalText || draftText));
                    }
                }

                try {
                    msgWs = new WebSocket(wsUrl);
                } catch (openErr) {
                    finish(openErr);
                    return;
                }

                msgWs.onopen = function () {
                    // Never send thinkingConfig.thinkingBudget on gemini-4-live (triggers WS close 1007).
                    var setup = {
                        model: 'models/' + MESSAGE_MODEL,
                        generationConfig: { responseModalities: modalities },
                        systemInstruction: { parts: [{ text: sysPrompt }] },
                        tools: [{ functionDeclarations: TOOL_DECLARATIONS }]
                    };
                    if (modalities.indexOf('AUDIO') !== -1) setup.outputAudioTranscription = {};
                    msgWs.send(JSON.stringify({ setup: setup }));
                };

                msgWs.onmessage = async function (evt) {
                    var raw = evt.data;
                    if (raw instanceof Blob) raw = await raw.text();
                    var data = null;
                    try { data = JSON.parse(raw); } catch (e) { return; }

                    if (data.setupComplete) {
                        gotSetup = true;
                        msgWs.send(JSON.stringify({
                            clientContent: { turns: turns, turnComplete: true }
                        }));
                        return;
                    }

                    if (data.toolCall && Array.isArray(data.toolCall.functionCalls)) {
                        if (toolRounds >= 8) {
                            finish(null, draftText);
                            return;
                        }
                        toolRounds++;
                        setStatus(t('stThinking'), 'busy');
                        var responses = [];
                        for (var i = 0; i < data.toolCall.functionCalls.length; i++) {
                            var fc = data.toolCall.functionCalls[i];
                            var out = await executeTool(fc.name, fc.args || {});
                            responses.push({ id: fc.id, name: fc.name, response: { result: out } });
                        }
                        if (msgWs && msgWs.readyState === 1) {
                            awaitingPostToolAnswer = true;
                            msgWs.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
                        }
                        return;
                    }

                    var sc = data.serverContent;
                    if (!sc) return;
                    if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
                        sc.modelTurn.parts.forEach(function (part) {
                            if (part && typeof part.text === 'string' && part.text && !part.thought) {
                                awaitingPostToolAnswer = false;
                                draftText += part.text;
                                updateLiveBubble('rxAiLiveStream', 'assistant', draftText);
                            }
                        });
                    }
                    if (sc.outputTranscription && sc.outputTranscription.text) {
                        awaitingPostToolAnswer = false;
                        draftText += sc.outputTranscription.text;
                        updateLiveBubble('rxAiLiveStream', 'assistant', draftText);
                    }
                    if (sc.turnComplete) {
                        // gemini-4-live sends an empty turnComplete right after toolResponse before
                        // emitting the real answer turn — keep WS open until text arrives!
                        if (!draftText.trim() && (awaitingPostToolAnswer || toolRounds > 0)) {
                            return;
                        }
                        finish(null, draftText);
                    }
                };

                msgWs.onerror = function () {
                    if (!settled) {
                        var err = new Error('gemini-4-live connection error');
                        finish(err);
                    }
                };

                msgWs.onclose = function (ev) {
                    if (settled) return;
                    var code = ev && ev.code;
                    if (!gotSetup) {
                        var e = new Error('gemini-4-live closed (code=' + code + (ev && ev.reason ? ': ' + ev.reason : '') + ')');
                        e.wsCode = code;
                        finish(e);
                        return;
                    }
                    finish(null, draftText);
                };
            });
        }

        // Always connect directly with ['AUDIO'] + outputAudioTranscription (gemini-4-live rejects ['TEXT'] with 1007
        // and would burn single-use ephemeral tokens on a failed first attempt).
        return await attempt(['AUDIO']);
    }

    async function sendUserText(text) {
        var clean = String(text || '').trim();
        if (!clean || state.restBusy) return;
        // Strict rule: typed messages are disabled while a Live Voice Call is active.
        if (state.callActive) {
            setStatus(state.lang === 'bn' ? 'লাইভ কল চলছে — মেসেজ লিখতে কল এন্ড করুন' : 'Live call active — end call to type a message', 'busy');
            return;
        }
        ensureOutputAudioUnlocked();

        // Snapshot compact summary & ALWAYS verify live URL/open-product before sending to gemini-4-live.
        updateMemoryFromMessages();
        var liveMetaNow = inspectActivePageMetadata();
        recordPageTrail(liveMetaNow);
        var catalog = await loadFullCatalog();
        var sysPrompt = buildSystemPrompt(catalog);
        pushMessage('user', clean);

        setStatus(t('stThinking'), 'busy');

        var tok = await fetchLiveToken(MESSAGE_MODEL);
        if (!tok || !tok.success || !tok.token) {
            setStatus(t('missingKey'), 'err');
            pushMessage('system', t('missingKey'));
            return;
        }

        state.restBusy = true;
        try {
            // Attach exact live URL & open product header inside the turn so AI never answers from stale page memory.
            var urlHeader = '[LIVE URL: ' + liveMetaNow.path + ' | Page: ' + liveMetaNow.page + ' | OpenProduct: ' + ((liveMetaNow.product && liveMetaNow.product.name) || 'none') + ']\n';
            var turns = [{ role: 'user', parts: [{ text: urlHeader + 'User: ' + clean }] }];

            var finalReply = await runGemini4MessageTask(tok, sysPrompt, turns);
            pushMessage('assistant', finalReply || (state.lang === 'bn' ? 'কাজটি সম্পন্ন হয়েছে।' : 'Done.'));
            setStatus('', 'live');
        } catch (err) {
            console.warn('[RXAiCopilot] sendUserText (gemini-4-live) failed:', err);
            setStatus(t('error'), 'err');
            var errDetail = t('error') + (err && err.message ? ' (' + String(err.message).slice(0, 90) + ')' : '');
            pushMessage('system', errDetail);
        } finally {
            state.restBusy = false;
        }
    }

    // ─── Live Call WebSocket (with 12s Turn Watchdog & Auto-Resume) ────────
    function clearCallWatchdog() {
        if (state.callWatchdog) { clearTimeout(state.callWatchdog); state.callWatchdog = null; }
    }

    function armCallWatchdog() {
        clearCallWatchdog();
        state.callWatchdog = setTimeout(function () {
            if (state.callActive && state.ws) {
                // Recover silently if a Live WebSocket turn stalls past 12s (allows multi-step tool + audio)
                try { state.ws.close(); } catch (e) {}
                scheduleAutoReconnect();
            }
        }, 12000);
    }

    function scheduleAutoReconnect() {
        if (state.closingManual || !state.active || state.reconnectTimer) return;
        var delay = Math.min(3500, 600 * Math.pow(1.4, state.reconnectAttempts));
        state.reconnectAttempts++;
        setStatus(t('reconnecting'), 'busy');
        state.reconnectTimer = setTimeout(function () {
            state.reconnectTimer = null;
            if (!state.closingManual && state.active) ensureConnected();
        }, delay);
    }

    function pushLivePageContext(force) {
        if (!state.ws || !state.wsReady) return;
        var serialized = JSON.stringify(inspectActivePageMetadata());
        if (!force && serialized === state.lastMetaSent) return;
        state.lastMetaSent = serialized;
        state.ws.send(JSON.stringify({
            clientContent: { turns: [{ role: 'user', parts: [{ text: '[LIVE PAGE STATE] ' + serialized }] }], turnComplete: false }
        }));
    }

    function ensureConnected() {
        if (state.ws && state.wsReady) return Promise.resolve(true);
        if (state.connectPromise) return state.connectPromise;

        state.connecting = true;
        setStatus(t('connecting'), 'busy');

        state.connectPromise = (async function () {
            var [tok, catalog] = await Promise.all([fetchLiveToken(LIVE_CALL_MODEL), loadFullCatalog()]);
            if (!tok || !tok.success || !tok.token) {
                state.connecting = false;
                state.connectPromise = null;
                setStatus(t('missingKey'), 'err');
                return false;
            }

            var isEph = tok.auth_type === 'ephemeral';
            var wsBase = tok.ws_url || (isEph ? DEFAULT_WS_EPH : DEFAULT_WS_KEY);
            if (isEph && wsBase.indexOf('BidiGenerateContentConstrained') === -1) wsBase = DEFAULT_WS_EPH;
            var wsUrl = wsBase + '?' + (isEph ? 'access_token' : 'key') + '=' + encodeURIComponent(tok.token);
            // Strict policy: Live Call ALWAYS uses gemini-3.8-live with zero fallback to other models.
            var rawModel = LIVE_CALL_MODEL;
            var modelName = 'models/' + rawModel;

            function connectLiveSocket() {
                return new Promise(function (resolve) {
                    var settled = false;
                    var gotSetup = false;
                    var setupTimer = setTimeout(function () {
                        if (!gotSetup) {
                            console.warn('[RXAiCopilot] gemini-3.8-live setup timeout (10s)');
                            try { if (state.ws && state.ws.readyState <= 1) state.ws.close(4000, 'setup timeout'); } catch (e) {}
                            state.ws = null;
                            state.wsReady = false;
                            setStatus(state.lang === 'bn' ? 'সংযোগ টাইমআউট হয়েছে, আবার চেষ্টা করুন' : 'Connection timed out, please retry', 'err');
                            done(false);
                        }
                    }, 10000);
                    var done = function (ok) {
                        if (settled) return;
                        settled = true;
                        clearTimeout(setupTimer);
                        state.connecting = false;
                        state.connectPromise = null;
                        resolve(ok);
                    };

                    try {
                        var ws = new WebSocket(wsUrl);
                        state.ws = ws;

                        ws.onopen = function () {
                            // CRITICAL: gemini-3.8-live REJECTS thinkingConfig.thinkingBudget with code=1007.
                            // Use prebuilt voice "Kore" (friendly, casual, clear tone; verified live setupComplete).
                            var genConfig = {
                                responseModalities: ['AUDIO'],
                                speechConfig: {
                                    voiceConfig: {
                                        prebuiltVoiceConfig: {
                                            voiceName: 'Kore'
                                        }
                                    }
                                }
                            };
                            // Always start a fresh session on connect (carrying compact rolling summary in
                            // systemInstruction) so stale resumption handles after refresh never hang setup.
                            ws.send(JSON.stringify({
                                setup: {
                                    model: modelName,
                                    generationConfig: genConfig,
                                    outputAudioTranscription: {},
                                    inputAudioTranscription: {},
                                    // Tighter sliding window keeps multi-turn Live calls fast and lean.
                                    contextWindowCompression: {
                                        triggerTokens: 24000,
                                        slidingWindow: { targetTokens: 12000 }
                                    },
                                    // Responsive server-side VAD (HIGH sensitivity so normal laptop/phone mics are
                                    // always heard) paired with NO_INTERRUPTION so AI finishes its spoken answer.
                                    realtimeInputConfig: {
                                        activityHandling: 'NO_INTERRUPTION',
                                        automaticActivityDetection: {
                                            disabled: false,
                                            startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
                                            endOfSpeechSensitivity: 'END_SENSITIVITY_LOW',
                                            prefixPaddingMs: 120,
                                            silenceDurationMs: 900
                                        }
                                    },
                                    sessionResumption: {},
                                    systemInstruction: { parts: [{ text: (updateMemoryFromMessages(), buildSystemPrompt(catalog)) }] },
                                    tools: [{ functionDeclarations: TOOL_DECLARATIONS }]
                                }
                            }));
                        };

                        ws.onmessage = async function (evt) {
                            var raw = evt.data;
                            if (raw instanceof Blob) raw = await raw.text();
                            var data = null;
                            try { data = JSON.parse(raw); } catch (e) { return; }

                            if (data.sessionResumptionUpdate && data.sessionResumptionUpdate.newHandle) {
                                saveResumptionHandle(data.sessionResumptionUpdate.newHandle, rawModel);
                            }
                            if (data.goAway) {
                                try { ws.close(); } catch (e) {}
                                scheduleAutoReconnect();
                                return;
                            }
                            if (data.setupComplete) {
                                gotSetup = true;
                                state.wsReady = true;
                                state.activeLiveModel = rawModel;
                                state.reconnectAttempts = 0;
                                setStatus(state.callActive ? t('callListening') : '', 'live');
                                done(true);
                                return;
                            }
                            if (data.toolCall && Array.isArray(data.toolCall.functionCalls)) {
                                armCallWatchdog();
                                var responses = [];
                                for (var i = 0; i < data.toolCall.functionCalls.length; i++) {
                                    var fc = data.toolCall.functionCalls[i];
                                    var out = await executeTool(fc.name, fc.args || {});
                                    responses.push({ id: fc.id, name: fc.name, response: { result: out } });
                                }
                                if (state.ws && state.wsReady) ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
                                setStatus(t('stThinking'), 'live');
                                return;
                            }

                            var sc = data.serverContent;
                            if (!sc) return;

                            if (sc.interrupted) {
                                // 100% server-side VAD: handle server interruption signal directly.
                                clearCallWatchdog();
                                stopAllPlayingAudio();
                                finalizeInputTranscript();
                                finalizeStreamingAssistant();
                                setStatus(state.callActive ? t('callListening') : '', 'live');
                                return;
                            }
                            if (sc.inputTranscription && sc.inputTranscription.text) {
                                state.inputTranscriptBuf += sc.inputTranscription.text;
                                updateLiveBubble('rxAiUserLiveStream', 'user', state.inputTranscriptBuf);
                                armCallWatchdog();
                            }
                            if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
                                clearCallWatchdog();
                                finalizeInputTranscript();
                                sc.modelTurn.parts.forEach(function (part) {
                                    if (part.inlineData && part.inlineData.data && String(part.inlineData.mimeType || '').indexOf('audio/pcm') !== -1) {
                                        state.aiSpeakingNow = true;
                                        if (state.callActive) setStatus(t('callSpeaking'), 'live');
                                        playPcm24k(part.inlineData.data);
                                    }
                                });
                            }
                            if (sc.outputTranscription && sc.outputTranscription.text) {
                                clearCallWatchdog();
                                finalizeInputTranscript();
                                state.streamingBuf += sc.outputTranscription.text;
                                updateLiveBubble('rxAiLiveStream', 'assistant', state.streamingBuf);
                            }
                            if (sc.turnComplete) {
                                clearCallWatchdog();
                                finalizeInputTranscript();
                                finalizeStreamingAssistant();
                                if (!state.activeAudioNodes.length) state.aiSpeakingNow = false;
                                setStatus(state.callActive ? t('callListening') : '', 'live');
                            }
                        };

                        ws.onerror = function () {
                            state.wsReady = false;
                            if (!gotSetup) {
                                setStatus(state.lang === 'bn' ? 'সংযোগে সমস্যা হয়েছে, আবার চেষ্টা করুন' : 'Connection error, please retry', 'err');
                                done(false);
                            }
                        };
                        ws.onclose = function (ev) {
                            clearCallWatchdog();
                            state.wsReady = false;
                            state.ws = null;
                            if (!gotSetup) {
                                console.warn('[RXAiCopilot] gemini-3.8-live setup closed code=', ev && ev.code, 'reason=', ev && ev.reason);
                            }
                            done(false);
                            if (!state.closingManual && state.active && state.callActive) scheduleAutoReconnect();
                        };
                    } catch (e) {
                        done(false);
                        if (state.callActive) scheduleAutoReconnect();
                    }
                });
            }

            return connectLiveSocket();
        })();

        return state.connectPromise;
    }

    // ─── Manual Start/Stop Voice Recording (uses Fast REST on Stop) ────────
    function toggleManualVoiceRecord() {
        // Strict rule: block voice dictation while a Live Voice Call is active.
        if (state.callActive) return;
        var inp = document.getElementById('rxAiInput');
        if (state.dictating) {
            var toSend = (state.dictatedFinal || (inp ? inp.value : '')).trim();
            state.dictating = false;
            if (state.recognition) { try { state.recognition.stop(); } catch (e) {} state.recognition = null; }
            state.dictatedFinal = '';
            if (inp) inp.value = '';
            syncCallUi();
            if (toSend) sendUserText(toSend);
            else setStatus('', hasBuildKey() ? 'live' : 'idle');
            return;
        }
        if (state.callActive) stopLiveCall();
        var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) { pushMessage('system', t('stNoSpeech')); return; }

        try {
            var rec = new SR();
            rec.lang = state.lang === 'bn' ? 'bn-BD' : 'en-US';
            rec.continuous = true;
            // Zero client-side interim guessing: only finalized speech results are inserted and sent.
            rec.interimResults = false;
            state.recognition = rec;
            state.dictating = true;
            state.dictatedFinal = '';
            syncCallUi();
            setStatus(t('stRecording'), 'busy');

            rec.onresult = function (e) {
                for (var i = e.resultIndex; i < e.results.length; i++) {
                    if (e.results[i].isFinal) {
                        var txt = e.results[i][0].transcript;
                        state.dictatedFinal += (state.dictatedFinal ? ' ' : '') + txt.trim();
                    }
                }
                if (inp) inp.value = state.dictatedFinal.trim();
            };
            rec.onerror = function (ev) {
                if (ev && ev.error === 'no-speech' && state.dictating) return;
                state.dictating = false;
                syncCallUi();
                setStatus(t('stVoiceErr'), 'err');
            };
            rec.onend = function () {
                if (state.dictating) { try { rec.start(); } catch (err) {} }
            };
            rec.start();
        } catch (e) {
            state.dictating = false;
            syncCallUi();
            setStatus(t('stVoiceErr'), 'err');
        }
    }

    // ─── Audio Playback & Continuous Live Call ─────────────────────────────
    function ensureOutputAudioUnlocked() {
        try {
            if (!state.outputCtx) {
                var AC = window.AudioContext || window.webkitAudioContext;
                state.outputCtx = new AC({ sampleRate: 24000 });
                state.outputAnalyser = state.outputCtx.createAnalyser();
                state.outputAnalyser.fftSize = 128;
                state.outputAnalyser.connect(state.outputCtx.destination);
                state.nextPlayTime = state.outputCtx.currentTime;
            }
            if (state.outputCtx.state === 'suspended') state.outputCtx.resume().catch(function () {});
        } catch (e) {}
    }

    function stopAllPlayingAudio() {
        state.activeAudioNodes.forEach(function (n) { try { n.stop(); } catch (e) {} });
        state.activeAudioNodes = [];
        state.aiSpeakingNow = false;
        if (state.outputCtx) state.nextPlayTime = state.outputCtx.currentTime;
        syncOrbStageVisibility();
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
            src.connect(state.outputAnalyser || state.outputCtx.destination);
            var start = Math.max(state.outputCtx.currentTime, state.nextPlayTime);
            src.onended = function () {
                state.activeAudioNodes = state.activeAudioNodes.filter(function (x) { return x !== src; });
                if (!state.activeAudioNodes.length) { state.aiSpeakingNow = false; syncOrbStageVisibility(); }
            };
            state.activeAudioNodes.push(src);
            src.start(start);
            state.nextPlayTime = start + buf.duration;
            syncOrbStageVisibility();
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
            state.inputAnalyser = state.inputCtx.createAnalyser();
            state.inputAnalyser.fftSize = 128;
            // Smaller 2048 buffer trims mic chunk latency for snappier turn detection.
            state.processor = state.inputCtx.createScriptProcessor(2048, 1, 1);
            state.processor.onaudioprocess = function (e) {
                if (!state.callActive || state.muted || !state.ws || !state.wsReady) return;
                // 100% server-side VAD: stream raw downsampled 16kHz PCM straight to Gemini Live with zero client-side gating.
                var input = e.inputBuffer.getChannelData(0);
                var pcm16 = downsampleTo16k(input, state.inputCtx.sampleRate || 48000);
                state.ws.send(JSON.stringify({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: toBase64(pcm16.buffer) } } }));
            };
            src.connect(state.inputAnalyser);
            state.inputAnalyser.connect(state.processor);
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
        clearCallWatchdog();
        state.callActive = false;
        state.callInspectOpen = false;
        state.muted = false;
        stopAllPlayingAudio();
        try { if (state.processor) state.processor.disconnect(); } catch (e) {}
        try { if (state.inputAnalyser) state.inputAnalyser.disconnect(); } catch (e) {}
        try { if (state.inputCtx) state.inputCtx.close(); } catch (e) {}
        try { if (state.stream) state.stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) {}
        state.processor = null;
        state.inputAnalyser = null;
        state.inputCtx = null;
        state.stream = null;
        // Save compact summary of this call and drop full WS resumption handle so the next call
        // starts fresh with only the compact summary (never replaying full old call history).
        updateMemoryFromMessages();
        clearResumptionHandle();
        try { if (state.ws && state.ws.readyState <= 1) state.ws.close(1000, 'call ended'); } catch (e) {}
        state.ws = null;
        state.wsReady = false;
        syncCallUi();
        setStatus('', hasBuildKey() ? 'live' : 'idle');
    }

    function syncUiVisibility() {
        var panel = document.getElementById('rxAiPanel');
        var backdrop = document.getElementById('rxAiBackdrop');
        var bubble = document.getElementById('rxAiBubbleWrap');
        if (!panel || !backdrop || !bubble) return;

        mountBubbleIntoDock();
        panel.classList.toggle('open', state.open);
        backdrop.classList.toggle('open', state.open);
        // Eye-Orb (+ mobile Direct Call pill) stays permanently visible above Support Dock whenever panel is closed.
        bubble.classList.toggle('visible', !state.open);
        document.body.classList.toggle('rx-ai-panel-open', state.open);
        if (typeof window.RX_SYNC_DOCK_NUDGE === 'function') window.RX_SYNC_DOCK_NUDGE();
        syncOrbStageVisibility();
        saveSession();
    }

    function open(opts) {
        var autoConnect = !(opts && opts.autoConnect === false);
        state.closingManual = false;
        // Clear manual-close flag only when user explicitly opens the panel (not on passive auto-open)
        if (autoConnect) {
            try { sessionStorage.removeItem(AI_CLOSED_KEY); } catch (e) {}
        }
        buildDom();
        if (autoConnect) ensureOutputAudioUnlocked();
        state.active = true;
        state.open = true;
        syncUiVisibility();
        setStatus('', hasBuildKey() ? 'live' : 'idle');
    }

    function minimize() {
        state.open = false;
        syncUiVisibility();
    }

    function closeSession() {
        state.closingManual = true;
        try { sessionStorage.setItem(AI_CLOSED_KEY, '1'); } catch (e) {}
        clearCallWatchdog();
        if (state.reconnectTimer) { clearTimeout(state.reconnectTimer); state.reconnectTimer = null; }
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
    // Always mount the permanent Eye-Orb (+ mobile 1-tap Direct Call pill) in idle mode (0 API/WS calls).
    buildDom();
    syncUiVisibility();
})(window);
