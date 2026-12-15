import { describe, expect, it, vi } from "vitest";
vi.mock("react-native", () => ({ Platform: { OS: "ios", Version: "17" } }));
import { b64url, buildFormUrl, buildLaunch, isAllowedNavigation, parseEvent } from "./url";
import { decisionToProps } from "./client";

describe("buildFormUrl", () => {
  it("builds and encodes everything", () => {
    const u = buildFormUrl({ baseUrl: "https://f.example.com/", slug: "on boarding", uid: "u 1&x", variant: "v2", locale: "de", hidden: { plan: "pro/1" }, prefill: { email: "a+b@c.co" }, includeAnswers: true });
    expect(u).toBe("https://f.example.com/embed/on%20boarding?native=1&hold=1&sdk=react-native&uid=u%201%26x&variant=v2&lang=de&answers=1");
  });
  it("omits answers by default and requires a slug", () => {
    expect(buildFormUrl({ baseUrl: "https://f.co", formId: "x" })).toBe("https://f.co/embed/x?native=1&hold=1&sdk=react-native");
    expect(() => buildFormUrl({ baseUrl: "https://f.co" })).toThrow();
  });
});

describe("navigation", () => {
  it("allows only the base host", () => {
    expect(isAllowedNavigation("https://f.example.com/embed/x", "https://f.example.com")).toBe(true);
    expect(isAllowedNavigation("https://evil.com/", "https://f.example.com")).toBe(false);
    expect(isAllowedNavigation("https://f.example.com.evil.com/", "https://f.example.com")).toBe(false);
    expect(isAllowedNavigation("about:blank", "https://f.example.com")).toBe(true);
  });
});

describe("parseEvent", () => {
  it("parses strings and objects, ignores foreign messages", () => {
    const m = { source: "formflow", type: "step", formId: "f", data: { index: 1, fieldId: "a", total: 3 } };
    const { source: _, ...event } = m;
    expect(parseEvent(JSON.stringify(m))).toEqual(event);
    expect(parseEvent(m)).toEqual(event);
    expect(parseEvent("nope")).toBeNull();
    expect(parseEvent({ source: "other", type: "step" })).toBeNull();
    expect(parseEvent({ source: "formflow", type: "resize", data: { height: 1 } })).toBeNull();
  });
});

describe("identity and appearance", () => {
  it("keeps the signature, scheme and attributes out of the URL (they go in the init header and message)", () => {
    const u = buildFormUrl({ baseUrl: "https://f.co", slug: "x", uid: "u", uidSignature: "ab/c=", posthogSessionId: "s1", posthogDistinctId: "d1", resume: false, appearance: { colorScheme: "dark", accent: "#112233", fontFamily: "Inter" }, attributes: { plan: "pro", app_version: "1.2" } });
    expect(u).toBe("https://f.co/embed/x?native=1&hold=1&sdk=react-native&uid=u&resume=0&ph_session=s1&ph_distinct=d1&accent=%23112233&font=Inter");
    expect(u).not.toMatch(/uid_sig|atlas|attrs\.|scheme=/);
  });
  it("reads posthog from a client object", () => {
    expect(buildFormUrl({ baseUrl: "https://f.co", slug: "x", posthog: { getSessionId: () => "S", getDistinctId: () => "D" } })).toContain("ph_session=S&ph_distinct=D");
  });
  it("parses request events", () => {
    const m = { source: "formflow", type: "request", formId: "f", data: { requestId: "r", action: "notifications", params: {} } };
    expect(parseEvent(m)?.type).toBe("request");
  });
});

describe("routes, consent and skip", () => {
  it("maps a redirect to an in-app route", async () => {
    const { routeOf } = await import("./url");
    expect(routeOf({ url: "", route: "tool/merge-pdf" })).toBe("tool/merge-pdf");
    expect(routeOf({ url: "pdfofile://tool/merge-pdf" })).toBe("tool/merge-pdf");
    expect(routeOf({ url: "https://x.co/a" })).toBeNull();
  });
  it("puts consent, skip and return url on the form url", () => {
    const u = buildFormUrl({ baseUrl: "https://f.co", slug: "x", consent: { statistics: true }, skippable: true, returnUrl: "app://home", test: true });
    expect(u).toContain("consent=granted");
    expect(u).toContain("skippable=1&return_url=app%3A%2F%2Fhome&test=1");
    expect(buildFormUrl({ baseUrl: "https://f.co", slug: "x" })).not.toContain("consent=");
  });
  it("parses the new bridge messages", () => {
    expect(parseEvent(JSON.stringify({ source: "formflow", type: "skip", formId: "f", data: {} }))?.type).toBe("skip");
    expect(parseEvent(JSON.stringify({ source: "formflow", type: "redirect", formId: "f", data: { url: "", route: "a/b" } }))?.type).toBe("redirect");
  });
});

