import type { FormFlowConfig, FormFlowEvent, Scalar } from "./types";

const enc = encodeURIComponent;

/** What the page request carries besides the address. */
export type Launch = {
  /** `<baseUrl>/embed/<slug>?native=1&hold=1&uid=&variant=&lang=&section=` plus chrome options; no attribute, token, scheme or personal value (those never sit in a URL). */
  url: string;
  /** x-formflow-init: uid signature, Atlas token, prefill, hidden and (when they fit) attributes, as base64url JSON. Sent once with the page request, never logged as part of an address. */
  headers: Record<string, string>;
  /** Runs before the page: hands the attributes and colour scheme to the held form (window.__ffInit). Size is not limited here, unlike a header. */
  script: string;
  /** Address plus the non-attribute header values: what must be identical for a prefetched form to be adopted (attributes and scheme are pushed after). */
  key: string;
  /** What `script` carries, for later diffs. */
  init: { attributes: Record<string, Scalar>; scheme?: "light" | "dark" | "system" };
};

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** UTF-8 base64url without padding; Hermes before 0.74 has no btoa. */
export function b64url(s: string): string {
  const bytes: number[] = [];
  for (const m of encodeURIComponent(s).match(/%[0-9A-F]{2}|./g) ?? []) bytes.push(m.length === 3 ? parseInt(m.slice(1), 16) : m.charCodeAt(0));
  let o = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    o += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "") + (i + 2 < bytes.length ? B64[n & 63] : "");
  }
  return o;
}

/** Header budget: proxies cut off near 8 KB per header line; attributes beyond this travel only through the init script (client-side conditions, not server targeting). */
export const HEADER_ATTR_BUDGET = 6000;

/** The page request for a form: a short address, a header with the sensitive values, and an init script with the attributes. `attributes` here are the already collected ones. */
export function buildLaunch(c: FormFlowConfig): Launch {
  const hdr: Record<string, string> = {};
  if (c.uidSignature) hdr.uid_sig = c.uidSignature;
  if (c.atlasToken) hdr.atlas_token = c.atlasToken;
  for (const [k, v] of Object.entries(c.hidden ?? {})) hdr[`hidden.${k}`] = String(v);
  for (const [k, v] of Object.entries(c.prefill ?? {})) hdr[`prefill.${k}`] = String(v);
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(c.attributes ?? {})) attrs[`attrs.${k}`] = String(v);
  const all = { ...hdr, ...attrs };
  const body = b64url(JSON.stringify(all)).length <= HEADER_ATTR_BUDGET ? all : hdr;
  const init = { attributes: c.attributes ?? {}, ...(c.appearance?.colorScheme ? { scheme: c.appearance.colorScheme } : {}) };
  const url = buildFormUrl(c);
  return { url, key: url + "\n" + JSON.stringify(hdr), headers: Object.keys(body).length ? { "x-formflow-init": b64url(JSON.stringify(body)) } : {}, script: `window.__ffInit=${JSON.stringify(init)};true;`, init };
}

