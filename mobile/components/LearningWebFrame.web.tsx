import { useEffect, useRef } from 'react';
import { serveArenaImage } from '@/learning-web/serve-arena-image';
import type { LearningWebFrameProps } from './LearningWebFrame.types';

export default function LearningWebFrame({ html, title, assetSet, refreshRequest, arenaLeaveRequest, onMessage, onError }: LearningWebFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const handler = useRef(onMessage);
  const previousRequest = useRef(arenaLeaveRequest);
  const previousRefresh = useRef(refreshRequest);
  handler.current = onMessage;

  useEffect(() => {
    function receive(event: MessageEvent<unknown>) {
      const sender = frame.current?.contentWindow;
      if (!sender || event.source !== sender || event.origin !== window.location.origin
        || typeof event.data !== 'string') return;
      if (assetSet === 'arena' && serveArenaImage(event.data, (reply) => sender.postMessage(reply, event.origin))) return;
      handler.current(event.data);
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [assetSet]);

  useEffect(() => {
    if (previousRefresh.current === refreshRequest) return;
    previousRefresh.current = refreshRequest;
    frame.current?.contentWindow?.dispatchEvent(new Event(assetSet === 'gara' ? 'study-refresh' : 'focus'));
  }, [assetSet, refreshRequest]);

  useEffect(() => {
    if (previousRequest.current === arenaLeaveRequest) return;
    previousRequest.current = arenaLeaveRequest;
    frame.current?.contentWindow?.leaveMobileArena?.();
  }, [arenaLeaveRequest]);

  return (
    <iframe
      ref={frame}
      title={title ?? 'Học tập Engorace'}
      srcDoc={html}
      allow={title === 'Dịch thuật Engorace' ? 'clipboard-write' : 'microphone'}
      referrerPolicy="no-referrer"
      onError={onError}
      style={{ flex: 1, minHeight: 0, width: '100%', border: 0 }}
    />
  );
}