describe("startAt and errorDisplay", () => {
  it("sends section and errors=host", () => {
    expect(buildFormUrl({ baseUrl: "https://f.co", slug: "x", startAt: "s 2", errorDisplay: "host" })).toBe("https://f.co/embed/x?native=1&hold=1&sdk=react-native&section=s%202&errors=host");
    expect(buildFormUrl({ baseUrl: "https://f.co", slug: "x", errorDisplay: "inline" })).not.toContain("errors=");
  });
});

const dec = (h: string) => JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as Record<string, string>;

describe("buildLaunch", () => {
  it("keeps secrets, attributes and scheme out of the address", () => {
    const l = buildLaunch({ baseUrl: "https://f.co", slug: "x", uid: "u1", uidSignature: "sig", atlasToken: "jwt", startAt: "s2", attributes: { plan: "pro", n: 2 }, prefill: { email: "a@b.c" }, hidden: { src: "ad" }, appearance: { colorScheme: "dark", accent: "#112233" } });
    expect(l.url).toBe("https://f.co/embed/x?native=1&hold=1&sdk=react-native&uid=u1&section=s2&accent=%23112233");
    expect(dec(l.headers["x-formflow-init"])).toEqual({ uid_sig: "sig", atlas_token: "jwt", "hidden.src": "ad", "prefill.email": "a@b.c", "attrs.plan": "pro", "attrs.n": "2" });
    expect(l.script).toBe('window.__ffInit={"attributes":{"plan":"pro","n":2},"scheme":"dark"};true;');
  });
  it("sends large attributes only through the init script", () => {
    const big = { platforms: JSON.stringify(Array.from({ length: 400 }, (_, i) => `platform-${i}`)) };
    const l = buildLaunch({ baseUrl: "https://f.co", slug: "x", uidSignature: "sig", attributes: big });
    expect(dec(l.headers["x-formflow-init"])).toEqual({ uid_sig: "sig" });
    expect(l.script).toContain("platform-399");
  });
  it("sends no header when there is nothing to send, and the key ignores attributes", () => {
    const a = buildLaunch({ baseUrl: "https://f.co", slug: "x" });
    expect(a.headers).toEqual({});
    expect(buildLaunch({ baseUrl: "https://f.co", slug: "x", attributes: { a: 1 } }).key).toBe(a.key);
  });
  it("maps the web SDK options to address params", () => {
    expect(buildFormUrl({ baseUrl: "https://f.co", slug: "x", hideHeader: true, hideFooter: true, transparent: true, padding: 0, maxWidth: 640, errorDisplay: "host" })).toBe("https://f.co/embed/x?native=1&hold=1&sdk=react-native&errors=host&hideHeader=1&hideFooter=1&transparent=1&padding=0&maxWidth=640");
  });
  it("carries the experiment of a decided variant (exposeAt) and allows srcdoc frames", () => {
    expect(buildFormUrl({ baseUrl: "https://f.co", slug: "x", variant: "v2", experimentId: "exp_1" })).toBe("https://f.co/embed/x?native=1&hold=1&sdk=react-native&variant=v2&xp=exp_1");
    expect(buildFormUrl({ baseUrl: "https://f.co", slug: "x", experimentId: "exp_1" })).not.toContain("xp=");
    expect(isAllowedNavigation("about:srcdoc", "https://f.co")).toBe(true);
    expect(parseEvent(JSON.stringify({ source: "formflow", type: "unsupported", formId: "f", data: { feature: "media_autoplay" } }))?.type).toBe("unsupported");
  });
  it("turns a decision into props: variant, experiment and the section to resume at", () => {
    expect(decisionToProps({ show: true, reason: "x", slug: "s", variantId: "v", experimentId: "e", resume: { sectionId: "sec2" } })).toEqual({ slug: "s", variant: "v", experimentId: "e", startAt: "sec2" });
  });
  it("encodes UTF-8 as base64url", () => { for (const s of ["", "a", "ab", "abc", "é€😀 ok"]) expect(b64url(s)).toBe(Buffer.from(s).toString("base64url")); });
});

describe("journey stages", () => {
  it("opens the form for the decided stage", () => {
    const p = decisionToProps({ show: true, slug: "onb", reason: "ok", journeyStep: { journeyId: "jrn_1", stageId: "plan", name: "Plan", index: 1, total: 2 } });
    expect(p?.journeyStage).toBe("plan");
    expect(buildFormUrl({ baseUrl: "https://formize.net", slug: "onb", journeyStage: "plan" } as never)).toContain("js=plan");
  });
});
