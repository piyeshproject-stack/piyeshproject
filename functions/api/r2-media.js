// ============================================================
// functions/api/r2-media.js
// Cloudflare R2 Unused Media Scanner & Safe Auto-Cleanup API
//
// Protected by verifyAdminRequest(request, env, body).
// Uses existing bindings:
//   - env.storage        (R2 bucket binding)
//   - env.R2_PUBLIC_URL  (Public base URL for this store's bucket)
//   - env.DB             (D1 database binding)
// ============================================================

import { verifyAdminRequest } from './_auth-helper.js';

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
};

const MAX_LIST_OBJECTS = 5000;
const DELETE_BATCH_SIZE = 500;

// Active content tables whose media URLs must never be treated as orphaned.
// Historical `orders` are intentionally excluded so deleting an old ordered
// product still cleans up its unused R2 photos/videos/3D files.
const REFERENCED_TABLES = [
    'products',
    'categories',
    'banners',
    'brands',
    'settings',
    'reviews',
    'home_sections',
    'addons',
    'video_reviews',
    'customer_videos',
    'checkout_addons'
];

function jsonRes(payload, status = 200) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
}

function getR2PublicBase(env) {
    return String((env && env.R2_PUBLIC_URL) || '').trim().replace(/\/+$/, '');
}

function normalizeR2Key(rawKey) {
    if (!rawKey || typeof rawKey !== 'string') return '';
    let decoded = rawKey;
    try {
        decoded = decodeURIComponent(rawKey);
    } catch {
        // Keep raw key if malformed percent sequence
    }
    const clean = decoded.split('#')[0].split('?')[0].replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!clean || clean.includes('..') || clean.startsWith('/')) return '';
    return clean;
}

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts all R2 object keys belonging strictly to this store's R2_PUBLIC_URL
 * from any string (single URL, HTML description, JSON-serialized DB row, etc.).
 * Unescapes JSON-escaped slashes (`\/`) so URLs inside serialized arrays/objects match.
 */
export function extractOwnedR2KeysFromText(rawText, env) {
    const publicBase = getR2PublicBase(env);
    if (!publicBase || !rawText) return [];
    const text = String(rawText).replace(/\\\//g, '/');
    const keys = new Set();
    const prefix = publicBase + '/';
    const re = new RegExp(escapeRegex(prefix) + '([^\\s"\'<>\\\\?#)]+)', 'gi');
    let m;
    while ((m = re.exec(text)) !== null) {
        const key = normalizeR2Key(m[1]);
        if (key) keys.add(key);
    }
    return Array.from(keys);
}

/**
 * Scans all active D1 store tables and returns the Set of R2 keys currently in use.
 * Missing optional tables are ignored gracefully so every store schema works.
 */
export async function collectReferencedR2Keys(env) {
    const usedKeys = new Set();
    if (!env || !env.DB || !getR2PublicBase(env)) return usedKeys;

    const results = await Promise.all(
        REFERENCED_TABLES.map((table) =>
            env.DB.prepare(`SELECT * FROM ${table}`).all().catch(() => ({ results: [] }))
        )
    );

    for (const res of results) {
        const rows = (res && Array.isArray(res.results)) ? res.results : [];
        for (const row of rows) {
            let serialized = '';
            try {
                serialized = JSON.stringify(row);
            } catch {
                continue;
            }
            const found = extractOwnedR2KeysFromText(serialized, env);
            for (const k of found) usedKeys.add(k);
        }
    }

    return usedKeys;
}

/**
 * Safety-locked batch delete: re-checks D1 live references before removing any key
 * so shared photos/videos (e.g. duplicated products, banners, logos, reviews) are never lost.
 */
export async function deleteUnreferencedR2Keys(env, candidateKeys) {
    if (!env || !env.storage || !getR2PublicBase(env)) {
        return { deletedKeys: [], skippedUsedKeys: [] };
    }
    const uniqueCandidates = Array.from(new Set((candidateKeys || []).map(normalizeR2Key).filter(Boolean)));
    if (!uniqueCandidates.length) {
        return { deletedKeys: [], skippedUsedKeys: [] };
    }

    const usedKeys = await collectReferencedR2Keys(env);
    const toDelete = [];
    const skippedUsedKeys = [];

    for (const key of uniqueCandidates) {
        if (usedKeys.has(key)) skippedUsedKeys.push(key);
        else toDelete.push(key);
    }

    const deletedKeys = [];
    for (let i = 0; i < toDelete.length; i += DELETE_BATCH_SIZE) {
        const batch = toDelete.slice(i, i + DELETE_BATCH_SIZE);
        await env.storage.delete(batch);
        deletedKeys.push(...batch);
    }

    return { deletedKeys, skippedUsedKeys };
}

function classifyMediaType(key, contentType) {
    const k = String(key || '').toLowerCase();
    const ct = String(contentType || '').toLowerCase();
    if (ct.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg)$/.test(k)) return 'video';
    if (/\.(glb|gltf|usdz)$/.test(k) || ct.includes('gltf') || ct.includes('usdz')) return '3d';
    if (ct.startsWith('image/') || /\.(webp|jpg|jpeg|png|gif|avif|svg)$/.test(k)) return 'image';
    return 'other';
}

