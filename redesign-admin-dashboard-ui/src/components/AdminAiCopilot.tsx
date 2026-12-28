import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, Check, Mic, MicOff, Phone, PhoneOff, Send, ShieldCheck, Sparkles, Square, Wrench, X,
} from "lucide-react";
import { useStore } from "../store";
import { ALL_NAV } from "../nav";
import { hasFeature } from "../lib/features";
import {
  ADMIN_DEEP_MODEL,
  ADMIN_LIVE_MODEL,
  buildAdminBrainPrompt,
  GeminiLiveSession,
  runGemini4LiveTask,
} from "../lib/adminAi";
import {
  ADMIN_AI_TOOL_DECLARATIONS,
  ADMIN_SAFETY_PROMPT,
  createAdminToolExecutor,
  executeApprovedProposal,
  type PendingAiProposal,
} from "../lib/adminAiTools";
import { getPageMasterBlueprint } from "../lib/pageMasterKnowledge";
import { cn } from "../utils/cn";

export interface OpenCopilotPayload {
  mode?: "deep" | "live";
  prompt?: string;
  autoRun?: boolean;
}

export function openAdminLiveCall(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("rx-open-admin-live"));
}

export function openAdminAiCopilot(payload?: OpenCopilotPayload): void {
  if (typeof window === "undefined") return;
  if (payload?.mode === "live") {
    openAdminLiveCall();
    return;
  }
  window.dispatchEvent(new CustomEvent("rx-open-admin-ai", { detail: payload || {} }));
}

interface ChatMsg {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  model?: string;
  tools?: string[];
}

const PAGE_PROMPTS: Record<string, string[]> = {
  "/dashboard": [
    "আজকের স্টোরের পূর্ণাঙ্গ ব্রিফিং দাও",
    "কোন কাজগুলো এখন সবচেয়ে জরুরি?",
    "গত ৩০ দিনের বিক্রির ট্রেন্ড বিশ্লেষণ করো",
  ],
  "/orders": [
    "পেন্ডিং ও ২৪ ঘণ্টা+ পুরোনো অর্ডারগুলো ট্রায়াজ করো",
    "হাই-রিস্ক ফ্রড অর্ডারগুলোর তালিকা দাও",
    "কোন জেলায় সবচেয়ে বেশি অর্ডার ক্যান্সেল হচ্ছে?",
  ],
  "/products": [
    "লো-স্টক প্রোডাক্টগুলোর তালিকা দাও",
    "কোন প্রোডাক্টে মার্জিন সবচেয়ে কম?",
    "ফ্ল্যাশ ডিলে থাকা প্রোডাক্টগুলো দেখাও",
  ],
  "/insights": [
    "গত ৩০ দিনে কোন ক্যাটাগরিতে লাভ সবচেয়ে বেশি?",
    "পেমেন্ট মেথড অনুযায়ী অর্ডার ও ক্যান্সেল রেট দেখাও",
    "সবচেয়ে বেশি বিক্রি হওয়া ১০টি প্রোডাক্ট দাও",
  ],
  "/customers": [
    "At risk কাস্টমার কারা? উইন-ব্যাক প্ল্যান দাও",
    "টপ ১০ VIP কাস্টমার দেখাও",
    "নতুন কাস্টমারের জন্য একটি WhatsApp মেসেজ ড্রাফট করো",
  ],
  "/promos": [
    "Repeat-customer reward কনফিগারেশন খোলো ও বুঝিয়ে দাও",
    "নতুন একটি প্রোমো কোড তৈরি করো",
    "কুপন ব্যবহারে মোট কত ছাড় দেওয়া হয়েছে?",
  ],
};

