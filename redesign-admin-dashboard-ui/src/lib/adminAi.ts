/**
 * Zero-dependency Dual-Live Admin AI Core.
 *
 * Strict Model Policy:
 * ONLY two models are permitted anywhere in the Admin Panel:
 *   1. `gemini-3.8-live` — Global Admin Live Call & fast multitask copilot (WebSocket)
 *   2. `gemini-4-live`   — Page-specific deep AI studios (fresh short-lived WebSocket per task
 *                          so every invocation runs at Turn-1 speed with zero multi-turn slowdown)
 *
 * Master Key Delivery (never persisted to localStorage or exposed in Settings UI):
 *   1. In-memory key delivered post-login by /admin-login or /verify-token (`master_ai_key`)
 *   2. Build-time fallback `window.CONFIG.GEMINI_LIVE_API_KEY` (already loaded via config.js)
 *   3. Runtime fallback `GET /api/ai-live-token?model=...` (mints ephemeral token or returns key)
 */

import type { AdminAiTemplate, Settings } from "../types";

export const ADMIN_LIVE_MODEL = "gemini-3.8-live" as const;
export const ADMIN_DEEP_MODEL = "gemini-4-live" as const;
export type AllowedAdminModel = typeof ADMIN_LIVE_MODEL | typeof ADMIN_DEEP_MODEL;

const WS_EPHEMERAL_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained";
const WS_KEY_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

export type MasterKeySource = "server_env" | "build_config" | "endpoint_fallback";

// Stored strictly in module memory (cleared on logout / session expiration).
let envMasterAiKey: string | null = null;

export function setEnvMasterAiKey(key: string | null | undefined): void {
  const clean = String(key || "").trim();
  envMasterAiKey = clean || null;
}

export function getMasterAiKeySource(): MasterKeySource {
  if (envMasterAiKey) return "server_env";
  const cfgKey =
    typeof window !== "undefined" ? String((window as any).CONFIG?.GEMINI_LIVE_API_KEY || "").trim() : "";
  if (cfgKey) return "build_config";
  return "endpoint_fallback";
}

export function hasMasterAiKey(): boolean {
  return getMasterAiKeySource() !== "endpoint_fallback";
}

export interface LiveAuthResult {
  wsUrl: string;
  queryParam: string;
  model: AllowedAdminModel;
  source: MasterKeySource;
  authType: "key" | "ephemeral";
}

/**
 * Resolves the WebSocket URL and auth credential for the requested allowed model.
 */
