import { ensureBrandSchema } from '../_lib/brand.js';

const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MIN_AI_SUBTOTAL = 800;

function normalizeBdPhone(raw) {
    let d = String(raw || '').replace(/\D+/g, '');
    if (d.length === 13 && d.startsWith('880')) d = d.slice(2);
    else if (d.length === 10 && d.startsWith('1')) d = '0' + d;
    return d;
}

function decodeAiBargainCode(code) {
    const c = String(code || '').split('|v1|')[0].trim().toUpperCase();
    if (/^RX[0-9A-Z]{6}$/.test(c)) {
        const s1 = B36.indexOf(c[2]);
        const s2 = B36.indexOf(c[3]);
        const e1 = B36.indexOf(c[4]);
        const e2 = B36.indexOf(c[5]);
        const c1 = B36.indexOf(c[6]);
        const c2 = B36.indexOf(c[7]);
        if (s1 < 0 || s2 < 0 || e1 < 0 || e2 < 0 || c1 < 0 || c2 < 0) return null;
        const mask = ((s1 * 37 + s2 * 13 + 73) % 899) + 100;
        const amount = ((e1 * 36 + e2) - mask + 1296) % 1296;
        const expectedChk = (s1 * 17 + s2 * 29 + amount * 43 + 197) % 1296;
        if (amount < 1 || amount > 1200 || expectedChk !== (c1 * 36 + c2)) return null;
        return amount;
    }
    const legacy = /^RXAI(\d{1,4})$/i.exec(c);
    return legacy ? parseInt(legacy[1], 10) : null;
}

function extractAiCodeFromPromoField(rawCode) {
    if (!rawCode) return null;
    const parts = String(rawCode).split('+');
    for (const part of parts) {
        const cleaned = String(part || '').trim().toUpperCase();
        if (cleaned && decodeAiBargainCode(cleaned) !== null) return cleaned;
    }
    return null;
}

async function validateAiPromoOnOrder(env, promoCode, promoDiscount, items, subtotalFallback, phone, aiPromoCodeArg, aiPromoDiscountArg) {
    // Support both standalone AI vouchers and combined "MAINCODE + RX......" stacked orders
    const effectiveAiCode = aiPromoCodeArg
        ? String(aiPromoCodeArg).trim().toUpperCase()
        : extractAiCodeFromPromoField(promoCode);
    if (!effectiveAiCode) return null;
    const decodedAmt = decodeAiBargainCode(effectiveAiCode);
    if (decodedAmt === null) return '⛔ Invalid AI coupon code';

    const effectiveAiDisc = (aiPromoCodeArg && aiPromoDiscountArg !== undefined && aiPromoDiscountArg !== null)
        ? Number(aiPromoDiscountArg)
        : Number(promoDiscount || 0);

    let maxAiDiscount = 50;
    try {
        const sRow = await env.DB.prepare('SELECT ai_config FROM settings WHERE id = 1').first();
        if (sRow && sRow.ai_config) {
            const cfg = typeof sRow.ai_config === 'string' ? JSON.parse(sRow.ai_config) : sRow.ai_config;
            const parsed = Number(cfg?.maxAiDiscount);
            if (Number.isFinite(parsed) && parsed >= 0) maxAiDiscount = Math.min(5000, Math.round(parsed));
        }
    } catch (e) {}

    if (maxAiDiscount <= 0) return '⛔ AI discount is currently disabled';
    if (decodedAmt < 1 || decodedAmt > maxAiDiscount) return `⛔ Maximum allowed discount is ৳${maxAiDiscount}`;
    if (effectiveAiDisc > decodedAmt || effectiveAiDisc > maxAiDiscount) {
        return `⛔ Invalid AI discount amount (max ৳${maxAiDiscount})`;
    }

    let prodSubtotal = 0;
    const arr = Array.isArray(items) ? items : (typeof items === 'string' ? JSON.parse(items || '[]') : []);
    if (Array.isArray(arr) && arr.length > 0) {
        for (const it of arr) {
            if (!it || typeof it !== 'object') continue;
            prodSubtotal += Number(it.price || 0) * Math.max(1, Number(it.quantity || 1));
        }
    } else {
        prodSubtotal = Number(subtotalFallback || 0);
    }
    if (prodSubtotal < MIN_AI_SUBTOTAL) {
        return `⛔ এই ডিসকাউন্ট পেতে প্রোডাক্টের মোট মূল্য কমপক্ষে ৳${MIN_AI_SUBTOTAL} হতে হবে (ডেলিভারি চার্জ ছাড়া)`;
    }

    const normPhone = normalizeBdPhone(phone);
    if (normPhone.length >= 10) {
        const cutoffIso = new Date(Date.now() - 30 * 86400000).toISOString();
        const recentRows = await env.DB.prepare(
            "SELECT promo_code, customer_phone FROM orders WHERE promo_code IS NOT NULL AND promo_code != '' AND LOWER(COALESCE(status,'')) != 'cancelled' AND created_at >= ? LIMIT 200"
        ).bind(cutoffIso).all().catch(() => ({ results: [] }));
        const usedRecently = (recentRows?.results || []).some((row) =>
            normalizeBdPhone(row.customer_phone) === normPhone && extractAiCodeFromPromoField(row.promo_code) !== null
        );
        if (usedRecently) {
            return '⛔ এই মোবাইল নাম্বারে গত ৩০ দিনে AI ডিসকাউন্ট একবার ব্যবহার করা হয়েছে। প্রতি মাসে ১ বার প্রযোজ্য।';
        }
    }
    return null;
}

