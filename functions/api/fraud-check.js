// ─────────────────────────────────────────────────────────────────────────────
// functions/api/fraud-check.js
// Admin-only Multi-Provider Fraud Check Proxy with Failover Chain:
//   1. BD Courier (Primary / Default)  -> env.BDCOURIER_API_KEY
//   2. FraudBD    (Fallback 1)         -> env.FRAUDBD_API_KEY
//   3. Hoorin     (Fallback 2)         -> env.HOORIN_API_KEY
//
// Security:
//   - Protected by verifyAdminRequest() (returns 401 for non-admins).
//   - Raw secret keys are NEVER returned to the browser.
//   - Uses Cloudflare ENV secrets first; optional manualKeys from the Admin Panel
//     are only accepted as fallback for providers without an ENV key configured.
// ─────────────────────────────────────────────────────────────────────────────
import { verifyAdminRequest } from './_auth-helper.js';

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
};

const PROVIDER_TIMEOUT_MS = 12000;
const PROVIDER_UA = 'Mozilla/5.0 (compatible; RanonexAdmin/1.0)';

function sanitizeErrSnippet(rawText, secretKey) {
    let s = String(rawText || '').replace(/\s+/g, ' ').trim();
    if (secretKey && secretKey.length >= 6) {
        s = s.split(secretKey).join('***');
    }
    try {
        const parsed = JSON.parse(s);
        s = String(parsed?.message || parsed?.error || s);
    } catch {}
    return s.slice(0, 140);
}

function jsonRes(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
    });
}

function normalizePhone(raw) {
    let digits = String(raw || '').replace(/\D/g, '');
    if (digits.startsWith('880') && digits.length === 13) digits = digits.slice(2);
    else if (digits.startsWith('88') && digits.length > 11) digits = digits.slice(2);
    if (digits.length === 10 && digits.startsWith('1')) digits = '0' + digits;
    return digits;
}

function isValidBDPhone(phone) {
    return /^01[3-9]\d{8}$/.test(phone);
}

function getEnvKey(env, name) {
    return String((env && env[name]) || '').trim();
}

function buildEmptyCourierShape() {
    return {
        summary: null,
        reports: [],
        steadfast: null,
        carrybee: null,
        pathao: null,
        parceldex: null,
        courrierfast: null,
        redx: null,
        paperfly: null,
    };
}

function mapCourierKey(rawKey) {
    const k = String(rawKey || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (k.includes('steadfast') || k === 'sf') return 'steadfast';
    if (k.includes('carrybee') || k === 'cb') return 'carrybee';
    if (k.includes('pathao')) return 'pathao';
    if (k.includes('parceldex') || k === 'pdex') return 'parceldex';
    if (k.includes('courrierfast') || k.includes('courierfast')) return 'courrierfast';
    if (k.includes('redx')) return 'redx';
    if (k.includes('paperfly')) return 'paperfly';
    return null;
}

function toNumberOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function normalizeGenericEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const total = toNumberOrNull(entry.total_parcel ?? entry.total ?? entry.total_order ?? entry.TotalParcels ?? entry['Total Parcels']);
    const delivered = toNumberOrNull(entry.success_parcel ?? entry.delivered ?? entry.success ?? entry.SuccessfulParcels ?? entry['Successful Parcels']);
    const cancelled = toNumberOrNull(entry.cancelled_parcel ?? entry.cancelled ?? entry.returned ?? entry.cancel ?? entry.CanceledParcels ?? entry['Canceled Parcels']);
    const ratio = toNumberOrNull(entry.success_ratio ?? entry.successRate ?? entry.success_rate ?? entry.ratio);
    const band = entry.volume_band || entry.band || entry.activity_band || null;
    return {
        total_parcel: total ?? ((delivered || 0) + (cancelled || 0)),
        success_parcel: delivered ?? 0,
        cancelled_parcel: cancelled ?? 0,
        success_ratio: ratio !== null ? ratio : undefined,
        volume_band: band,
        counts_cached_at: entry.counts_cached_at || entry.syncedDate || entry.synced_at || null,
        logo: entry.logo || null,
    };
}

