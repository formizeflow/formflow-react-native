import { collectAttributes } from "./attributes";
import { hasPoolHost, poolAdd } from "./pool";
import type { FormFlowConfig } from "./types";
import { buildLaunch } from "./url";

export type PrefetchOptions = Omit<FormFlowConfig, "slug" | "formId"> & {
  /** false: only warm DNS, TLS and the server (a plain request); true/default: also pre-mount the form when a <FormFlowPrefetchHost/> is rendered. */
  mount?: boolean;
  fetch?: typeof fetch;
};

/** The launch a <FormFlowForm> with these props would make; the same function keeps prefetch and mount in step. */
export const launchFor = (c: FormFlowConfig) => buildLaunch({ ...c, attributes: collectAttributes(c) });

/**
 * Warm a form before its screen opens. With a <FormFlowPrefetchHost/> mounted the form loads off screen and a <FormFlowForm> with the same props adopts it
 * (onReady then reports from: "prefetch"); otherwise one plain request warms DNS, TLS and the server. Props that change the address or identity (slug, uid, signature, chrome options) mean no adoption; attributes and colour scheme that differ are pushed after it. Never throws.
 */
async function prefetch(slug: string, o: PrefetchOptions): Promise<void> {
  try {
    const l = launchFor({ ...o, slug });
    if (o.mount !== false && hasPoolHost()) { poolAdd(o.baseUrl, l); return; }
    const res = await (o.fetch ?? fetch)(l.url, { headers: l.headers });
    await res.text();
  } catch { /* offline: the form will just load normally */ }
}

export const FormFlow = { prefetch };
