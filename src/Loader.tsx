import React, { isValidElement } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { FormFlowConfig } from "./types";

/** Shown until the form is ready: the host's element, the default skeleton bars (with `sections` step pills), or nothing (false). */
export function Loader({ loader, color = "#e5e7eb" }: { loader: FormFlowConfig["loader"]; color?: string }) {
  if (loader === false) return null;
  if (isValidElement(loader)) return loader;
  const n = Math.min(12, (loader && "sections" in loader && loader.sections) || 0);
  const bar = (w: `${number}%`, h: number, key: string) => <View key={key} style={{ width: w, height: h, borderRadius: 8, backgroundColor: color, marginBottom: 14 }} />;
  return (
    <View style={[StyleSheet.absoluteFill, { padding: 24 }]} pointerEvents="none" accessibilityRole="progressbar">
      {n > 0 && <View style={{ flexDirection: "row", marginBottom: 20 }}>{Array.from({ length: n }, (_, i) => <View key={i} style={{ width: 28, height: 8, borderRadius: 4, marginRight: 6, backgroundColor: color }} />)}</View>}
      {bar("46%", 22, "a")}{bar("78%", 44, "b")}{bar("30%", 44, "c")}
    </View>
  );
}

/** The default failure UI (a timeout or a failed load): a message and a retry button. errorDisplay="host" turns it off. */
export function RetryNotice({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", padding: 24 }]}>
      <Text style={{ textAlign: "center", marginBottom: 12, color: "#6b7280" }}>{message}</Text>
      <Pressable onPress={onRetry} accessibilityRole="button" style={{ paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8, backgroundColor: "#111827" }}><Text style={{ color: "#fff", fontWeight: "600" }}>Try again</Text></Pressable>
    </View>
  );
}
