import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Linking, type StyleProp, type ViewStyle } from "react-native";
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from "react-native-webview";
import { collectAttributes } from "./attributes";
import type { FormFlowCallbacks, Scalar, FormFlowConfig, FormFlowEvent } from "./types";
import { buildFormUrl, consentState, isAllowedNavigation, parseEvent } from "./url";
import { USER_AGENT_SUFFIX } from "./version";

type WebViewHandle = { reload(): void; injectJavaScript(script: string): void };
// The generic .d.ts types WebView as a FunctionComponent without ref; every platform build is a forwardRef.
const WebView = RNWebView as unknown as React.ComponentType<WebViewProps & React.RefAttributes<WebViewHandle>>;

export type FormFlowFormProps = FormFlowConfig & FormFlowCallbacks & { style?: StyleProp<ViewStyle> };

/** Dispatch one parsed event to the matching callbacks. Exported for tests. */
export function dispatch(e: FormFlowEvent, cb: FormFlowCallbacks): void {
  switch (e.type) {
    case "ready": cb.onReady?.(e.data); break;
    case "start": cb.onStart?.(); break;
    case "step": cb.onStep?.(e.data); break;
    case "answer": cb.onAnswer?.(e.data); break;
    case "complete": cb.onComplete?.(e.data); break;
    case "progress": cb.onProgress?.(e.data); break;
    case "close": cb.onClose?.(); break;
    case "skip": cb.onSkip?.(); break;
    case "holdout": cb.onHoldout?.(e.data); break;
    case "redirect": cb.onRedirect?.(e.data); break;
    case "error": cb.onError?.(e.data); break;
  }
  cb.onEvent?.(e);
}

export type FormFlowHandle = {
  /** Merge attributes into the running form (null deletes a key); every condition re-evaluates, nothing reloads. */
  setAttributes(patch: Record<string, Scalar | null>): void;
  /** Switch the colour scheme of the running form without reloading. */
  setColorScheme(scheme: "light" | "dark" | "system"): void;
  /** Start over, ignoring saved progress. */ restart(): void; reload(): void; /** Move to a section when its conditions pass. */ goTo(sectionId: string): void; /** End the form as a skip. */ skip(): void };

export const FormFlowForm = forwardRef<FormFlowHandle, FormFlowFormProps>(function FormFlowForm(props, ref) {
  const { style, timeoutMs = 3000 } = props;
  const web = useRef<WebViewHandle>(null);
  const [fresh, setFresh] = useState(false);
  const [nonce, setNonce] = useState(0);
  const ready = useRef(false);
  const cfg = { ...props, resume: fresh ? false : props.resume, attributes: collectAttributes(props) };
  const url = useMemo(
    () => buildFormUrl(cfg),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.baseUrl, props.slug, props.formId, props.uid, props.uidSignature, props.variant, props.locale, JSON.stringify(props.hidden), JSON.stringify(props.prefill), props.includeAnswers, props.showClose, props.resume, fresh, JSON.stringify({ ...props.appearance, colorScheme: undefined }), props.startAt, props.errorDisplay, props.posthogSessionId, props.posthogDistinctId, props.appVersion, props.atlasToken, props.skippable, props.returnUrl, props.test],
  );
  const call = useCallback((fn: string, arg: unknown) => web.current?.injectJavaScript(`window.FormFlow&&window.FormFlow.native&&window.FormFlow.native.${fn}(${JSON.stringify(arg)});true;`), []);
  const sentAttrs = useRef<Record<string, Scalar>>(cfg.attributes ?? {});
  const propAttrs = useRef<Record<string, Scalar>>(cfg.attributes ?? {});
  const sentScheme = useRef(props.appearance?.colorScheme);
  useImperativeHandle(ref, () => ({
    setAttributes: (patch) => {
      const next = { ...sentAttrs.current };
      for (const [k, v] of Object.entries(patch)) { if (v === null) delete next[k]; else next[k] = v; }
      sentAttrs.current = next;
      call("setAttributes", patch);
    },
    setColorScheme: (s) => { sentScheme.current = s; call("setColorScheme", s); },
    restart: () => { ready.current = false; setFresh(true); setNonce((n) => n + 1); }, reload: () => web.current?.reload(), goTo: (sectionId) => call("receive", JSON.stringify({ type: "goTo", sectionId })), skip: () => call("receive", JSON.stringify({ type: "skip" })),
  }));

  // Attributes and the colour scheme changing while mounted are pushed into the page (every condition re-evaluates); they never reload it. The first values ride in the address.
  const attrKey = JSON.stringify(cfg.attributes ?? {});
  useEffect(() => {
    // Only keys the prop itself changed are sent, so a ref-set key survives an unrelated prop change.
    const next = cfg.attributes ?? {}, prev = propAttrs.current;
    const patch: Record<string, Scalar | null> = {};
    for (const k of Object.keys(next)) if (prev[k] !== next[k]) patch[k] = next[k];
    for (const k of Object.keys(prev)) if (!(k in next)) patch[k] = null;
    propAttrs.current = next;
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
    if (cs) web.current?.injectJavaScript(`window.FormFlow&&window.FormFlow.native&&window.FormFlow.native.setConsent(${cs === "granted"});true;`);
  }, [cs]);

  // A slow or failed load must never block the app: tell it once and let it carry on.
  useEffect(() => {
    ready.current = false;
    const t = setTimeout(() => { if (!ready.current) { props.onError?.({ code: "load_timeout", message: "The form did not load in time" }); props.onTimeout?.(); } }, timeoutMs);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, nonce, timeoutMs]);

  const respond = useCallback((requestId: string, result: unknown, error?: string) => {
    const msg = JSON.stringify(JSON.stringify(error !== undefined ? { type: "respond", requestId, error } : { type: "respond", requestId, result: result ?? null }));
    web.current?.injectJavaScript(`window.FormFlow&&window.FormFlow.native&&window.FormFlow.native.receive(${msg});true;`);
  }, []);

  const onMessage = useCallback((m: WebViewMessageEvent) => {
    const e = parseEvent(m.nativeEvent.data);
    if (!e) return;
    if (e.type === "ready") ready.current = true;
    if (e.type === "request" && props.onRequest) {
      Promise.resolve().then(() => props.onRequest!(e.data)).then((r) => respond(e.data.requestId, r), (err: unknown) => respond(e.data.requestId, null, err instanceof Error ? err.message : "error"));
    }
    dispatch(e, props);
  }, [props, respond]);
  const onShould = useCallback((r: { url: string }) => {
    if (isAllowedNavigation(r.url, props.baseUrl)) return true;
    Linking.openURL(r.url).catch(() => undefined);
    return false;
  }, [props.baseUrl]);
  const fail = (message: string) => { ready.current = true; props.onError?.({ message }); props.onTimeout?.(); };
  return (
    <WebView
      ref={web}
      key={nonce}
      source={{ uri: url }}
      style={[{ flex: 1, backgroundColor: "transparent" }, style]}
      applicationNameForUserAgent={USER_AGENT_SUFFIX}
      onMessage={onMessage}
      onShouldStartLoadWithRequest={onShould}
      onError={(e) => fail(e.nativeEvent.description)}
      onHttpError={(e) => fail(`HTTP ${e.nativeEvent.statusCode}`)}
      bounces={false}
      overScrollMode="never"
      automaticallyAdjustContentInsets={false}
      contentInsetAdjustmentBehavior="never"
      setSupportMultipleWindows={false}
      originWhitelist={["https://*", "http://*"]}
      javaScriptEnabled
      domStorageEnabled
      keyboardDisplayRequiresUserAction={false}
    />
  );
});
