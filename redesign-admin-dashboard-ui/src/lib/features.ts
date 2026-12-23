// Live runtime feature resolution: prioritize Cloudflare Function's cached site_config
// in localStorage['rx_site_config'] (synced from /api/public-data) and window.hasFeature,
// falling back to build-time window.CONFIG.FEATURES so package locks update without rebuilds.
function readStoredRuntimeFeatures(): Record<string, boolean> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("rx_site_config");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.features === "object" && parsed.features !== null) {
      return parsed.features as Record<string, boolean>;
    }
  } catch {}
  return null;
}

export function hasFeature(code?: string): boolean {
  if (!code) return true;
  if (typeof window === "undefined") return true;
  const win = window as any;
  if (typeof win.hasFeature === "function") {
    try {
      return Boolean(win.hasFeature(code));
    } catch {}
  }
  const runtimeFeatures = readStoredRuntimeFeatures();
  if (runtimeFeatures && typeof runtimeFeatures[code] === "boolean") {
    return runtimeFeatures[code];
  }
  const f = win.CONFIG?.FEATURES as Record<string, boolean> | undefined;
  if (!f) return true;
  return f[code] !== false;
}

let inFlightSync: Promise<boolean> | null = null;

/**
 * Fetch live feature flags from edge-cached `/api/public-data?chunk=1` so the
 * Web Admin Panel always enforces the site's current Cloudflare FEATURE_FLAGS plan.
 * Deduplicates concurrent calls and aborts after 2.5s so admin load never stalls.
 */
export function syncRuntimeFeatures(): Promise<boolean> {
  if (typeof window === "undefined" || typeof fetch !== "function") return Promise.resolve(false);
  if (inFlightSync) return inFlightSync;
  inFlightSync = (async () => {
    const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), 2500) : null;
    try {
      const res = await fetch("/api/public-data?chunk=1", {
        credentials: "same-origin",
        signal: ac?.signal,
      });
      if (!res.ok) return false;
      const data = await res.json();
      const sc = data?.site_config;
      if (!sc || typeof sc !== "object" || !sc.features || typeof sc.features !== "object") {
        return false;
      }
      const prevFeatures = JSON.stringify(readStoredRuntimeFeatures() || (window as any).CONFIG?.FEATURES || {});
      try {
        const existingRaw = window.localStorage.getItem("rx_site_config");
        const existing = existingRaw ? JSON.parse(existingRaw) : {};
        window.localStorage.setItem("rx_site_config", JSON.stringify({ ...existing, ...sc }));
      } catch {}
      const win = window as any;
      if (!win.CONFIG) win.CONFIG = {};
      win.CONFIG.FEATURES = { ...(win.CONFIG.FEATURES || {}), ...sc.features };
      // Update in-memory runtime map immediately so hasFeature() reflects fresh flags without reload
      win.__rxLiveFeatures = { ...sc.features };
      const nextFeatures = JSON.stringify(sc.features);
      return prevFeatures !== nextFeatures;
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
      inFlightSync = null;
    }
  })();
  return inFlightSync;
}
