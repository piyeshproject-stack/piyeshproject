/**
 * Ranonex Storefront PWA Service Worker (rx-pwa-v1)
 * - NEVER caches transactional/admin/payment/live-token endpoints.
 * - Network-First with Offline Cache fallback for HTML pages & /api/public-data.
 * - Stale-While-Revalidate for static /assets/* resources.
 */
const CACHE_NAME = 'rx-pwa-v1';

const NEVER_CACHE_PREFIXES = [
    '/admin',
    '/checkout',
    '/api/save-order',
    '/api/verify-promo',
    '/api/d1-query',
    '/api/update-',
    '/api/add-',
    '/api/delete-',
    '/api/ai-live-token',
    '/api/binance-',
    '/api/checkout-data',
    '/api/r2-upload'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(caches.open(CACHE_NAME));
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

function shouldBypass(url) {
    if (url.origin !== self.location.origin) return true;
    const p = url.pathname.toLowerCase();
    return NEVER_CACHE_PREFIXES.some((prefix) => p.startsWith(prefix));
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (shouldBypass(url)) return;

    // Stale-While-Revalidate for static assets (CSS, JS, local JSON datasets, fonts/images)
    if (url.pathname.startsWith('/assets/')) {
        event.respondWith(
            caches.open(CACHE_NAME).then((cache) =>
                cache.match(req).then((cached) => {
                    const net = fetch(req).then((resp) => {
                        if (resp && resp.ok) cache.put(req, resp.clone());
                        return resp;
                    }).catch(() => cached);
                    return cached || net;
                })
            )
        );
        return;
    }

    // Network-First with Offline Cache fallback for HTML pages & /api/public-data
    const isPublicData = url.pathname.startsWith('/api/public-data');
    const isHtml = req.headers.get('accept')?.includes('text/html') || url.pathname === '/' || !url.pathname.includes('.');
    if (isPublicData || isHtml) {
        event.respondWith(
            fetch(req).then((resp) => {
                if (resp && resp.ok) {
                    const clone = resp.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
                }
                return resp;
            }).catch(() =>
                caches.match(req).then((cached) => cached || (isHtml ? caches.match('/') : Response.error()))
            )
        );
    }
});
