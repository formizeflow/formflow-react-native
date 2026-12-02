import { parseEvent, type Launch } from "./url";

export type Frame = { x: number; y: number; width: number; height: number };
export type WebViewHandle = { reload(): void; injectJavaScript(script: string): void };

/** One pre-mounted form. Single use: adopting it takes it out of the pool for good; releasing destroys it. */
export type PoolEntry = {
  id: number;
  /** Launch.key: only a launch with the same address and identity adopts it. */
  key: string;
  baseUrl: string;
  launch: Launch;
  createdAt: number;
  adopted: boolean;
  /** messages (raw WebView strings) received before anyone adopted it, replayed in order on adoption */
  buffer: string[];
  /** set on adoption: where raw messages go from then on */
  sink: ((raw: string) => void) | null;
  ready: boolean;
  readyAt?: number;
  handle: WebViewHandle | null;
  /** where the host draws it once adopted (window coordinates of the form's own box) */
  frame: Frame | null;
};

export const POOL_MAX = 2;
export const POOL_TTL_MS = 5 * 60_000;


let seq = 0;
let entries: PoolEntry[] = [];
const subs = new Set<() => void>();
const emit = () => { for (const f of subs) f(); };
let hosts = 0;

export const subscribePool = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const poolEntries = (): readonly PoolEntry[] => entries;
/** <FormFlowPrefetchHost/> mounts and unmounts; without one, prefetch only warms the connection. */
export function setPoolHost(on: boolean): void { hosts = Math.max(0, hosts + (on ? 1 : -1)); if (!hosts) { entries = []; emit(); } }
export const hasPoolHost = (): boolean => hosts > 0;

/** Add a warmed form; the same launch is kept once, and past POOL_MAX the oldest unadopted one is dropped. */
export function poolAdd(baseUrl: string, launch: Launch, now = Date.now()): PoolEntry | null {
  const key = launch.key;
  entries = entries.filter((e) => e.adopted || now - e.createdAt < POOL_TTL_MS);
  const dup = entries.find((e) => !e.adopted && e.key === key);
  if (dup) return dup;
  const e: PoolEntry = { id: ++seq, key, baseUrl, launch, createdAt: now, adopted: false, buffer: [], sink: null, ready: false, handle: null, frame: null };
  const free = entries.filter((x) => !x.adopted);
  const drop = new Set(free.slice(0, Math.max(0, free.length + 1 - POOL_MAX)).map((x) => x.id));
  entries = [...entries.filter((x) => !drop.has(x.id)), e];
  emit();
  return e;
}

/** Is a warm form waiting for this launch? (No claim: safe to call while rendering.) */
export const poolPeek = (launch: Launch, now = Date.now()): boolean => entries.some((x) => !x.adopted && x.key === launch.key && now - x.createdAt < POOL_TTL_MS);

/** Claim the entry for this launch, if one is warm; `sink` receives its messages from now on (earlier ones are replayed first). */
export function poolTake(launch: Launch, sink: (raw: string) => void, now = Date.now()): PoolEntry | null {
  const key = launch.key;
  const e = entries.find((x) => !x.adopted && x.key === key && now - x.createdAt < POOL_TTL_MS);
  if (!e) return null;
  e.adopted = true; e.sink = sink;
  for (const m of e.buffer.splice(0)) sink(m);
  emit();
  return e;
}

export function poolRelease(id: number): void { const n = entries.length; entries = entries.filter((e) => e.id !== id); if (entries.length !== n) emit(); }
export function poolFrame(e: PoolEntry, f: Frame | null): void {
  const o = e.frame;
  if (o === f || (o && f && o.x === f.x && o.y === f.y && o.width === f.width && o.height === f.height)) return;
  e.frame = f; emit();
}

/** A raw message from the entry's WebView: forwarded to the adopter, else kept (bounded) until one comes. */
export function poolMessage(e: PoolEntry, raw: string): void {
  if (!e.ready && parseEvent(raw)?.type === "ready") { e.ready = true; e.readyAt = Date.now(); }
  if (e.sink) e.sink(raw); else if (e.buffer.length < 50) e.buffer.push(raw);
}

/** Test hook. */
export function resetPool(): void { entries = []; hosts = 0; seq = 0; subs.clear(); }