/** `<baseUrl>/embed/<slug>?native=1&hold=1&uid=&variant=&lang=&answers=1&close=1&section=&hideHeader=1...`; every value URL-encoded. Identity secrets, attributes, prefill, hidden values and the colour scheme are not in it: see buildLaunch. */
export function buildFormUrl(c: FormFlowConfig): string {
  const slug = c.slug ?? c.formId;
  if (!slug) throw new Error("FormFlow: slug is required");
  const base = c.baseUrl.replace(/\/+$/, "");
  const q: string[] = ["native=1", "hold=1", `sdk=${enc(c.sdk ?? "react-native")}`];
  if (c.uid) q.push(`uid=${enc(c.uid)}`);
  if (c.variant) q.push(`variant=${enc(c.variant)}`);
  if (c.variant && c.experimentId) q.push(`xp=${enc(c.experimentId)}`);
  if (c.locale) q.push(`lang=${enc(c.locale)}`);
  if (c.includeAnswers) q.push("answers=1");
  if (c.showClose) q.push("close=1");
  const cs = consentState(c.consent);
  if (cs) q.push(`consent=${cs}`);
  if (c.skippable) q.push("skippable=1");
  if (c.returnUrl) q.push(`return_url=${enc(c.returnUrl)}`);
  if (c.test) q.push("test=1");
  if (c.startAt) q.push(`section=${enc(c.startAt)}`);
  if (c.journeyStage) q.push(`js=${enc(c.journeyStage)}`);
  if (c.errorDisplay === "host") q.push("errors=host");
  if (c.resume === false) q.push("resume=0");
  const sid = c.posthogSessionId ?? c.posthog?.getSessionId?.();
  const did = c.posthogDistinctId ?? c.posthog?.getDistinctId?.();
  if (sid) q.push(`ph_session=${enc(sid)}`);
  if (did) q.push(`ph_distinct=${enc(did)}`);
  if (c.hideHeader) q.push("hideHeader=1");
  if (c.hideFooter) q.push("hideFooter=1");
  if (c.transparent) q.push("transparent=1");
  if (c.padding !== undefined) q.push(`padding=${Math.round(c.padding)}`);
  if (c.maxWidth !== undefined) q.push(`maxWidth=${Math.round(c.maxWidth)}`);
  const a = c.appearance;
  if (a?.accent) q.push(`accent=${enc(a.accent)}`);
  if (a?.fontFamily) q.push(`font=${enc(a.fontFamily)}`);
  return `${base}/embed/${enc(slug)}?${q.join("&")}`;
}

/** "granted", "denied" or undefined (no signal: the form holds everything back). */
export function consentState(v: FormFlowConfig["consent"]): "granted" | "denied" | undefined {
  if (v && typeof v === "object") v = v.statistics;
  return v === true || v === "granted" ? "granted" : v === false || v === "denied" ? "denied" : undefined;
}

/** The in-app route of a redirect: its `route`, else the path of a custom-scheme url (myapp://tool/x gives "tool/x"); null for http(s) addresses. */
export function routeOf(d: { url?: string; route?: string }): string | null {
  if (d.route) return d.route;
  const m = /^(?!https?:)[a-z][a-z0-9+.-]*:\/\/(.+)$/i.exec(d.url ?? "");
  return m ? m[1].replace(/^\/+/, "") : null;
}

const hostOf = (u: string): string | null => { const m = /^https?:\/\/([^/?#]+)/i.exec(u); return m ? m[1].toLowerCase() : null; };

/** Only the configured host (and about:blank) may load inside the WebView; everything else opens outside. */
export function isAllowedNavigation(url: string, baseUrl: string): boolean {
  if (url === "about:blank" || url === "about:srcdoc") return true; // srcdoc: custom-component and lottie frames
  const h = hostOf(url);
  return h !== null && h === hostOf(baseUrl);
}

const TYPES = new Set(["request", "ready", "view", "start", "step", "answer", "complete", "submit", "progress", "close", "error", "resize", "skip", "holdout", "redirect", "unsupported"]);

/** Parse a WebView message. Returns null for anything that is not a FormFlow message. `submit` is folded into `complete`; `resize` is dropped. */
export function parseEvent(raw: unknown): FormFlowEvent | null {
  let o: unknown = raw;
  if (typeof raw === "string") { try { o = JSON.parse(raw); } catch { return null; } }
  if (!o || typeof o !== "object") return null;
  const m = o as { source?: unknown; type?: unknown; formId?: unknown; data?: unknown };
  if (m.source !== "formflow" || typeof m.type !== "string" || !TYPES.has(m.type)) return null;
  if (m.type === "resize" || m.type === "submit") return null; // `complete` follows `submit` in native mode
  const data = m.data && typeof m.data === "object" ? m.data : {};
  return { type: m.type, formId: typeof m.formId === "string" ? m.formId : "", data } as FormFlowEvent;
}
