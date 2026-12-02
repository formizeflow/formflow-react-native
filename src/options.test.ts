import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("react-native", () => ({ Platform: { OS: "ios", Version: "17" } }));
import { collectAttributes, diffAttributes } from "./attributes";
import { dispatch } from "./dispatch";
import { POOL_MAX, POOL_TTL_MS, poolAdd, poolEntries, poolMessage, poolPeek, poolRelease, poolTake, resetPool } from "./pool";
import { buildLaunch } from "./url";

const ev = { type: "complete", formId: "f", data: { submissionId: "s", outcome: {} } } as const;

describe("onSubmit and the onComplete alias", () => {
  it("onSubmit wins; onComplete still works alone; never both", () => {
    const a = vi.fn(), b = vi.fn();
    dispatch(ev, { onSubmit: a, onComplete: b });
    expect(a).toHaveBeenCalledTimes(1); expect(b).not.toHaveBeenCalled();
    dispatch(ev, { onComplete: b });
    expect(b).toHaveBeenCalledTimes(1);
  });
});

describe("deviceInfo", () => {
  it("adds attributes (object or function) under the caller's own, even without auto attributes", () => {
    expect(collectAttributes({ autoAttributes: false, deviceInfo: { device_model: "Pixel" }, attributes: { a: 1 } })).toEqual({ device_model: "Pixel", a: 1 });
    expect(collectAttributes({ autoAttributes: false, deviceInfo: () => ({ device_model: "X", a: 0 }), attributes: { a: 1 } })).toEqual({ device_model: "X", a: 1 });
    expect(collectAttributes({ autoAttributes: false, deviceInfo: () => { throw new Error("x"); } })).toEqual({});
  });
  it("diffs attributes for setAttributes", () => { expect(diffAttributes({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 })).toEqual({ b: 3, c: 4 }); expect(diffAttributes({ a: 1 }, {})).toEqual({ a: null }); });
});

describe("prefetch pool", () => {
  const l = (slug: string, attrs = {}) => buildLaunch({ baseUrl: "https://f.co", slug, uidSignature: "s", attributes: attrs });
  beforeEach(resetPool);

  it("adopts a warm form once, replaying what it already said", () => {
    const e = poolAdd("https://f.co", l("a"))!;
    poolMessage(e, JSON.stringify({ source: "formflow", type: "ready", formId: "f", data: {} }));
    expect(e.ready).toBe(true);
    expect(poolPeek(l("a", { plan: "pro" }))).toBe(true); // attributes do not change the key
    const got: string[] = [];
    expect(poolTake(l("b"), () => undefined)).toBeNull();
    expect(poolTake(l("a"), (r) => got.push(r))).toBe(e);
    expect(got).toHaveLength(1);
    expect(poolTake(l("a"), () => undefined)).toBeNull(); // single use
    poolMessage(e, "later"); expect(got).toHaveLength(2);
  });
  it("keeps at most POOL_MAX warm forms, drops the oldest, ignores duplicates and expired ones", () => {
    poolAdd("https://f.co", l("a")); poolAdd("https://f.co", l("a"));
    expect(poolEntries()).toHaveLength(1);
    for (const s of ["b", "c"]) poolAdd("https://f.co", l(s));
    expect(poolEntries().map((x) => x.launch.url)).toEqual([l("b").url, l("c").url]);
    expect(poolEntries()).toHaveLength(POOL_MAX);
    expect(poolPeek(l("b"), Date.now() + POOL_TTL_MS + 1)).toBe(false);
    poolRelease(poolEntries()[0].id);
    expect(poolEntries()).toHaveLength(1);
  });
});
