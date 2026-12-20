import type { ReactElement } from "react";
export type Scalar = string | number | boolean;
export type Outcome = { passed?: boolean; outcomeId?: string; endingId?: string };

export type FormFlowEvent =
  | { type: "ready"; formId: string; data: { formId: string; versionId?: string; experimentId?: string; variantId?: string; locale: string; /** Milliseconds from mount (or from adopting a prefetched form) to ready. */ ms?: number; /** "prefetch": a form warmed by FormFlow.prefetch was adopted. */ from?: "mount" | "prefetch" } }
  | { type: "view"; formId: string; data: Record<string, never> }
  | { type: "start"; formId: string; data: Record<string, never> }
  | { type: "step"; formId: string; data: { index: number; fieldId: string; total: number } }
  | { type: "answer"; formId: string; data: { fieldId: string; type: string; value?: unknown } }
  | { type: "complete"; formId: string; data: { submissionId: string; outcome: Outcome; endingId?: string; durationMs?: number; queued?: boolean; answers?: Record<string, unknown>; experiment?: { experimentId: string; variantId: string } } }
  | { type: "request"; formId: string; data: FormFlowRequest }
  | { type: "progress"; formId: string; data: { step: number; total: number; percent: number; review?: boolean; sectionId?: string; title?: string; experiment?: { experimentId: string; variantId: string } } }
  | { type: "close"; formId: string; data: Record<string, never> }
  | { type: "skip"; formId: string; data: Record<string, never> }
  | { type: "holdout"; formId: string; data: { experimentId: string; redirectUrl?: string } }
  /** An ending asked to leave. `route` is its ctaRoute; `url` is empty when only a route is set, and may be a custom scheme (myapp://tool/x). */
  | { type: "redirect"; formId: string; data: { url: string; route?: string; target?: "top" | "blank" | "self" } }
  | { type: "error"; formId: string; data: { message: string; code?: string } }
  /** A form feature fell back (autoplay blocked, a custom component did not load). It is also recorded as formflow_fallback { feature }; the default dispatch warns in __DEV__ only. */
  | { type: "unsupported"; formId: string; data: { feature: string; fieldId?: string } };

/** The form asks the app to do something: notifications, tracking, open a URL, sign in, deep link, or a custom name. */
export type FormFlowRequest = { requestId: string; action: string; params: Record<string, string>; /** set when an app_action field asked */ fieldId?: string };

export type EventOf<T extends FormFlowEvent["type"]> = Extract<FormFlowEvent, { type: T }>;

export type PostHogLike = { getDistinctId?: () => string; getSessionId?: () => string };