function ProposalCards({
  proposals,
  onApprove,
  onCancel,
}: {
  proposals: PendingAiProposal[];
  onApprove: (p: PendingAiProposal) => void;
  onCancel: (id: string) => void;
}) {
  const pending = proposals.filter((p) => p.status === "pending");
  if (!pending.length) return null;
  return (
    <>
      {pending.map((p) => (
        <div key={p.id} className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-slate-800 shadow-sm dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-slate-100">
          <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
            <AlertTriangle size={14} />
            <span>অ্যাপ্রুভাল দরকার</span>
          </div>
          <div className="mt-1 text-[13px] font-bold">{p.title}</div>
          <div className="mt-0.5 text-slate-600 dark:text-slate-300">{p.summary}</div>
          {p.warning && <div className="mt-1.5 rounded-lg bg-rose-100 px-2 py-1 text-[11px] font-semibold text-rose-700">{p.warning}</div>}
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={() => onApprove(p)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <Check size={14} /> Approve
            </button>
            <button
              type="button"
              onClick={() => onCancel(p.id)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
          </div>
        </div>
      ))}
    </>
  );
}

/**
 * Independent Global Live Call Dock (`gemini-3.8-live` ONLY).
 * Renders as a desktop split-screen right rail so the main admin page shifts left
 * and NOTHING (including page buttons and Page Deep AI) is covered behind it.
 */
export function AdminLiveCallDock({
  path,
  open,
  onOpenChange,
}: {
  path: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const store = useStore();
  const isDark = store.themeMode === "dark";
  const aiEnabled = hasFeature("aig") || hasFeature("aic") || hasFeature("aiv");

  // Always point to the latest hydrated store so open WS tool calls never read stale empty arrays.
  const storeRef = useRef(store);
  storeRef.current = store;

  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [proposals, setProposals] = useState<PendingAiProposal[]>([]);
  const [callState, setCallState] = useState<"idle" | "connecting" | "ready" | "listening" | "speaking" | "error">("idle");
  const [callDetail, setCallDetail] = useState("");
  const [micOn, setMicOn] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");

  const liveRef = useRef<GeminiLiveSession | null>(null);
  const prevLoadingRef = useRef(store.loading);
  const endRef = useRef<HTMLDivElement | null>(null);

  const currentNav = useMemo(() => ALL_NAV.find((n) => path.startsWith(n.path)), [path]);

  const appendProposal = useCallback((p: PendingAiProposal) => {
    setProposals((prev) => [p, ...prev]);
  }, []);

  const toolExecutor = useMemo(
    () => createAdminToolExecutor(() => storeRef.current, appendProposal),
    [appendProposal]
  );

  const systemPrompt = useMemo(() => {
    return `${buildAdminBrainPrompt(store.settings, {
      pagePath: path,
      pageTitle: currentNav?.en || "Admin Panel",
    })}\n\n${ADMIN_SAFETY_PROMPT}`;
  }, [store.settings, path, currentNav]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, liveTranscript, proposals.length]);

  // Push fresh store snapshot into an already-open Live Call once async store hydration completes.
  useEffect(() => {
    const wasLoading = prevLoadingRef.current;
    prevLoadingRef.current = store.loading;
    if (wasLoading && !store.loading && liveRef.current) {
      const pendingOrders = store.orders.items.filter((o) => !o.failed && o.status === "Pending").length;
      const pendingReviews = store.reviews.items.filter((r) => !r.approved).length;
      liveRef.current.sendContextNote(
        `[LIVE DATA READY] Store data finished loading: ${store.orders.items.length} orders (${pendingOrders} pending), ${store.products.items.length} products, ${store.customers.length} customers, ${pendingReviews} pending reviews, ${store.categories.items.length} categories, ${store.zones.items.length} delivery zones.`
      );
    }
  }, [store.loading, store.orders.items, store.products.items, store.customers.length, store.reviews.items, store.categories.items.length, store.zones.items.length]);

  useEffect(() => {
    return () => {
      liveRef.current?.close();
      liveRef.current = null;
    };
  }, []);

  const startLiveCall = useCallback(async () => {
    if (liveRef.current) return;
    const session = new GeminiLiveSession();
    liveRef.current = session;
    setCallState("connecting");
    setCallDetail(`Connecting to ${ADMIN_LIVE_MODEL}…`);
    setLiveTranscript("");

    let draftModelText = "";
    try {
      await session.connect(
        { systemInstruction: systemPrompt, tools: ADMIN_AI_TOOL_DECLARATIONS },
        {
          onStatus: (state, detail) => {
            if (state === "closed") {
              setCallState("idle");
              setMicOn(false);
              setCallDetail("");
              liveRef.current = null;
            } else {
              setCallState(state);
              setCallDetail(detail || "");
            }
          },
          onUserTranscript: (text) => {
            setMessages((prev) => [...prev, { id: `vu-${Date.now()}-${Math.random()}`, role: "user", text }]);
          },
          onModelText: (chunk) => {
            draftModelText += chunk;
            setLiveTranscript(draftModelText);
          },
          onTurnComplete: () => {
            if (draftModelText.trim()) {
              const final = draftModelText.trim();
              setMessages((prev) => [...prev, { id: `va-${Date.now()}`, role: "assistant", text: final, model: ADMIN_LIVE_MODEL }]);
            }
            draftModelText = "";
            setLiveTranscript("");
          },
          onInterrupted: () => {
            draftModelText = "";
            setLiveTranscript("");
          },
          onToolCall: toolExecutor,
          onToolExecuted: (name) => {
            setMessages((prev) => [...prev, { id: `vt-${Date.now()}-${Math.random()}`, role: "system", text: `Tool: ${name}` }]);
          },
        }
      );

      await session.startMic((st, detail) => {
        if (st === "listening") {
          setMicOn(true);
          setCallState("listening");
        } else {
          setCallDetail(detail || "Mic error");
        }
      });
    } catch (e: any) {
      session.close();
      liveRef.current = null;
      setMicOn(false);
      setCallState("error");
      setCallDetail(e?.message || "Live call failed");
      setMessages((prev) => [...prev, { id: `ve-${Date.now()}`, role: "system", text: e?.message || "Live call failed" }]);
    }
  }, [systemPrompt, toolExecutor]);

  const stopLiveCall = useCallback(() => {
    liveRef.current?.close();
    liveRef.current = null;
    setMicOn(false);
    setCallState("idle");
    setCallDetail("");
    setLiveTranscript("");
  }, []);

  const toggleMic = useCallback(async () => {
    const s = liveRef.current;
    if (!s) return;
    if (micOn) {
      s.stopMic();
      setMicOn(false);
      setCallState("ready");
    } else {
      try {
        await s.startMic();
        setMicOn(true);
        setCallState("listening");
      } catch (e: any) {
        setCallDetail(e?.message || "Mic unavailable");
      }
    }
  }, [micOn]);

  const inLiveCall = callState === "connecting" || callState === "ready" || callState === "listening" || callState === "speaking";

  const handleSend = () => {
    const text = input.trim();
    if (!text || inLiveCall) return;
    if (!liveRef.current) {
      setMessages((prev) => [...prev, { id: `vs-${Date.now()}`, role: "system", text: "প্রথমে Start Call চাপুন অথবা পাশে Page AI (gemini-4-live) দিয়ে মেসেজ পাঠান।" }]);
      return;
    }
    liveRef.current.sendText(text);
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text }]);
    setInput("");
  };

  const handleApproveProposal = async (prop: PendingAiProposal) => {
    await executeApprovedProposal(storeRef.current, prop);
    setProposals((prev) => prev.map((x) => (x.id === prop.id ? { ...x, status: "approved" } : x)));
  };

  const handleCancelProposal = (id: string) => {
    setProposals((prev) => prev.map((x) => (x.id === id ? { ...x, status: "cancelled" } : x)));
  };

  if (!aiEnabled) return null;

  return (
    <>
      {/* Minimized active call pill */}
      {!open && inLiveCall && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          className="fixed bottom-[calc(8.1rem+env(safe-area-inset-bottom,0px))] right-4 z-50 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-xl ring-4 ring-emerald-400/30 transition hover:scale-105 lg:bottom-16 lg:right-5"
        >
          <Phone size={14} />
          <span>Live Call Active</span>
        </button>
      )}

      {open && (
        <aside
          aria-label="Global Live Call AI"
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l shadow-2xl sm:w-[360px] lg:z-30"
          style={{
            backgroundColor: isDark ? "#0f172a" : "#ffffff",
            borderColor: isDark ? "#1e293b" : "#e2e8f0",
            color: isDark ? "#f1f5f9" : "#0f172a",
          }}
        >
          {/* Header */}
          <div className={cn("flex items-center justify-between gap-2 border-b px-3.5 py-3", isDark ? "border-slate-800 bg-emerald-950/30" : "border-emerald-100 bg-emerald-50/70")}>
            <div className="flex min-w-0 items-center gap-2.5">
              <div className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white", inLiveCall ? "bg-emerald-600 ring-2 ring-emerald-400/40" : "bg-gradient-to-br from-emerald-600 to-teal-600")}>
                <Phone size={16} />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold">Global Live Call</div>
                <div className="flex items-center gap-1.5 font-mono text-[10.5px] text-emerald-700 dark:text-emerald-300">
                  <span>{ADMIN_LIVE_MODEL}</span>
                  <span>·</span>
                  <ShieldCheck size={11} />
                  <span>No-Delete</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-black/5 hover:text-slate-800 dark:hover:bg-white/10 dark:hover:text-white"
              title="Minimize dock"
            >
              <X size={18} />
            </button>
          </div>

          {/* Call Status & Controls */}
          <div className={cn("flex items-center justify-between gap-2 border-b px-3.5 py-2.5", isDark ? "border-slate-800" : "border-slate-100")}>
            <div className="min-w-0">
              <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                {callState === "idle" && "Ready for voice call"}
                {callState === "connecting" && "Connecting…"}
                {callState === "listening" && "Listening (No-Interrupt VAD)…"}
                {callState === "speaking" && "AI is finishing its answer…"}
                {callState === "ready" && "Call connected (mic muted)"}
                {callState === "error" && "Call error"}
              </div>
              {store.loading ? (
                <div className="text-[10.5px] text-amber-600">Loading fresh store data…</div>
              ) : callDetail ? (
                <div className="truncate text-[10.5px] text-slate-500">{callDetail}</div>
              ) : (
                <div className="truncate text-[10.5px] text-slate-500">
                  Live: {store.orders.items.length} orders · {store.products.items.length} products
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {inLiveCall ? (
                <>
                  <button
                    type="button"
                    onClick={toggleMic}
                    className={cn("rounded-lg p-2 text-white", micOn ? "bg-emerald-600" : "bg-amber-500")}
                    title={micOn ? "Mute mic" : "Unmute mic"}
                  >
                    {micOn ? <Mic size={15} /> : <MicOff size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={stopLiveCall}
                    className="rounded-lg bg-rose-600 p-2 text-white hover:bg-rose-700"
                    title="End Call"
                  >
                    <PhoneOff size={15} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={startLiveCall}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <Phone size={14} /> Start Call
                </button>
              )}
            </div>
          </div>

          {/* Live Transcript & Proposals */}
          <div className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3 text-sm">
            {messages.length === 0 && !liveTranscript && (
              <div className={cn("rounded-2xl border p-3 text-xs leading-relaxed", isDark ? "border-slate-800 bg-slate-900 text-slate-300" : "border-slate-200 bg-slate-50 text-slate-600")}>
                <div className="font-bold text-slate-900 dark:text-white">Split-Screen Live Assistant</div>
                <p className="mt-1">
                  পুরো অ্যাডমিন পেজ বাম দিকে সরে গেছে — আপনি একসাথে লাইভ কলে কথা বলুন, যেকোনো পেজে যান এবং পাশে <b>Page AI (gemini-4-live)</b> ব্যবহার করুন।
                </p>
                <p className="mt-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                  ✓ ব্যাকগ্রাউন্ড নয়েজে AI মাঝপথে থামবে না।
                </p>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={cn("flex flex-col gap-1", m.role === "user" ? "items-end" : "items-start")}>
                <div
                  className={cn(
                    "max-w-[92%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed",
                    m.role === "user"
                      ? "bg-emerald-600 text-white"
                      : m.role === "system"
                        ? "border border-amber-200 bg-amber-50 text-[11px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200"
                        : isDark ? "border border-slate-800 bg-slate-900 text-slate-100" : "border border-slate-200 bg-slate-50 text-slate-800"
                  )}
                >
                  {m.text}
                </div>
              </div>
            ))}

            {liveTranscript && (
              <div className="flex flex-col items-start">
                <div className={cn("max-w-[92%] whitespace-pre-wrap break-words rounded-2xl border px-3 py-2 text-[12.5px]", isDark ? "border-emerald-500/30 bg-emerald-950/30 text-slate-100" : "border-emerald-200 bg-emerald-50/80 text-slate-800")}>
                  {liveTranscript}
                </div>
              </div>
            )}

            <ProposalCards proposals={proposals} onApprove={handleApproveProposal} onCancel={handleCancelProposal} />
            <div ref={endRef} />
          </div>

          {/* Input */}
          <div className={cn("border-t p-2.5", isDark ? "border-slate-800 bg-slate-950/70" : "border-slate-200 bg-white")}>
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={input}
                disabled={inLiveCall}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder={inLiveCall ? "লাইভ কল চলছে — মেসেজ লিখতে কল এন্ড করুন" : "Start Call চেপে কথা বলুন…"}
                className={cn(
                  "flex-1 resize-none rounded-xl border px-3 py-2 text-[12.5px] outline-none disabled:cursor-not-allowed disabled:opacity-60",
                  isDark ? "border-slate-700 bg-slate-900 text-slate-100 focus:border-emerald-500" : "border-slate-200 bg-slate-50 text-slate-900 focus:border-emerald-500"
                )}
              />
              <button
                type="button"
                onClick={handleSend}
                disabled={inLiveCall || !input.trim()}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40"
                title={inLiveCall ? "কল এন্ড করে মেসেজ পাঠান" : "Send"}
              >
                <Send size={15} />
              </button>
            </div>
            <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
              <span>{ADMIN_LIVE_MODEL} · Settings Locked</span>
              {messages.length > 0 && (
                <button type="button" onClick={() => setMessages([])} className="hover:text-slate-600">Clear</button>
              )}
            </div>
          </div>
        </aside>
      )}
    </>
  );
}

