import React, { useEffect, useSyncExternalStore } from "react";
import { Dimensions, StyleSheet, View } from "react-native";
import { FormWebView } from "./FormWebView";
import { poolEntries, poolMessage, poolRelease, setPoolHost, subscribePool } from "./pool";

/**
 * Render once near the root of your app (after the rest of the tree, so an adopted form draws on top). FormFlow.prefetch mounts forms here, off screen,
 * and a <FormFlowForm> with the same address adopts one: it is then drawn over the form's own box. Not for forms inside a <Modal> (set adopt={false} there).
 */
export function FormFlowPrefetchHost() {
  const list = useSyncExternalStore(subscribePool, poolEntries, poolEntries);
  useEffect(() => { setPoolHost(true); return () => setPoolHost(false); }, []);
  const { width, height } = Dimensions.get("window");
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {list.map((e) => (
        // off screen at full size until adopted: the page lays out at a real width, so it is ready to show
        <View key={e.id} pointerEvents={e.frame ? "auto" : "none"} style={e.frame ? { position: "absolute", left: e.frame.x, top: e.frame.y, width: e.frame.width, height: e.frame.height } : { position: "absolute", left: -width * 2, top: 0, width, height, opacity: 0 }}>
          <FormWebView ref={(h) => { e.handle = h; }} launch={e.launch} baseUrl={e.baseUrl} onRaw={(raw) => poolMessage(e, raw)} onFail={() => { if (!e.adopted) poolRelease(e.id); }} />
        </View>
      ))}
    </View>
  );
}
