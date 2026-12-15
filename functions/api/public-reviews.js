import { hasEnvFeature } from '../_lib/feature-flags.js';

export async function onRequestGet(context) {
    const { request, env } = context;
    if (!env.DB) return Response.json({ success: false, error: "Database not configured" });

    // Enforce `rev` feature flag directly in Function without querying D1
    if (!hasEnvFeature(env, 'rev')) {
        return Response.json({ success: true, data: [], disabled: true });
    }

    const url = new URL(request.url);
    const productId = url.searchParams.get("product_id");
    const limit = url.searchParams.get("limit") || "100";

    if (!productId) return Response.json({ success: false, error: "Missing product_id" });

    const cacheHeader = hasEnvFeature(env, 'ecch')
        ? "public, max-age=0, s-maxage=3600, stale-while-revalidate=120"
        : "no-store, no-cache, must-revalidate";

    try {
        const stmt = env.DB.prepare("SELECT * FROM reviews WHERE product_id = ? AND is_approved = 1 ORDER BY created_at DESC LIMIT ?").bind(productId, parseInt(limit));
        const results = await stmt.all();

        return new Response(JSON.stringify({ success: true, data: results.results || [] }), {
            headers: {
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": cacheHeader
            }
        });
    } catch(e) {
        return Response.json({ success: false, error: e.message });
    }
}