export async function onRequestPost(context) {
    const { request, env } = context;

    const CORS_HEADERS = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    };

    try {
        await ensureBrandSchema(env);
        try { await env.DB.prepare("ALTER TABLE orders ADD COLUMN payment_proof TEXT DEFAULT NULL").run(); } catch (e) { }
        try { await env.DB.prepare("ALTER TABLE orders ADD COLUMN secondary_phone TEXT DEFAULT NULL").run(); } catch (e) { }

        const rawBody = await request.json();

        // Support saving a single order OR an array of orders (for Master Checkout split by brand)
        const ordersList = Array.isArray(rawBody.orders)
            ? rawBody.orders
            : [rawBody.orderData || rawBody];

        const sql = `
            INSERT INTO orders (
                id, customer_name, customer_phone, secondary_phone, customer_email, division, district, upazila, address,
                items, addons, subtotal, addon_total, delivery_charge, promo_code, promo_discount,
                grand_total, advance_payable, payment_method, payment_status, payment_trx_id, payment_sender, payment_proof,
                status, order_type, brand_id, order_group_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;

        const savedIds = [];
        for (const body of ordersList) {
            const {
                id, customer_name, customer_phone, secondary_phone, customer_email, division, district, upazila, address,
                items, addons, subtotal, addon_total, delivery_charge, promo_code, promo_discount,
                grand_total, advance_payable, payment_method, payment_status, payment_trx_id, payment_sender, payment_proof,
                status, order_type, brand_id, order_group_id
            } = body;

            if (promo_code || body.ai_promo_code) {
                const aiErr = await validateAiPromoOnOrder(env, promo_code, promo_discount, items, subtotal, customer_phone, body.ai_promo_code, body.ai_promo_discount);
                if (aiErr) {
                    return new Response(JSON.stringify({ success: false, error: aiErr }), {
                        status: 400,
                        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
                    });
                }
            }

            const proofStr = payment_proof
                ? (typeof payment_proof === 'string' ? payment_proof : JSON.stringify(payment_proof))
                : null;

            const methodStr = String(payment_method || '');
            const advNum = Number(advance_payable || 0);
            const hasManualProof = Boolean(String(payment_trx_id || '').trim() || String(payment_sender || '').trim() || proofStr);
            const isPureCod = /cod/i.test(methodStr) && !/hybrid/i.test(methodStr) && advNum <= 0 && !hasManualProof;
            const normalizedPayStatus = isPureCod
                ? 'COD Verified'
                : (String(payment_status || '') === 'Paid' ? 'Paid' : 'Paid Pending');
            const normalizedOrderStatus = (normalizedPayStatus === 'Paid Pending')
                ? 'Pending'
                : (status || 'Pending');

            const params = [
                id, customer_name, customer_phone, secondary_phone || null, customer_email || null, division || null, district, upazila, address,
                typeof items === 'string' ? items : JSON.stringify(items || []),
                typeof addons === 'string' ? addons : JSON.stringify(addons || []),
                subtotal, addon_total || 0, delivery_charge, promo_code || null, promo_discount || 0,
                grand_total, advNum, payment_method, normalizedPayStatus, payment_trx_id || null, payment_sender || null, proofStr,
                normalizedOrderStatus, order_type || 'delivery',
                brand_id || null, order_group_id || null
            ];

            const stmt = env.DB.prepare(sql);
            await stmt.bind(...params.map(v => v === undefined ? null : v)).run();
            savedIds.push(id);
        }

        return new Response(JSON.stringify({
            success: true,
            order_ids: savedIds,
            result: [{ results: savedIds }]
        }), {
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
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        }
    });
}
