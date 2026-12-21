import { serveNotFoundPage } from './_lib/brand.js';

// Standalone /fraud-chack page is intentionally hidden; Fraud Check now runs inside /admin/#/orders.
export async function onRequest(context) {
    return serveNotFoundPage(context, null);
}
