import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { BackHandler, View, type StyleProp, type ViewStyle } from "react-native";
import { collectAttributes, diffAttributes } from "./attributes";
import { FormWebView } from "./FormWebView";
import { Loader, RetryNotice } from "./Loader";
import { poolFrame, poolPeek, poolRelease, poolTake, type PoolEntry, type WebViewHandle } from "./pool";
import type { FormFlowCallbacks, Scalar, FormFlowConfig } from "./types";
import { dispatch } from "./dispatch";
import { buildLaunch, consentState, parseEvent } from "./url";

export { dispatch };

export type FormFlowFormProps = FormFlowConfig & FormFlowCallbacks & { style?: StyleProp<ViewStyle> };

export type FormFlowHandle = {
  /** Merge attributes into the running form (null deletes a key); every condition re-evaluates, nothing reloads. */
  setAttributes(patch: Record<string, Scalar | null>): void;
  /** Switch the colour scheme of the running form without reloading. */
  setColorScheme(scheme: "light" | "dark" | "system"): void;
  /** Start over, ignoring saved progress. */ restart(): void; reload(): void; /** Load the form again after a timeout or failed load (the default UI's button calls this). */ retry(): void; /** Move to a section when its conditions pass. */ goTo(sectionId: string): void; /** End the form as a skip. */ skip(): void; /** Close the form the way its own close button does: the exit prompt (onExitIntent / onSkip) first when the form has one, then onClose. Call it from your back handling or close control. */ requestExit(): void };

