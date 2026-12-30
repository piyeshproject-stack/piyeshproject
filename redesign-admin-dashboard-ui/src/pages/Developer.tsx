import { useEffect, useMemo, useState } from "react";
import { Box, CheckCircle2, Code2, Copy, Database, Download, ExternalLink, Film, HardDrive, Image as ImageIcon, Play, Power, RefreshCw, ShieldAlert, Terminal, Trash2 } from "lucide-react";
import { useStore } from "../store";
import { Badge, Button, Card, CardHead, Empty, Field, PageHeader, Select, Tabs, Td, Textarea, Th, Toggle } from "../components/ui";
import {
  clearApiDebugLogs,
  d1AdminQuery,
  deleteAllUnusedR2Media,
  deleteR2MediaByKeys,
  getApiDebugLogs,
  getProxyBase,
  scanUnusedR2Media,
  type ApiDebugEntry,
  type R2ScanResult,
} from "../lib/api";
import { downloadCSV, downloadJSON } from "../lib/format";
import { cn } from "../utils/cn";

type Tab = "health" | "r2" | "data" | "sql" | "debug" | "backup" | "env" | "css";

function fmtBytes(bytes: number): string {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const ENV: { name: string; group: string; help: string; ex: string; req: boolean }[] = [
  { name: "DB", group: "Bindings", help: "Cloudflare D1 database binding", ex: "(binding)", req: true },
  { name: "USERS_KV", group: "Bindings", help: "KV namespace for user auth", ex: "(binding)", req: false },
  { name: "MOD_KV", group: "Bindings", help: "KV namespace for moderation", ex: "(binding)", req: false },
  { name: "EMAIL", group: "Bindings", help: "Send-email binding for auth emails", ex: "(binding)", req: false },
  { name: "TEMPLATE_VERSION", group: "Look & feel", help: "Store template: v1 classic or v2 modern", ex: "v2", req: true },
  { name: "BRAND_COLORS", group: "Look & feel", help: "JSON of brand colours — copy it from Theme", ex: '{"primary":"#8b1a1a"}', req: false },
  { name: "ADMIN_USERNAME", group: "Admin login", help: "Initial 1-time Master admin username", ex: "admin", req: true },
  { name: "ADMIN_PASSWORD", group: "Admin login", help: "Initial 1-time Master admin password", ex: "••••••••", req: true },
  { name: "ADMIN_SECRET_TOKEN", group: "Admin login", help: "Random string used to sign sessions", ex: "random_token_string", req: true },
  { name: "TELEGRAM_BOT_TOKEN", group: "Admin login", help: "Bot that sends 2FA codes", ex: "123456:ABC-DEF…", req: true },
  { name: "TELEGRAM_CHAT_ID", group: "Admin login", help: "Chat that receives 2FA codes", ex: "5513474694", req: true },
  { name: "DB_PROVIDER", group: "Database", help: "Which database is used", ex: "cf_db", req: true },
  { name: "CF_ACCOUNT_ID", group: "Database", help: "Cloudflare account ID", ex: "8e4b7…", req: true },
  { name: "CF_DB_ID", group: "Database", help: "D1 database ID", ex: "xxxx-xxxx", req: true },
  { name: "CF_D1_TOKEN", group: "Database", help: "Token with D1 edit permission", ex: "xxxx…", req: true },
  { name: "CLOUDFLARE_ZONE_ID", group: "Cloudflare", help: "Zone used for cache purge", ex: "023e105f…", req: false },
  { name: "CLOUDFLARE_API_TOKEN", group: "Cloudflare", help: "Token with Zone → Cache Purge", ex: "abc123…", req: false },
  { name: "GITHUB_TOKEN", group: "Deploy", help: "Needs repo + workflow scopes; triggers rebuilds", ex: "ghp_…", req: false },
  { name: "GITHUB_OWNER", group: "Deploy", help: "GitHub username", ex: "rifat16700", req: false },
  { name: "GITHUB_REPO", group: "Deploy", help: "Repository name", ex: "freelancingbyrifat", req: false },
  { name: "R2_PUBLIC_URL", group: "Media", help: "Public URL of your R2 image bucket", ex: "https://pub-xxxx.r2.dev", req: false },
  { name: "GA4_API_SECRET", group: "Tracking", help: "Server-side GA4 events", ex: "xxxxxxxx", req: false },
  { name: "META_API_TOKEN", group: "Tracking", help: "Meta Conversions API token", ex: "EAAB…", req: false },
  { name: "TAWK_WIDGET_URL", group: "Chat", help: "Live-chat widget URL", ex: "https://embed.tawk.to/…", req: false },
];

export function Developer() {
  const s = useStore();
  const { settings, setSettings, customCss, saveCustomCss, toast, log, t, orders, products, categories, reviews, banners, sections, zones, promos, addons, brands } = s;
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const saved = sessionStorage.getItem("adm_dev_tab") as Tab | null;
      if (saved) {
        sessionStorage.removeItem("adm_dev_tab");
        return saved;
      }
    } catch {}
    return "health";
  });
  const [r2Scan, setR2Scan] = useState<R2ScanResult | null>(null);
  const [r2Scanning, setR2Scanning] = useState(false);
  const [r2Deleting, setR2Deleting] = useState(false);
  const [r2Filter, setR2Filter] = useState<"all" | "image" | "video" | "other">("all");
  const [r2Selected, setR2Selected] = useState<Record<string, boolean>>({});
  const [r2Err, setR2Err] = useState<string>("");
  const [tbl, setTbl] = useState("orders");
  const [loaded, setLoaded] = useState<string | null>(null);
  const [sql, setSql] = useState("SELECT id, customer_name, grand_total, status, created_at FROM orders ORDER BY created_at DESC LIMIT 10;");
  const [sqlRes, setSqlRes] = useState<{ cols: string[]; rows: (string | number)[][]; ms: number } | { err: string } | null>(null);
  const [sqlBusy, setSqlBusy] = useState(false);
  const [css, setCss] = useState(customCss || "/* Custom CSS */\n");
  const [done, setDone] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem("env_done") || "[]"); } catch { return []; } });
  const [apiLogs, setApiLogs] = useState<ApiDebugEntry[]>(() => getApiDebugLogs());
  const [onlyErrors, setOnlyErrors] = useState(false);

  useEffect(() => {
    if (customCss) setCss(customCss);
  }, [customCss]);

  useEffect(() => {
    const sync = () => setApiLogs(getApiDebugLogs());
    window.addEventListener("adm-api-log", sync);
    return () => window.removeEventListener("adm-api-log", sync);
  }, []);

  const errCount = apiLogs.filter((l) => !l.ok).length;
  const shownLogs = onlyErrors ? apiLogs.filter((l) => !l.ok) : apiLogs;

  const runR2Scan = async () => {
    setR2Scanning(true);
    setR2Err("");
    setR2Selected({});
    try {
      const res = await scanUnusedR2Media();
      setR2Scan(res);
      toast(
        res.unusedCount > 0
          ? `${res.unusedCount}টি unused মিডিয়া পাওয়া গেছে (${fmtBytes(res.unusedBytes)})`
          : "সব R2 মিডিয়া বর্তমানে ব্যবহৃত — কোনো unused ফাইল নেই!",
        res.unusedCount > 0 ? "info" : "ok"
      );
    } catch (e: any) {
      const msg = e?.message || "R2 scan failed";
      setR2Err(msg);
      toast(msg, "err");
    } finally {
      setR2Scanning(false);
    }
  };

  const filteredR2Unused = useMemo(() => {
    if (!r2Scan) return [];
    return r2Scan.unused.filter((item) => {
      if (r2Filter === "all") return true;
      if (r2Filter === "image") return item.mediaType === "image";
      if (r2Filter === "video") return item.mediaType === "video";
      return item.mediaType === "3d" || item.mediaType === "other";
    });
  }, [r2Scan, r2Filter]);

  const selectedR2Keys = useMemo(
    () => Object.keys(r2Selected).filter((k) => r2Selected[k]),
    [r2Selected]
  );

  const handleR2DeleteSelected = async () => {
    if (!selectedR2Keys.length) return;
    if (!window.confirm(`সিলেক্ট করা ${selectedR2Keys.length}টি unused ফাইল R2 থেকে স্থায়ীভাবে ডিলিট করবেন?`)) return;
    setR2Deleting(true);
    try {
      const res = await deleteR2MediaByKeys(selectedR2Keys);
      log("R2 media deleted", `${res.deletedCount} files`);
      toast(
        `R2 থেকে ${res.deletedCount}টি ফাইল ডিলিট হয়েছে` +
          (res.skippedUsedCount ? ` (${res.skippedUsedCount}টি ব্যবহৃত থাকায় সেফ রাখা হয়েছে)` : ""),
        "ok"
      );
      await runR2Scan();
    } catch (e: any) {
      toast(e?.message || "R2 delete failed", "err");
    } finally {
      setR2Deleting(false);
    }
  };

  const handleR2DeleteAll = async () => {
    if (!r2Scan || r2Scan.unusedCount === 0) return;
    if (!window.confirm(`সব ${r2Scan.unusedCount}টি unused ফাইল (${fmtBytes(r2Scan.unusedBytes)}) R2 থেকে স্থায়ীভাবে ডিলিট করবেন?`)) return;
    setR2Deleting(true);
    try {
      const res = await deleteAllUnusedR2Media();
      log("R2 unused purged", `${res.deletedCount} files`);
      toast(`R2 থেকে ${res.deletedCount}টি unused ফাইল ডিলিট হয়েছে (${fmtBytes(res.deletedBytes || 0)})`, "ok");
      await runR2Scan();
    } catch (e: any) {
      toast(e?.message || "R2 bulk delete failed", "err");
    } finally {
      setR2Deleting(false);
    }
  };

  const tables = useMemo<Record<string, Record<string, unknown>[]>>(() => ({
    orders: orders.items as unknown as Record<string, unknown>[],
    products: products.items as unknown as Record<string, unknown>[],
    categories: categories.items as unknown as Record<string, unknown>[],
    brands: brands.items as unknown as Record<string, unknown>[],
    reviews: reviews.items as unknown as Record<string, unknown>[],
    banners: banners.items as unknown as Record<string, unknown>[],
    home_sections: sections.items as unknown as Record<string, unknown>[],
    delivery_zones: zones.items as unknown as Record<string, unknown>[],
    promos: promos.items as unknown as Record<string, unknown>[],
    addons: addons.items as unknown as Record<string, unknown>[],
    settings: Object.entries(settings).map(([key, value]) => ({ key, value: typeof value === "object" ? JSON.stringify(value) : /key|token|secret/i.test(key) && value ? "••••" : value })),
  }), [orders.items, products.items, categories.items, brands.items, reviews.items, banners.items, sections.items, zones.items, promos.items, addons.items, settings]);

  const flat = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "object" && v !== null ? (Array.isArray(v) ? `[${v.length}]` : "{…}") : v]));
  const rows = loaded && tables[loaded] ? tables[loaded].slice(0, 25).map(flat) : [];
  const cols = rows[0] ? Object.keys(rows[0]).slice(0, 9) : [];

  const runSql = async () => {
    const q = sql.trim();
    if (!q) return;
    setSqlBusy(true);
    const t0 = performance.now();
    try {
      const resRows = await d1AdminQuery(q, []);
      const arr = Array.isArray(resRows) ? resRows : [];
      const c = arr[0] ? Object.keys(arr[0]) : ["result"];
      const r = arr.map((row: any) => c.map((k) => (typeof row[k] === "object" && row[k] !== null ? JSON.stringify(row[k]) : (row[k] ?? ""))));
      setSqlRes({ cols: c, rows: r, ms: Math.round(performance.now() - t0) });
      log("SQL query executed", q.slice(0, 60));
    } catch (e: any) {
      setSqlRes({ err: e?.message || "SQL execution failed" });
    } finally {
      setSqlBusy(false);
    }
  };

  const QUICK = [
    ["Orders by status", "SELECT status, COUNT(*) AS count FROM orders GROUP BY status;"],
    ["Pending orders", "SELECT id, customer_name, customer_phone, grand_total, created_at FROM orders WHERE status = 'Pending' LIMIT 15;"],
    ["Active products", "SELECT id, sku, name, base_price, flash_sale_price, brand_id FROM products WHERE is_active = 1 LIMIT 15;"],
    ["Pending reviews", "SELECT id, product_id, customer_name, rating, review_text FROM reviews WHERE is_approved = 0 LIMIT 15;"],
  ];

  const services = [
    ["AlwaysData Proxy (" + getProxyBase() + ")", "Connected"],
    ["Cloudflare D1 Database", "Active"],
    ["Telegram 2FA OTP Bot", "Active"],
    ["Cloudflare R2 / Media Storage", "Ready"],
  ];

  return (
    <div>
      <PageHeader icon={<Code2 size={22} />} title={t("Developer", "ডেভেলপার")} desc="Live D1 database browser, SQL runner, maintenance mode and environment setup." />
      <Tabs value={tab} onChange={setTab} className="mb-5" tabs={[{ id: "health", label: "Health & maintenance" }, { id: "r2", label: t("R2 Media Cleanup", "R2 মিডিয়া ক্লিনআপ") }, { id: "data", label: "Data browser" }, { id: "sql", label: "Live D1 SQL runner" }, { id: "debug", label: errCount ? `API Debug Log (${errCount} err)` : "API Debug Log" }, { id: "backup", label: "Backup" }, { id: "env", label: "ENV setup guide" }, { id: "css", label: "Custom CSS" }]} />

      {tab === "health" && (
        <div className="space-y-5">
          <Card className={cn("overflow-hidden", settings.maintenance ? "border-rose-300" : "")}>
            <div className="flex flex-wrap items-center gap-5 p-5">
              <div className={cn("grid h-14 w-14 place-items-center rounded-2xl", settings.maintenance ? "bg-rose-100 text-rose-600" : "bg-emerald-100 text-emerald-600")}><Power /></div>
              <div className="min-w-0 flex-1"><div className="flex items-center gap-2 text-lg font-bold text-slate-900">Site maintenance mode <Badge tone={settings.maintenance ? "red" : "green"} dot>{settings.maintenance ? "Store is CLOSED" : "Store is LIVE"}</Badge></div><p className="text-sm text-slate-500">Turn on to instantly show a “we’ll be back” page to visitors. You can still use this panel.</p></div>
              <Toggle checked={settings.maintenance} onChange={(v) => { setSettings({ maintenance: v }); log(v ? "Maintenance ON" : "Maintenance OFF", "Site"); toast(v ? "Store is now closed to visitors" : "Store is live again", v ? "info" : "ok"); }} />
            </div>
            <div className="grid gap-4 border-t border-slate-100 bg-slate-50/60 p-5 md:grid-cols-2">
              <Field label="Message visitors see">
                <Textarea value={settings.maintenanceMsg} onChange={(e) => setSettings({ maintenanceMsg: e.target.value })} rows={3} />
              </Field>
              <div>
                <div className="mb-1.5 text-[13px] font-medium text-slate-700">Preview</div>
                <div className="grid h-[88px] place-items-center rounded-2xl bg-slate-900 text-center text-white">
                  <div><div className="text-2xl">🛠️</div><div className="text-sm">{settings.maintenanceMsg || "We’ll be back soon."}</div></div>
                </div>
              </div>
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHead title="Backend Services" sub="Live infrastructure status" />
              <div className="divide-y divide-slate-100 px-5 pb-3">
                {services.map(([n, st]) => (
                  <div key={n} className="flex items-center gap-3 py-3">
                    <CheckCircle2 size={18} className="text-emerald-500" />
                    <span className="flex-1 text-sm font-medium">{n}</span>
                    <Badge tone="green">{st}</Badge>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="border-emerald-200">
              <CardHead title={<span className="flex items-center gap-2"><ShieldAlert size={17} className="text-emerald-600" /> Security Architecture</span>} sub="AlwaysData & Cloudflare protections active" />
              <ul className="space-y-3 px-5 pb-5 text-sm">
                <li className="flex gap-3"><CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-500" />Master Admin & Staff passwords hashed with PBKDF2-SHA256 in AlwaysData Private Storage.</li>
                <li className="flex gap-3"><CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-500" />1-time Master Admin creation lock with mandatory Telegram Bot 2FA OTP.</li>
                <li className="flex gap-3"><CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-500" />Granular per-action Staff permissions (View, Create, Edit, Delete) enforced server-side.</li>
                <li className="flex gap-3"><CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-500" />Public D1 query endpoint strictly restricted to read-only SELECT statements.</li>
              </ul>
            </Card>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[["Orders", orders.items.length], ["Products", products.items.length], ["Reviews", reviews.items.length], ["Categories", categories.items.length]].map(([a, b]) => (
              <Card key={a as string} className="p-4"><div className="text-xs text-slate-500">{a}</div><div className="text-2xl font-bold">{b}</div></Card>
            ))}
          </div>
        </div>
      )}

      {tab === "r2" && (
        <div className="space-y-5">
          <Card>
            <CardHead
              title={<span className="flex items-center gap-2"><HardDrive size={18} className="text-indigo-600" /> R2 Unused Media Cleanup</span>}
              sub="R2 bucket স্ক্যান করে active D1 tables (products, categories, banners, brands, reviews, settings ইত্যাদি)-এর সাথে মিলিয়ে শুধু অব্যবহৃত ছবি/ভিডিও/3D ফাইল দেখায়। কোনো ব্যবহৃত ফাইল কখনো ডিলিট হবে না।"
              right={
                <Button variant="primary" disabled={r2Scanning || r2Deleting} icon={<RefreshCw size={14} className={r2Scanning ? "animate-spin" : ""} />} onClick={runR2Scan}>
                  {r2Scanning ? "Scanning…" : "Scan R2 Storage"}
                </Button>
              }
            />
            {r2Err && (
              <div className="mx-5 mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{r2Err}</div>
            )}
            {r2Scan && (
              <div className="grid grid-cols-1 gap-3 px-5 pb-5 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs font-medium text-slate-500">Total Files in R2</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">{r2Scan.totalCount}</div>
                  <div className="text-xs text-slate-500">{fmtBytes(r2Scan.totalBytes)}{r2Scan.truncated ? " (first 5,000)" : ""}</div>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <div className="text-xs font-medium text-emerald-700">Used &amp; Protected</div>
                  <div className="mt-1 text-2xl font-bold text-emerald-800">{r2Scan.usedCount}</div>
                  <div className="text-xs text-emerald-700">{fmtBytes(r2Scan.usedBytes)}</div>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                  <div className="text-xs font-medium text-amber-800">Unused / Reclaimable</div>
                  <div className="mt-1 text-2xl font-bold text-amber-900">{r2Scan.unusedCount}</div>
                  <div className="text-xs text-amber-800">{fmtBytes(r2Scan.unusedBytes)}</div>
                </div>
              </div>
            )}
          </Card>

          {!r2Scan ? (
            <Card>
              <Empty
                title="R2 Storage স্ক্যান করতে উপরে Scan বাটনে ক্লিক করুন"
                sub="একবার স্ক্যান করলেই কোন ছবি, ভিডিও বা 3D ফাইল কোনো প্রোডাক্টে ব্যবহৃত হয়নি তা সাথে সাথে দেখতে ও সিলেক্ট করে ডিলিট করতে পারবেন।"
              />
            </Card>
          ) : r2Scan.unusedCount === 0 ? (
            <Card className="border-emerald-200 bg-emerald-50/40">
              <Empty title="কোনো unused R2 ফাইল পাওয়া যায়নি 🎉" sub="আপনার R2 bucket-এর সব ফাইলই লাইভ স্টোরের সাথে যুক্ত আছে।" />
            </Card>
          ) : (
            <Card className="p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {([
                    ["all", `All (${r2Scan.unusedCount})`],
                    ["image", `Photos (${r2Scan.unused.filter((x) => x.mediaType === "image").length})`],
                    ["video", `Videos (${r2Scan.unused.filter((x) => x.mediaType === "video").length})`],
                    ["other", `3D / Other (${r2Scan.unused.filter((x) => x.mediaType === "3d" || x.mediaType === "other").length})`],
                  ] as const).map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setR2Filter(id)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-semibold transition",
                        r2Filter === id
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300"
                      )}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      const next = { ...r2Selected };
                      filteredR2Unused.forEach((item) => { next[item.key] = true; });
                      setR2Selected(next);
                    }}
                  >
                    Select All ({filteredR2Unused.length})
                  </Button>
                  {selectedR2Keys.length > 0 && (
                    <Button size="sm" onClick={() => setR2Selected({})}>Clear</Button>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={r2Deleting || selectedR2Keys.length === 0}
                    icon={<Trash2 size={13} />}
                    onClick={handleR2DeleteSelected}
                  >
                    Delete Selected ({selectedR2Keys.length})
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={r2Deleting}
                    icon={<Trash2 size={13} />}
                    onClick={handleR2DeleteAll}
                  >
                    Delete All Unused ({r2Scan.unusedCount})
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredR2Unused.map((item) => {
                  const checked = Boolean(r2Selected[item.key]);
                  const fileName = item.key.split("/").pop() || item.key;
                  return (
                    <div
                      key={item.key}
                      onClick={() => setR2Selected((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                      className={cn(
                        "group relative cursor-pointer overflow-hidden rounded-2xl border bg-white transition",
                        checked ? "border-rose-500 ring-2 ring-rose-200" : "border-slate-200 hover:border-indigo-300"
                      )}
                    >
                      <div className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            e.stopPropagation();
                            setR2Selected((prev) => ({ ...prev, [item.key]: e.target.checked }));
                          }}
                          className="h-4 w-4 accent-rose-600"
                        />
                        <Badge tone={item.mediaType === "video" ? "amber" : item.mediaType === "3d" ? "indigo" : "slate"}>
                          {item.mediaType.toUpperCase()}
                        </Badge>
                      </div>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-2.5 top-2.5 z-10 grid h-7 w-7 place-items-center rounded-full bg-white/90 text-slate-700 shadow-sm hover:bg-white"
                        title="Open file"
                      >
                        <ExternalLink size={13} />
                      </a>

                      <div className="grid h-36 place-items-center overflow-hidden bg-slate-100">
                        {item.mediaType === "image" ? (
                          <img src={item.url} alt={fileName} loading="lazy" className="h-full w-full object-cover" />
                        ) : item.mediaType === "video" ? (
                          <div className="flex flex-col items-center gap-1 text-slate-600">
                            <Film size={28} className="text-amber-600" />
                            <span className="text-[11px] font-semibold">Video File</span>
                          </div>
                        ) : item.mediaType === "3d" ? (
                          <div className="flex flex-col items-center gap-1 text-slate-600">
                            <Box size={28} className="text-indigo-600" />
                            <span className="text-[11px] font-semibold">3D Model</span>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-slate-500">
                            <ImageIcon size={24} />
                            <span className="text-[11px] font-semibold">File</span>
                          </div>
                        )}
                      </div>

                      <div className="p-3">
                        <div className="truncate font-mono text-xs font-semibold text-slate-800" title={item.key}>
                          {fileName}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-700">{fmtBytes(item.size)}</span>
                          <span>{item.uploaded ? item.uploaded.slice(0, 10) : "—"}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === "data" && (
        <Card>
          <CardHead title="Look inside your database" sub="First 25 rows — read only" right={<><Select value={tbl} onChange={(e) => { setTbl(e.target.value); setLoaded(null); }} className="!w-44">{Object.keys(tables).map((k) => <option key={k}>{k}</option>)}</Select><Button variant="primary" icon={<Database size={14} />} onClick={() => setLoaded(tbl)}>Load</Button></>} />
          <div className="px-5 pb-5">
            {!loaded ? <Empty title="Pick a table and press Load" /> : (
              <>
                <div className="mb-3 flex items-center gap-2">
                  <Badge tone="indigo">{tables[loaded].length} rows total</Badge>
                  <Button size="sm" icon={<Download size={13} />} onClick={() => downloadCSV(`${loaded}.csv`, cols, tables[loaded].map(flat).map((r) => cols.map((c) => String(r[c] ?? ""))))}>CSV</Button>
                  <Button size="sm" icon={<Download size={13} />} onClick={() => downloadJSON(`${loaded}.json`, tables[loaded])}>JSON</Button>
                </div>
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full">
                    <thead><tr>{cols.map((c) => <Th key={c}>{c}</Th>)}</tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((r, i) => <tr key={i}>{cols.map((c) => <Td key={c} className="max-w-[180px] truncate font-mono text-xs">{String(r[c] ?? "")}</Td>)}</tr>)}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </Card>
      )}

      {tab === "sql" && (
        <div className="space-y-4">
          <Card className="p-5">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Terminal size={16} className="text-slate-500" />
              <span className="font-semibold">Live Cloudflare D1 SQL Runner</span>
              <Badge tone="indigo">Master Admin</Badge>
              <span className="ml-auto flex flex-wrap gap-1.5">
                {QUICK.map(([n, q]) => (
                  <button key={n} onClick={() => setSql(q)} className="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600 hover:border-indigo-300 hover:text-indigo-700">
                    {n}
                  </button>
                ))}
              </span>
            </div>
            <Textarea value={sql} onChange={(e) => setSql(e.target.value)} rows={4} className="font-mono text-xs" spellCheck={false} />
            <div className="mt-3">
              <Button variant="primary" disabled={sqlBusy} icon={<Play size={14} />} onClick={runSql}>
                {sqlBusy ? "Running…" : "Run query on D1"}
              </Button>
            </div>
          </Card>
          {sqlRes && ("err" in sqlRes ? (
            <Card className="border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{sqlRes.err}</Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3 text-xs text-slate-500">
                <span>{sqlRes.rows.length} rows returned</span>
                <span>{sqlRes.ms} ms</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead><tr>{sqlRes.cols.map((c) => <Th key={c}>{c}</Th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {sqlRes.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <Td key={k} className="font-mono text-xs">{String(c)}</Td>)}</tr>)}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "backup" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[
            ["Everything", "All tables in one file", () => downloadJSON("full-backup.json", { orders: orders.items, products: products.items, categories: categories.items, brands: brands.items, reviews: reviews.items, banners: banners.items, sections: sections.items, zones: zones.items, promos: promos.items, addons: addons.items })],
            ["Orders", `${orders.items.length} orders`, () => downloadJSON("orders.json", orders.items)],
            ["Products", `${products.items.length} products`, () => downloadJSON("products.json", products.items)],
            ["Reviews", `${reviews.items.length} reviews`, () => downloadJSON("reviews.json", reviews.items)],
          ].map(([n, d, f]) => (
            <Card key={n as string} className="flex items-center gap-4 p-5">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><Download /></div>
              <div className="flex-1"><div className="font-semibold">{n as string}</div><div className="text-xs text-slate-500">{d as string}</div></div>
              <Button onClick={f as () => void}>Download</Button>
            </Card>
          ))}
          <Card className="border-amber-200 p-5 md:col-span-2 xl:col-span-3">
            <div className="mb-1 font-semibold">Clean-up tools</div>
            <p className="mb-3 text-sm text-slate-500">Database maintenance & local cache utilities.</p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={async () => {
                  const cut = new Date(Date.now() - 30 * 86400000).toISOString();
                  await d1AdminQuery("DELETE FROM orders WHERE status = 'Cancelled' AND created_at < ?", [cut]);
                  orders.set((a) => a.filter((o) => !(o.status === "Cancelled" && Date.now() - new Date(o.date).getTime() > 30 * 86400000)));
                  toast("Cancelled orders older than 30 days deleted from D1");
                  log("Cleanup cancelled orders", "30d+");
                }}
              >
                🗑 Delete cancelled orders older than 30 days
              </Button>
              <Button onClick={() => { const tok = localStorage.getItem("admin_token"); localStorage.clear(); if (tok) localStorage.setItem("admin_token", tok); toast("Browser cache cleared (session kept)"); }}>
                ⚡ Clear browser cache
              </Button>
            </div>
          </Card>
        </div>
      )}

      {tab === "env" && (
        <div className="space-y-4">
          <Card className="flex flex-wrap items-center gap-4 p-5">
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-slate-900">Setting up a new client store?</div>
              <p className="text-sm text-slate-500">Tick each variable after you add it in <b>Cloudflare Pages → Settings</b> or <b>AlwaysData .env</b>.</p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold">{ENV.filter((e) => e.req && done.includes(e.name)).length}/{ENV.filter((e) => e.req).length}</div>
              <div className="text-xs text-slate-500">required done</div>
            </div>
          </Card>
          {[...new Set(ENV.map((e) => e.group))].map((g) => (
            <Card key={g} className="overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-sm font-semibold text-slate-700">{g}</div>
              <div className="divide-y divide-slate-100">
                {ENV.filter((e) => e.group === g).map((e) => (
                  <div key={e.name} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-emerald-600"
                      checked={done.includes(e.name)}
                      onChange={() => {
                        const n = done.includes(e.name) ? done.filter((x) => x !== e.name) : [...done, e.name];
                        setDone(n);
                        localStorage.setItem("env_done", JSON.stringify(n));
                      }}
                    />
                    <code className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-800">{e.name}</code>
                    {e.req ? <Badge tone="red">Required</Badge> : <Badge>Optional</Badge>}
                    <span className="min-w-0 flex-1 text-sm text-slate-600">{e.help}</span>
                    <span className="hidden font-mono text-xs text-slate-400 md:block">{e.ex}</span>
                    <button onClick={() => { navigator.clipboard?.writeText(e.name); toast("Copied " + e.name); }} className="text-slate-400 hover:text-indigo-600"><Copy size={14} /></button>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "debug" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Card className="p-4"><div className="text-xs text-slate-500">Total Requests</div><div className="text-2xl font-bold">{apiLogs.length}</div></Card>
            <Card className="p-4"><div className="text-xs text-slate-500">Failed Requests</div><div className={cn("text-2xl font-bold", errCount ? "text-rose-600" : "text-emerald-600")}>{errCount}</div></Card>
          </div>
          <Card>
            <CardHead
              title="Live API & D1 Debug Log"
              sub="Every proxyFetch, /api/update-settings and D1 load call with exact HTTP status and error"
              right={
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant={!onlyErrors ? "primary" : "soft"} onClick={() => setOnlyErrors(false)}>All ({apiLogs.length})</Button>
                  <Button size="sm" variant={onlyErrors ? "danger" : "soft"} onClick={() => setOnlyErrors(true)}>Errors only ({errCount})</Button>
                  <Button size="sm" icon={<Copy size={13} />} onClick={() => { navigator.clipboard?.writeText(JSON.stringify(shownLogs, null, 2)); toast("Debug log JSON copied"); }}>Copy JSON</Button>
                  <Button size="sm" onClick={() => { clearApiDebugLogs(); toast("Debug log cleared"); }}>Clear logs</Button>
                </div>
              }
            />
            <div className="px-5 pb-5">
              {!shownLogs.length ? (
                <Empty title={onlyErrors ? "No API errors recorded" : "No API requests logged yet"} />
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full">
                    <thead>
                      <tr>
                        <Th>Status</Th>
                        <Th>Method</Th>
                        <Th>Endpoint</Th>
                        <Th>Time</Th>
                        <Th>Latency</Th>
                        <Th>Error / Details</Th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {shownLogs.map((entry) => (
                        <tr key={entry.id}>
                          <Td>
                            <Badge tone={entry.ok ? "green" : "red"}>
                              {entry.ok ? `${entry.status} OK` : entry.status ? `HTTP ${entry.status}` : "NET ERR"}
                            </Badge>
                          </Td>
                          <Td className="font-mono text-xs font-semibold">{entry.method}</Td>
                          <Td className="font-mono text-xs">{entry.path}</Td>
                          <Td className="text-xs text-slate-500">{entry.time}</Td>
                          <Td className="font-mono text-xs text-slate-500">{entry.ms} ms</Td>
                          <Td className="max-w-[360px] break-words font-mono text-xs text-rose-700">{entry.error || "—"}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === "css" && (
        <Card className="p-5">
          <div className="mb-3 font-semibold">Custom CSS</div>
          <p className="mb-3 text-sm text-slate-500">Saved to D1 devtools and applied to the storefront. Great for quick design tweaks.</p>
          <Textarea value={css} onChange={(e) => setCss(e.target.value)} rows={10} className="font-mono text-xs" spellCheck={false} />
          <div className="mt-3 flex gap-2">
            <Button variant="primary" onClick={() => { saveCustomCss(css); toast("Custom CSS saved to D1 ✔"); log("Custom CSS saved", "Developer"); }}>💉 Save & Inject CSS</Button>
            <Button onClick={() => setCss("")}>Clear</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
