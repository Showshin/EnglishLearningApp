import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Image,
  Keyboard,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  AudioModule,
  RecordingPresets,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioStream,
  type AudioStreamBuffer,
} from 'expo-audio';
import * as SecureStore from 'expo-secure-store';
import { File } from 'expo-file-system';
import { Ionicons } from '@expo/vector-icons';
import { type Href, useGlobalSearchParams, useRouter, useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors from '@/constants/Colors';
import { useAuth } from '@/contexts/auth-context';
import { useAppTheme } from '@/contexts/theme-context';
import { useBuddyVideoPage } from '@/contexts/buddy-video-context';
import { interceptArenaNavigation } from '@/services/arena-navigation';
import {
  acceptBuddyReminder,
  askBuddy,
  dismissBuddyReminder,
  getBuddyFeed,
  listBuddyReminders,
  startBuddyVoiceSession,
  type BuddyAction,
  type BuddyAnswer,
  type BuddyContext,
  type BuddyConversationEntry,
  type BuddyFeed,
  type BuddyNudge,
  type BuddyTarget,
  type BuddyTab,
  type ReminderSuggestion,
  type StudyReminder,
} from '@/services/buddy';
import { routeBuddyVoiceCommand } from '@/services/buddyCommands';
import { createBuddyLiveSpeech, type BuddyLiveSpeech } from '@/services/buddyLiveSpeech';
import { getSpeechStatus, synthesizeSpeechFile, transcribeAudioFile } from '@/services/speech';

type VoicePhase = 'idle' | 'listening' | 'thinking';
type PlaybackState = 'idle' | 'loading' | 'playing';
type BuddyView = 'ask' | 'home' | 'reminders' | null;
type Capture = {
  uri: string | null;
  web: boolean;
  startedAt: number;
  peak: number;
  lastLoudAt: number;
  liveSpeech: BuddyLiveSpeech | null;
  queuedBuffers: AudioStreamBuffer[];
  queuedBytes: number;
};
type SpeechJob = {
  chunks: string[];
  index: number;
  language: 'en' | 'vi';
  controller: AbortController;
  fileUri: string | null;
};

const VOICE_MUTED_KEY = 'engorace_voice_muted';
const MAX_RECORD_MS = 8_000;
const MAX_STREAM_QUEUE_BYTES = 128_000;
const TAB_BAR_HEIGHT = 68;
const DOCK_WIDTH = 316;
const DOCK_HEIGHT = 64;

function updateAudioMode(
  mode: Parameters<typeof AudioModule.setAudioModeAsync>[0],
  errorMessage: string,
) {
  try {
    AudioModule.setAudioModeAsync(mode);
  } catch (error) {
    console.warn(errorMessage, error);
  }
}

function deleteTemporaryFile(uri: string, errorMessage: string) {
  try {
    new File(uri).delete();
  } catch (error) {
    console.warn(errorMessage, error);
  }
}

function currentVoicePhase(ref: { current: VoicePhase }): VoicePhase {
  return ref.current;
}

function splitSpeechText(text: string): string[] {
  const parts: string[] = [];
  let rest = text.replace(/\s+/g, ' ').trim();
  while (rest.length > 500) {
    const window = rest.slice(0, 501);
    const boundary = window.lastIndexOf(' ');
    const end = boundary > 0 ? boundary : 500;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

function tabForRoute(route: string): BuddyTab {
  if (route.includes('battle') || route.includes('arena')) return 'compete';
  if (route.includes('translate')) return 'translate';
  if (route.includes('ranking')) return 'rankings';
  if (route.includes('talk')) return 'videos';
  if (route.includes('gara')) return 'shop';
  if (route.includes('settings') || route.includes('review')) return 'profile';
  return 'study';
}

function routeLabel(tab: BuddyTab): string {
  return {
    study: 'Lộ trình học',
    videos: 'Học video',
    translate: 'Dịch tài liệu',
    compete: 'Thi đua',
    rankings: 'Bảng xếp hạng',
    shop: 'Gara',
    profile: 'Hồ sơ',
  }[tab];
}

function targetHref(target: BuddyTarget): Href | null {
  if (target.lessonId) {
    if (target.mode === 'reveal') {
      return { pathname: '/(tabs)', params: { buddyLessonId: target.lessonId } };
    }
    return { pathname: '/lesson/[id]', params: { id: target.lessonId } };
  }
  if (target.videoId) {
    return { pathname: '/(tabs)/talk', params: { buddyVideoId: target.videoId, buddyVideoView: '' } };
  }
  switch (target.tab) {
    case 'study': return '/(tabs)';
    case 'videos':
      return {
        pathname: '/(tabs)/talk',
        params: {
          buddyVideoView: target.highlight === 'control:owned-videos' ? 'owned' : 'library',
          buddyVideoId: '',
        },
      };
    case 'translate': return '/translate';
    case 'compete': return '/arena';
    case 'rankings': return '/(tabs)/ranking';
    case 'shop': return '/(tabs)/gara';
    case 'profile': return '/settings';
    default: return null;
  }
}

function formatReminderTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('vi-VN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function actionTitle(action: BuddyAction): string {
  return action.lessonTitle || action.videoTitle || action.label;
}

export default function BacTurboAssistant() {
  const { theme } = useAppTheme();
  const colors = Colors[theme];
  const dark = theme === 'dark';
  const { token, user } = useAuth();
  const videoPage = useBuddyVideoPage();
  const router = useRouter();
  const segments = useSegments();
  const params = useGlobalSearchParams<{ id?: string }>();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const route = segments.map(String).join('/');
  const activeTab = tabForRoute(route);
  const inTabs = segments.some((segment) => String(segment) === '(tabs)');
  const rawLessonId = Array.isArray(params.id) ? params.id[0] : params.id;
  const lessonId = route.includes('lesson') ? Number(rawLessonId) : NaN;
  const { stream } = useAudioStream({
    sampleRate: 16_000,
    channels: 1,
    encoding: 'int16',
    onBuffer: onAudioBuffer,
  });
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const audioPlayer = useAudioPlayer(null);
  const audioStatus = useAudioPlayerStatus(audioPlayer);

  const [view, setView] = useState<BuddyView>(null);
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [playbackState, setPlaybackState] = useState<PlaybackState>('idle');
  const [heard, setHeard] = useState('');
  const [question, setQuestion] = useState('');
  const [typing, setTyping] = useState(false);
  const [conversation, setConversation] = useState<BuddyConversationEntry[]>([]);
  const [draft, setDraft] = useState('');
  const [askError, setAskError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [speechAvailable, setSpeechAvailable] = useState<boolean | null>(null);
  const [streamingEnabled, setStreamingEnabled] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [muted, setMuted] = useState(false);
  const [feed, setFeed] = useState<BuddyFeed | null>(null);
  const [feedError, setFeedError] = useState(false);
  const [reminders, setReminders] = useState<StudyReminder[]>([]);
  const [dismissedNudges, setDismissedNudges] = useState<string[]>([]);
  const [reminderAccepted, setReminderAccepted] = useState(false);
  const [dockPosition, setDockPosition] = useState(() => ({
    x: Math.max(12, width - DOCK_WIDTH - 12),
    y: Math.max(insets.top + 12, height - insets.bottom - (inTabs ? TAB_BAR_HEIGHT : 12) - DOCK_HEIGHT - 8),
  }));
  const [positionReady, setPositionReady] = useState(false);

  const phaseRef = useRef<VoicePhase>('idle');
  const captureRef = useRef<Capture | null>(null);
  const stopListeningRef = useRef<() => void>(() => undefined);
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<AbortController | null>(null);
  const transcriptionRef = useRef<AbortController | null>(null);
  const speechJobRef = useRef<SpeechJob | null>(null);
  const voiceSessionRef = useRef<{ token: Promise<string | null>; expiresAt: number; request: AbortController } | null>(null);
  const messageIdRef = useRef(0);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const followChatRef = useRef(true);
  const dockPositionRef = useRef(dockPosition);
  const dragOriginRef = useRef(dockPosition);
  const movedRef = useRef(false);
  const panelScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const visibleRef = useRef(false);

  const focusLabel = route.includes('lesson')
    ? 'Bài học'
    : activeTab === 'videos'
      ? videoPage?.focus ?? 'Học video'
      : activeTab === 'translate'
        ? 'Dịch tài liệu'
        : activeTab === 'compete'
          ? 'Đấu trường từ vựng'
          : activeTab === 'rankings'
            ? 'Bảng xếp hạng'
            : activeTab === 'shop'
              ? 'Gara Engorace'
              : activeTab === 'profile'
                ? 'Hồ sơ cá nhân'
                : 'Lộ trình học';
  const chatContext: BuddyContext = useMemo(() => ({
    tab: activeTab,
    focus: lessonId > 0 ? `Bài học: ${focusLabel}` : focusLabel,
    detail: [
      lessonId > 0 ? 'Người dùng đang làm bài học tương tác trên ứng dụng di động.' : '',
      videoPage?.detail,
      user?.name ? `Tên học viên: ${user.name}` : '',
      `Người dùng đang sử dụng ứng dụng Engorace trên điện thoại.`,
    ].filter(Boolean).join(' | '),
  }), [activeTab, focusLabel, lessonId, user?.name, videoPage?.detail]);

  const visibleNudges = useMemo(
    () => (feed?.nudges ?? []).filter((nudge) => !dismissedNudges.includes(nudge.id)),
    [dismissedNudges, feed],
  );
  const dueNudges = visibleNudges.filter((nudge) => nudge.kind === 'reminder');
  const otherNudges = visibleNudges.filter((nudge) => nudge.kind !== 'reminder');
  const upcomingReminders = reminders.filter((reminder) => !reminder.dismissed_at);
  const latestAnswer = useMemo(() => {
    for (let index = conversation.length - 1; index >= 0; index -= 1) {
      const entry = conversation[index];
      if (entry.role === 'agent') return entry.answer ?? null;
    }
    return null;
  }, [conversation]);
  const latestIsAgent = conversation[conversation.length - 1]?.role === 'agent';
  const pendingSuggestion: ReminderSuggestion | null = latestIsAgent && phase === 'idle'
    ? latestAnswer?.suggestion ?? null
    : null;
  const latestActions = latestIsAgent && phase === 'idle'
    ? latestAnswer?.actions ?? (latestAnswer?.action ? [latestAnswer.action] : [])
    : [];
  const keepActionCards = latestActions.length > 1 || pendingSuggestion !== null;
  const waitingForReply = phase === 'thinking' && !draft;
  const isPlaying = playbackState !== 'idle';
  const inVoiceTurn = phase === 'listening' || phase === 'thinking' || isPlaying;
  const voiceUnavailable = speechAvailable === false || micDenied;
  const activity = phase === 'listening'
    ? 'Đang nghe'
    : phase === 'thinking'
      ? 'Đang nghĩ'
      : playbackState === 'loading'
        ? 'Đang chuẩn bị giọng nói'
        : playbackState === 'playing'
          ? 'Đang nói'
          : voiceUnavailable
            ? 'Micro chưa sẵn sàng'
            : 'Chạm để nói';
  const voiceState = typing ? 'typing'
    : phase === 'listening' ? 'listening'
      : phase === 'thinking' ? 'thinking'
        : isPlaying ? 'speaking'
          : voiceUnavailable ? 'unavailable' : 'idle';

  const dockWidth = Math.min(DOCK_WIDTH, width - 24);
  const cardWidth = Math.min(410, width - 24);
  const cardLeft = Math.max(12, Math.min(width - cardWidth - 12, dockPosition.x + (dockWidth - cardWidth) / 2));
  const dockUpper = dockPosition.y < height / 2;
  const cardTop = dockUpper ? dockPosition.y + DOCK_HEIGHT + 16 : undefined;
  const cardBottom = dockUpper ? undefined : height - dockPosition.y + 16;
  const cardMaxHeight = Math.max(
    180,
    Math.min(400, dockUpper ? height - (cardTop ?? 0) - insets.bottom - 12 : dockPosition.y - insets.top - 20),
  );

  function setVoicePhase(next: VoicePhase) {
    phaseRef.current = next;
    setPhase(next);
  }

  function onAudioBuffer(buffer: AudioStreamBuffer) {
    const capture = captureRef.current;
    if (!capture || capture.web) return;
    if (capture.liveSpeech) {
      capture.liveSpeech.push(buffer);
    } else if (capture.queuedBytes + buffer.data.byteLength <= MAX_STREAM_QUEUE_BYTES) {
      capture.queuedBuffers.push(buffer);
      capture.queuedBytes += buffer.data.byteLength;
    } else {
      capture.queuedBuffers.length = 0;
      capture.queuedBytes = 0;
    }

    const samples = new Int16Array(buffer.data);
    if (samples.length === 0) return;
    let sum = 0;
    for (let index = 0; index < samples.length; index += 1) {
      const sample = samples[index] ?? 0;
      sum += sample * sample;
    }
    const level = Math.sqrt(sum / samples.length) / 32_768;
    const now = Date.now();
    capture.peak = Math.max(capture.peak * 0.99, level);
    if (level > Math.max(0.06, capture.peak * 0.5)) capture.lastLoudAt = now;
    if ((capture.peak > 0.15 && capture.lastLoudAt > 0 && now - capture.lastLoudAt >= 1_100)
      || now - capture.startedAt >= MAX_RECORD_MS) {
      stopListeningRef.current();
    }
  }

  const prepareVoiceToken = useCallback(() => {
    if (!streamingEnabled) return;
    const current = voiceSessionRef.current;
    if (current && current.expiresAt > Date.now()) return;
    current?.request.abort();
    const request = new AbortController();
    const tokenRequest = startBuddyVoiceSession(
      AbortSignal.any([request.signal, AbortSignal.timeout(4_500)]),
    ).then((session) => session.token).catch(() => null);
    voiceSessionRef.current = {
      token: tokenRequest,
      expiresAt: Date.now() + 110_000,
      request,
    };
    void tokenRequest.then((value) => {
      if (!value && voiceSessionRef.current?.token === tokenRequest) voiceSessionRef.current = null;
    });
  }, [streamingEnabled]);

  const removeSpeechFile = useCallback((uri: string | null) => {
    if (!uri) return;
    deleteTemporaryFile(uri, 'Could not remove temporary Bác Turbo audio:');
  }, []);

  const playSpeechChunk = useCallback(async (job: SpeechJob) => {
    try {
      const uri = await synthesizeSpeechFile(
        job.chunks[job.index] ?? '',
        job.language,
        job.controller.signal,
      );
      if (job.controller.signal.aborted || speechJobRef.current !== job) {
        removeSpeechFile(uri);
        return;
      }
      job.fileUri = uri;
      await AudioModule.setAudioModeAsync({ playsInSilentMode: true });
      audioPlayer.replace(uri);
      audioPlayer.play();
      setPlaybackState('loading');
    } catch (error) {
      if (!job.controller.signal.aborted) {
        setAskError(error instanceof Error ? error.message : 'Không phát được giọng nói.');
        speechJobRef.current = null;
        setPlaybackState('idle');
      }
    }
  }, [audioPlayer, removeSpeechFile]);

  const stopSpeech = useCallback(() => {
    const job = speechJobRef.current;
    speechJobRef.current = null;
    job?.controller.abort();
    audioPlayer.pause();
    audioPlayer.replace(null);
    removeSpeechFile(job?.fileUri ?? null);
    setPlaybackState('idle');
  }, [audioPlayer, removeSpeechFile]);

  const speak = useCallback((text: string, language: 'vi' | 'en' = 'vi') => {
    if (muted || !text.trim()) return;
    stopSpeech();
    const job: SpeechJob = {
      chunks: splitSpeechText(text),
      index: 0,
      language,
      controller: new AbortController(),
      fileUri: null,
    };
    speechJobRef.current = job;
    setPlaybackState('loading');
    void playSpeechChunk(job);
  }, [muted, playSpeechChunk, stopSpeech]);

  useEffect(() => {
    if (audioStatus.playing) setPlaybackState('playing');
    if (!audioStatus.didJustFinish) return;
    const job = speechJobRef.current;
    if (!job) return;
    removeSpeechFile(job.fileUri);
    job.fileUri = null;
    if (job.index + 1 < job.chunks.length) {
      job.index += 1;
      void playSpeechChunk(job);
    } else {
      speechJobRef.current = null;
      setPlaybackState('idle');
    }
  }, [audioStatus.didJustFinish, audioStatus.playing, playSpeechChunk, removeSpeechFile]);

  const cancelWork = useCallback(() => {
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    recordingTimeoutRef.current = null;
    const capture = captureRef.current;
    captureRef.current = null;
    capture?.liveSpeech?.cancel();
    if (capture?.web && recorder.isRecording) {
      void recorder.stop().catch((error: unknown) => {
        console.warn('Could not stop Bác Turbo recording:', error);
      });
    } else if (Platform.OS !== 'web' && stream.isStreaming) {
      const recordingUri = capture?.uri;
      if (recordingUri) {
        void stream.stopFileRecordingAsync().then(({ uri }) => {
          stream.stop();
          deleteTemporaryFile(uri, 'Could not remove canceled voice recording:');
        }).catch((error: unknown) => {
          console.warn('Could not finalize canceled Bác Turbo recording:', error);
          stream.stop();
          deleteTemporaryFile(recordingUri, 'Could not remove canceled voice recording:');
        });
      } else {
        stream.stop();
      }
    }
    pendingRef.current?.abort();
    pendingRef.current = null;
    transcriptionRef.current?.abort();
    transcriptionRef.current = null;
    stopSpeech();
    setDraft('');
    setHeard('');
    setTyping(false);
    setVoicePhase('idle');
    updateAudioMode({ allowsRecording: false, playsInSilentMode: true }, 'Could not restore the audio mode:');
  }, [recorder, stopSpeech, stream]);

  const navigateTarget = useCallback((target: BuddyTarget, keepPanelOpen = false): boolean => {
    const href = targetHref(target);
    if (!href) return false;
    const navigate = () => {
      if (!keepPanelOpen) setView(null);
      if (target.lessonId && target.mode !== 'reveal') router.push(href);
      else if (target.tab === 'compete' || target.tab === 'translate') router.navigate(href, { withAnchor: true });
      else router.navigate(href);
    };
    if (target.tab === 'compete' && (route.includes('arena') || route.includes('battle'))) {
      if (!keepPanelOpen) setView(null);
      return true;
    }
    if (!interceptArenaNavigation(navigate)) navigate();
    return true;
  }, [route, router]);

  const runAction = useCallback((
    action: BuddyAction,
    keepPanelOpen = false,
  ): boolean => {
    if (action.kind === 'open_review') {
      if (!keepPanelOpen) setView(null);
      router.push('/review');
      return true;
    }
    if (action.kind === 'open_notebook') {
      return navigateTarget({ tab: 'videos', highlight: 'control:notebook' }, keepPanelOpen);
    }
    if (action.kind === 'show_shop_item') {
      return navigateTarget({ tab: 'shop' }, keepPanelOpen);
    }
    return navigateTarget({
      tab: action.tab,
      lessonId: action.lessonId,
      lessonTitle: action.lessonTitle,
      mode: action.mode,
      videoId: action.videoId,
      highlight: action.highlight,
    }, keepPanelOpen);
  }, [navigateTarget, router]);

  const loadFeed = useCallback(async () => {
    try {
      const [nextFeed, nextReminders] = await Promise.all([getBuddyFeed(), listBuddyReminders()]);
      setFeed(nextFeed);
      setReminders(nextReminders);
      setFeedError(false);
    } catch (error) {
      setFeedError(true);
      setAskError(error instanceof Error ? error.message : 'Không tải được thông tin học tập.');
    }
  }, []);

  const closePanel = useCallback(() => {
    Keyboard.dismiss();
    visibleRef.current = false;
    cancelWork();
    setConfirmation('');
    setAskError(null);
    setView(null);
  }, [cancelWork]);

  const openTyping = useCallback(() => {
    if (phaseRef.current === 'thinking') return;
    if (phaseRef.current === 'listening') cancelWork();
    setView('ask');
    setTyping(true);
  }, [cancelWork]);

  const beginListening = useCallback(async () => {
    if (phaseRef.current !== 'idle' || pendingRef.current || captureRef.current) return;
    if (!speechAvailable) {
      openTyping();
      return;
    }
    stopSpeech();
    setHeard('');
    setAskError(null);
    setTyping(false);
    setView('ask');
    visibleRef.current = true;
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setMicDenied(true);
        setAskError('Cho phép Engorace dùng micro để trò chuyện với Bác Turbo.');
        return;
      }
      setMicDenied(false);
      await AudioModule.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      const capture: Capture = {
        uri: null,
        web: Platform.OS === 'web',
        startedAt: Date.now(),
        peak: 0,
        lastLoudAt: 0,
        liveSpeech: null,
        queuedBuffers: [],
        queuedBytes: 0,
      };
      captureRef.current = capture;
      if (capture.web) {
        await recorder.prepareToRecordAsync();
        recorder.record();
      } else {
        await stream.start();
        const recording = await stream.startFileRecordingAsync({ format: 'wav' });
        capture.uri = recording.uri;
        const session = voiceSessionRef.current;
        voiceSessionRef.current = null;
        if (streamingEnabled && session) {
          void session.token.then((sessionToken) => {
            if (!sessionToken || captureRef.current !== capture) return;
            const liveSpeech = createBuddyLiveSpeech(sessionToken, setHeard);
            capture.liveSpeech = liveSpeech;
            capture.queuedBuffers.forEach((buffer) => liveSpeech.push(buffer));
            capture.queuedBuffers.length = 0;
            capture.queuedBytes = 0;
          });
        }
      }
      setVoicePhase('listening');
      recordingTimeoutRef.current = setTimeout(() => stopListeningRef.current(), MAX_RECORD_MS);
    } catch (error) {
      captureRef.current?.liveSpeech?.cancel();
      captureRef.current = null;
      if (Platform.OS !== 'web' && stream.isStreaming) stream.stop();
      setVoicePhase('idle');
      setMicDenied(false);
      setAskError(error instanceof Error ? error.message : 'Không thể bắt đầu ghi âm.');
      updateAudioMode(
        { allowsRecording: false, playsInSilentMode: true },
        'Could not restore audio mode after recording failed:',
      );
    }
  }, [openTyping, recorder, speechAvailable, stopSpeech, stream, streamingEnabled]);

  async function send(text: string, options: { spoken?: boolean } = {}) {
    const trimmed = text.trim();
    if (!trimmed || pendingRef.current) return;
    stopSpeech();
    setTyping(false);
    setAskError(null);
    setConfirmation('');

    const directCommand = routeBuddyVoiceCommand(trimmed);
    if (directCommand) {
      const opened = directCommand.kind === 'review'
        ? (router.push('/review'), true)
        : navigateTarget({ tab: directCommand.tab });
      setVoicePhase('idle');
      setHeard('');
      if (!opened) setAskError('Không thể mở mục này ngay bây giờ.');
      else if (options.spoken) speak(
        directCommand.kind === 'review' ? 'Đang mở phần ôn tập.' : `Đang mở ${routeLabel(directCommand.tab)}.`,
      );
      if (opened) setView(null);
      return;
    }

    setVoicePhase('thinking');
    setDraft('');
    setView('ask');
    setReminderAccepted(false);
    setQuestion('');
    const userId = ++messageIdRef.current;
    const replyId = ++messageIdRef.current;
    setConversation((current) => [...current, { id: userId, role: 'user', text: trimmed }]);
    const controller = new AbortController();
    pendingRef.current = controller;
    try {
      const answer = await askBuddy(trimmed, chatContext, 'chat', controller.signal, (textDraft) => {
        if (controller.signal.aborted) return;
        setDraft(textDraft);
      });
      if (controller.signal.aborted) return;
      const singleNavigation = answer.action !== null && !answer.actions?.length && !answer.suggestion;
      if (singleNavigation && answer.action) {
        const keepOpen = answer.keepChatOpen === true;
        if (!runAction(answer.action, keepOpen)) {
          setConversation((current) => current.filter((entry) => entry.id !== userId));
          setAskError('Không thể mở mục đó ngay bây giờ.');
          return;
        }
        if (!keepOpen) {
          setConversation((current) => current.filter((entry) => entry.id !== userId));
          setConfirmation(answer.reply);
          if (options.spoken) speak(answer.reply, answer.language ?? 'vi');
          return;
        }
      }
      setConversation((current) => [...current, {
        id: replyId,
        role: 'agent',
        text: answer.reply,
        answer,
      }]);
      if (options.spoken) speak(answer.reply, answer.language ?? 'vi');
    } catch (error) {
      if (!controller.signal.aborted) {
        setAskError(error instanceof Error ? error.message : 'Bác Turbo chưa trả lời được. Thử lại nhé.');
        if (!options.spoken) setQuestion((current) => current || trimmed);
      }
    } finally {
      if (pendingRef.current === controller) pendingRef.current = null;
      setDraft('');
      if (!controller.signal.aborted) setVoicePhase('idle');
    }
  }

  async function stopListening() {
    const capture = captureRef.current;
    if (!capture || phaseRef.current !== 'listening') return;
    captureRef.current = null;
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    recordingTimeoutRef.current = null;
    setVoicePhase('thinking');
    setHeard('');
    const controller = new AbortController();
    transcriptionRef.current = controller;
    try {
      let uri = capture.uri;
      if (capture.web) {
        await recorder.stop();
        uri = recorder.uri;
      } else {
        const result = await stream.stopFileRecordingAsync();
        uri = result.uri;
        stream.stop();
      }
      capture.uri = uri;
      if (!uri) throw new Error('Không lưu được đoạn ghi âm. Hãy thử lại nhé.');
      let transcript = await capture.liveSpeech?.finish() ?? null;
      if (transcript === null) {
        if (!token) throw new Error('Bạn cần đăng nhập lại để gửi giọng nói.');
        transcript = (await transcribeAudioFile(uri, token, controller.signal)).text;
      }
      if (controller.signal.aborted) return;
      const text = transcript.trim();
      if (!text) {
        setVoicePhase('idle');
        setAskError('Mình chưa nghe rõ. Hãy thử nói lại nhé.');
        return;
      }
      setHeard(text);
      await send(text, { spoken: true });
    } catch (error) {
      if (!controller.signal.aborted) {
        setVoicePhase('idle');
        setAskError(error instanceof Error ? error.message : 'Không nhận diện được giọng nói.');
      }
    } finally {
      capture.liveSpeech?.cancel();
      if (capture.uri) {
        deleteTemporaryFile(capture.uri, 'Could not remove temporary voice recording:');
      }
      if (transcriptionRef.current === controller) transcriptionRef.current = null;
      updateAudioMode({ allowsRecording: false, playsInSilentMode: true }, 'Could not restore audio mode after recording:');
      if (currentVoicePhase(phaseRef) !== 'thinking') setVoicePhase('idle');
    }
  }

  stopListeningRef.current = () => { void stopListening(); };

  function toggleVoice() {
    if (playbackState !== 'idle') {
      stopSpeech();
      return;
    }
    if (phaseRef.current === 'listening') {
      void stopListening();
      return;
    }
    if (phaseRef.current === 'thinking') {
      cancelWork();
      return;
    }
    void beginListening();
  }

  async function acceptSuggestion(suggestion: ReminderSuggestion) {
    try {
      const reminder = await acceptBuddyReminder(suggestion, { tab: activeTab });
      setReminderAccepted(true);
      setReminders((current) => [...current, reminder].sort((a, b) => a.due_at.localeCompare(b.due_at)));
    } catch (error) {
      setAskError(error instanceof Error ? error.message : 'Không lưu được lời nhắc.');
    }
  }

  async function removeReminder(id: number) {
    try {
      await dismissBuddyReminder(id);
      setReminders((current) => current.filter((reminder) => reminder.id !== id));
    } catch (error) {
      setAskError(error instanceof Error ? error.message : 'Không xóa được lời nhắc.');
    }
  }

  function openNudge(nudge: BuddyNudge) {
    if (nudge.kind === 'review-due') {
      setView(null);
      router.push('/review');
      return;
    }
    navigateTarget(nudge.action.target);
  }

  function toggleMuted() {
    const next = !muted;
    setMuted(next);
    void SecureStore.setItemAsync(VOICE_MUTED_KEY, next ? '1' : '0').catch((error: unknown) => {
      setAskError(error instanceof Error ? error.message : 'Không lưu được cài đặt giọng nói.');
    });
    if (next) stopSpeech();
  }

  const dragBoundsRef = useRef({ width, height, top: insets.top, bottom: insets.bottom, inTabs });
  dragBoundsRef.current = { width, height, top: insets.top, bottom: insets.bottom, inTabs };
  const dockPanResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 5 || Math.abs(gesture.dy) > 5,
    onPanResponderGrant: () => {
      dragOriginRef.current = dockPositionRef.current;
      movedRef.current = false;
    },
    onPanResponderMove: (_event, gesture) => {
      if (Math.abs(gesture.dx) > 5 || Math.abs(gesture.dy) > 5) movedRef.current = true;
      const bounds = dragBoundsRef.current;
      const next = {
        x: Math.min(Math.max(8, dragOriginRef.current.x + gesture.dx), Math.max(8, bounds.width - DOCK_WIDTH - 8)),
        y: Math.min(
          Math.max(bounds.top + 8, dragOriginRef.current.y + gesture.dy),
          Math.max(bounds.top + 8, bounds.height - bounds.bottom - (bounds.inTabs ? TAB_BAR_HEIGHT : 8) - DOCK_HEIGHT),
        ),
      };
      dockPositionRef.current = next;
      setDockPosition(next);
    },
    onPanResponderRelease: () => { movedRef.current = false; },
    onPanResponderTerminate: () => { movedRef.current = false; },
  })).current;

  useEffect(() => {
    const minY = insets.top + 8;
    const maxY = Math.max(minY, height - insets.bottom - (inTabs ? TAB_BAR_HEIGHT : 8) - DOCK_HEIGHT);
    setDockPosition((current) => {
      const next = {
        x: Math.min(Math.max(8, current.x), Math.max(8, width - DOCK_WIDTH - 8)),
        y: Math.min(Math.max(minY, current.y), maxY),
      };
      dockPositionRef.current = next;
      setPositionReady(true);
      return next;
    });
  }, [height, inTabs, insets.bottom, insets.top, width]);

  useEffect(() => {
    let active = true;
    void getSpeechStatus().then((status) => {
      if (!active) return;
      setSpeechAvailable(status.backend);
      setStreamingEnabled(status.buddyStreaming === true);
    }).catch(() => {
      if (active) setSpeechAvailable(false);
    });
    void SecureStore.getItemAsync(VOICE_MUTED_KEY).then((value) => {
      if (active) setMuted(value === '1');
    }).catch((error: unknown) => {
      console.warn('Could not load Bác Turbo voice preferences:', error);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!streamingEnabled) return;
    prepareVoiceToken();
  }, [phase, prepareVoiceToken, streamingEnabled]);

  useEffect(() => {
    void loadFeed();
    const interval = setInterval(() => { void loadFeed(); }, 60_000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadFeed();
    });
    return () => {
      clearInterval(interval);
      appState.remove();
    };
  }, [loadFeed]);

  useEffect(() => {
    if (view === 'ask' && typing) {
      const frame = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
  }, [typing, view]);

  useEffect(() => {
    if (followChatRef.current) panelScrollRef.current?.scrollToEnd({ animated: true });
  }, [conversation, draft, heard, phase, view]);

  useEffect(() => {
    if (phase !== 'idle' || (!confirmation && !askError)) return;
    const timer = setTimeout(() => {
      setConfirmation('');
      if (view === null) setAskError(null);
    }, 5_000);
    return () => clearTimeout(timer);
  }, [askError, confirmation, phase, view]);

  useEffect(() => () => {
    voiceSessionRef.current?.request.abort();
    cancelWork();
  }, [cancelWork]);

  if (!token || !positionReady) return null;

  const open = view !== null;
  const panelTitle = view === 'home' ? 'Bác Turbo' : view === 'reminders' ? 'Lời nhắc' : 'Bác Turbo';
  const assistantMessage = conversation[conversation.length - 1]?.role === 'agent'
    ? conversation[conversation.length - 1]?.text
    : '';
  const activeActivity = confirmation || activity;
  const statusColor = voiceState === 'listening' ? '#FFD23F'
    : voiceState === 'thinking' ? '#A78BFA'
      : voiceState === 'speaking' ? '#38C98A'
        : voiceState === 'typing' ? '#FF8533'
          : voiceState === 'unavailable' ? '#C9D6EA' : '#19B6F0';
  const surfaceMuted = dark ? '#22324F' : '#EEF5FB';
  const stickerInk = dark ? '#07111E' : '#14203A';

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {open ? (
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            {
              left: cardLeft,
              top: cardTop,
              bottom: cardBottom,
              width: cardWidth,
              maxHeight: cardMaxHeight,
              backgroundColor: colors.cardBackground,
              borderColor: stickerInk,
              shadowColor: stickerInk,
            },
          ]}
        >
          <View style={[styles.cardHeader, { backgroundColor: surfaceMuted, borderBottomColor: colors.border }]}>
            <Image source={require('../assets/images/logo.png')} style={[styles.avatar, { backgroundColor: dark ? '#1B2A52' : '#CDEEFF', borderColor: stickerInk }]} resizeMode="contain" />
            <View style={styles.cardIdentity}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>{panelTitle}</Text>
              <View style={styles.cardStatus}>
                <View style={[styles.statusDot, { backgroundColor: statusColor, borderColor: stickerInk }]} />
                <Text numberOfLines={1} style={[styles.cardStatusText, { color: colors.textMuted }]}>
                  {view === 'home' ? 'Gợi ý học tập' : view === 'reminders' ? `${upcomingReminders.length} lời nhắc` : typing ? 'Đang nhập câu hỏi' : activeActivity}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={view === 'ask' ? 'Mở gợi ý học tập' : 'Mở trò chuyện'}
              onPress={() => {
                if (view === 'ask') setView('home');
                else {
                  setView('ask');
                  setTyping(false);
                }
              }}
              style={styles.iconButton}
            >
              <Ionicons name={view === 'ask' ? 'home-outline' : 'chatbubble-ellipses-outline'} size={19} color={colors.text} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng Bác Turbo" onPress={closePanel} style={styles.iconButton}>
              <Ionicons name="close" size={22} color={colors.text} />
            </Pressable>
          </View>

          {view === 'ask' ? (
            <ScrollView
              ref={panelScrollRef}
              contentContainerStyle={styles.cardBody}
              keyboardShouldPersistTaps="handled"
              onScroll={({ nativeEvent }) => {
                const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
                followChatRef.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 48;
              }}
              scrollEventThrottle={32}
            >
              {conversation.length === 0 && phase === 'idle' ? (
                <View style={styles.agentLine}>
                  <Text style={[styles.messageBubble, styles.agentBubble, { backgroundColor: surfaceMuted, color: colors.text, borderColor: stickerInk }]}>
                    {feed?.greeting || 'Mình là Bác Turbo. Bạn muốn học gì hôm nay?'}
                  </Text>
                </View>
              ) : null}
              {conversation.map((entry) => (
                <View key={entry.id} style={[styles.agentLine, entry.role === 'user' && styles.userLine]}>
                  <Text style={[
                    styles.messageBubble,
                    entry.role === 'user' ? styles.userBubble : styles.agentBubble,
                    {
                      backgroundColor: entry.role === 'user' ? '#FFD23F' : surfaceMuted,
                      color: entry.role === 'user' ? '#14203A' : colors.text,
                      borderColor: stickerInk,
                    },
                  ]}>{entry.text}</Text>
                </View>
              ))}
              {phase === 'thinking' && draft ? (
                <View style={styles.agentLine}>
                  <Text style={[styles.messageBubble, styles.agentBubble, { backgroundColor: surfaceMuted, color: colors.text, borderColor: stickerInk }]}>{draft}</Text>
                </View>
              ) : null}
              {phase === 'listening' && heard ? (
                <View style={[styles.agentLine, styles.userLine]}>
                  <Text style={[styles.messageBubble, styles.userBubble, styles.liveBubble, { color: '#14203A', borderColor: stickerInk }]}>{heard}</Text>
                </View>
              ) : null}
              {askError ? <Text accessibilityRole="alert" style={[styles.errorText, { color: dark ? '#FF9A93' : '#A52E3C' }]}>{askError}</Text> : null}

              {latestActions.map((action, index) => {
                const title = actionTitle(action);
                return (
                  <Pressable
                    key={`${action.kind}-${action.lessonId ?? action.videoId ?? index}`}
                    accessibilityRole="button"
                    onPress={() => {
                      if (!runAction(action, keepActionCards)) setAskError('Không thể mở mục đó ngay bây giờ.');
                    }}
                    style={[styles.actionCard, { backgroundColor: colors.cardBackground, borderColor: stickerInk }]}
                  >
                    <View style={[styles.actionIcon, { backgroundColor: '#19B6F0', borderColor: stickerInk }]}>
                      {action.lessonId ? <Text style={[styles.actionIndex, { color: '#14203A' }]}>{action.lessonId}</Text> : <Ionicons name="book-outline" size={18} color="#14203A" />}
                    </View>
                    <View style={styles.actionCopy}>
                      <Text style={[styles.actionTitle, { color: colors.text }]}>{title}</Text>
                      {action.tab ? <Text style={[styles.actionSub, { color: colors.textMuted }]}>{routeLabel(action.tab)}</Text> : null}
                    </View>
                    <Text style={[styles.actionOpen, { backgroundColor: '#38C98A', borderColor: stickerInk, color: '#14203A' }]}>Mở</Text>
                  </Pressable>
                );
              })}

              {latestIsAgent && phase === 'idle' && latestAnswer?.followups.length ? (
                <View style={styles.followups}>
                  {latestAnswer.followups.map((followup) => (
                    <Pressable
                      key={followup}
                      accessibilityRole="button"
                      onPress={() => void send(followup)}
                      style={[styles.followup, { backgroundColor: surfaceMuted, borderColor: stickerInk }]}
                    >
                      <Text style={[styles.followupText, { color: colors.text }]}>{followup}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {pendingSuggestion && !reminderAccepted ? (
                <View style={[styles.reminderOffer, { backgroundColor: surfaceMuted }]}>
                  <Text style={[styles.reminderMeta, { color: colors.tint }]}>
                    <Ionicons name="time-outline" size={14} color={colors.tint} />{' '}
                    {pendingSuggestion.at_time ? `Nhắc lúc ${pendingSuggestion.at_time}` : `Nhắc sau ${pendingSuggestion.in_minutes} phút`}
                  </Text>
                  <Text style={[styles.actionTitle, { color: colors.text }]}>{pendingSuggestion.title}</Text>
                  <Pressable accessibilityRole="button" onPress={() => void acceptSuggestion(pendingSuggestion)} style={[styles.solidButton, { backgroundColor: colors.tint }]}>
                    <Ionicons name="notifications-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.solidButtonText}>Đặt lời nhắc</Text>
                  </Pressable>
                </View>
              ) : null}
              {reminderAccepted ? (
                <Text accessibilityRole="status" style={[styles.successText, { color: colors.tint }]}>✓ Đã lưu lời nhắc.</Text>
              ) : null}
            </ScrollView>
          ) : view === 'home' ? (
            <ScrollView contentContainerStyle={styles.panelList}>
              {feedError ? (
                <View style={styles.inlineError}>
                  <Text style={[styles.bodyText, { color: colors.textMuted }]}>Không tải được gợi ý học tập.</Text>
                  <Pressable accessibilityRole="button" onPress={() => void loadFeed()}><Text style={{ color: colors.tint, fontWeight: '800' }}>Thử lại</Text></Pressable>
                </View>
              ) : !feed ? (
                <View style={styles.loadingRow}><ActivityIndicator color={colors.tint} /><Text style={[styles.bodyText, { color: colors.textMuted }]}>Đang tải gợi ý…</Text></View>
              ) : null}
              {dueNudges.map((nudge) => (
                <NudgeCard
                  key={nudge.id}
                  nudge={nudge}
                  due
                  colors={colors}
                  onAction={() => openNudge(nudge)}
                  onDismiss={() => setDismissedNudges((current) => [...current, nudge.id])}
                />
              ))}
              {otherNudges.slice(0, 3).map((nudge) => (
                <NudgeCard
                  key={nudge.id}
                  nudge={nudge}
                  colors={colors}
                  onAction={() => openNudge(nudge)}
                  onDismiss={() => setDismissedNudges((current) => [...current, nudge.id])}
                />
              ))}
              {feed && visibleNudges.length === 0 ? <Text style={[styles.bodyText, { color: colors.textMuted }]}>Hôm nay chưa có gợi ý mới.</Text> : null}
              <View style={styles.ctaRow}>
                <Pressable accessibilityRole="button" onPress={() => { setView('ask'); if (speechAvailable) void beginListening(); else openTyping(); }} style={[styles.ghostButton, { borderColor: colors.border }]}>
                  <Ionicons name={speechAvailable ? 'mic-outline' : 'chatbubble-ellipses-outline'} size={16} color={colors.tint} />
                  <Text style={[styles.ghostButtonText, { color: colors.text }]}>{speechAvailable ? 'Trò chuyện bằng giọng nói' : 'Hỏi bằng văn bản'}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => setView('reminders')} style={[styles.ghostButton, { borderColor: colors.border }]}>
                  <Ionicons name="time-outline" size={16} color={colors.tint} />
                  <Text style={[styles.ghostButtonText, { color: colors.text }]}>Lời nhắc ({upcomingReminders.length})</Text>
                </Pressable>
              </View>
            </ScrollView>
          ) : (
            <ScrollView contentContainerStyle={styles.panelList}>
              {upcomingReminders.length === 0 ? <Text style={[styles.bodyText, { color: colors.textMuted }]}>Bạn chưa có lời nhắc nào.</Text> : null}
              {upcomingReminders.map((reminder) => (
                <View key={reminder.id} style={[styles.reminderRow, { borderBottomColor: colors.border }]}>
                  <View style={styles.reminderCopy}>
                    <Text style={[styles.actionTitle, { color: reminder.is_due ? colors.tint : colors.text }]}>{reminder.title}</Text>
                    <Text style={[styles.actionSub, { color: colors.textMuted }]}>
                      {formatReminderTime(reminder.due_at)}{reminder.body ? ` · ${reminder.body}` : ''}
                    </Text>
                  </View>
                  {reminder.target ? (
                    <Pressable accessibilityRole="button" onPress={() => navigateTarget(reminder.target!)} style={styles.iconButton}>
                      <Ionicons name="arrow-forward" size={18} color={colors.tint} />
                    </Pressable>
                  ) : null}
                  <Pressable accessibilityRole="button" accessibilityLabel="Xóa lời nhắc" onPress={() => void removeReminder(reminder.id)} style={styles.iconButton}>
                    <Ionicons name="trash-outline" size={18} color={dark ? '#FF9A93' : '#A52E3C'} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      ) : null}

      <View
        {...dockPanResponder.panHandlers}
        style={[
          styles.dock,
          {
            left: dockPosition.x,
            top: dockPosition.y,
            width: dockWidth,
            backgroundColor: colors.cardBackground,
            borderColor: stickerInk,
            shadowColor: stickerInk,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={inVoiceTurn ? 'Dừng giọng nói của Bác Turbo' : speechAvailable ? 'Nói với Bác Turbo' : 'Hỏi Bác Turbo bằng văn bản'}
          accessibilityState={{ busy: waitingForReply }}
          disabled={waitingForReply}
          onPress={toggleVoice}
          style={[styles.orb, { backgroundColor: statusColor, borderColor: stickerInk }]}
        >
          {phase === 'thinking' ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name={phase === 'listening' ? 'stop' : isPlaying ? 'volume-high' : 'mic'} size={21} color="#14203A" />
          )}
          {dueNudges.length > 0 ? <View style={[styles.nudgeBadge, { borderColor: stickerInk }]} /> : null}
        </Pressable>
        {typing ? (
          <View style={styles.inputRow}>
            <TextInput
              ref={inputRef}
              accessibilityLabel="Nhập câu hỏi cho Bác Turbo"
              maxLength={2000}
              onChangeText={setQuestion}
              onSubmitEditing={() => { followChatRef.current = true; void send(question); }}
              placeholder="Hỏi Bác Turbo…"
              placeholderTextColor={colors.textMuted}
              returnKeyType="send"
              style={[styles.dockInput, { color: colors.text }]}
              value={question}
            />
            <Pressable accessibilityRole="button" accessibilityLabel="Hủy nhập" onPress={() => { setTyping(false); Keyboard.dismiss(); }} style={styles.smallButton}>
              <Text style={[styles.smallButtonText, { color: colors.textMuted }]}>Esc</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Gửi câu hỏi"
              disabled={!question.trim()}
              onPress={() => { followChatRef.current = true; void send(question); }}
              style={[styles.sendButton, { backgroundColor: '#FFD23F', borderColor: stickerInk, opacity: question.trim() ? 1 : 0.5 }]}
            >
              <Ionicons name="arrow-up" size={20} color="#14203A" />
            </Pressable>
          </View>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Trạng thái Bác Turbo"
              onPress={toggleVoice}
              style={styles.dockLabel}
            >
              <Text numberOfLines={1} style={[styles.dockStatus, { color: colors.text }]}>{activeActivity}</Text>
              {voiceUnavailable && !inVoiceTurn ? <Text numberOfLines={1} style={[styles.dockHint, { color: colors.textMuted }]}>Chạm để nhập</Text> : null}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={view === 'home' ? 'Đóng gợi ý học tập' : 'Mở gợi ý học tập'}
              onPress={() => {
                if (view === 'home') setView(null);
                else { setView('home'); setTyping(false); }
              }}
              style={styles.smallButton}
            >
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.textMuted} />
            </Pressable>
            {inVoiceTurn ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Dừng lượt thoại" onPress={() => { if (isPlaying) stopSpeech(); else cancelWork(); }} style={styles.smallButton}>
                <Ionicons name="mic-off-outline" size={20} color={colors.textMuted} />
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel="Hỏi bằng văn bản" onPress={openTyping} style={styles.smallButton}>
                <Ionicons name="keypad-outline" size={20} color={colors.textMuted} />
              </Pressable>
            )}
          </>
        )}
      </View>
    </View>
  );
}

function NudgeCard({
  nudge,
  colors,
  due = false,
  onAction,
  onDismiss,
}: {
  nudge: BuddyNudge;
  colors: typeof Colors.light;
  due?: boolean;
  onAction: () => void;
  onDismiss: () => void;
}) {
  const dark = colors.background === Colors.dark.background;
  return (
    <View style={[styles.nudgeCard, { backgroundColor: due ? dark ? '#203851' : '#E6F6FC' : dark ? '#1B2940' : '#F1F5FA' }]}>
      {due ? <Text style={[styles.nudgeKind, { color: colors.tint }]}>●  LỜI NHẮC ĐẾN HẠN</Text> : null}
      <Text style={[styles.nudgeTitle, { color: colors.text }]}>{nudge.title}</Text>
      <Text style={[styles.nudgeBody, { color: colors.textMuted }]}>{nudge.body}</Text>
      <View style={styles.nudgeActions}>
        <Pressable accessibilityRole="button" onPress={onAction} style={[styles.solidButton, { backgroundColor: colors.tint }]}>
          <Text style={styles.solidButtonText}>{nudge.action.label}</Text>
          <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Để sau" onPress={onDismiss} style={styles.dismissButton}>
          <Ionicons name={due ? 'time-outline' : 'close'} size={18} color={colors.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: 'absolute',
    height: DOCK_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    borderWidth: 3,
    borderRadius: 999,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 0,
    elevation: 8,
  },
  orb: {
    position: 'relative',
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderRadius: 24,
    shadowColor: '#14203A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 0,
    elevation: 2,
  },
  nudgeBadge: { position: 'absolute', top: -1, right: -1, width: 9, height: 9, borderWidth: 2, borderRadius: 6, backgroundColor: '#FF8533' },
  dockLabel: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 2 },
  dockStatus: { fontSize: 12, fontWeight: '800' },
  dockHint: { fontSize: 10, fontWeight: '600' },
  smallButton: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center' },
  inputRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  dockInput: { flex: 1, minWidth: 0, paddingVertical: 8, fontSize: 14 },
  smallButtonText: { fontSize: 10, fontWeight: '700' },
  sendButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderRadius: 12 },
  card: {
    position: 'absolute',
    overflow: 'hidden',
    borderWidth: 3,
    borderRadius: 22,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 0,
    elevation: 10,
  },
  cardHeader: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 11, borderBottomWidth: 2 },
  avatar: { width: 36, height: 36, borderWidth: 2, borderRadius: 20 },
  cardIdentity: { flex: 1, minWidth: 0, gap: 2 },
  cardTitle: { fontSize: 17, fontWeight: '800' },
  cardStatus: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusDot: { width: 8, height: 8, borderWidth: 1.5, borderRadius: 5 },
  cardStatusText: { flex: 1, fontSize: 11, fontWeight: '700' },
  iconButton: { width: 38, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  cardBody: { flexGrow: 1, gap: 10, paddingHorizontal: 12, paddingVertical: 12 },
  panelList: { gap: 10, paddingHorizontal: 12, paddingVertical: 12 },
  agentLine: { alignSelf: 'flex-start', maxWidth: '100%' },
  userLine: { alignSelf: 'flex-end' },
  messageBubble: { maxWidth: '100%', paddingHorizontal: 12, paddingVertical: 8, borderWidth: 2, borderRadius: 16, fontSize: 14, lineHeight: 20 },
  agentBubble: { borderBottomLeftRadius: 4 },
  userBubble: { borderBottomRightRadius: 4 },
  liveBubble: { borderStyle: 'dashed' },
  errorText: { fontSize: 12, lineHeight: 18 },
  actionCard: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 9, paddingVertical: 7, borderWidth: 2, borderRadius: 14, shadowColor: '#14203A', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.2, shadowRadius: 0, elevation: 2 },
  actionIcon: { minWidth: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderRadius: 9, paddingHorizontal: 4 },
  actionIndex: { fontSize: 13, fontWeight: '800' },
  actionCopy: { flex: 1, minWidth: 0 },
  actionTitle: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
  actionSub: { marginTop: 2, fontSize: 11, lineHeight: 15 },
  actionOpen: { overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 5, borderWidth: 2, borderRadius: 8, fontSize: 12, fontWeight: '800' },
  followups: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  followup: { maxWidth: '100%', paddingHorizontal: 11, paddingVertical: 4, borderWidth: 2, borderRadius: 20 },
  followupText: { fontSize: 12, lineHeight: 17, fontWeight: '700' },
  reminderOffer: { gap: 7, padding: 11, borderRadius: 13 },
  reminderMeta: { fontSize: 11, fontWeight: '800' },
  solidButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9 },
  solidButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  successText: { fontSize: 12, fontWeight: '800' },
  nudgeCard: { gap: 6, padding: 12, borderRadius: 12 },
  nudgeKind: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  nudgeTitle: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
  nudgeBody: { fontSize: 12, lineHeight: 18 },
  nudgeActions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  dismissButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  ctaRow: { gap: 8, marginTop: 4 },
  ghostButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, borderWidth: 1, borderRadius: 10 },
  ghostButtonText: { flex: 1, fontSize: 12, fontWeight: '700' },
  reminderRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  reminderCopy: { flex: 1, minWidth: 0 },
  bodyText: { fontSize: 12, lineHeight: 18 },
  inlineError: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