/**
 * Independent Page-Specific Deep AI Drawer (`gemini-4-live` ONLY).
 * Can run simultaneously alongside `AdminLiveCallDock` (`gemini-3.8-live`) —
 * shifts left cleanly on desktop when the Live Call dock is open.
 */
interface PageAiState {
  open: boolean;
  input: string;
  tplId: string;
  messages: ChatMsg[];
  proposals: PendingAiProposal[];
}

const EMPTY_PAGE_AI_STATE: PageAiState = {
  open: false,
  input: "",
  tplId: "",
  messages: [],
  proposals: [],
};

export function AdminPageAiDrawer({
  path,
  liveDockOpen,
}: {
  path: string;
  liveDockOpen: boolean;
}) {
  const store = useStore();
  const { settings, lang } = store;
  const isDark = store.themeMode === "dark";
  const aiEnabled = hasFeature("aig") || hasFeature("aic") || hasFeature("aiv");

  // Always point to the latest hydrated store so tool calls read fresh data.
  const storeRef = useRef(store);
  storeRef.current = store;

  const currentNav = useMemo(() => ALL_NAV.find((n) => path.startsWith(n.path)), [path]);
  const pageKey = currentNav?.path || path.split("?")[0] || "/dashboard";
  const pageKeyRef = useRef(pageKey);
  pageKeyRef.current = pageKey;

  // Each admin page maintains its own independent assistant state & open/closed flag.
  // Switching pages shows that page's assistant; returning automatically reopens it if left open.
  const [pageStates, setPageStates] = useState<Record<string, PageAiState>>({});
  const [busyByPage, setBusyByPage] = useState<Record<string, boolean>>({});
  const [streamByPage, setStreamByPage] = useState<Record<string, string>>({});
  const [toolsByPage, setToolsByPage] = useState<Record<string, string[]>>({});

  const cur = pageStates[pageKey] || EMPTY_PAGE_AI_STATE;
  const open = cur.open;
  const input = cur.input;
  const tplId = cur.tplId;
  const messages = cur.messages;
  const proposals = cur.proposals;
  const busy = Boolean(busyByPage[pageKey]);
  const streamText = streamByPage[pageKey] || "";
  const liveTools = toolsByPage[pageKey] || [];

  const updatePageState = useCallback((key: string, fn: (prev: PageAiState) => PageAiState) => {
    setPageStates((all) => ({
      ...all,
      [key]: fn(all[key] || EMPTY_PAGE_AI_STATE),
    }));
  }, []);

  const setOpen = useCallback((nextOpen: boolean) => {
    updatePageState(pageKeyRef.current, (p) => ({ ...p, open: nextOpen }));
  }, [updatePageState]);

  const setInput = useCallback((val: string) => {
    updatePageState(pageKeyRef.current, (p) => ({ ...p, input: val }));
  }, [updatePageState]);

  const setTplId = useCallback((val: string) => {
    updatePageState(pageKeyRef.current, (p) => ({ ...p, tplId: val }));
  }, [updatePageState]);

  const abortByPageRef = useRef<Record<string, AbortController | null>>({});
  const pageLiveRef = useRef<GeminiLiveSession | null>(null);
  const [pageCallState, setPageCallState] = useState<"idle" | "connecting" | "connected" | "error">("idle");
  const [pageCallMuted, setPageCallMuted] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const pageMaster = useMemo(() => getPageMasterBlueprint(path), [path]);
  const templates = settings.adminCopilot?.templates || [];
  const activeTpl = templates.find((t) => t.id === tplId) || null;
  const quickChips = PAGE_PROMPTS[currentNav?.path || "/dashboard"] || PAGE_PROMPTS["/dashboard"];

  const appendProposal = useCallback((p: PendingAiProposal) => {
    const targetKey = pageKeyRef.current;
    updatePageState(targetKey, (st) => ({ ...st, proposals: [p, ...st.proposals] }));
  }, [updatePageState]);

  const toolExecutor = useMemo(
    () => createAdminToolExecutor(() => storeRef.current, appendProposal),
    [appendProposal]
  );

  const systemPrompt = useMemo(() => {
    const masterDoc = [
      `[PAGE-MASTER BLUEPRINT: ${pageMaster.titleEn} (${pageMaster.titleBn}) — ${pageMaster.path}]`,
      `Summary: ${pageMaster.summary}`,
      `Tabs/Sections: ${pageMaster.tabsAndSections.join(" | ")}`,
      `Buttons/Controls: ${pageMaster.controlsAndButtons.join(" | ")}`,
      pageMaster.visualActions.length ? `Visual Action IDs: ${pageMaster.visualActions.join(", ")}` : "",
      pageMaster.visualFields.length ? `Animated Field IDs: ${pageMaster.visualFields.join(", ")}` : "",
      `Workflows:\n- ${pageMaster.workflows.join("\n- ")}`,
      `Safety: ${pageMaster.safetyNote}`,
    ].filter(Boolean).join("\n");
    return `${buildAdminBrainPrompt(settings, {
      pagePath: path,
      pageTitle: currentNav?.en || "Admin Panel",
      template: activeTpl,
    })}\n\n${masterDoc}\n\n${ADMIN_SAFETY_PROMPT}`;
  }, [settings, path, currentNav, activeTpl, pageMaster]);

  const stopPageCall = useCallback(() => {
    if (pageLiveRef.current) {
      pageLiveRef.current.disconnect();
      pageLiveRef.current = null;
    }
    setPageCallState("idle");
    setPageCallMuted(false);
  }, []);

  const togglePageCall = useCallback(async () => {
    if (pageLiveRef.current) {
      stopPageCall();
      return;
    }
    const targetKey = pageKeyRef.current;
    setPageCallState("connecting");
    updatePageState(targetKey, (st) => ({
      ...st,
      messages: [...st.messages, { id: `pc-${Date.now()}`, role: "system", text: `📞 ${pageMaster.titleBn} ভয়েস কল সংযুক্ত হচ্ছে (${ADMIN_LIVE_MODEL})…` }],
    }));
    const sess = new GeminiLiveSession({
      systemInstruction: systemPrompt,
      tools: ADMIN_AI_TOOL_DECLARATIONS,
      onToolCall: toolExecutor,
      onStateChange: (s) => setPageCallState(s === "connected" ? "connected" : s === "connecting" ? "connecting" : s === "error" ? "error" : "idle"),
      onTranscript: (role, text) => {
        if (!text.trim()) return;
        updatePageState(targetKey, (st) => ({
          ...st,
          messages: [...st.messages, { id: `pt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, role: role === "user" ? "user" : "assistant", text: text.trim(), model: ADMIN_LIVE_MODEL }],
        }));
      },
      onError: (msg) => {
        updatePageState(targetKey, (st) => ({
          ...st,
          messages: [...st.messages, { id: `pe-${Date.now()}`, role: "system", text: msg }],
        }));
      },
    });
    pageLiveRef.current = sess;
    await sess.connect();
  }, [pageMaster.titleBn, stopPageCall, systemPrompt, toolExecutor, updatePageState]);

  useEffect(() => {
    // Isolate per-page voice call cleanly when navigating to another page
    return () => {
      stopPageCall();
    };
  }, [pageKey, stopPageCall]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [pageKey, messages.length, streamText, proposals.length]);

  useEffect(() => {
    return () => {
      Object.values(abortByPageRef.current).forEach((c) => c?.abort());
    };
  }, []);

  const runDeepPrompt = useCallback(async (promptText: string, explicitPageKey?: string) => {
    const targetKey = explicitPageKey || pageKeyRef.current;
    const clean = promptText.trim();
    if (!clean || busyByPage[targetKey]) return;
    updatePageState(targetKey, (st) => ({
      ...st,
      input: "",
      messages: [...st.messages, { id: `u-${Date.now()}`, role: "user", text: clean }],
    }));
    setStreamByPage((prev) => ({ ...prev, [targetKey]: "" }));
    setToolsByPage((prev) => ({ ...prev, [targetKey]: [] }));
    setBusyByPage((prev) => ({ ...prev, [targetKey]: true }));

    const ctrl = new AbortController();
    abortByPageRef.current[targetKey] = ctrl;
    const toolsUsed: string[] = [];

    try {
      const result = await runGemini4LiveTask({
        prompt: clean,
        systemInstruction: systemPrompt,
        tools: ADMIN_AI_TOOL_DECLARATIONS,
        onToolCall: async (name, args) => {
          if (!toolsUsed.includes(name)) {
            toolsUsed.push(name);
            setToolsByPage((prev) => ({ ...prev, [targetKey]: [...toolsUsed] }));
          }
          return await toolExecutor(name, args);
        },
        onDelta: (chunk) => setStreamByPage((prev) => ({ ...prev, [targetKey]: (prev[targetKey] || "") + chunk })),
        signal: ctrl.signal,
      });

      updatePageState(targetKey, (st) => ({
        ...st,
        messages: [
          ...st.messages,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: result.text || "(কোনো টেক্সট পাওয়া যায়নি)",
            model: `${ADMIN_DEEP_MODEL} · ${(result.elapsedMs / 1000).toFixed(1)}s`,
            tools: toolsUsed,
          },
        ],
      }));
    } catch (e: any) {
      updatePageState(targetKey, (st) => ({
        ...st,
        messages: [
          ...st.messages,
          {
            id: `e-${Date.now()}`,
            role: "system",
            text: e?.message || "Gemini 4 Live চালাতে সমস্যা হয়েছে।",
          },
        ],
      }));
    } finally {
      abortByPageRef.current[targetKey] = null;
      setStreamByPage((prev) => ({ ...prev, [targetKey]: "" }));
      setToolsByPage((prev) => ({ ...prev, [targetKey]: [] }));
      setBusyByPage((prev) => ({ ...prev, [targetKey]: false }));
    }
  }, [busyByPage, systemPrompt, toolExecutor, updatePageState]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = ((ev as CustomEvent<OpenCopilotPayload>).detail || {}) as OpenCopilotPayload;
      if (detail.mode === "live") {
        openAdminLiveCall();
        return;
      }
      const targetKey = pageKeyRef.current;
      updatePageState(targetKey, (st) => ({ ...st, open: true }));
      if (detail.prompt) {
        if (detail.autoRun) {
          setTimeout(() => runDeepPrompt(detail.prompt!, targetKey), 60);
        } else {
          updatePageState(targetKey, (st) => ({ ...st, input: detail.prompt! }));
        }
      }
    };
    window.addEventListener("rx-open-admin-ai", handler);
    return () => window.removeEventListener("rx-open-admin-ai", handler);
  }, [runDeepPrompt, updatePageState]);

  const handleSend = () => {
    const text = input.trim();
    if (!text) return;
    runDeepPrompt(text, pageKey);
  };

  const handleApproveProposal = async (prop: PendingAiProposal) => {
    const targetKey = pageKeyRef.current;
    await executeApprovedProposal(storeRef.current, prop);
    updatePageState(targetKey, (st) => ({
      ...st,
      proposals: st.proposals.map((x) => (x.id === prop.id ? { ...x, status: "approved" } : x)),
    }));
  };

  const handleCancelProposal = (id: string) => {
    updatePageState(pageKeyRef.current, (st) => ({
      ...st,
      proposals: st.proposals.map((x) => (x.id === id ? { ...x, status: "cancelled" } : x)),
    }));
  };

  if (!aiEnabled) return null;

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={lang === "bn" ? "Page Deep AI খুলুন" : "Open Page Deep AI"}
          className={cn(
            "fixed bottom-[calc(4.9rem+env(safe-area-inset-bottom,0px))] right-4 z-40 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-xs font-bold text-white shadow-xl transition-all hover:scale-105 lg:bottom-5",
            liveDockOpen ? "lg:right-[376px]" : "lg:right-5"
          )}
        >
          <Sparkles size={15} />
          <span>Page AI</span>
        </button>
      )}

      {open && (
        <div
          className={cn(
            "fixed inset-x-2 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-[65] flex max-h-[78vh] flex-col overflow-hidden rounded-2xl border shadow-2xl transition-[right] duration-200 sm:inset-x-auto sm:right-4 sm:w-[390px] lg:bottom-4 lg:h-[min(78vh,640px)]",
            liveDockOpen ? "lg:right-[376px]" : "lg:right-5"
          )}
          style={{
            backgroundColor: isDark ? "#0f172a" : "#ffffff",
            borderColor: isDark ? "#1e293b" : "#e2e8f0",
            color: isDark ? "#f1f5f9" : "#0f172a",
          }}
        >
          {/* Header */}
          <div className={cn("flex items-center justify-between gap-2 border-b px-3.5 py-2.5", isDark ? "border-slate-800 bg-indigo-950/30" : "border-indigo-100 bg-indigo-50/70")}>
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white">
                <Sparkles size={15} />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold">
                  {currentNav ? `${lang === "bn" ? currentNav.bn : currentNav.en} AI` : "Page Deep AI"}
                </div>
                <div className="flex items-center gap-1 font-mono text-[10px] text-indigo-700 dark:text-indigo-300">
                  <span>{ADMIN_DEEP_MODEL}</span>
                  <span>·</span>
                  <ShieldCheck size={10} />
                  <span>No-Delete</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {pageCallState === "connected" && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !pageCallMuted;
                    setPageCallMuted(next);
                    pageLiveRef.current?.setMuted(next);
                  }}
                  className={cn("rounded-lg p-1.5", pageCallMuted ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700")}
                  title={pageCallMuted ? "Unmute Page Call" : "Mute Page Call"}
                >
                  {pageCallMuted ? <MicOff size={15} /> : <Mic size={15} />}
                </button>
              )}
              <button
                type="button"
                onClick={togglePageCall}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition",
                  pageCallState === "connected" || pageCallState === "connecting"
                    ? "bg-rose-600 text-white hover:bg-rose-700"
                    : "bg-indigo-600 text-white hover:bg-indigo-700"
                )}
                title={`Page Voice Call (${ADMIN_LIVE_MODEL})`}
              >
                {pageCallState === "connected" || pageCallState === "connecting" ? <PhoneOff size={13} /> : <Phone size={13} />}
                <span>{pageCallState === "connecting" ? "…" : pageCallState === "connected" ? "End" : "Call"}</span>
              </button>
              <button
                type="button"
                onClick={() => { stopPageCall(); setOpen(false); }}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-black/5 hover:text-slate-800 dark:hover:bg-white/10 dark:hover:text-white"
                title="Close Page AI"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {templates.length > 0 && (
            <div className={cn("flex items-center gap-2 border-b px-3 py-1.5 text-xs", isDark ? "border-slate-800" : "border-slate-100")}>
              <span className="shrink-0 font-semibold text-slate-500">Template:</span>
              <select
                value={tplId}
                onChange={(e) => setTplId(e.target.value)}
                className={cn(
                  "min-w-0 flex-1 rounded-lg border px-2 py-1 text-xs outline-none",
                  isDark ? "border-slate-700 bg-slate-900 text-slate-200" : "border-slate-200 bg-white text-slate-700"
                )}
              >
                <option value="">Default AI Brain</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.scope})</option>
                ))}
              </select>
            </div>
          )}

          {/* Body */}
          <div className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3 text-sm">
            {messages.length === 0 && !streamText && (
              <div className="space-y-2">
                <div className={cn("rounded-2xl border p-3 text-xs leading-relaxed", isDark ? "border-slate-800 bg-slate-900 text-slate-300" : "border-slate-200 bg-slate-50 text-slate-600")}>
                  <div className="font-bold text-slate-900 dark:text-white">Independent Deep Studio ({ADMIN_DEEP_MODEL})</div>
                  <p className="mt-1">
                    লাইভ কলের পাশাপাশি স্বাধীনভাবে এই পেজের বিশ্লেষণ, ড্রাফট ও নন-ডিলিট এডিট প্রপোজাল চালাতে পারবেন।
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quickChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => runDeepPrompt(chip)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-left text-[11px] font-medium transition",
                        isDark
                          ? "border-slate-700 bg-slate-900 text-slate-200 hover:border-indigo-500"
                          : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50"
                      )}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={cn("flex flex-col gap-1", m.role === "user" ? "items-end" : "items-start")}>
                <div
                  className={cn(
                    "max-w-[92%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed",
                    m.role === "user"
                      ? "bg-indigo-600 text-white"
                      : m.role === "system"
                        ? "border border-amber-200 bg-amber-50 text-[11px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200"
                        : isDark ? "border border-slate-800 bg-slate-900 text-slate-100" : "border border-slate-200 bg-slate-50 text-slate-800"
                  )}
                >
                  {m.text}
                </div>
                {(m.model || (m.tools && m.tools.length > 0)) && (
                  <div className="flex flex-wrap items-center gap-1.5 px-1 text-[10px] text-slate-400">
                    {m.model && <span className="font-mono">{m.model}</span>}
                    {m.tools && m.tools.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-slate-500 dark:bg-slate-800">
                        <Wrench size={9} /> {m.tools.join(", ")}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}

            {(streamText || busy) && (
              <div className="flex flex-col items-start gap-1">
                <div className={cn("max-w-[92%] whitespace-pre-wrap break-words rounded-2xl border px-3 py-2 text-[12.5px]", isDark ? "border-indigo-500/30 bg-indigo-950/30 text-slate-100" : "border-indigo-200 bg-indigo-50/70 text-slate-800")}>
                  {streamText || "চিন্তা করছি ও লাইভ ডেটা দেখছি…"}
                </div>
                {liveTools.length > 0 && (
                  <div className="flex flex-wrap gap-1 px-1 text-[10px] text-indigo-500">
                    <Wrench size={10} /> {liveTools.join(", ")}
                  </div>
                )}
              </div>
            )}

            <ProposalCards proposals={proposals} onApprove={handleApproveProposal} onCancel={handleCancelProposal} />
            <div ref={endRef} />
          </div>

          {/* Input */}
          <div className={cn("border-t p-2.5", isDark ? "border-slate-800 bg-slate-950/70" : "border-slate-200 bg-white")}>
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="যেকোনো প্রশ্ন, অ্যানালাইসিস বা নির্দেশ লিখুন…"
                className={cn(
                  "flex-1 resize-none rounded-xl border px-3 py-2 text-[12.5px] outline-none",
                  isDark ? "border-slate-700 bg-slate-900 text-slate-100 focus:border-indigo-500" : "border-slate-200 bg-slate-50 text-slate-900 focus:border-indigo-500"
                )}
              />
              {busy ? (
                <button
                  type="button"
                  onClick={() => abortByPageRef.current[pageKey]?.abort()}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-600 text-white hover:bg-rose-700"
                  title="Stop"
                >
                  <Square size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!input.trim()}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40"
                  title="Send"
                >
                  <Send size={15} />
                </button>
              )}
            </div>
            <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
              <span>{ADMIN_DEEP_MODEL} · Zero Delete</span>
              {messages.length > 0 && (
                <button type="button" onClick={() => updatePageState(pageKey, (st) => ({ ...st, messages: [] }))} className="hover:text-slate-600">Clear</button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
