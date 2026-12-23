// ─────────────────────────────────────────────────────────────────────────────
// SteadFast Courier (Packzy API v1) Browser-Direct Booking Helper
// Official Docs: POST https://portal.packzy.com/api/v1/create_order
// Credentials are stored strictly in localStorage['rx_steadfast_keys'] — never hardcoded.
// ─────────────────────────────────────────────────────────────────────────────
import { normalizeBDPhone, isValidBDPhone } from "./fraudRules";

export const STEADFAST_KEYS_STORAGE = "rx_steadfast_keys";
export const STEADFAST_CREATE_URL = "https://portal.packzy.com/api/v1/create_order";

export interface SteadfastConfig {
  apiKey: string;
  secretKey: string;
  autoPopupOnConfirm: boolean;
}

export function getSteadfastConfig(): SteadfastConfig {
  try {
    const raw = localStorage.getItem(STEADFAST_KEYS_STORAGE);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      apiKey: String(parsed?.apiKey || "").trim(),
      secretKey: String(parsed?.secretKey || "").trim(),
      autoPopupOnConfirm: parsed?.autoPopupOnConfirm !== false,
    };
  } catch {
    return { apiKey: "", secretKey: "", autoPopupOnConfirm: true };
  }
}

export function saveSteadfastConfig(cfg: SteadfastConfig): void {
  try {
    localStorage.setItem(
      STEADFAST_KEYS_STORAGE,
      JSON.stringify({
        apiKey: String(cfg.apiKey || "").trim(),
        secretKey: String(cfg.secretKey || "").trim(),
        autoPopupOnConfirm: cfg.autoPopupOnConfirm !== false,
      })
    );
  } catch {}
}

export function hasSteadfastKeys(cfg?: SteadfastConfig): boolean {
  const c = cfg || getSteadfastConfig();
  return Boolean(c.apiKey && c.secretKey);
}

export interface SteadfastOrderPayload {
  invoice: string;
  recipient_name: string;
  recipient_phone: string;
  alternative_phone?: string;
  recipient_email?: string;
  recipient_address: string;
  cod_amount: number;
  note?: string;
  item_description?: string;
  total_lot?: number;
  delivery_type?: 0 | 1; // 0 = Home Delivery, 1 = Point/Hub Pickup
}

export interface SteadfastOrderResult {
  ok: boolean;
  consignmentId?: string;
  trackingCode?: string;
  trackingUrl?: string;
  status?: string;
  message?: string;
  error?: string;
}

export async function placeSteadfastOrder(
  payload: SteadfastOrderPayload,
  cfgOverride?: SteadfastConfig
): Promise<SteadfastOrderResult> {
  const cfg = cfgOverride || getSteadfastConfig();
  if (!cfg.apiKey.trim() || !cfg.secretKey.trim()) {
    return { ok: false, error: "SteadFast Api-Key ও Secret-Key সেট করা নেই।" };
  }

  const cleanPhone = normalizeBDPhone(payload.recipient_phone);
  if (!isValidBDPhone(cleanPhone)) {
    return { ok: false, error: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)।" };
  }
  const invoice = String(payload.invoice || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!invoice) {
    return { ok: false, error: "Invoice ID খালি রাখা যাবে না।" };
  }
  const name = String(payload.recipient_name || "").trim().slice(0, 100);
  const address = String(payload.recipient_address || "").trim().slice(0, 250);
  if (!name || !address) {
    return { ok: false, error: "গ্রাহকের নাম ও পূর্ণ ঠিকানা প্রয়োজন।" };
  }

  const body: Record<string, any> = {
    invoice,
    recipient_name: name,
    recipient_phone: cleanPhone,
    recipient_address: address,
    cod_amount: Math.max(0, Math.round(Number(payload.cod_amount) || 0)),
    delivery_type: payload.delivery_type === 1 ? 1 : 0,
  };
  if (payload.alternative_phone) {
    const alt = normalizeBDPhone(payload.alternative_phone);
    if (isValidBDPhone(alt)) body.alternative_phone = alt;
  }
  if (payload.recipient_email?.trim()) body.recipient_email = payload.recipient_email.trim();
  if (payload.note?.trim()) body.note = payload.note.trim().slice(0, 250);
  if (payload.item_description?.trim()) body.item_description = payload.item_description.trim().slice(0, 250);
  if (payload.total_lot && payload.total_lot > 0) body.total_lot = Math.round(payload.total_lot);

  try {
    const res = await fetch(STEADFAST_CREATE_URL, {
      method: "POST",
      headers: {
        "Api-Key": cfg.apiKey.trim(),
        "Secret-Key": cfg.secretKey.trim(),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });

    const json: any = await res.json().catch(() => null);
    if (res.ok && json && (json.status === 200 || json.consignment)) {
      const cs = json.consignment || {};
      const tc = String(cs.tracking_code || "").trim();
      return {
        ok: true,
        consignmentId: cs.consignment_id ? String(cs.consignment_id) : undefined,
        trackingCode: tc || undefined,
        trackingUrl: tc ? `https://steadfast.com.bd/t/${encodeURIComponent(tc)}` : undefined,
        status: cs.status ? String(cs.status) : "in_review",
        message: String(json.message || "Consignment has been created successfully."),
      };
    }

    // Format Laravel-style 422 validation errors cleanly
    let errText = String(json?.message || json?.error || `HTTP ${res.status}`);
    if (json?.errors && typeof json.errors === "object") {
      const parts = Object.entries(json.errors).map(([field, msgs]) => `${field}: ${Array.isArray(msgs) ? msgs.join(", ") : String(msgs)}`);
      if (parts.length) errText = parts.join(" | ");
    }
    return { ok: false, error: errText };
  } catch (e: any) {
    return {
      ok: false,
      error: e?.message || "SteadFast সার্ভারে সংযোগ করা যায়নি (নেটওয়ার্ক/CORS চেক করুন)।",
    };
  }
}