export async function resolveMasterAiAuth(model: AllowedAdminModel): Promise<LiveAuthResult> {
  if (envMasterAiKey) {
    return {
      wsUrl: `${WS_KEY_URL}?key=${encodeURIComponent(envMasterAiKey)}`,
      queryParam: "key",
      model,
      source: "server_env",
      authType: "key",
    };
  }

  const cfgKey =
    typeof window !== "undefined" ? String((window as any).CONFIG?.GEMINI_LIVE_API_KEY || "").trim() : "";
  if (cfgKey) {
    return {
      wsUrl: `${WS_KEY_URL}?key=${encodeURIComponent(cfgKey)}`,
      queryParam: "key",
      model,
      source: "build_config",
      authType: "key",
    };
  }

  const res = await fetch(`/api/ai-live-token?model=${encodeURIComponent(model)}`, {
    method: "GET",
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!data?.success || !data?.token) {
    throw new Error(
      data?.error || "Master AI Key কনফিগার করা নেই। Cloudflare বা AlwaysData ENV-এ MASTER_AI_API_KEY সেট করুন।"
    );
  }

  const isEphemeral = data.auth_type === "ephemeral";
  const baseUrl = String(data.ws_url || (isEphemeral ? WS_EPHEMERAL_URL : WS_KEY_URL));
  const paramName = isEphemeral ? "access_token" : "key";
  return {
    wsUrl: `${baseUrl}?${paramName}=${encodeURIComponent(String(data.token))}`,
    queryParam: paramName,
    model,
    source: "endpoint_fallback",
    authType: isEphemeral ? "ephemeral" : "key",
  };
}

export interface ToolDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export type ToolHandler = (
  name: string,
  args: Record<string, unknown>
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export interface InlineImagePart {
  mimeType: string;
  dataBase64: string;
}

/**
 * Parses Gemini Live WebSocket frames (string, Blob, or ArrayBuffer).
 */
async function decodeWsMessage(raw: unknown): Promise<any | null> {
  try {
    if (typeof raw === "string") return JSON.parse(raw);
    if (raw instanceof Blob) return JSON.parse(await raw.text());
    if (raw instanceof ArrayBuffer) return JSON.parse(new TextDecoder().decode(raw));
  } catch {}
  return null;
}

/**
 * Strips markdown fences and parses the first valid JSON object or array from model output.
 */
export function extractJsonFromText<T = unknown>(raw: string): T | null {
  const s = String(raw || "").trim();
  if (!s) return null;

  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  try {
    return JSON.parse(candidate) as T;
  } catch {}

  const objStart = candidate.indexOf("{");
  const arrStart = candidate.indexOf("[");
  const start =
    objStart === -1 ? arrStart : arrStart === -1 ? objStart : Math.min(objStart, arrStart);
  if (start === -1) return null;

  const closeChar = candidate[start] === "{" ? "}" : "]";
  const end = candidate.lastIndexOf(closeChar);
  if (end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

/**
 * Builds the system instruction combining store metadata, SOP, learned rules, template, and page context.
 */
export function buildAdminBrainPrompt(
  settings: Partial<Settings>,
  options?: {
    pagePath?: string;
    pageTitle?: string;
    template?: AdminAiTemplate | null;
    extraContext?: string;
  }
): string {
  const cfg = settings.adminCopilot;
  const storeName = settings.storeName || "Online Store";
  const parts: string[] = [
    `You are the intelligent Admin AI Copilot for "${storeName}" (Bangladesh e-commerce store, currency: ৳ / BDT).`,
    "Respond clearly, accurately, and concisely. Match the admin's language (default natural Bengali if unspecified).",
    "Never invent prices, stock, orders, or customer records — always inspect live store data via tools when asked.",
    "Never expose raw API keys, passwords, or secrets.",
  ];

  if (cfg?.sop?.trim()) {
    parts.push(`\n[STORE SOP / CUSTOM INSTRUCTIONS]\n${cfg.sop.trim()}`);
  }
  if (cfg?.learnedRules?.length) {
    const bullets = cfg.learnedRules
      .map((r) => r.trim())
      .filter(Boolean)
      .map((r) => `- ${r}`)
      .join("\n");
    if (bullets) parts.push(`\n[LEARNED RULES]\n${bullets}`);
  }
  if (options?.template?.prompt?.trim()) {
    parts.push(
      `\n[ACTIVE TEMPLATE: ${options.template.name}]\n${options.template.prompt.trim()}`
    );
  }
  if (options?.pagePath || options?.pageTitle) {
    parts.push(
      `\n[CURRENT ADMIN PAGE]\n${options.pageTitle || ""} (${options.pagePath || "/"})`
    );
  }
  if (options?.extraContext?.trim()) {
    parts.push(`\n[PAGE CONTEXT]\n${options.extraContext.trim()}`);
  }
  return parts.join("\n");
}

function buildLiveSetupPayload(params: {
  model: AllowedAdminModel;
  systemInstruction?: string;
  tools?: ToolDeclaration[];
  modalities: Array<"AUDIO" | "TEXT">;
  voiceName?: string;
}) {
  // Never send thinkingConfig.thinkingBudget on gemini-3.8-live / gemini-4-live (triggers WS close 1007).
  const genConfig: Record<string, unknown> = {
    responseModalities: params.modalities,
  };
  if (params.modalities.includes("AUDIO")) {
    genConfig.speechConfig = {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: params.voiceName || "Aoede",
        },
      },
    };
  }
  const setup: Record<string, unknown> = {
    model: `models/${params.model}`,
    generationConfig: genConfig,
    // Keep long Live calls lean so multi-turn latency stays fast.
    contextWindowCompression: {
      triggerTokens: 24000,
      slidingWindow: { targetTokens: 12000 },
    },
    outputAudioTranscription: {},
    inputAudioTranscription: {},
  };
  if (params.modalities.includes("AUDIO")) {
    // Responsive server-side VAD (HIGH sensitivity so normal laptop/phone mics are always heard)
    // paired with NO_INTERRUPTION so background noise never cuts off the AI mid-sentence.
    setup.realtimeInputConfig = {
      activityHandling: "NO_INTERRUPTION",
      automaticActivityDetection: {
        disabled: false,
        startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
        endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
        prefixPaddingMs: 120,
        silenceDurationMs: 480,
      },
    };
  }
  if (params.systemInstruction) {
    setup.systemInstruction = { parts: [{ text: params.systemInstruction }] };
  }
  if (params.tools && params.tools.length > 0) {
    setup.tools = [{ functionDeclarations: params.tools }];
  }
  return { setup };
}

/**
 * Engine B: Runs a single focused task on a fresh `gemini-4-live` WebSocket session.
 * Using a fresh WS per task guarantees Turn-1 latency with zero multi-turn slowdown.
 */
export interface Gemini4TaskOptions {
  prompt: string;
  systemInstruction?: string;
  images?: InlineImagePart[];
  tools?: ToolDeclaration[];
  onToolCall?: ToolHandler;
  /** When set, resolves immediately with the tool call args (zero audio synthesis wait!). */
  finishOnToolName?: string;
  onDelta?: (chunk: string) => void;
  timeoutMs?: number;
  maxToolRounds?: number;
  signal?: AbortSignal;
}

export interface Gemini4TaskResult {
  text: string;
  toolResult?: { name: string; args: Record<string, unknown> };
  model: typeof ADMIN_DEEP_MODEL;
  modalityUsed: "TEXT" | "AUDIO_TRANSCRIPT";
  toolCallsExecuted: number;
  elapsedMs: number;
}

// gemini-4-live accepts AUDIO modality only (rejects TEXT with WS close 1007), so always connect
// directly with ["AUDIO"] + outputAudioTranscription to avoid burning single-use ephemeral tokens.

/**
 * Downsamples arbitrary hardware microphone audio (e.g. 48kHz / 44.1kHz) to 16kHz PCM16
 * so Gemini Live receives real-time pitch & speed (preventing 3x slow audio when hardware ignores 16kHz hint).
 */
function downsampleTo16k(input: Float32Array, inRate: number): Int16Array {
  const targetRate = 16000;
  if (!inRate || Math.abs(inRate - targetRate) < 100) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inRate / targetRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] || 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] || s0;
    const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

export async function runGemini4LiveTask(
  options: Gemini4TaskOptions
): Promise<Gemini4TaskResult> {
  const start = performance.now();
  const attempt = async (modalities: Array<"TEXT" | "AUDIO">): Promise<Gemini4TaskResult> => {
    const auth = await resolveMasterAiAuth(ADMIN_DEEP_MODEL);
    return await new Promise<Gemini4TaskResult>((resolve, reject) => {
      let ws: WebSocket | null = null;
      let settled = false;
      let setupDone = false;
      let toolRounds = 0;
      let totalToolCalls = 0;
      let awaitingPostToolAnswer = false;
      let outputText = "";
      const timeoutMs = options.timeoutMs ?? 45000;
      const maxRounds = options.maxToolRounds ?? 6;

      const finish = (err?: Error, value?: Gemini4TaskResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (options.signal) options.signal.removeEventListener("abort", onAbort);
        try {
          ws?.close(1000, "task complete");
        } catch {}
        if (err) reject(err);
        else resolve(value!);
      };

      const onAbort = () => finish(new Error("AI টাস্ক বাতিল করা হয়েছে।"));
      if (options.signal) {
        if (options.signal.aborted) return finish(new Error("AI টাস্ক বাতিল করা হয়েছে।"));
        options.signal.addEventListener("abort", onAbort, { once: true });
      }

      const timer = setTimeout(() => {
        finish(new Error(`gemini-4-live টাইমআউট (${Math.round(timeoutMs / 1000)}s)`));
      }, timeoutMs);

      try {
        ws = new WebSocket(auth.wsUrl);
      } catch (e: any) {
        return finish(new Error(e?.message || "WebSocket open failed"));
      }

      ws.onopen = () => {
        const setupMsg = buildLiveSetupPayload({
          model: ADMIN_DEEP_MODEL,
          systemInstruction: options.systemInstruction,
          tools: options.tools,
          modalities,
        });
        ws?.send(JSON.stringify(setupMsg));
      };

      ws.onerror = () => {
        if (!settled) finish(new Error("gemini-4-live সংযোগে সমস্যা হয়েছে।"));
      };

      ws.onclose = (ev) => {
        if (settled) return;
        if (ev.code === 1007 || ev.code === 1008) {
          finish(Object.assign(new Error(`WS_${ev.code}: ${ev.reason || "modality rejected"}`), { wsCode: ev.code }));
          return;
        }
        if (outputText.trim()) {
          finish(undefined, {
            text: outputText.trim(),
            model: ADMIN_DEEP_MODEL,
            modalityUsed: modalities.includes("TEXT") ? "TEXT" : "AUDIO_TRANSCRIPT",
            toolCallsExecuted: totalToolCalls,
            elapsedMs: Math.round(performance.now() - start),
          });
        } else {
          finish(new Error(`gemini-4-live বন্ধ হয়ে গেছে (code=${ev.code}${ev.reason ? `: ${ev.reason}` : ""})`));
        }
      };

      ws.onmessage = async (ev) => {
        if (settled) return;
        const msg = await decodeWsMessage(ev.data);
        if (!msg) return;

        if (msg.setupComplete && !setupDone) {
          setupDone = true;
          const parts: Array<Record<string, unknown>> = [];
          if (options.images?.length) {
            for (const img of options.images) {
              parts.push({
                inlineData: {
                  mimeType: img.mimeType || "image/jpeg",
                  data: img.dataBase64,
                },
              });
            }
          }
          parts.push({ text: options.prompt });
          ws?.send(
            JSON.stringify({
              clientContent: {
                turns: [{ role: "user", parts }],
                turnComplete: true,
              },
            })
          );
          return;
        }

        // Execute tool calls inline, OR resolve immediately when finishOnToolName matches (fast structured JSON output).
        if (msg.toolCall?.functionCalls?.length && (options.onToolCall || options.finishOnToolName)) {
          if (options.finishOnToolName) {
            const hit = msg.toolCall.functionCalls.find((fc: any) => String(fc.name || "") === options.finishOnToolName);
            if (hit) {
              const args = (hit.args || {}) as Record<string, unknown>;
              finish(undefined, {
                text: JSON.stringify(args),
                toolResult: { name: String(hit.name), args },
                model: ADMIN_DEEP_MODEL,
                modalityUsed: "AUDIO_TRANSCRIPT",
                toolCallsExecuted: totalToolCalls + 1,
                elapsedMs: Math.round(performance.now() - start),
              });
              return;
            }
          }
          if (!options.onToolCall) return;
          if (toolRounds >= maxRounds) {
            finish(new Error("সর্বোচ্চ tool-call সীমা অতিক্রম করেছে।"));
            return;
          }
          toolRounds++;
          const responses: Array<Record<string, unknown>> = [];
          for (const fc of msg.toolCall.functionCalls) {
            totalToolCalls++;
            let result: Record<string, unknown>;
            try {
              result = await options.onToolCall(String(fc.name || ""), (fc.args || {}) as Record<string, unknown>);
            } catch (err: any) {
              result = { ok: false, error: String(err?.message || err) };
            }
            responses.push({
              id: fc.id,
              name: fc.name,
              response: { output: result },
            });
          }
          awaitingPostToolAnswer = true;
          ws?.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.modelTurn?.parts?.length) {
          for (const p of sc.modelTurn.parts) {
            if (typeof p.text === "string" && p.text && !p.thought) {
              awaitingPostToolAnswer = false;
              outputText += p.text;
              options.onDelta?.(p.text);
            }
          }
        }

        if (typeof sc.outputTranscription?.text === "string" && sc.outputTranscription.text) {
          awaitingPostToolAnswer = false;
          outputText += sc.outputTranscription.text;
          options.onDelta?.(sc.outputTranscription.text);
        }

        if (sc.turnComplete) {
          // gemini-4-live emits an empty turnComplete immediately after toolResponse BEFORE
          // starting its actual spoken/transcript answer turn — wait for the real answer!
          if (!outputText.trim() && (awaitingPostToolAnswer || totalToolCalls > 0)) {
            return;
          }
          finish(undefined, {
            text: outputText.trim(),
            model: ADMIN_DEEP_MODEL,
            modalityUsed: modalities.includes("TEXT") ? "TEXT" : "AUDIO_TRANSCRIPT",
            toolCallsExecuted: totalToolCalls,
            elapsedMs: Math.round(performance.now() - start),
          });
        }
      };
    });
  };

  // Always connect directly with ["AUDIO"] + outputAudioTranscription (gemini-4-live rejects ["TEXT"] with 1007).
  return await attempt(["AUDIO"]);
}

/**
 * Engine A: Persistent bidirectional WebSocket session on `gemini-3.8-live`
 * for the Global Admin Live Call & multitask voice/text copilot.
 */
export interface GeminiLiveCallbacks {
  onStatus?: (state: "connecting" | "ready" | "speaking" | "listening" | "closed" | "error", detail?: string) => void;
  onUserTranscript?: (text: string) => void;
  onModelText?: (chunk: string, isTranscript: boolean) => void;
  onTurnComplete?: () => void;
  onInterrupted?: () => void;
  onToolCall?: ToolHandler;
  onToolExecuted?: (name: string, args: Record<string, unknown>, result: Record<string, unknown>) => void;
}

export class GeminiLiveSession {
  private ws: WebSocket | null = null;
  private playbackCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micCtx: AudioContext | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private playQueueTime = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  private closedManually = false;

  readonly model: typeof ADMIN_LIVE_MODEL = ADMIN_LIVE_MODEL;

  async connect(
    options: { systemInstruction?: string; tools?: ToolDeclaration[]; voiceName?: string },
    cb: GeminiLiveCallbacks
  ): Promise<void> {
    this.closedManually = false;
    cb.onStatus?.("connecting");
    const auth = await resolveMasterAiAuth(ADMIN_LIVE_MODEL);

    return await new Promise<void>((resolve, reject) => {
      let resolved = false;
      const ws = new WebSocket(auth.wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify(
            buildLiveSetupPayload({
              model: ADMIN_LIVE_MODEL,
              systemInstruction: options.systemInstruction,
              tools: options.tools,
              modalities: ["AUDIO"],
              voiceName: options.voiceName,
            })
          )
        );
      };

      ws.onerror = () => {
        cb.onStatus?.("error", "Live WebSocket সংযোগে সমস্যা হয়েছে।");
        if (!resolved) {
          resolved = true;
          reject(new Error("gemini-3.8-live connection failed"));
        }
      };

      ws.onclose = (ev) => {
        this.stopMic();
        this.clearAudioQueue();
        if (!resolved) {
          resolved = true;
          reject(new Error(`gemini-3.8-live closed (code=${ev.code}${ev.reason ? `: ${ev.reason}` : ""})`));
        }
        if (!this.closedManually) {
          cb.onStatus?.("closed", `code=${ev.code}`);
        }
      };

      ws.onmessage = async (ev) => {
        const msg = await decodeWsMessage(ev.data);
        if (!msg) return;

        if (msg.setupComplete && !resolved) {
          resolved = true;
          cb.onStatus?.("ready");
          resolve();
          return;
        }

        if (msg.toolCall?.functionCalls?.length && cb.onToolCall) {
          const responses: Array<Record<string, unknown>> = [];
          for (const fc of msg.toolCall.functionCalls) {
            const args = (fc.args || {}) as Record<string, unknown>;
            const name = String(fc.name || "");
            let result: Record<string, unknown>;
            try {
              result = await cb.onToolCall(name, args);
            } catch (e: any) {
              result = { ok: false, error: String(e?.message || e) };
            }
            cb.onToolExecuted?.(name, args, result);
            responses.push({ id: fc.id, name, response: { output: result } });
          }
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
          }
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) {
          // 100% server-side VAD: honor server interruption signal directly without client-side blocking.
          this.clearAudioQueue();
          cb.onInterrupted?.();
        }
        if (typeof sc.inputTranscription?.text === "string" && sc.inputTranscription.text) {
          cb.onUserTranscript?.(sc.inputTranscription.text);
        }
        if (typeof sc.outputTranscription?.text === "string" && sc.outputTranscription.text) {
          cb.onModelText?.(sc.outputTranscription.text, true);
        }
        if (sc.modelTurn?.parts?.length) {
          for (const p of sc.modelTurn.parts) {
            if (typeof p.text === "string" && p.text && !p.thought) {
              cb.onModelText?.(p.text, false);
            }
            const audioData = p.inlineData?.data;
            const mime = String(p.inlineData?.mimeType || "");
            if (audioData && mime.startsWith("audio/pcm")) {
              cb.onStatus?.("speaking");
              this.enqueuePcm24k(audioData);
            }
          }
        }
        if (sc.turnComplete) {
          cb.onTurnComplete?.();
          if (this.micStream) cb.onStatus?.("listening");
          else cb.onStatus?.("ready");
        }
      };
    });
  }

  sendText(text: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text }] }],
          turnComplete: true,
        },
      })
    );
  }

  /**
   * Injects fresh live context (e.g., after store hydration finishes) into an already-open
   * Live session without triggering an unprompted AI reply.
   */
  sendContextNote(text: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text }] }],
          turnComplete: false,
        },
      })
    );
  }

  async startMic(onStatus?: (s: "listening" | "error", detail?: string) => void): Promise<void> {
    if (this.micStream) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.micStream = stream;
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AC({ sampleRate: 16000 });
      this.micCtx = ctx;
      const src = ctx.createMediaStreamSource(stream);
      // Smaller 2048 buffer lowers audio chunk latency compared to 4096.
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      this.micProcessor = proc;

      proc.onaudioprocess = (ev) => {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        // 100% server-side VAD: stream raw downsampled 16kHz PCM straight to Gemini Live with zero client-side gating.
        const input = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16k(input, ctx.sampleRate || 48000);
        const bytes = new Uint8Array(pcm16.buffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        // gemini-3.8-live requires realtimeInput.audio (not deprecated mediaChunks).
        this.ws.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                mimeType: "audio/pcm;rate=16000",
                data: btoa(binary),
              },
            },
          })
        );
      };

      src.connect(proc);
      proc.connect(ctx.destination);
      onStatus?.("listening");
    } catch (e: any) {
      onStatus?.("error", e?.message || "মাইক্রোফোন অনুমতি পাওয়া যায়নি।");
      throw e;
    }
  }

  stopMic(): void {
    try { this.micProcessor?.disconnect(); } catch {}
    this.micProcessor = null;
    try { this.micCtx?.close(); } catch {}
    this.micCtx = null;
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  private enqueuePcm24k(base64: string): void {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    if (!this.playbackCtx || this.playbackCtx.state === "closed") {
      this.playbackCtx = new AC({ sampleRate: 24000 });
      this.playQueueTime = this.playbackCtx.currentTime;
    }
    const ctx = this.playbackCtx;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});

    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 0x8000;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, this.playQueueTime);
    src.start(startAt);
    this.playQueueTime = startAt + buffer.duration;
    this.activeSources.push(src);
    src.onended = () => {
      this.activeSources = this.activeSources.filter((s) => s !== src);
    };
  }

  clearAudioQueue(): void {
    for (const s of this.activeSources) {
      try { s.stop(); } catch {}
    }
    this.activeSources = [];
    if (this.playbackCtx) this.playQueueTime = this.playbackCtx.currentTime;
  }

  close(): void {
    this.closedManually = true;
    this.stopMic();
    this.clearAudioQueue();
    try { this.ws?.close(1000, "closed by admin"); } catch {}
    this.ws = null;
    try { this.playbackCtx?.close(); } catch {}
    this.playbackCtx = null;
  }
}

