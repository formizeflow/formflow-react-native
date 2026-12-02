import { Platform } from "react-native";
import type { FormFlowConfig, Scalar } from "./types";

/** Auto-filled attributes (platform, os_version, locale, app_version when given), overridden by the ones you pass. More device details: pass `deviceInfo`. */
export function collectAttributes(c: Pick<FormFlowConfig, "attributes" | "autoAttributes" | "appVersion" | "locale" | "deviceInfo">): Record<string, Scalar> {
  const auto: Record<string, Scalar> = {};
  if (c.autoAttributes !== false) {
    auto.platform = Platform.OS;
    auto.os_version = String(Platform.Version);
    try { auto.locale = c.locale ?? Intl.DateTimeFormat().resolvedOptions().locale; } catch { /* no Intl */ }
    if (c.appVersion) auto.app_version = c.appVersion;
  }
  let dev: Record<string, Scalar> = {};
  try { dev = (typeof c.deviceInfo === "function" ? c.deviceInfo() : c.deviceInfo) ?? {}; } catch { /* a failing provider just adds nothing */ }
  return { ...auto, ...dev, ...(c.attributes ?? {}) };
}

/** The patch that turns `prev` into `next` for setAttributes: changed and new keys with their value, removed keys as null. */
export function diffAttributes(prev: Record<string, Scalar>, next: Record<string, Scalar>): Record<string, Scalar | null> {
  const patch: Record<string, Scalar | null> = {};
  for (const k of Object.keys(next)) if (prev[k] !== next[k]) patch[k] = next[k];
  for (const k of Object.keys(prev)) if (!(k in next)) patch[k] = null;
  return patch;
}
