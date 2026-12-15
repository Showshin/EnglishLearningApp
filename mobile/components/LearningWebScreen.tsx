import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/contexts/auth-context';
import { useAppTheme } from '@/contexts/theme-context';
import { API_BASE_URL, expireSession } from '@/services/api';
import { buildStudyDocument } from '@/learning-web/document';
import type { StudyRuntime } from '@/learning-web/runtime';
import Colors from '@/constants/Colors';
import LearningWebFrame from './LearningWebFrame';

interface Props {
  mode: StudyRuntime['mode'];
  lessonId?: number;
  lessonTitle?: string;
  revealLessonId?: number;
  fallback: ReactNode;
  arenaLeaveRequest?: number;
  onArenaActive?: (active: boolean) => void;
  onArenaLeft?: () => void;
}

const screenTitles: Partial<Record<StudyRuntime['mode'], string>> = {
  arena: 'Thi đua Engorace',
  gara: 'Gara Engorace',
  ranking: 'Xếp hạng Engorace',
  translate: 'Dịch thuật Engorace',
  profile: 'Hồ sơ Engorace',
};

export default function LearningWebScreen({
  mode, lessonId, lessonTitle, revealLessonId, fallback, arenaLeaveRequest, onArenaActive, onArenaLeft,
}: Props) {
  const { token, user, getCurrentUser, logout } = useAuth();
  const { theme, setTheme } = useAppTheme();
  const router = useRouter();
  const isFocused = useIsFocused();
  const [revision, setRevision] = useState(0);
  const [loadedDocument, setLoadedDocument] = useState('');
  const [failure, setFailure] = useState<{ key: string; attempts: number } | null>(null);
  const focusedBefore = useRef(false);
  const frameUser = mode === 'profile' || mode === 'roadmap' || mode === 'gara' ? null : user;
  const id = frameUser?.id;
  const name = frameUser?.name;
  const avatarUrl = frameUser?.avatar_url;
  const hasTabHeader = mode === 'roadmap' || mode === 'gara' || mode === 'profile' || mode === 'ranking';
  const screenBackground = hasTabHeader ? Colors[theme].cardBackground : Colors[theme].background;

  useFocusEffect(useCallback(() => {
    if (mode !== 'roadmap' && mode !== 'ranking' && mode !== 'gara' && mode !== 'profile') return;
    if (focusedBefore.current) setRevision((current) => current + 1);
    focusedBefore.current = true;
  }, [mode]));

  const html = useMemo(() => token ? buildStudyDocument({
    mode, lessonId, lessonTitle, revealLessonId, token,
    user: id && name ? { id, name, avatar_url: avatarUrl } : null,
    apiUrl: API_BASE_URL,
    theme,
    parentOrigin: Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : '',
  }, Platform.OS === 'web') : '', [mode, lessonId, lessonTitle, revealLessonId, token, id, name, avatarUrl, theme]);

  const refreshInPlace = mode === 'roadmap' || mode === 'gara';
  const loadKey = `${mode}:${refreshInPlace ? 0 : revision}:${lessonId ?? ''}:${revealLessonId ?? ''}:${theme}`;
  const attempts = failure?.key === loadKey ? failure.attempts : 0;
  const failed = attempts >= (mode === 'gara' ? 2 : 1);
  const documentKey = `${loadKey}:${attempts}`;
  const activeDocument = useRef(documentKey);
  activeDocument.current = documentKey;
  const ready = loadedDocument === documentKey;
  const onLoadFailure = useCallback(() => {
    if (activeDocument.current !== documentKey) return;
    setFailure((previous) => previous?.key === loadKey && previous.attempts > attempts
      ? previous : { key: loadKey, attempts: attempts + 1 });
  }, [attempts, documentKey, loadKey]);

  useEffect(() => {
    if (!html || ready || failed || !isFocused) return;
    const timeout = setTimeout(onLoadFailure, 15_000);
    return () => clearTimeout(timeout);
  }, [failed, html, ready, isFocused, onLoadFailure]);

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }

  function handleMessage(data: string) {
    if (activeDocument.current !== documentKey) return;
    let event: { type?: string; id?: unknown; title?: unknown; active?: unknown; theme?: unknown };
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    if (!event || typeof event !== 'object') return;
    switch (event.type) {
      case 'ready':
        setLoadedDocument(documentKey);
        break;
      case 'expired':
        void expireSession(token);
        break;
      case 'lesson':
        if ((mode === 'roadmap' || mode === 'profile') && typeof event.id === 'number'
          && Number.isSafeInteger(event.id) && event.id > 0) {
          const title = typeof event.title === 'string' ? event.title : undefined;
          router.push({ pathname: '/lesson/[id]', params: { id: event.id, title } });
        }
        break;
      case 'settings':
        if (mode === 'roadmap') router.navigate('/settings');
        break;
      case 'review':
        if (mode === 'roadmap' || mode === 'profile') router.push('/review');
        break;
      case 'gara':
        if (mode === 'profile') router.navigate('/(tabs)/gara');
        break;
      case 'arena':
        if (mode === 'profile') router.push('/arena');
        break;
      case 'translate':
        if (mode === 'profile') router.push('/translate');
        break;
      case 'logout':
        if (mode === 'profile') void logout().catch(() => {});
        break;
      case 'profile-updated':
        if (mode === 'profile') void getCurrentUser().catch(() => {});
        break;
      case 'theme':
        if ((mode === 'profile' || mode === 'roadmap') && (event.theme === 'light' || event.theme === 'dark')) {
          void setTheme(event.theme).catch((themeError: unknown) => {
            console.error('Failed to apply theme from the embedded screen:', themeError);
          });
        }
        break;
      case 'study':
        if (mode === 'ranking') router.navigate('/(tabs)');
        break;
      case 'completed':
        if (mode === 'lesson') {
          void getCurrentUser().catch(() => {});
          goBack();
        }
        break;
      case 'arena-active':
        if (mode === 'arena' && typeof event.active === 'boolean') onArenaActive?.(event.active);
        break;
      case 'arena-left':
        if (mode === 'arena') onArenaLeft?.();
        break;
      case 'close':
        if (mode !== 'roadmap') goBack();
        break;
    }
  }

  if (failed) return fallback;
  if (!html) return null;

  const Container = Platform.OS === 'web' ? View : SafeAreaView;
  return (
    <Container
      style={{ flex: 1, backgroundColor: screenBackground }}
      edges={mode === 'lesson' || mode === 'review' ? ['top', 'bottom'] : mode === 'arena' || mode === 'translate' ? [] : ['top', 'left', 'right']}
    >
      <LearningWebFrame
        key={documentKey}
        html={html}
        baseUrl={`${new URL(API_BASE_URL).origin}/`}
        assetSet={mode === 'roadmap' || mode === 'arena' || mode === 'gara' || mode === 'profile' ? mode : undefined}
        title={screenTitles[mode]}
        refreshRequest={refreshInPlace ? revision : 0}
        arenaLeaveRequest={arenaLeaveRequest}
        onMessage={handleMessage}
        onError={onLoadFailure}
      />
      {!ready && (
        <View pointerEvents="none" style={[styles.loading, { backgroundColor: screenBackground }]}>
          <ActivityIndicator accessibilityLabel="Đang mở màn hình" color={Colors[theme].tint} />
        </View>
      )}
    </Container>
  );
}

const styles = StyleSheet.create({
  loading: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center' },
});