export const FormFlowForm = forwardRef<FormFlowHandle, FormFlowFormProps>(function FormFlowForm(props, ref) {
  const { style, loadTimeoutMs = props.timeoutMs ?? 10000 } = props;
  const web = useRef<WebViewHandle>(null);
  const box = useRef<View>(null);
  const [fresh, setFresh] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const settled = useRef(false);
  const t0 = useRef(Date.now());
  const cfg = { ...props, resume: fresh ? false : props.resume, attributes: collectAttributes(props) };
  const launch = useMemo(
    () => buildLaunch(cfg),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.baseUrl, props.slug, props.formId, props.uid, props.uidSignature, props.variant, props.locale, JSON.stringify(props.hidden), JSON.stringify(props.prefill), props.experimentId, props.includeAnswers, props.showClose, props.resume, fresh, JSON.stringify({ ...props.appearance, colorScheme: undefined }), props.startAt, props.errorDisplay, props.posthogSessionId, props.posthogDistinctId, props.appVersion, props.atlasToken, props.skippable, props.returnUrl, props.test, props.hideHeader, props.hideFooter, props.transparent, props.padding, props.maxWidth],
  );
  // A form warmed by FormFlow.prefetch with the same address and identity: peek while rendering, claim in the effect below.
  const [adopting, setAdopting] = useState(() => props.adopt !== false && poolPeek(launch));
  const [entry, setEntry] = useState<PoolEntry | null>(null);
  const entryRef = useRef<PoolEntry | null>(null);
  const target = useCallback(() => entryRef.current?.handle ?? web.current, []);
  const call = useCallback((fn: string, arg: unknown) => target()?.injectJavaScript(`window.FormFlow&&window.FormFlow.native&&window.FormFlow.native.${fn}(${JSON.stringify(arg)});true;`), [target]);
  // A form that is not ready has no exit prompt to run: close at once. Otherwise the frame asks, and posts `close` when the visitor leaves.
  const exit = useCallback(() => {
    if (status !== "ready") { live.current(JSON.stringify({ source: "formflow", type: "close", formId: "", data: {} })); return; }
    call("receive", JSON.stringify({ type: "requestExit" }));
  }, [call, status]);
  const sentAttrs = useRef<Record<string, Scalar>>(cfg.attributes);
  const propAttrs = useRef<Record<string, Scalar>>(cfg.attributes);
  const sentScheme = useRef(props.appearance?.colorScheme);
  const forget = useCallback(() => { if (entryRef.current) poolRelease(entryRef.current.id); entryRef.current = null; setEntry(null); setAdopting(false); }, []);
  const reset = useCallback((again: boolean) => { forget(); settled.current = false; t0.current = Date.now(); setStatus("loading"); if (again) setFresh(true); setNonce((n) => n + 1); }, [forget]);
  useImperativeHandle(ref, () => ({
    setAttributes: (patch) => {
      const next = { ...sentAttrs.current };
      for (const [k, v] of Object.entries(patch)) { if (v === null) delete next[k]; else next[k] = v; }
      sentAttrs.current = next;
      call("setAttributes", patch);
    },
    setColorScheme: (s) => { sentScheme.current = s; call("setColorScheme", s); },
    restart: () => reset(true), retry: () => reset(false), reload: () => target()?.reload(), goTo: (sectionId) => call("receive", JSON.stringify({ type: "goTo", sectionId })), skip: () => call("receive", JSON.stringify({ type: "skip" })),
    requestExit: () => exit(),
  }));

  // Android's hardware back button runs the form's exit prompt instead of leaving the screen.
  useEffect(() => {
    if (!props.interceptBack) return;
    const s = BackHandler.addEventListener("hardwareBackPress", () => { exit(); return true; });
    return () => s.remove();
  }, [props.interceptBack, exit]);

  // Attributes and the colour scheme changing while mounted are pushed into the page (every condition re-evaluates); they never reload it. The first values ride in the init script.
  const attrKey = JSON.stringify(cfg.attributes);
  useEffect(() => {
    // Only keys the prop itself changed are sent, so a ref-set key survives an unrelated prop change.
    const patch = diffAttributes(propAttrs.current, cfg.attributes);
    propAttrs.current = cfg.attributes;
    if (Object.keys(patch).length) { const m = { ...sentAttrs.current }; for (const [k, v] of Object.entries(patch)) { if (v === null) delete m[k]; else m[k] = v; } sentAttrs.current = m; call("setAttributes", patch); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attrKey]);
  const scheme = props.appearance?.colorScheme;
  useEffect(() => {
    if (scheme && scheme !== sentScheme.current) call("setColorScheme", scheme);
    sentScheme.current = scheme;
  }, [scheme, call]);

  // Consent changes after the first load are pushed into the page without reloading it.
  const cs = consentState(props.consent);
  useEffect(() => {
    if (cs) target()?.injectJavaScript(`window.FormFlow&&window.FormFlow.native&&window.FormFlow.native.setConsent(${cs === "granted"});true;`);
  }, [cs, target]);

  const respond = useCallback((requestId: string, result: unknown, error?: string) => {
    const msg = JSON.stringify(JSON.stringify(error !== undefined ? { type: "respond", requestId, error } : { type: "respond", requestId, result: result ?? null }));
    target()?.injectJavaScript(`window.FormFlow&&window.FormFlow.native&&window.FormFlow.native.receive(${msg});true;`);
  }, [target]);

  const onRaw = useCallback((raw: string) => {
    const e = parseEvent(raw);
    if (!e) return;
    if (e.type === "ready") {
      settled.current = true; setStatus("ready");
      e.data = { ...e.data, ms: Math.max(0, Date.now() - t0.current), from: entryRef.current ? "prefetch" : "mount" };
    }
    if (e.type === "request" && props.onRequest) {
      Promise.resolve().then(() => props.onRequest!(e.data)).then((r) => respond(e.data.requestId, r), (err: unknown) => respond(e.data.requestId, null, err instanceof Error ? err.message : "error"));
    }
    dispatch(e, props);
  }, [props, respond]);
  const live = useRef(onRaw);
  live.current = onRaw;
  const fail = (message: string) => {
    if (settled.current) return;
    settled.current = true; setStatus("error"); setError(message);
    props.onError?.({ code: "load_failed", message }); props.onTimeout?.();
  };

  // Claim the warmed form (its earlier messages, ready included, replay now); a launch that no longer matches drops it and mounts normally.
  useEffect(() => {
    if (!adopting) return;
    t0.current = Date.now();
    const e = poolTake(launch, (raw) => live.current(raw));
    if (!e) { setAdopting(false); return; }
    entryRef.current = e; setEntry(e);
    sentAttrs.current = propAttrs.current = e.launch.init.attributes; sentScheme.current = e.launch.init.scheme;
    const patch = diffAttributes(e.launch.init.attributes, cfg.attributes);
    if (Object.keys(patch).length) { const m = { ...e.launch.init.attributes }; for (const [k, v] of Object.entries(patch)) { if (v === null) delete m[k]; else m[k] = v; } sentAttrs.current = m; propAttrs.current = cfg.attributes; call("setAttributes", patch); }
    if (scheme && scheme !== e.launch.init.scheme) { sentScheme.current = scheme; call("setColorScheme", scheme); }
    return () => { if (entryRef.current === e) { poolRelease(e.id); entryRef.current = null; } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adopting]);
  useEffect(() => { if (entryRef.current && entryRef.current.key !== launch.key) forget(); }, [launch.key, forget]);
  // An adopted form is drawn by the host over this box: report where the box is, and follow it through screen transitions.
  const measure = useCallback(() => box.current?.measureInWindow((x, y, width, height) => { const e = entryRef.current; if (e && width > 0) poolFrame(e, { x, y, width, height }); }), []);
  useEffect(() => {
    if (!entry) return;
    measure();
    const t = setInterval(measure, 250);
    return () => clearInterval(t);
  }, [entry, measure]);

  // A slow or failed load must never block the app: report it once, show a retry, let the app carry on.
  useEffect(() => {
    if (adopting && !entry) return;
    settled.current = entry?.ready ?? false;
    const t = setTimeout(() => { if (!settled.current) { settled.current = true; setStatus("error"); setError("The form did not load in time."); props.onError?.({ code: "load_timeout", message: "The form did not load in time" }); props.onTimeout?.(); } }, loadTimeoutMs);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launch.key, nonce, loadTimeoutMs, entry, adopting]);

  return (
    <View style={[{ flex: 1 }, style]}>
      {entry ? <View ref={box} style={{ flex: 1 }} onLayout={measure} /> : adopting ? null : <FormWebView ref={web} key={nonce} launch={launch} baseUrl={props.baseUrl} onRaw={onRaw} onFail={fail} />}
      {status === "loading" && <Loader loader={props.loader} color={props.loaderColor} />}
      {status === "error" && props.errorDisplay !== "host" && <RetryNotice message={error} onRetry={() => reset(false)} />}
    </View>
  );
});
