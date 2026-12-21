import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Database,
  Info,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Phone,
  RefreshCw,
  Route,
  Save,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  X,
} from "lucide-react";
import type { FraudReport, Order } from "../types";
import {
  fetchFraudEnvStatus,
  fetchLiveFraudReport,
  getCachedReport,
  getManualFraudKeys,
  getRiskTagStyle,
  hasAnyManualFraudKey,
  isRiskyCondition,
  normalizeBDPhone,
  saveManualFraudKeys,
  toBnDigits,
  type FraudEnvStatus,
  type ManualFraudKeys,
} from "../lib/fraudRules";
import { cn } from "../utils/cn";

interface FraudCheckModalProps {
  order: Order | null;
  initialMode: "check" | "details";
  sitePreviousSuccessCount: number;
  canEdit: boolean;
  onClose: () => void;
  onSaveResult: (orderId: string, report: FraudReport) => void;
  onConfirmOrder: (order: Order, ignoredRisk: boolean) => void;
  onCancelOrder: (order: Order, reason: string) => void;
}

function formatTimeBn(iso?: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("bn-BD", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

export function FraudCheckModal({
  order,
  initialMode,
  sitePreviousSuccessCount,
  canEdit,
  onClose,
  onSaveResult,
  onConfirmOrder,
  onCancelOrder,
}: FraudCheckModalProps) {
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<FraudReport | null>(null);
  const [cachePrompt, setCachePrompt] = useState<FraudReport | null>(null);
  const [envStatus, setEnvStatus] = useState<FraudEnvStatus | null>(null);
  const [showKeyPanel, setShowKeyPanel] = useState(false);
  const [keyDraft, setKeyDraft] = useState<ManualFraudKeys>(() => getManualFraudKeys());
  const [attemptedProviders, setAttemptedProviders] = useState<{ provider: string; ok: boolean; error?: string }[]>([]);
  const [errorDetail, setErrorDetail] = useState<string>("");

  const runLive = async (
    target: Order,
    statusOverride?: FraudEnvStatus | null,
    keysOverride?: ManualFraudKeys | null
  ) => {
    setCachePrompt(null);
    setErrorDetail("");
    setLoading(true);
    try {
      const fresh = await fetchLiveFraudReport(
        target.customerPhone,
        Number(target.grand || 0) || null,
        sitePreviousSuccessCount,
        statusOverride ?? envStatus,
        keysOverride
      );
      setAttemptedProviders(fresh.attemptedProviders || []);
      if (fresh.errorDetail) setErrorDetail(fresh.errorDetail);
      if (fresh.needsApiKey) {
        setShowKeyPanel(true);
        setReport(null);
        return;
      }
      setReport(fresh);
      if (!fresh.adminUnauthorized && fresh.primaryCondition.group !== 1) {
        onSaveResult(target.id, fresh);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!order) {
      setReport(null);
      setCachePrompt(null);
      setShowKeyPanel(false);
      setAttemptedProviders([]);
      setErrorDetail("");
      setLoading(false);
      return;
    }

    let cancelled = false;
    setKeyDraft(getManualFraudKeys());

    const init = async () => {
      const status = await fetchFraudEnvStatus();
      if (cancelled) return;
      setEnvStatus(status);

      if (initialMode === "details" && order.fraudCheck) {
        setReport(order.fraudCheck);
        setCachePrompt(null);
        setShowKeyPanel(false);
        setLoading(false);
        return;
      }

      // Check 24h cache first before hitting API
      const cached = getCachedReport(order.customerPhone);
      if (cached) {
        setReport(order.fraudCheck || null);
        setCachePrompt(cached);
        setShowKeyPanel(false);
        setLoading(false);
        return;
      }

      // If no ENV key and no manual fallback key saved, open inline API key setup panel
      if (!status.hasAnyEnvKey && !hasAnyManualFraudKey()) {
        setReport(null);
        setShowKeyPanel(true);
        setLoading(false);
        return;
      }

      await runLive(order, status);
    };

    init();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id, initialMode]);

  if (!order) return null;

  const cleanPhone = normalizeBDPhone(order.customerPhone);
  const cond = report?.primaryCondition;
  const overall = report?.overall;
  const style = getRiskTagStyle(cond?.riskLevel, cond?.color);
  const risky = isRiskyCondition(cond?.riskLevel);
  const canAct = canEdit && order.status !== "Cancelled" && order.status !== "Delivered";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
                <ShieldAlert size={16} />
              </span>
              <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
                Fraud Check — {order.id}
              </h2>
              {cond && (
                <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold", style.pill)}>
                  {style.labelEn}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {order.customerName} · <span className="font-mono font-semibold text-slate-700">{order.customerPhone}</span> · ৳{Math.round(order.grand || 0).toLocaleString()}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowKeyPanel((v) => !v)}
              className={cn(
                "inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition",
                showKeyPanel
                  ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              )}
              title="Configure fallback API keys if Cloudflare ENV keys are missing"
            >
              <KeyRound size={13} /> API Keys
            </button>
            {report && !loading && (
              <button
                type="button"
                onClick={() => runLive(order)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                title="Re-check live via server failover chain"
              >
                <RefreshCw size={13} /> Live Re-check
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Manual Provider API Key Panel (Fallback when Cloudflare ENV keys are missing) */}
          {showKeyPanel && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Provider API Keys (Failover Chain)</h3>
                  <p className="text-[11px] text-slate-600">
                    Cloudflare ENV-এ সেট করা কীগুলো হাইড ও সিকিউরড থাকে। ENV-এ না থাকলে নিচে ম্যানুয়ালি দিন।
                  </p>
                </div>
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700">Admin Only</span>
              </div>

              <div className="mt-3 space-y-2.5">
                {([
                  { id: "bdcourier", label: "1. BD Courier (Primary / Default)" },
                  { id: "fraudbd", label: "2. FraudBD (Fallback 1)" },
                  { id: "hoorin", label: "3. Hoorin (Fallback 2)" },
                ] as const).map((prov) => {
                  const envOn = Boolean(envStatus?.envConfigured?.[prov.id]);
                  return (
                    <div key={prov.id} className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-xs font-bold text-slate-800">{prov.label}</span>
                      {envOn ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                          <Lock size={12} /> Cloudflare ENV Active (Hidden)
                        </span>
                      ) : (
                        <input
                          type="password"
                          value={keyDraft[prov.id] || ""}
                          onChange={(e) => setKeyDraft((d) => ({ ...d, [prov.id]: e.target.value }))}
                          placeholder={`Enter ${prov.id} API key (optional fallback)`}
                          className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none sm:w-72"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    saveManualFraudKeys(keyDraft);
                    setShowKeyPanel(false);
                    runLive(order, envStatus, keyDraft);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  <Save size={13} /> Save &amp; Run Check
                </button>
              </div>
            </div>
          )}

          {/* 24h Cache Prompt (#7 CACHE_FRESH_HIT) */}
          {cachePrompt && !loading && (
            <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-4">
              <div className="flex items-start gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-600 text-white">
                  <Database size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">ক্যাশড ডেটা পাওয়া গেছে</h3>
                    <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-700">CACHE_FRESH_HIT</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-700">
                    <span className="font-mono font-bold">{cachePrompt.phone}</span> নম্বরটি গত ২৪ ঘণ্টার মধ্যে চেক করা হয়েছিল ({formatTimeBn(cachePrompt.checkedAt)})।
                    আগের রেজাল্ট: <b>{cachePrompt.primaryCondition.labelBn}</b>
                    {cachePrompt.overall.successRate !== null ? ` (${cachePrompt.overall.successRate}% সাকসেস)` : ""}।
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setReport(cachePrompt);
                        setCachePrompt(null);
                        onSaveResult(order.id, cachePrompt);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 size={14} /> না, আগের ডাটা দেখুন
                    </button>
                    <button
                      type="button"
                      onClick={() => runLive(order)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                    >
                      <RefreshCw size={14} /> হ্যাঁ, আবার সার্চ করুন
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Loading State */}
          {loading && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 py-14 text-center">
              <Loader2 size={28} className="animate-spin text-indigo-600" />
              <div className="mt-3 text-sm font-bold text-slate-800">সিকিউর সার্ভার দিয়ে যাচাই হচ্ছে…</div>
              <div className="mt-1 text-xs text-slate-500">BD Courier → FraudBD → Hoorin (অটো ফলব্যাক চেইন)</div>
            </div>
          )}

          {/* Full Count-Free Fraud Report */}
          {report && cond && overall && !loading && (
            <>
              {/* Hero Card */}
              <div className={cn("rounded-2xl border p-4 shadow-sm", style.panel)}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase", style.pill)}>
                    #{cond.id} · {cond.code}
                  </span>
                  <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                    {overall.customerType === "old" ? "পুরাতন কাস্টমার" : "নতুন কাস্টমার"}
                  </span>
                  {overall.primaryBand && (
                    <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                      {overall.primaryBand} BAND
                    </span>
                  )}
                  <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold", report.fromCache ? "bg-blue-100 text-blue-700" : "bg-emerald-100 text-emerald-700")}>
                    {report.fromCache ? "ক্যাশড (<24h)" : "লাইভ ডেটা"}
                  </span>
                </div>

                <h3 className="mt-2.5 text-lg font-extrabold text-slate-900">{cond.labelBn}</h3>
                <p className="mt-0.5 text-xs text-slate-700">{overall.calculationNoteBn}</p>
                {errorDetail && (
                  <p className="mt-1.5 rounded-lg border border-rose-200 bg-white/80 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-rose-700">
                    Detail: {errorDetail}
                  </p>
                )}
                {attemptedProviders.some((p) => !p.ok) && (
                  <div className="mt-1.5 space-y-1 text-[11px] font-mono text-slate-600">
                    {attemptedProviders.map((p, idx) => (
                      <div key={idx}>
                        • {p.provider}: {p.ok ? "OK" : (p.error || "failed")}
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-black/10 bg-white/85 p-3">
                  {risky ? (
                    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-rose-600" />
                  ) : (
                    <ShieldCheck size={18} className="mt-0.5 shrink-0 text-emerald-600" />
                  )}
                  <div className="text-xs leading-relaxed text-slate-800">
                    <div className="font-bold uppercase tracking-wide text-slate-500">করণীয় কাজ</div>
                    <div className="mt-0.5 font-semibold">{cond.actionBn}</div>
                  </div>
                </div>
              </div>

              {/* Count-free Overall Rate Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">সাকসেস রেট</div>
                  <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-600">
                    {overall.successRate !== null ? `${overall.successRate}%` : "N/A"}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">রিটার্ন রেট</div>
                  <div className="mt-1 font-mono text-2xl font-extrabold text-rose-600">
                    {overall.customerType === "old" && overall.returnRate !== null ? `${overall.returnRate}%` : "—"}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">সক্রিয় কুরিয়ার</div>
                  <div className="mt-1 font-mono text-2xl font-extrabold text-slate-800">
                    {toBnDigits(overall.activeCourierCount)}টি
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">ফ্রড অভিযোগ</div>
                  <div className={cn("mt-1 font-mono text-2xl font-extrabold", report.reports?.length ? "text-rose-600" : "text-emerald-600")}>
                    {report.reports?.length ? `${toBnDigits(report.reports.length)}টি` : "নেই"}
                  </div>
                </div>
              </div>

              {/* Routing Tags (#49–#55) */}
              {report.routingTags && report.routingTags.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    <Route size={13} /> কুরিয়ার রাউটিং পরামর্শ
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {report.routingTags.map((rt) => (
                      <div key={rt.code} className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs text-indigo-900">
                        <b>#{rt.id} {rt.labelBn}</b> — {rt.actionBn}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Companion Flags (#6, #10, #59) */}
              {report.flags && report.flags.length > 0 && (
                <div className="space-y-1.5">
                  {report.flags.map((fl) => (
                    <div key={fl.code} className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <Info size={14} className="mt-0.5 shrink-0 text-amber-600" />
                      <div>
                        <b>#{fl.id} {fl.labelBn}</b>
                        {fl.worstCourierName ? ` (সর্বনিম্ন: ${fl.worstCourierName} ${fl.worstRate}%)` : ""} — {fl.actionBn}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 7-Courier Breakdown (Count-Free!) */}
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">৭টি কুরিয়ারের আলাদা রেট (পার্সেল সংখ্যা গোপন)</h4>
                  <span className="font-mono text-[10px] text-slate-400">
                    Served by <b className="text-slate-600">{report.providerName}</b>
                    {attemptedProviders.length > 1 ? ` (Failover ×${attemptedProviders.length})` : ""} · {formatTimeBn(report.checkedAt)}
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {report.couriers.map((c) => {
                    const active = c.status === "ACTIVE" && c.successRate !== null;
                    return (
                      <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-bold text-slate-900">{c.name}</div>
                            <div className="mt-0.5 flex flex-wrap gap-1">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{c.rateSourceLabelBn}</span>
                              {c.band && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-800">{c.band}</span>}
                            </div>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-2 py-0.5 font-mono text-xs font-bold",
                              !active
                                ? "bg-slate-100 text-slate-500"
                                : (c.successRate || 0) >= 80
                                  ? "bg-emerald-100 text-emerald-700"
                                  : (c.successRate || 0) >= 50
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-rose-100 text-rose-700"
                            )}
                          >
                            {active ? `${c.successRate}%` : c.status === "OFFLINE" ? "অফলাইন" : c.status === "BAND_ONLY" ? "ব্যান্ড" : "N/A"}
                          </span>
                        </div>
                        {active ? (
                          <div className="mt-2.5 space-y-1">
                            <div className="flex justify-between font-mono text-[11px]">
                              <span className="font-bold text-emerald-600">সফল {c.successRate}%</span>
                              <span className="font-bold text-rose-600">রিটার্ন {c.returnRate}%</span>
                            </div>
                            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                              <div className="h-full bg-emerald-500" style={{ width: `${c.successRate}%` }} />
                              <div className="h-full bg-rose-500" style={{ width: `${c.returnRate}%` }} />
                            </div>
                          </div>
                        ) : (
                          <div className="mt-2.5 text-[11px] text-slate-400">
                            {c.status === "OFFLINE" ? "রেসপন্স আসেনি" : c.status === "BAND_ONLY" ? "রেট অজানা" : "কোনো হিস্ট্রি নেই"}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Merchant Fraud Reports */}
              {report.reports && report.reports.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5">
                  <div className="text-xs font-bold text-rose-800">
                    অন্যান্য মার্চেন্টদের ফ্রড অভিযোগ ({toBnDigits(report.reports.length)}টি)
                  </div>
                  {report.reports.map((r: any, idx: number) => (
                    <div key={idx} className="rounded-xl border border-rose-200 bg-white p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-rose-900">{r.name || "মার্চেন্ট"}</span>
                        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">{r.courierName || "Report"}</span>
                      </div>
                      <p className="mt-1 text-slate-700">{r.details || "বিবরণ নেই"}</p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Decision Footer Gate */}
        {canAct && report && cond && !loading && (
          <div className="border-t border-slate-200 bg-slate-50 px-5 py-3.5">
            {risky ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onCancelOrder(order, `Fraud risk: #${cond.id} ${cond.labelBn}`);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-700"
                >
                  <Ban size={14} /> Cancel Order
                  <span className="rounded bg-white/25 px-1.5 py-0.5 text-[9px] font-extrabold uppercase">Recommended</span>
                </button>

                <a
                  href={`tel:${cleanPhone}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                >
                  <Phone size={14} /> Call Customer
                  <span className="rounded bg-white/25 px-1.5 py-0.5 text-[9px] font-extrabold uppercase">Recommended</span>
                </a>

                <a
                  href={`https://wa.me/88${cleanPhone}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <MessageCircle size={14} /> WhatsApp
                </a>

                <button
                  type="button"
                  onClick={() => {
                    onConfirmOrder(order, true);
                    onClose();
                  }}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                  title="Proceed anyway even though fraud risk was detected"
                >
                  <ShieldX size={14} /> Ignore &amp; Confirm
                  <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-950">Not Recommended</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onConfirmOrder(order, false);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  <CheckCircle2 size={14} /> Confirm Order
                  <span className="rounded bg-white/25 px-1.5 py-0.5 text-[9px] font-extrabold uppercase">Recommended</span>
                </button>

                <a
                  href={`tel:${cleanPhone}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  <Phone size={14} /> Call
                </a>

                <a
                  href={`https://wa.me/88${cleanPhone}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <MessageCircle size={14} /> WhatsApp
                </a>

                <button
                  type="button"
                  onClick={() => {
                    onCancelOrder(order, `Admin cancelled after fraud review: ${cond.labelBn}`);
                    onClose();
                  }}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50"
                >
                  <Ban size={14} /> Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