export type FormFlowConfig = {
  /** Origin of your FormFlow host, e.g. https://forms.example.com */
  baseUrl: string;
  /** Which SDK opened the form, for the funnel's surface breakdown. Default "react-native"; the Expo SDK sets "expo". */
  sdk?: string;
  /** Form slug. */
  slug?: string;
  /** Alias of slug: the /embed route resolves forms by slug. */
  formId?: string;
  /** Your app's stable user id; forwarded to the form (experiments, attribution). */
  uid?: string;
  /** HMAC of uid computed on YOUR server. Never sign in the app. */
  uidSignature?: string;
  /** User attributes sent as attrs.<key>. Platform, os_version, locale and app_version are auto-filled unless autoAttributes is false. */
  attributes?: Record<string, Scalar>;
  autoAttributes?: boolean;
  appVersion?: string;
  /** Pass the posthog-react-native client (usePostHog()) to link the PostHog session and distinct id. Opt-in. */
  posthog?: PostHogLike;
  posthogSessionId?: string;
  posthogDistinctId?: string;
  /** false starts over instead of resuming saved progress (resume is per uid, server-side). */
  resume?: boolean;
  appearance?: { colorScheme?: "light" | "dark" | "system"; accent?: string; fontFamily?: string };
  /** Force an experiment variant id. */
  variant?: string;
  /** With a variant from `decide` (decisionToProps): the experiment it belongs to, so a test with exposeAt records the exposure at its step in this form. */
  experimentId?: string;
  locale?: string;
  hidden?: Record<string, Scalar>;
  prefill?: Record<string, Scalar>;
  /** Also receive answer values (never for sensitive fields). Default false. */
  includeAnswers?: boolean;
  /** Statistics consent from your consent banner (Cookie Munch or any other): true | "granted" | false | "denied" | { statistics }. With no signal the form forwards nothing to analytics destinations. Updates while mounted are pushed live. */
  consent?: boolean | "granted" | "denied" | { statistics: boolean };
  /** An Atlas session JWT as proof of uid, instead of uidSignature. */
  atlasToken?: string;
  /** Show a Skip control; it posts `skip`. */
  skippable?: boolean;
  /** Where complete and skip send the app: arrives as a `redirect` event with ff_done=1 / ff_skipped=1. */
  returnUrl?: string;
  /** Integration tests: no exposure or conversion is counted. */
  test?: boolean;
  /** Section id to open on, when its conditions pass. */
  startAt?: string;
  /** Journey stage this form is opened for (decisionToProps sets it from decide): shows that stage's deferred steps and completes that stage. */
  journeyStage?: string;
  /** "host": the form shows no failure UI; the error reaches onError. Default "inline". */
  errorDisplay?: "inline" | "host";
  /** Android: the hardware back button asks the form to exit (its onExitIntent / onSkip prompt first, then onClose) instead of leaving the screen. Default false; useFormFlow does it for its modal. */
  interceptBack?: boolean;
  /** Show the in-form close button. Default false. */
  showClose?: boolean;
  /** Shown until the form is ready: your element, `{ style: "skeleton", sections? }` (the default bars; sections draws that many step pills) or false for nothing. */
  loader?: ReactElement | { style: "skeleton"; sections?: number } | false;
  /** Colour (#hex) of the default skeleton. */
  loaderColor?: string;
  /** Hide the form header/hero band. */
  hideHeader?: boolean;
  /** Hide the footer branding (where the plan allows). */
  hideFooter?: boolean;
  /** Transparent page background so the form blends into your screen. */
  transparent?: boolean;
  /** Outer padding of the form in px (0 = flush). */
  padding?: number;
  /** Widest the form grows, px. */
  maxWidth?: number;
  /** Extra attributes about the device, on top of platform/os_version/locale: an object, or a function called per load (expo-device, react-native-device-info, your own). Yours in `attributes` still win. */
  deviceInfo?: Record<string, Scalar> | (() => Record<string, Scalar>);
  /** Milliseconds the form may take to become ready (default 10000). Then onError({ code: "load_timeout" }) and onTimeout fire once and the default UI offers a retry (ref.retry()). */
  loadTimeoutMs?: number;
  /** Adopt a form warmed by FormFlow.prefetch when its address matches (needs <FormFlowPrefetchHost/>). Default true. */
  adopt?: boolean;
};

export type FormFlowCallbacks = {
  /** The form is ready; `ms` and `from` tell how long it took and whether a prefetched form was used. */
  onReady?: (e: EventOf<"ready">["data"]) => void;
  onStart?: () => void;
  onStep?: (e: EventOf<"step">["data"]) => void;
  onAnswer?: (e: EventOf<"answer">["data"]) => void;
  /** The form was submitted. Same name and meaning as the web SDK's onSubmit. */
  onSubmit?: (e: EventOf<"complete">["data"]) => void;
  /** @deprecated Use onSubmit. Called only when onSubmit is not given. */
  onComplete?: (e: EventOf<"complete">["data"]) => void;
  onClose?: () => void;
  onSkip?: () => void;
  onHoldout?: (e: EventOf<"holdout">["data"]) => void;
  onRedirect?: (e: EventOf<"redirect">["data"]) => void;
  onProgress?: (e: EventOf<"progress">["data"]) => void;
  onError?: (e: { message: string; code?: string }) => void;
  /** @deprecated Use loadTimeoutMs (config). */
  timeoutMs?: number;
  /** Called once if the form did not become ready in time. Continue your onboarding. */
  onTimeout?: () => void;
  /** Answer a `request` event; the return value is sent back to the form. */
  onRequest?: (r: FormFlowRequest) => unknown | Promise<unknown>;
  /** Every event, after the specific callback. */
  onEvent?: (e: FormFlowEvent) => void;
};

/** Response of POST /api/v1/public/onboarding/decide. */
export type OnboardingDecision = {
  show: boolean;
  experimentId?: string | null;
  variantId?: string | null;
  formId?: string | null;
  slug?: string | null;
  versionId?: string | null;
  reason: string;
  definition?: unknown;
  /** The saved partial: `sectionId` is where the person left; decisionToProps returns it as startAt. */
  resume?: { token?: string; submissionId?: string; sectionId?: string; progress?: { answered: number; total: number; percent: number } } | null;
  /** The journey stage this decision is for, when the form belongs to a journey. */
  journeyStep?: { journeyId: string; stageId: string; name: string; index: number; total: number } | null;
  /** Set by the SDK when the network failed and a cached decision was returned. */
  fromCache?: boolean;
};
