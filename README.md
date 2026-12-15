# @formizeflow/react-native

[![CI](https://github.com/formizeflow/formflow-react-native/actions/workflows/ci.yml/badge.svg)](https://github.com/formizeflow/formflow-react-native/actions/workflows/ci.yml)

Show FormFlow forms inside React Native apps. Built on `react-native-webview` (peer dependency). No credentials in the app: the form is loaded from your FormFlow host and submitted by the hosted page.

```sh
npm install @formizeflow/react-native react-native-webview
```

That is the whole install: the package ships compiled JavaScript with type declarations (`dist/`), and `react-native-webview` is its only required peer. `@react-native-async-storage/async-storage` is only for your own code (for example the `storage` of `FormFlowClient`).

## Onboarding on first launch

```tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import { FormFlowForm } from "@formizeflow/react-native";

export function Onboarding({ userId, onDone }: { userId: string; onDone: () => void }) {
  return (
    <FormFlowForm
      baseUrl="https://forms.example.com"
      slug="app-onboarding"
      uid={userId}                      // your stable user id
      hidden={{ app_version: "3.2.0", platform: "ios" }}
      onStep={(s) => console.log("step", s.index, "/", s.total)}
      onSubmit={async (c) => { await AsyncStorage.setItem("onboarded", "1"); onDone(); }}
      onClose={onDone}
      showClose
      style={{ flex: 1 }}
    />
  );
}
```

Read the answers server-side (REST API `GET /api/v1/forms/:id/submissions` or the `submission.completed` webhook) and join them on `uid`. Answer values reach the app only if you pass `includeAnswers` (never for sensitive fields).

## Modal

```tsx
const { present, modal } = useFormFlow({ baseUrl, slug: "nps", uid, onSubmit: () => thank() });
return <><Button title="Feedback" onPress={() => present()} />{modal}</>;
```

## Props

`baseUrl`, `slug` (or `formId`, an alias), `uid`, `variant`, `locale`, `hidden`, `prefill`, `includeAnswers`, `showClose`, `style`; callbacks `onReady`, `onStart`, `onStep`, `onAnswer`, `onSubmit`, `onClose`, `onError`, `onEvent`. `onSubmit` is the web SDK's name; `onComplete` still works as a deprecated alias (used only when `onSubmit` is not given), so one handler map serves web and native.

Events: `ready {formId, versionId, experimentId?, variantId?, locale, ms, from}`, `view`, `start`, `step {index, fieldId, total}`, `answer {fieldId, type}`, `complete {submissionId, outcome, endingId, durationMs}`, `close`, `error`.

Navigation stays on your FormFlow host; other links open in the system browser. The WebView user agent ends with `FormFlowRN/<version>`.

## Onboarding experiment: decide, preload, fall back

```tsx
import { FormFlowClient, FormFlowForm, decisionToProps } from "@formizeflow/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { usePostHog } from "posthog-react-native";

const client = new FormFlowClient({ baseUrl: "https://forms.example.com", storage: AsyncStorage });

// 1. At app start (splash screen). Never throws; warms the cache for offline starts.
client.preload({ entry: "first-launch", uid: user.id, uidSignature: user.formflowSig });

function Onboarding({ user, next }) {
  const posthog = usePostHog();
  const [props, setProps] = useState<{ slug: string; variant?: string } | null | undefined>(undefined);
  useEffect(() => {
    client.decide({ entry: "first-launch", uid: user.id, uidSignature: user.formflowSig, attributes: { plan: user.plan } })
      .then((d) => setProps(decisionToProps(d)))   // null = holdout or already done
      .catch(() => setProps(null));                 // offline, no cache: skip, never block the app
  }, []);
  useEffect(() => { if (props === null) next(); }, [props]);
  if (!props) return null;
  return (
    <FormFlowForm
      baseUrl="https://forms.example.com" {...props}
      uid={user.id} uidSignature={user.formflowSig} posthog={posthog}
      attributes={{ plan: user.plan }} appVersion="3.2.0"
      includeAnswers resume
      appearance={{ colorScheme: "system", accent: "#4f46e5" }}
      loadTimeoutMs={8000} onTimeout={next}
      onStep={(s) => { if (s.fieldId === "notifications_q") askNotifications(); }}
      onRequest={async (r) => (r.action === "notifications" ? (await requestPermission()) : "unsupported")}
      onSubmit={(c) => { save(c.answers); next(); }}
      onClose={next}
    />
  );
}
```

`uidSignature` is an HMAC of `uid` computed on your server (see the docs page "Mobile apps"). `ref.current.restart()` starts over without saved progress. The ref (on `FormFlowForm` and `FormFlowView`) also has `reload()`, `goTo(sectionId)`, `skip()`, `setAttributes(patch)` (merges into the running form, `null` deletes a key, no reload) and `setColorScheme("light" | "dark" | "system")`. `startAt` (a section id) opens the form on that section when its conditions pass. `errorDisplay="host"` hides the form's own failure messages; the error reaches `onError`. `posthog` (optional) links the PostHog session and distinct id. In the form, a link such as `[Enable notifications](https://example.com/#ff-action=notifications)` triggers `onRequest`; the return value goes back to the form.

## FormFlowView and useFormFlowOnboarding

```tsx
import { FormFlowView, useFormFlowOnboarding } from "@formizeflow/react-native";

function Welcome({ user }) {
  const { status } = useFormFlowOnboarding({ baseUrl, entry: "app-welcome", uid: user.id, uidSignature: user.sig, firstRunOnly: true });
  if (status === "loading") return null;
  if (status === "skip") return <Redirect href="/home" />;          // holdout, already done, offline: never blocks the app
  return (
    <FormFlowView
      baseUrl={baseUrl} entry="app-welcome" uid={user.id} uidSignature={user.sig}
      consent={cookieConsent.statistics}                           // your consent banner's answer; no signal means nothing is forwarded
      skippable
      onRoute={(route) => router.push(`/${route}`)}                 // an ending's ctaRoute, or the path of myapp://tool/x
      onDone={() => router.replace("/home")}                        // complete, skip, holdout or close, once
    />
  );
}
```

`FormFlowView` is `FormFlowForm` with the bridge handled: `onDone({ reason })`, `onRoute(route, event)`, plus `onSkip`, `onHoldout`, `onRedirect` and every `FormFlowForm` prop. `consent` accepts `true | "granted" | false | "denied" | { statistics }`, is sent with the first load and pushed live afterwards. Without a consent signal the form forwards nothing to analytics destinations. `atlasToken` replaces `uidSignature` for apps on Atlas; `test` keeps integration traffic out of experiments.

## Matching the web SDK

Same names and meaning as the web embed: `loader`, `hideHeader`, `hideFooter`, `transparent`, `padding`, `maxWidth`, `errorDisplay="host"`, `startAt`, `atlasToken`, `onSubmit`.

```tsx
<FormFlowForm baseUrl={baseUrl} slug="survey" hideHeader hideFooter transparent padding={0} maxWidth={640}
  loader={<MySpinner />}                      // or { style: "skeleton", sections: 4 }, or false; loaderColor="#e5e7eb"
  onReady={({ ms, from }) => log("ready", ms, from)} />
```

## Exit, back button and unsupported features

`ref.requestExit()` closes the form the way its own close button does: when the form has an exit prompt (`onExitIntent`, else `onSkip`) it shows it first, and `onClose` fires when the visitor leaves (at once when there is none or the form is not ready). `interceptBack` does this for the Android hardware back button; the `useFormFlow` modal always does. Media autoplay works inline (`allowsInlineMediaPlayback`, no user gesture needed). `decisionToProps` returns `variant`, `experimentId` (so a test with `exposeAt` records its exposure at that step inside the form; `decide` itself does not expose) and `startAt` (the section a saved partial stopped at). A form feature the WebView could not run falls back silently in production and is recorded as `formflow_unsupported_feature`; in development it also logs a warning, and `onEvent` receives `{ type: "unsupported", data: { feature, fieldId? } }`.

## Load timeout and retry

If the form is not ready within `loadTimeoutMs` (default 10000), or the page fails to load, `onError({ code: "load_timeout" })` (or `"load_failed"` with the reason) and `onTimeout` fire once, and the form shows a message with a retry button. `errorDisplay="host"` hides that UI so you can show your own and call `ref.current.retry()`. A late `ready` still clears the error. `timeoutMs` is the old name of `loadTimeoutMs`.

## Prefetch

```tsx
import { FormFlow, FormFlowPrefetchHost } from "@formizeflow/react-native";

// once, near the root, after the rest of your tree
<FormFlowPrefetchHost />

// any time before the screen opens, with the props the form will use
FormFlow.prefetch("app-onboarding", { baseUrl, uid, uidSignature, attributes });
```

With a `FormFlowPrefetchHost` mounted the form loads off screen (at most two are kept, for five minutes) and a `FormFlowForm` or `FormFlowView` with the same slug, `uid`, signature and options adopts it: `onReady` then reports `from: "prefetch"` and `ms` near zero. A different attribute list or colour scheme is pushed after adoption. Without a host, `prefetch` makes one plain request to warm DNS, TLS and the server. Forms in a `<Modal>` (and `useFormFlow`) do not adopt (`adopt={false}`): the modal is a separate window. `prefetch` never throws.

## What goes in the address

Only the slug, `uid`, `startAt` (`section`), `variant`, locale, consent, `posthog` ids and the chrome options are in the URL. The uid signature, Atlas token, `hidden` and `prefill` values and the attributes are sent in an `x-formflow-init` request header (so they are not logged as part of an address), and the attributes and colour scheme are also handed to the page before it draws (`window.__ffInit`): the page stays hidden behind the loader until they are applied, so the first screen is right. Attributes too large for a header (about 6 KB encoded) travel only through the page bridge: conditions use them, server-side experiment targeting does not.

## Optional device details

`deviceInfo` (an object or a function) adds device attributes: `deviceInfo={() => ({ device_model: DeviceInfo.getModel() })}`. Your `attributes` still win.

## Exposure of a test with `exposeAt`

Showing the form with `<FormFlowForm>` needs nothing extra: it loads the same embed page as the web embed, and that page reports each section as shown, so exposure is counted exactly like on the web (per platform in the results). If you only call `decide` and draw the step yourself, report it: `await client.expose({ experimentId, uid, uidSignature, at: { sectionId: 'choose_plan' } })` (idempotent per uid).
