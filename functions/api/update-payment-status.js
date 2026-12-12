import { verifyAdminRequest } from './_auth-helper.js';

export async function onRequestPost(context) {
    const { request, env } = context;

    const CORS_HEADERS = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
    };

    try {
        const body = await request.json();
        const adminUser = await verifyAdminRequest(request, env, body);
        const { id, payment_status, payment_trx_id, status, paid_amount, verify_note } = body;

        if (!id) {
            return new Response(JSON.stringify({ success: false, error: 'Order id required.' }), {
                status: 400,
                headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
            });
        }

        if (!adminUser) {
            // Unauthenticated callers can ONLY submit a transaction ID into 'Paid Pending'
            // (never mark Paid or Confirmed directly without Admin session verification).
            const trxClean = String(payment_trx_id || '').trim();
            if (!trxClean || trxClean.toUpperCase() === 'AUTO') {
                return new Response(JSON.stringify({ success: false, error: 'Unauthorized: Admin verification required.' }), {
                    status: 401,
                    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
                });
            }
            const safeRes = await env.DB.prepare(
                `UPDATE orders SET payment_status = 'Paid Pending', payment_trx_id = ?, status = 'Pending' WHERE id = ?`
            ).bind(trxClean, String(id)).run();
            return new Response(JSON.stringify({ success: true, result: [{ results: safeRes.results || [] }], payment_status: 'Paid Pending' }), {
                status: 200,
                headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
            });
        }

        // Admin-verified payment update (also updates paid_amount / verify_note / audit if present)
        let finalPayStatus = payment_status || 'Paid';
        if (paid_amount !== undefined && paid_amount !== null) {
            const ord = await env.DB.prepare('SELECT grand_total FROM orders WHERE id = ? LIMIT 1').bind(String(id)).first().catch(() => null);
            const pa = Number(paid_amount || 0);
            const gt = Number((ord && ord.grand_total) || 0);
            if (!payment_status) {
                if (pa <= 0) finalPayStatus = 'Unpaid';
                else if (gt > 0 && pa >= gt) finalPayStatus = 'Paid';
                else finalPayStatus = 'Partial';
            }
        }

        const safeCols = [
            "ALTER TABLE orders ADD COLUMN paid_amount REAL DEFAULT 0",
            "ALTER TABLE orders ADD COLUMN verify_note TEXT DEFAULT ''",
            "ALTER TABLE orders ADD COLUMN verified_by TEXT DEFAULT ''",
            "ALTER TABLE orders ADD COLUMN verified_at TEXT DEFAULT ''"
        ];
        for (const ddl of safeCols) {
            await env.DB.prepare(ddl).run().catch(() => {});
        }

        const sql = `UPDATE orders SET payment_status = ?, payment_trx_id = COALESCE(?, payment_trx_id), status = COALESCE(?, status), paid_amount = COALESCE(?, paid_amount), verify_note = COALESCE(?, verify_note), verified_by = ?, verified_at = CURRENT_TIMESTAMP WHERE id = ?`;
        const params = [
            finalPayStatus,
            payment_trx_id !== undefined ? payment_trx_id : null,
            status !== undefined ? status : null,
            paid_amount !== undefined && paid_amount !== null ? Number(paid_amount) : null,
            verify_note !== undefined ? String(verify_note) : null,
            String(adminUser.sub || adminUser.username || 'admin'),
            String(id)
        ];

        const { results } = await env.DB.prepare(sql).bind(...params).run();

        return new Response(JSON.stringify({ success: true, result: [{ results }], payment_status: finalPayStatus }), {
            status: 200,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
    } catch (error) {
        return new Response(JSON.stringify({ success: false, error: error.message }), {
            status: 500,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
        });
    }
}

export async function onRequestOptions() {
    return new Response(null, {
        status: 204,
        headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
        }
    });
}