async function listAllR2Objects(bucket, limitCap = MAX_LIST_OBJECTS) {
    const objects = [];
    let cursor = undefined;
    let truncated = false;

    while (objects.length < limitCap) {
        const page = await bucket.list({ cursor, limit: 1000 });
        const batch = (page && Array.isArray(page.objects)) ? page.objects : [];
        for (const obj of batch) {
            objects.push(obj);
            if (objects.length >= limitCap) {
                truncated = Boolean(page.truncated || batch.length >= 1000);
                break;
            }
        }
        if (page && page.truncated && page.cursor && objects.length < limitCap) {
            cursor = page.cursor;
        } else {
            if (page && page.truncated) truncated = true;
            break;
        }
    }

    return { objects, truncated };
}

export async function onRequestOptions() {
    return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
    const { request, env } = context;
    const adminUser = await verifyAdminRequest(request, env);
    if (!adminUser) {
        return jsonRes({ success: false, error: 'Unauthorized: Valid Admin session token required.' }, 401);
    }
    if (!env.storage) {
        return jsonRes({ success: false, error: "R2 Binding 'storage' not found." }, 500);
    }
    const publicBase = getR2PublicBase(env);
    if (!publicBase) {
        return jsonRes({ success: false, error: 'R2_PUBLIC_URL is not configured.' }, 500);
    }
    if (!env.DB) {
        return jsonRes({ success: false, error: "D1 Binding 'DB' not found." }, 500);
    }

    try {
        const [{ objects, truncated }, usedKeys] = await Promise.all([
            listAllR2Objects(env.storage),
            collectReferencedR2Keys(env)
        ]);

        let totalBytes = 0;
        let usedCount = 0;
        let usedBytes = 0;
        let unusedBytes = 0;
        const unused = [];

        for (const obj of objects) {
            const key = normalizeR2Key(obj.key);
            if (!key) continue;
            const size = Number(obj.size || 0);
            totalBytes += size;
            if (usedKeys.has(key)) {
                usedCount += 1;
                usedBytes += size;
            } else {
                unusedBytes += size;
                const contentType = String((obj.httpMetadata && obj.httpMetadata.contentType) || '');
                unused.push({
                    key,
                    url: `${publicBase}/${key.split('/').map(encodeURIComponent).join('/')}`,
                    size,
                    uploaded: obj.uploaded ? new Date(obj.uploaded).toISOString() : '',
                    contentType,
                    mediaType: classifyMediaType(key, contentType)
                });
            }
        }

        // Largest unused objects first so admins reclaim the most storage immediately
        unused.sort((a, b) => b.size - a.size);

        return jsonRes({
            success: true,
            totalCount: objects.length,
            totalBytes,
            usedCount,
            usedBytes,
            unusedCount: unused.length,
            unusedBytes,
            truncated,
            unused
        });
    } catch (error) {
        return jsonRes({ success: false, error: error?.message || 'Failed to scan R2 storage.' }, 500);
    }
}

export async function onRequestPost(context) {
    const { request, env } = context;
    let body = {};
    try {
        body = await request.json();
    } catch {
        return jsonRes({ success: false, error: 'Invalid JSON request body.' }, 400);
    }

    const adminUser = await verifyAdminRequest(request, env, body);
    if (!adminUser) {
        return jsonRes({ success: false, error: 'Unauthorized: Valid Admin session token required.' }, 401);
    }
    if (!env.storage) {
        return jsonRes({ success: false, error: "R2 Binding 'storage' not found." }, 500);
    }
    if (!getR2PublicBase(env)) {
        return jsonRes({ success: false, error: 'R2_PUBLIC_URL is not configured.' }, 500);
    }
    if (!env.DB) {
        return jsonRes({ success: false, error: "D1 Binding 'DB' not found." }, 500);
    }

    try {
        const action = String(body.action || '').trim();

        if (action === 'delete_keys') {
            const keys = Array.isArray(body.keys) ? body.keys : [];
            const { deletedKeys, skippedUsedKeys } = await deleteUnreferencedR2Keys(env, keys);
            return jsonRes({
                success: true,
                deletedCount: deletedKeys.length,
                skippedUsedCount: skippedUsedKeys.length,
                deletedKeys
            });
        }

        if (action === 'delete_urls') {
            const urls = Array.isArray(body.urls) ? body.urls : [];
            const candidateKeys = [];
            for (const u of urls) {
                if (typeof u !== 'string' || !u.trim()) continue;
                candidateKeys.push(...extractOwnedR2KeysFromText(u, env));
            }
            const { deletedKeys, skippedUsedKeys } = await deleteUnreferencedR2Keys(env, candidateKeys);
            return jsonRes({
                success: true,
                deletedCount: deletedKeys.length,
                skippedUsedCount: skippedUsedKeys.length,
                deletedKeys
            });
        }

        if (action === 'delete_all_unused') {
            const [{ objects, truncated }, usedKeys] = await Promise.all([
                listAllR2Objects(env.storage),
                collectReferencedR2Keys(env)
            ]);
            const toDelete = [];
            let deletedBytes = 0;
            for (const obj of objects) {
                const key = normalizeR2Key(obj.key);
                if (!key || usedKeys.has(key)) continue;
                toDelete.push(key);
                deletedBytes += Number(obj.size || 0);
            }
            for (let i = 0; i < toDelete.length; i += DELETE_BATCH_SIZE) {
                const batch = toDelete.slice(i, i + DELETE_BATCH_SIZE);
                await env.storage.delete(batch);
            }
            return jsonRes({
                success: true,
                deletedCount: toDelete.length,
                deletedBytes,
                truncated
            });
        }

        return jsonRes({ success: false, error: 'Unsupported action. Use delete_keys, delete_urls, or delete_all_unused.' }, 400);
    } catch (error) {
        return jsonRes({ success: false, error: error?.message || 'R2 delete failed.' }, 500);
    }
}