function normalizeThirdPartyPayload(rawJson) {
    const out = buildEmptyCourierShape();
    const root = (rawJson && typeof rawJson === 'object') ? (rawJson.data || rawJson.Summaries || rawJson.courierData || rawJson) : null;
    if (!root || typeof root !== 'object') return out;

    const sources = [root, root.couriers, root.courier_data, root.Summaries].filter(x => x && typeof x === 'object');
    for (const src of sources) {
        for (const [k, v] of Object.entries(src)) {
            if (k.toLowerCase() === 'summary' && v && typeof v === 'object') {
                out.summary = normalizeGenericEntry(v);
                continue;
            }
            if (k.toLowerCase() === 'reports' && Array.isArray(v)) {
                out.reports = v;
                continue;
            }
            const mapped = mapCourierKey(k);
            if (mapped && v && typeof v === 'object' && !out[mapped]) {
                out[mapped] = normalizeGenericEntry(v);
            }
        }
    }
    return out;
}

async function fetchWithTimeout(url, init) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

async function callBdCourier(phone, apiKey) {
    const cleanKey = String(apiKey || '').trim();
    const res = await fetchWithTimeout('https://api.bdcourier.com/courier-check', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': PROVIDER_UA,
            'Authorization': `Bearer ${cleanKey}`,
        },
        body: JSON.stringify({ phone }),
    });
    if (!res.ok) {
        const snippet = sanitizeErrSnippet(await res.text().catch(() => ''), cleanKey);
        return { ok: false, httpStatus: res.status, error: `BD Courier HTTP ${res.status}${snippet ? ': ' + snippet : ''}` };
    }
    const json = await res.json().catch(() => null);
    if (!json || typeof json !== 'object') {
        return { ok: false, httpStatus: 502, apiError: 'SERVER_ERROR', error: 'Invalid JSON from BD Courier' };
    }
    if (json.status === 'error' && !json.data) {
        return { ok: false, httpStatus: 502, apiError: 'SERVER_ERROR', error: json.message || 'BD Courier error' };
    }
    return { ok: true, providerName: 'BD Courier', data: json.data || json };
}

async function callFraudBd(phone, apiKey, env) {
    const cleanKey = String(apiKey || '').trim();
    const url = String((env && env.FRAUDBD_API_URL) || 'https://fraudbd.com/api/check-courier-info').trim();
    const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': PROVIDER_UA,
            'api_key': cleanKey,
            'Authorization': `Bearer ${cleanKey}`,
        },
        body: JSON.stringify({ phone, phone_number: phone }),
    });
    if (!res.ok) {
        const snippet = sanitizeErrSnippet(await res.text().catch(() => ''), cleanKey);
        return { ok: false, httpStatus: res.status, error: `FraudBD HTTP ${res.status}${snippet ? ': ' + snippet : ''}` };
    }
    const json = await res.json().catch(() => null);
    if (!json || typeof json !== 'object') {
        return { ok: false, httpStatus: 502, apiError: 'SERVER_ERROR', error: 'Invalid JSON from FraudBD' };
    }
    return { ok: true, providerName: 'FraudBD', data: normalizeThirdPartyPayload(json) };
}

async function callHoorin(phone, apiKey, env) {
    const cleanKey = String(apiKey || '').trim();
    const base = String((env && env.HOORIN_API_URL) || 'https://dash.hoorin.com/api/courier/search.php').trim();
    const url = `${base}${base.includes('?') ? '&' : '?'}apiKey=${encodeURIComponent(cleanKey)}&searchTerm=${encodeURIComponent(phone)}`;
    const res = await fetchWithTimeout(url, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
            'User-Agent': PROVIDER_UA,
        },
    });
    if (!res.ok) {
        const snippet = sanitizeErrSnippet(await res.text().catch(() => ''), cleanKey);
        return { ok: false, httpStatus: res.status, error: `Hoorin HTTP ${res.status}${snippet ? ': ' + snippet : ''}` };
    }
    const json = await res.json().catch(() => null);
    if (!json || typeof json !== 'object') {
        return { ok: false, httpStatus: 502, apiError: 'SERVER_ERROR', error: 'Invalid JSON from Hoorin' };
    }
    return { ok: true, providerName: 'Hoorin', data: normalizeThirdPartyPayload(json) };
}

export async function onRequestOptions() {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
}

