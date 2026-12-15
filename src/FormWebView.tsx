import React, { forwardRef } from "react";
import { Linking, type StyleProp, type ViewStyle } from "react-native";
import { WebView as RNWebView, type WebViewProps } from "react-native-webview";
import type { WebViewHandle } from "./pool";
import { isAllowedNavigation, type Launch } from "./url";
import { USER_AGENT_SUFFIX } from "./version";

// The generic .d.ts types WebView as a FunctionComponent without ref; every platform build is a forwardRef.
const WebView = RNWebView as unknown as React.ComponentType<WebViewProps & React.RefAttributes<WebViewHandle>>;

/** The WebView both a mounted form and a pooled one use, so a prefetched form behaves exactly like a fresh one. */
export const FormWebView = forwardRef<WebViewHandle, { launch: Launch; baseUrl: string; style?: StyleProp<ViewStyle>; onRaw(data: string): void; onFail(message: string): void }>(function FormWebView({ launch, baseUrl, style, onRaw, onFail }, ref) {
  return (
    <WebView
      ref={ref}
      source={{ uri: launch.url, headers: launch.headers }}
      injectedJavaScriptBeforeContentLoaded={launch.script}
      style={[{ flex: 1, backgroundColor: "transparent" }, style]}
      applicationNameForUserAgent={USER_AGENT_SUFFIX}
      onMessage={(m) => onRaw(m.nativeEvent.data)}
      onShouldStartLoadWithRequest={(r) => {
        if (isAllowedNavigation(r.url, baseUrl)) return true;
        Linking.openURL(r.url).catch(() => undefined);
        return false;
      }}
      onError={(e) => onFail(e.nativeEvent.description)}
      onHttpError={(e) => onFail(`HTTP ${e.nativeEvent.statusCode}`)}
      bounces={false}
      overScrollMode="never"
      automaticallyAdjustContentInsets={false}
      contentInsetAdjustmentBehavior="never"
      setSupportMultipleWindows={false}
      originWhitelist={["https://*", "http://*", "about:*"]}
      javaScriptEnabled
      domStorageEnabled
      keyboardDisplayRequiresUserAction={false}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
    />
  );
});
