import { forwardRef, useImperativeHandle, useRef, type ComponentType, type RefAttributes } from 'react';
import WebView from 'react-native-webview';
import type { AndroidWebViewProps } from 'react-native-webview/lib/WebViewTypes';
import type { YoutubeWebViewHandle, YoutubeWebViewProps } from './YoutubeWebView.types';

const NativeWebView = WebView as unknown as ComponentType<AndroidWebViewProps & RefAttributes<YoutubeWebViewHandle>>;

const YoutubeWebView = forwardRef<YoutubeWebViewHandle, YoutubeWebViewProps>(function YoutubeWebView(props, ref) {
  const nativeRef = useRef<YoutubeWebViewHandle>(null);
  useImperativeHandle(ref, () => ({
    injectJavaScript(script) {
      nativeRef.current?.injectJavaScript(script);
    },
  }), []);
  return (
    <NativeWebView
      ref={nativeRef}
      source={props.source}
      originWhitelist={props.originWhitelist}
      onMessage={props.onMessage}
      onError={props.onError}
      javaScriptEnabled
      domStorageEnabled
      mediaPlaybackRequiresUserAction={false}
      setSupportMultipleWindows={false}
      style={{ flex: 1, backgroundColor: '#000000' }}
    />
  );
});

export default YoutubeWebView;
