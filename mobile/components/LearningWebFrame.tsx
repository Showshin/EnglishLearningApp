import { useEffect, useMemo, useRef, type ComponentType, type RefAttributes } from 'react';
import WebView from 'react-native-webview';
import type { AndroidWebViewProps, IOSWebViewProps } from 'react-native-webview/lib/WebViewTypes';
import { arenaPlates, studyScenery } from '@/learning-web/study-document';
import { garaPlateStyles } from '@/learning-web/gara-art';
import { serveArenaImage } from '@/learning-web/serve-arena-image';
import type { LearningWebFrameProps } from './LearningWebFrame.types';

type FrameHandle = { injectJavaScript: (script: string) => void };
const NativeWebView = WebView as unknown as ComponentType<(IOSWebViewProps | AndroidWebViewProps) & RefAttributes<FrameHandle>>;

export default function LearningWebFrame({ html, baseUrl, assetSet, refreshRequest, arenaLeaveRequest, onMessage, onError }: LearningWebFrameProps) {
  const frame = useRef<FrameHandle>(null);
  const previousRequest = useRef(arenaLeaveRequest);
  const previousRefresh = useRef(refreshRequest);
  const source = useMemo(() => ({ html, baseUrl }), [html, baseUrl]);

  useEffect(() => {
    if (previousRefresh.current === refreshRequest) return;
    previousRefresh.current = refreshRequest;
    const event = assetSet === 'gara' ? 'study-refresh' : 'focus';
    frame.current?.injectJavaScript(`window.dispatchEvent(new Event(${JSON.stringify(event)}));true;`);
  }, [assetSet, refreshRequest]);

  useEffect(() => {
    if (previousRequest.current === arenaLeaveRequest) return;
    previousRequest.current = arenaLeaveRequest;
    frame.current?.injectJavaScript('window.leaveMobileArena?.();true;');
  }, [arenaLeaveRequest]);

  function loadAssets() {
    if (!assetSet || !frame.current) return;
    if (assetSet === 'gara') {
      for (const [property, value] of garaPlateStyles()) {
        frame.current.injectJavaScript('window.garaPlateParts=[];true;');
        for (let offset = 0; offset < value.length; offset += 128_000) {
          const chunk = JSON.stringify(value.slice(offset, offset + 128_000));
          frame.current.injectJavaScript(`window.garaPlateParts.push(${chunk});true;`);
        }
        frame.current.injectJavaScript(`document.documentElement.style.setProperty(${JSON.stringify(property)},window.garaPlateParts.join(''));delete window.garaPlateParts;true;`);
      }
      return;
    }
    // Keep the inline Android WebView document below the data-URL size limit.
    frame.current.injectJavaScript('window.studyScenery={};true;');
    for (const [name, asset] of Object.entries(assetSet === 'roadmap' ? studyScenery : arenaPlates)) {
      frame.current.injectJavaScript(`window.studyScenery[${JSON.stringify(name)}]=${JSON.stringify(asset)};true;`);
    }
    frame.current.injectJavaScript(`window.dispatchEvent(new Event('study-scenery-ready'));true;`);
  }

  function receiveMessage(data: string) {
    if (assetSet === 'arena' && serveArenaImage(data, (reply) => {
      const current = frame.current;
      if (!current) return;
      if (!reply.src) {
        current.injectJavaScript(`window.receiveMobileArenaImage?.(${JSON.stringify(reply)});true;`);
        return;
      }
      // Send large photos in chunks to stay below Android WebView bridge limits.
      current.injectJavaScript('window.mobileArenaImageParts=[];true;');
      for (let offset = 0; offset < reply.src.length; offset += 128_000) {
        const part = JSON.stringify(reply.src.slice(offset, offset + 128_000));
        current.injectJavaScript(`window.mobileArenaImageParts.push(${part});true;`);
      }
      current.injectJavaScript(`window.receiveMobileArenaImage?.({
        type: 'arena-image-result', key: ${JSON.stringify(reply.key)}, src: window.mobileArenaImageParts.join('')
      });delete window.mobileArenaImageParts;true;`);
    })) return;
    onMessage(data);
  }

  return (
    <NativeWebView
      ref={frame}
      source={source}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(request) => (
        request.isTopFrame === false || request.url === 'about:blank' || request.url === baseUrl
      )}
      allowsInlineMediaPlayback
      setSupportMultipleWindows={false}
      mediaCapturePermissionGrantType="prompt"
      onMessage={(event) => receiveMessage(event.nativeEvent.data)}
      onLoadEnd={loadAssets}
      onError={onError}
      onContentProcessDidTerminate={onError}
      onRenderProcessGone={onError}
      style={{ flex: 1, backgroundColor: 'transparent' }}
    />
  );
}
