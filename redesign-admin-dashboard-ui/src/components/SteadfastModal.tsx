import { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Loader2, Save, Send, Truck, X } from "lucide-react";
import type { Order } from "../types";
import {
  getSteadfastConfig,
  hasSteadfastKeys,
  placeSteadfastOrder,
  saveSteadfastConfig,
  type SteadfastConfig,
} from "../lib/steadfast";
import { normalizeBDPhone } from "../lib/fraudRules";
import { cn } from "../utils/cn";

interface SteadfastModalProps {
  order: Order | null;
  codAmount: number;
  settingsOnly?: boolean;
  onClose: () => void;
  onBooked: (
    orderId: string,
    info: {
      courierName: string;
      trackingNumber: string;
      trackingUrl: string;
      consignmentId?: string;
      markProcessing: boolean;
    }
  ) => void;
}

export function SteadfastModal({ order, codAmount, settingsOnly, onClose, onBooked }: SteadfastModalProps) {
  const [cfg, setCfg] = useState<SteadfastConfig>(() => getSteadfastConfig());
  const [showKeys, setShowKeys] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState("");
  const [successInfo, setSuccessInfo] = useState<{ consignmentId?: string; trackingCode?: string; trackingUrl?: string; message?: string } | null>(null);
  const [markProcessing, setMarkProcessing] = useState(true);

  const [form, setForm] = useState({
    invoice: "",
    recipient_name: "",
    recipient_phone: "",
    recipient_address: "",
    cod_amount: 0,
    item_description: "",
    note: "",
    delivery_type: 0 as 0 | 1,
  });

  useEffect(() => {
    const cur = getSteadfastConfig();
    setCfg(cur);
    setErrMsg("");
    setSuccessInfo(null);
    setShowKeys(Boolean(settingsOnly) || !hasSteadfastKeys(cur));

    if (order) {
      const addr = order.type === "pickup"
        ? "Store Pickup"
        : [order.address, order.upazila, order.district, order.division].filter(Boolean).join(", ");
      const itemsDesc = order.items.map((i) => `${i.name}${i.color || i.size ? ` (${i.color}/${i.size})` : ""} x${i.qty}`).join(", ");
      setForm({
        invoice: order.id,
        recipient_name: order.customerName || "",
        recipient_phone: normalizeBDPhone(order.customerPhone),
        recipient_address: addr,
        cod_amount: Math.max(0, Math.round(codAmount)),
        item_description: itemsDesc.slice(0, 240),
        note: order.note || "",
        delivery_type: order.type === "pickup" ? 1 : 0,
      });
    }
  }, [order?.id, codAmount, settingsOnly]);

  if (!order && !settingsOnly) return null;

  const handleSaveKeys = () => {
    saveSteadfastConfig(cfg);
    setErrMsg("");
    if (order && hasSteadfastKeys(cfg)) setShowKeys(false);
  };

  const handleBook = async () => {
    if (!order) return;
    setErrMsg("");
    if (!hasSteadfastKeys(cfg)) {
      setShowKeys(true);
      setErrMsg("প্রথমে SteadFast Api-Key ও Secret-Key সেভ করুন।");
      return;
    }
    saveSteadfastConfig(cfg);
    setBusy(true);
    try {
      const res = await placeSteadfastOrder(
        {
          ...form,
          recipient_email: order.email || undefined,
          total_lot: order.items.reduce((s, i) => s + (i.qty || 1), 0) || 1,
        },
        cfg
      );
      if (!res.ok) {
        setErrMsg(res.error || "অর্ডার প্লেস করা যায়নি।");
        return;
      }
      setSuccessInfo(res);
      onBooked(order.id, {
        courierName: "Steadfast",
        trackingNumber: res.trackingCode || res.consignmentId || "",
        trackingUrl: res.trackingUrl || "",
        consignmentId: res.consignmentId,
        markProcessing,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white">
              <Truck size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-base font-extrabold text-slate-900">
                {settingsOnly ? "SteadFast API Settings (Packzy v1)" : `Send to SteadFast — ${order?.id}`}
              </h2>
              <p className="text-[11px] text-slate-500">portal.packzy.com/api/v1/create_order (Local Browser Direct)</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {!settingsOnly && (
              <button
                type="button"
                onClick={() => setShowKeys((v) => !v)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold",
                  showKeys ? "border-indigo-300 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                )}
              >
                <KeyRound size={13} /> Keys
              </button>
            )}
            <button type="button" onClick={onClose} className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {showKeys && (
            <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4">
              <div className="text-xs font-bold text-slate-900">SteadFast Api-Key &amp; Secret-Key (Saved Locally)</div>
              <div className="grid gap-2.5">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">Api-Key</span>
                  <input
                    type="password"
                    value={cfg.apiKey}
                    onChange={(e) => setCfg((c) => ({ ...c, apiKey: e.target.value }))}
                    placeholder="Enter SteadFast Api-Key"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">Secret-Key</span>
                  <input
                    type="password"
                    value={cfg.secretKey}
                    onChange={(e) => setCfg((c) => ({ ...c, secretKey: e.target.value }))}
                    placeholder="Enter SteadFast Secret-Key"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </label>
                <label className="flex items-center gap-2 pt-1 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={cfg.autoPopupOnConfirm}
                    onChange={(e) => setCfg((c) => ({ ...c, autoPopupOnConfirm: e.target.checked }))}
                    className="h-4 w-4 rounded accent-emerald-600"
                  />
                  অর্ডার Confirm করলেই SteadFast বুকিং পপআপ অটোমেটিক খুলবে
                </label>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveKeys}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  <Save size={13} /> Save Locally
                </button>
              </div>
            </div>
          )}

          {errMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {errMsg}
            </div>
          )}

          {successInfo && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
              <div className="flex items-center gap-2 text-sm font-extrabold">
                <CheckCircle2 size={18} className="text-emerald-600" /> SteadFast পার্সেল বুকিং সফল!
              </div>
              <div className="mt-2 space-y-1 font-mono text-xs">
                {successInfo.consignmentId && <div>Consignment ID: <b>{successInfo.consignmentId}</b></div>}
                {successInfo.trackingCode && <div>Tracking Code: <b>{successInfo.trackingCode}</b></div>}
                {successInfo.trackingUrl && (
                  <a href={successInfo.trackingUrl} target="_blank" rel="noreferrer" className="inline-block pt-1 font-sans font-bold text-emerald-700 underline">
                    Open SteadFast Tracking ↗
                  </a>
                )}
              </div>
            </div>
          )}

          {order && !settingsOnly && !successInfo && (
            <div className="space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-600">Invoice ID *</span>
                  <input
                    value={form.invoice}
                    onChange={(e) => setForm((f) => ({ ...f, invoice: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-600">COD Amount (৳) *</span>
                  <input
                    type="number"
                    min={0}
                    value={form.cod_amount}
                    onChange={(e) => setForm((f) => ({ ...f, cod_amount: Math.max(0, Number(e.target.value) || 0) }))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-bold text-indigo-700"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-600">Recipient Name *</span>
                  <input
                    value={form.recipient_name}
                    onChange={(e) => setForm((f) => ({ ...f, recipient_name: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-600">Recipient Phone (11 digit) *</span>
                  <input
                    value={form.recipient_phone}
                    onChange={(e) => setForm((f) => ({ ...f, recipient_phone: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                </label>
              </div>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-600">Recipient Address *</span>
                <textarea
                  rows={2}
                  value={form.recipient_address}
                  onChange={(e) => setForm((f) => ({ ...f, recipient_address: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-600">Item Description</span>
                <input
                  value={form.item_description}
                  onChange={(e) => setForm((f) => ({ ...f, item_description: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-600">Delivery Note</span>
                  <input
                    value={form.note}
                    onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
                    placeholder="e.g. Call before delivery"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-600">Delivery Type</span>
                  <select
                    value={form.delivery_type}
                    onChange={(e) => setForm((f) => ({ ...f, delivery_type: Number(e.target.value) === 1 ? 1 : 0 }))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value={0}>Home Delivery (0)</option>
                    <option value={1}>Point / Hub Pickup (1)</option>
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 pt-1 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={markProcessing}
                  onChange={(e) => setMarkProcessing(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-600"
                />
                বুকিং সফল হলে অর্ডারটি অটোমেটিক Processing ধাপে নিয়ে যাও
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            {successInfo ? "Done" : "Close / Skip"}
          </button>
          {order && !settingsOnly && !successInfo && (
            <button
              type="button"
              disabled={busy}
              onClick={handleBook}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              Place Order on SteadFast
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