// GET /api/fraud-check (Admin-only) — exposes boolean ENV configuration status ONLY (never secret values)
export async function onRequestGet(context) {
    const { request, env } = context;
    const adminUser = await verifyAdminRequest(request, env, null);
    if (!adminUser) {
        return jsonRes({ success: false, code: 'ADMIN_UNAUTHORIZED', error: 'Unauthorized: Admin session expired or invalid.' }, 401);
    }
    const envConfigured = {
        bdcourier: Boolean(getEnvKey(env, 'BDCOURIER_API_KEY')),
        fraudbd: Boolean(getEnvKey(env, 'FRAUDBD_API_KEY')),
        hoorin: Boolean(getEnvKey(env, 'HOORIN_API_KEY')),
    };
    return jsonRes({
        success: true,
        envConfigured,
        hasAnyEnvKey: envConfigured.bdcourier || envConfigured.fraudbd || envConfigured.hoorin,
    });
}

// POST /api/fraud-check (Admin-only) — runs BD Courier -> FraudBD -> Hoorin failover chain
export async function onRequestPost(context) {
    const { request, env } = context;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
        return jsonRes({ success: false, error: 'Invalid request body' }, 400);
    }

    const adminUser = await verifyAdminRequest(request, env, body);
    if (!adminUser) {
        return jsonRes({ success: false, code: 'ADMIN_UNAUTHORIZED', error: 'Unauthorized: Admin session expired or invalid.' }, 401);
    }

    const phone = normalizePhone(body.phone);
    if (!isValidBDPhone(phone)) {
        return jsonRes({ success: false, code: 'INVALID_PHONE', error: 'Invalid 11-digit BD phone number.' }, 400);
    }

    const manual = (body.manualKeys && typeof body.manualKeys === 'object') ? body.manualKeys : {};
    // Resolve keys per provider: Cloudflare ENV secret always takes precedence over manual fallback
    const candidates = [
        {
            id: 'bdcourier',
            name: 'BD Courier',
            key: getEnvKey(env, 'BDCOURIER_API_KEY') || String(manual.bdcourier || '').trim(),
            run: (k) => callBdCourier(phone, k),
        },
        {
            id: 'fraudbd',
            name: 'FraudBD',
            key: getEnvKey(env, 'FRAUDBD_API_KEY') || String(manual.fraudbd || '').trim(),
            run: (k) => callFraudBd(phone, k, env),
        },
        {
            id: 'hoorin',
            name: 'Hoorin',
            key: getEnvKey(env, 'HOORIN_API_KEY') || String(manual.hoorin || '').trim(),
            run: (k) => callHoorin(phone, k, env),
        },
    ].filter(p => Boolean(p.key));

    if (candidates.length === 0) {
        return jsonRes({
            success: false,
            code: 'NO_API_KEY',
            error: 'No Fraud Check API key configured in Cloudflare ENV or Admin Panel.',
        }, 400);
    }

    const attemptedProviders = [];
    let lastHttpStatus = 502;
    let lastApiError = 'SERVER_ERROR';
    let lastErrorMsg = 'All fraud check providers failed.';

    for (const p of candidates) {
        try {
            const result = await p.run(p.key);
            if (result.ok) {
                attemptedProviders.push({ provider: p.name, ok: true });
                return jsonRes({
                    success: true,
                    providerName: result.providerName,
                    data: result.data,
                    attemptedProviders,
                });
            }
            lastHttpStatus = result.httpStatus || 502;
            lastApiError = result.apiError || (lastHttpStatus === 429 ? 'RATE_LIMIT' : (lastHttpStatus === 401 || lastHttpStatus === 403) ? 'AUTH_ERROR' : 'SERVER_ERROR');
            lastErrorMsg = result.error || `${p.name} failed`;
            attemptedProviders.push({ provider: p.name, ok: false, status: lastHttpStatus, error: lastErrorMsg });
        } catch (err) {
            const isTimeout = err && err.name === 'AbortError';
            lastHttpStatus = isTimeout ? 504 : 502;
            lastApiError = isTimeout ? 'TIMEOUT' : 'SERVER_ERROR';
            lastErrorMsg = isTimeout ? `${p.name} timed out` : `${p.name} network error`;
            attemptedProviders.push({ provider: p.name, ok: false, status: lastHttpStatus, error: lastErrorMsg });
        }
    }

    return jsonRes({
        success: false,
        httpStatus: lastHttpStatus,
        apiError: lastApiError,
        attemptedProviders,
        error: lastErrorMsg,
    }, 502);
}
