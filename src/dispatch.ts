import type { FormFlowCallbacks, FormFlowEvent } from "./types";

declare const __DEV__: boolean | undefined;

/** Dispatch one parsed event to the matching callbacks. Exported for tests. */
export function dispatch(e: FormFlowEvent, cb: FormFlowCallbacks): void {
  switch (e.type) {
    case "ready": cb.onReady?.(e.data); break;
    case "start": cb.onStart?.(); break;
    case "step": cb.onStep?.(e.data); break;
    case "answer": cb.onAnswer?.(e.data); break;
    case "complete": (cb.onSubmit ?? cb.onComplete)?.(e.data); break; // onComplete is the old name of onSubmit
    case "progress": cb.onProgress?.(e.data); break;
    case "close": cb.onClose?.(); break;
    case "skip": cb.onSkip?.(); break;
    case "holdout": cb.onHoldout?.(e.data); break;
    case "redirect": cb.onRedirect?.(e.data); break;
    case "error": cb.onError?.(e.data); break;
    // production falls back silently (the frame already recorded formflow_unsupported_feature); a developer sees why
    case "unsupported": if (typeof __DEV__ !== "undefined" && __DEV__) console.warn(`[FormFlow] ${e.data.feature} is not supported in this WebView${e.data.fieldId ? ` (field ${e.data.fieldId})` : ""}; the form fell back.`); break;
  }
  cb.onEvent?.(e);
}