export interface HandshakeCheck {
  model: AllowedAdminModel;
  ok: boolean;
  ms: number;
  error?: string;
}

/**
 * Tests both `gemini-3.8-live` and `gemini-4-live` WebSocket `setupComplete` handshakes
 * using the single unified Master AI Key.
 */
export async function testDualLiveHandshake(): Promise<HandshakeCheck[]> {
  const probe = async (model: AllowedAdminModel): Promise<HandshakeCheck> => {
    const t0 = performance.now();
    try {
      const auth = await resolveMasterAiAuth(model);
      return await new Promise<HandshakeCheck>((resolve) => {
        let done = false;
        const ws = new WebSocket(auth.wsUrl);
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          try { ws.close(); } catch {}
          resolve({ model, ok: false, ms: Math.round(performance.now() - t0), error: "Handshake timeout (10s)" });
        }, 10000);

        ws.onopen = () => {
          ws.send(
            JSON.stringify(
              buildLiveSetupPayload({
                model,
                // Both gemini-3.8-live and gemini-4-live require AUDIO modality (TEXT returns WS 1007).
                modalities: ["AUDIO"],
              })
            )
          );
        };
        ws.onmessage = async (ev) => {
          const msg = await decodeWsMessage(ev.data);
          if (msg?.setupComplete && !done) {
            done = true;
            clearTimeout(timer);
            try { ws.close(1000, "probe ok"); } catch {}
            resolve({ model, ok: true, ms: Math.round(performance.now() - t0) });
          }
        };
        ws.onerror = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({ model, ok: false, ms: Math.round(performance.now() - t0), error: "WebSocket error" });
        };
        ws.onclose = (ev) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({
            model,
            ok: false,
            ms: Math.round(performance.now() - t0),
            error: `Closed code=${ev.code}${ev.reason ? ` (${ev.reason})` : ""}`,
          });
        };
      });
    } catch (e: any) {
      return {
        model,
        ok: false,
        ms: Math.round(performance.now() - t0),
        error: String(e?.message || e),
      };
    }
  };

  return await Promise.all([probe(ADMIN_LIVE_MODEL), probe(ADMIN_DEEP_MODEL)]);
}
