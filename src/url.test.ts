import { describe, expect, it } from "vitest";
import { buildFormUrl, isAllowedNavigation, parseEvent } from "./url";

describe("buildFormUrl", () => {
  it("builds and encodes everything", () => {
    const u = buildFormUrl({ baseUrl: "https://f.example.com/", slug: "on boarding", uid: "u 1&x", variant: "v2", locale: "de", hidden: { plan: "pro/1" }, prefill: { email: "a+b@c.co" }, includeAnswers: true });
    expect(u).toBe("https://f.example.com/embed/on%20boarding?native=1&uid=u%201%26x&variant=v2&lang=de&answers=1&hidden.plan=pro%2F1&prefill.email=a%2Bb%40c.co");
  });
  it("omits answers by default and requires a slug", () => {
    expect(buildFormUrl({ baseUrl: "https://f.co", formId: "x" })).toBe("https://f.co/embed/x?native=1");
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
  it("adds signature, posthog, appearance, resume and attributes", () => {
    const u = buildFormUrl({ baseUrl: "https://f.co", slug: "x", uid: "u", uidSignature: "ab/c=", posthogSessionId: "s1", posthogDistinctId: "d1", resume: false, appearance: { colorScheme: "dark", accent: "#112233", fontFamily: "Inter" }, attributes: { plan: "pro", app_version: "1.2" } });
    expect(u).toBe("https://f.co/embed/x?native=1&uid=u&uid_sig=ab%2Fc%3D&resume=0&ph_session=s1&ph_distinct=d1&scheme=dark&accent=%23112233&font=Inter&attrs.app_version=1.2&attrs.plan=pro");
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
    expect(buildFormUrl({ baseUrl: "https://f.co", slug: "x", startAt: "s 2", errorDisplay: "host" })).toBe("https://f.co/embed/x?native=1&section=s%202&errors=host");
    expect(buildFormUrl({ baseUrl: "https://f.co", slug: "x", errorDisplay: "inline" })).not.toContain("errors=");
  });
  it("delivers error events to onError", async () => {
    const { dispatch } = await import("./FormFlowForm");
    let got: unknown;
    dispatch({ type: "error", formId: "f", data: { message: "boom", code: "submit_failed" } }, { onError: (e) => { got = e; } });
    expect(got).toEqual({ message: "boom", code: "submit_failed" });
  });
});
