type StudyMode = 'roadmap' | 'lesson' | 'review' | 'arena' | 'translate' | 'ranking' | 'gara' | 'profile';
type StudyEvent = { type: 'ready' | 'close' | 'completed' | 'expired' | 'review' | 'settings' | 'arena-left' | 'study' | 'logout' | 'gara' | 'profile-updated' | 'arena' | 'translate' }
  | { type: 'theme'; theme: StudyRuntime['theme'] }
  | { type: 'arena-active'; active: boolean }
  | { type: 'arena-image'; key: string }
  | { type: 'lesson'; id: number; title: string };

export interface StudyRuntime {
  mode: StudyMode;
  token: string;
  user: { id: number; name: string; avatar_url?: string | null } | null;
  apiUrl: string;
  theme: 'light' | 'dark';
  lessonId?: number;
  lessonTitle?: string;
  revealLessonId?: number;
  parentOrigin: string;
}

declare global {
  interface Window {
    studyRuntime: StudyRuntime;
    ReactNativeWebView?: { postMessage: (data: string) => void };
    leaveMobileArena?: () => void;
    receiveMobileArenaImage?: (reply: { type: 'arena-image-result'; key: string; src: string | null }) => void;
  }
}

export const runtime = window.studyRuntime;

export function mobileApiUrl(url: string): string {
  return url.startsWith('/api/') ? runtime.apiUrl + url.slice(4) : url;
}

export function prepareDocument(sessionExpiredEvent: string) {
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, options) => originalFetch(
    typeof input === 'string' ? mobileApiUrl(input) : input,
    options,
  );
  window.addEventListener(sessionExpiredEvent, () => emit({ type: 'expired' }));
  document.documentElement.dataset.theme = runtime.theme;
  document.documentElement.style.colorScheme = runtime.theme;
}

export function arenaMediaUrl(url: string): string {
  return url.startsWith('/media/') ? new URL(url, runtime.apiUrl).href : url;
}

export function emit(event: StudyEvent) {
  const message = JSON.stringify(event);
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(message);
  else window.parent.postMessage(message, runtime.parentOrigin);
}
