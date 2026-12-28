/**
 * Visible UI Automation Helpers for Admin AI (Non-Destructive, Scoped Settings Allowlist).
 *
 * Lets the Admin AI visibly highlight & click approved UI controls (e.g. "Add Product",
 * "Configure Repeat Reward", "Generate AI Description", or switching /settings tabs)
 * and type into allowlisted form inputs so the admin can watch every step live.
 * Sensitive /settings tabs (Telegram bots, Store identity, Payments/Crypto, API keys)
 * remain strictly blocked from automated edits.
 */

const BLOCKED_ACTION_RE = /(delete|remove|purge|destroy|wipe|reset|clear_all|revoke|logout|drop|truncate)/i;
const ALLOWED_SETTINGS_ACTIONS = new Set(["open_settings_tab", "open_repeat_reward_modal"]);
const ALLOWED_SETTINGS_FIELDS = new Set([
  "seo_title",
  "seo_desc",
  "seo_keywords",
  "seo_canonical",
  "seo_gsc",
  "pickup_address",
  "pickup_map",
  "low_stock_limit",
]);

function isOnSettingsPage(): boolean {
  if (typeof window === "undefined") return false;
  const h = String(window.location.hash || "").toLowerCase();
  const p = String(window.location.pathname || "").toLowerCase();
  return h.includes("/settings") || p.includes("/settings");
}

function flashRing(el: HTMLElement, durationMs = 600): void {
  const prevOutline = el.style.outline;
  const prevOffset = el.style.outlineOffset;
  const prevTransition = el.style.transition;
  el.style.transition = "outline-color 0.2s ease, box-shadow 0.2s ease";
  el.style.outline = "2.5px solid #4f46e5";
  el.style.outlineOffset = "2px";
  window.setTimeout(() => {
    el.style.outline = prevOutline;
    el.style.outlineOffset = prevOffset;
    el.style.transition = prevTransition;
  }, durationMs);
}

function setReactInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor && typeof descriptor.set === "function") {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export interface VisualActionResult {
  ok: boolean;
  actionId: string;
  handledBy?: "event" | "dom_click" | "blocked" | "not_found";
  message: string;
}

export async function runVisualClick(actionId: string, payload?: Record<string, any>): Promise<VisualActionResult> {
  const id = String(actionId || "").trim();
  if (!id || BLOCKED_ACTION_RE.test(id)) {
    return { ok: false, actionId: id, handledBy: "blocked", message: "Destructive action is strictly blocked." };
  }
  if (isOnSettingsPage() && !ALLOWED_SETTINGS_ACTIONS.has(id)) {
    return { ok: false, actionId: id, handledBy: "blocked", message: "Only tab switching (open_settings_tab) is allowed on Settings — Telegram/payments/other controls are explain-only." };
  }

  // Highlight DOM button first so the admin sees exactly what the AI is clicking
  const domEl = document.querySelector<HTMLElement>(`[data-ai-action="${id}"]`);
  if (domEl) {
    try { domEl.scrollIntoView({ behavior: "smooth", block: "center" }); } catch {}
    flashRing(domEl, 700);
    await new Promise((r) => setTimeout(r, 340));
  }

  // Dispatch CustomEvent; listeners call ev.preventDefault() to claim handling cleanly
  const ev = new CustomEvent("rx-admin-ui-action", {
    cancelable: true,
    detail: { actionId: id, payload: payload || {} },
  });
  const notCancelled = window.dispatchEvent(ev);
  if (!notCancelled) {
    return { ok: true, actionId: id, handledBy: "event", message: `Action '${id}' executed visually.` };
  }

  if (domEl) {
    domEl.click();
    return { ok: true, actionId: id, handledBy: "dom_click", message: `Clicked '${id}' button visually.` };
  }

  return { ok: false, actionId: id, handledBy: "not_found", message: `Control '${id}' is not visible on the current page.` };
}

export interface VisualTypeResult {
  ok: boolean;
  fieldId: string;
  message: string;
}

export async function runVisualTypeField(fieldId: string, value: string): Promise<VisualTypeResult> {
  const id = String(fieldId || "").trim();
  if (!id || BLOCKED_ACTION_RE.test(id)) {
    return { ok: false, fieldId: id, message: "Editing this field is blocked by safety policy." };
  }
  if (isOnSettingsPage() && !ALLOWED_SETTINGS_FIELDS.has(id)) {
    return { ok: false, fieldId: id, message: `Field '${id}' on Settings is read-only / explain-only. Only SEO and Pickup & Stock fields can be edited by AI.` };
  }
  const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-ai-field="${id}"]`);
  if (!el) {
    return { ok: false, fieldId: id, message: `Field '${id}' is not currently open/visible. Open the modal first.` };
  }
  try { el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch {}
  el.focus();
  flashRing(el, Math.max(600, Math.min(2000, value.length * 16 + 300)));

  const fullText = String(value ?? "");
  // Type char-by-char for short fields, or larger chunks for long descriptions so animation feels crisp
  const step = fullText.length > 90 ? Math.max(4, Math.ceil(fullText.length / 40)) : 1;
  const delayMs = fullText.length > 90 ? 12 : 16;

  setReactInputValue(el, "");
  for (let i = step; i < fullText.length; i += step) {
    setReactInputValue(el, fullText.slice(0, i));
    await new Promise((r) => setTimeout(r, delayMs));
  }
  setReactInputValue(el, fullText);

  return { ok: true, fieldId: id, message: `Typed value into '${id}' with live animation.` };
}
