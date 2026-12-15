import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ImageSourcePropType,
} from 'react-native';
import { useEventListener } from 'expo';
import Constants from 'expo-constants';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { VideoView, useVideoPlayer } from 'expo-video';
import * as Speech from 'expo-speech';
import YoutubeWebView from './YoutubeWebView';
import TabHeader, { tabHeaderControlStyle } from './TabHeader';
import type { YoutubeWebViewHandle } from './YoutubeWebView.types';
import type { WebViewMessageEvent } from 'react-native-webview/lib/WebViewTypes';
import Colors, { tabHeaderLayout } from '@/constants/Colors';
import { useAppTheme } from '@/contexts/theme-context';
import { useSetBuddyVideoPage } from '@/contexts/buddy-video-context';
import { routeId } from '@/services/aiDestinations';
import { translateText } from '@/services/translations';
import {
  completeVideo,
  deleteSavedWord,
  deleteVideo,
  getSavedWords,
  getVideo,
  getVideos,
  importVideo,
  saveVideoProgress,
  saveWord,
  type CompleteVideoResult,
  type SavedWord,
  type VideoAnalysisModel,
  type VideoLessonDetail,
  type VideoLessonSummary,
  type VideoSegment,
} from '@/services/video';
import { API_BASE_URL } from '@/services/api';
import { videoMediaUrl, videoThumbnailUrls, youtubeId } from '@/utils/videoMedia';
import { libraryVideoPreviews } from '@/assets/video-previews';

type Screen = 'library' | 'detail' | 'notebook' | 'review';
type PlayerTime = { seconds: number; playing: boolean; seeked?: boolean };

function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function normalizeWord(value: string): string {
  return value.toLocaleLowerCase('en').replace(/[^a-z0-9]/g, '');
}

function tokenize(text: string): Array<{ raw: string; clean: string }> {
  return (text.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [])
    .map((raw) => ({ raw, clean: normalizeWord(raw) }))
    .filter((token) => token.clean.length > 0);
}

const youtubeAppId = Constants.executionEnvironment === 'storeClient' ? 'host.exp.exponent'
  : (Platform.OS === 'ios' ? Constants.expoConfig?.ios?.bundleIdentifier : Constants.expoConfig?.android?.package)
    ?? Constants.expoConfig?.slug ?? 'mobile';
const youtubeBaseUrl = `https://${youtubeAppId.toLowerCase()}/`;

const YOUTUBE_PLAYER_HTML = `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><meta name="referrer" content="strict-origin-when-cross-origin">
<style>*{box-sizing:border-box}html,body,#player{margin:0;width:100%;height:100%;overflow:hidden;background:#000}iframe{width:100%;height:100%;border:0}</style></head>
<body><div id="player"></div><script>
var player=null, rangeStart=0, rangeEnd=0, isPlaying=false, ready=false;
function send(value){if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify(value));}
var readyTimer=setTimeout(function(){send({type:'load-error'});},12000);
function fail(type){clearTimeout(readyTimer);send({type:type});}
function onYouTubeIframeAPIReady(){player=new YT.Player('player',{videoId:'__VIDEO_ID__',playerVars:{autoplay:0,controls:0,disablekb:1,fs:0,cc_load_policy:0,iv_load_policy:3,rel:0,modestbranding:1,playsinline:1,enablejsapi:1,origin:window.origin},events:{onReady:function(){clearTimeout(readyTimer);ready=true;send({type:'ready'});},onStateChange:function(e){isPlaying=e.data===1;send({type:'state',playing:isPlaying});},onError:function(){fail('error');},onAutoplayBlocked:function(){send({type:'autoplay-blocked'});}}});}
var tag=document.createElement('script');tag.src='https://www.youtube.com/iframe_api';tag.onerror=function(){fail('load-error');};document.head.appendChild(tag);
window.__playSegment=function(start,end){rangeStart=start;rangeEnd=end;if(!ready||!player)return;player.seekTo(start,true);send({type:'time',seconds:start,playing:false,seeked:true});player.playVideo();};
window.__pauseSegment=function(){if(player&&ready)player.pauseVideo();};
setInterval(function(){if(!player||!ready||!isPlaying)return;var seconds=player.getCurrentTime();if(seconds>=rangeEnd-0.12){player.pauseVideo();return;}if(seconds<rangeStart-0.5){player.seekTo(rangeStart,true);send({type:'time',seconds:rangeStart,playing:false,seeked:true});return;}send({type:'time',seconds:seconds,playing:true});},350);
</script></body></html>`;

interface PlayerProps {
  video: VideoLessonDetail;
  segment: VideoSegment;
  playToken: number;
  onTime: (time: PlayerTime) => void;
  onPlaying: (playing: boolean) => void;
  onPlayerError: (message: string, reload?: boolean) => void;
}

function YouTubePlayer({ video, segment, playToken, onTime, onPlaying, onPlayerError }: PlayerProps) {
  const webRef = useRef<YoutubeWebViewHandle | null>(null);
  const readyRef = useRef(false);
  const videoId = youtubeId(video.video_url);
  const html = useMemo(
    () => YOUTUBE_PLAYER_HTML.replace('__VIDEO_ID__', videoId ?? ''),
    [videoId],
  );

  useEffect(() => {
    if (!readyRef.current || playToken === 0) return;
    const start = segment.start_ms / 1000;
    const end = segment.end_ms / 1000;
    webRef.current?.injectJavaScript(`window.__playSegment(${start},${end});true;`);
  }, [playToken, segment.end_ms, segment.start_ms]);

  function handleMessage(event: WebViewMessageEvent) {
    let message: { type?: string; seconds?: number; playing?: boolean; seeked?: boolean };
    try {
      message = JSON.parse(event.nativeEvent.data) as typeof message;
    } catch {
      onPlayerError('Không đọc được phản hồi từ trình phát YouTube.');
      return;
    }
    if (message.type === 'ready') {
      readyRef.current = true;
      if (playToken > 0) {
        const start = segment.start_ms / 1000;
        const end = segment.end_ms / 1000;
        webRef.current?.injectJavaScript(`window.__playSegment(${start},${end});true;`);
      }
    } else if (message.type === 'error') {
      onPlayerError('YouTube không thể phát video này. Hãy kiểm tra quyền phát hoặc thử lại sau.');
    } else if (message.type === 'load-error') {
      onPlayerError('Không tải được trình phát YouTube. Kiểm tra kết nối rồi thử lại.');
    } else if (message.type === 'autoplay-blocked') {
      onPlayerError('Trình duyệt đã chặn phát tự động. Nhấn Nghe lại để phát câu.', false);
    } else if (message.type === 'state') {
      onPlaying(Boolean(message.playing));
    } else if (message.type === 'time' && typeof message.seconds === 'number') {
      onTime({
        seconds: message.seconds,
        playing: Boolean(message.playing),
        seeked: message.seeked,
      });
    }
  }

  if (!videoId) {
    return <Text style={styles.playerError}>Liên kết YouTube của video không hợp lệ.</Text>;
  }

  return (
    <View style={styles.playerFrame}>
      <YoutubeWebView
        ref={webRef}
        source={{ html, baseUrl: youtubeBaseUrl }}
        originWhitelist={[youtubeBaseUrl.slice(0, -1), 'https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://s.ytimg.com', 'about:blank']}
        onMessage={handleMessage}
        onError={() => onPlayerError('Không tải được trình phát YouTube. Kiểm tra kết nối mạng rồi thử lại.')}
      />
    </View>
  );
}

function FilePlayer({ video, segment, playToken, onTime, onPlaying, onPlayerError }: PlayerProps) {
  const player = useVideoPlayer(videoMediaUrl(video.video_url, API_BASE_URL), (instance) => {
    instance.timeUpdateEventInterval = 0.25;
    instance.loop = false;
    instance.audioMixingMode = 'doNotMix';
  });
  const segmentRef = useRef(segment);
  useEffect(() => {
    segmentRef.current = segment;
  }, [segment]);
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const current = segmentRef.current;
    if (currentTime >= current.end_ms / 1000 - 0.12) {
      player.pause();
      onPlaying(false);
      return;
    }
    if (currentTime < current.start_ms / 1000 - 0.5) {
      player.currentTime = current.start_ms / 1000;
      onTime({ seconds: current.start_ms / 1000, playing: false, seeked: true });
      return;
    }
    onTime({ seconds: currentTime, playing: player.playing });
  });
  useEventListener(player, 'statusChange', ({ status, error }) => {
    if (status === 'error') {
      onPlayerError(error?.message ?? 'Không thể phát tệp video này.');
    }
  });
  useEffect(() => {
    if (playToken === 0) return;
    player.currentTime = segment.start_ms / 1000;
    onTime({ seconds: segment.start_ms / 1000, playing: false, seeked: true });
    try {
      player.play();
      onPlaying(true);
    } catch (error) {
      onPlayerError(error instanceof Error ? error.message : 'Không thể bắt đầu phát video.');
    }
  }, [playToken, segment.end_ms, segment.start_ms, player, onPlayerError, onPlaying, onTime]);
  return (
    <View style={styles.playerFrame}>
      <VideoView
        player={player}
        style={styles.webView}
        nativeControls={false}
        contentFit="contain"
        allowsPictureInPicture={false}
        allowsVideoFrameAnalysis={false}
      />
    </View>
  );
}

function PracticePlayer(props: PlayerProps) {
  return props.video.provider === 'youtube'
    ? <YouTubePlayer {...props} />
    : <FilePlayer {...props} />;
}

function ThumbnailImage({ sources }: { sources: ImageSourcePropType[] }) {
  const [index, setIndex] = useState(0);
  const source = sources[index];
  if (source === undefined) return null;
  return (
    <Image
      key={index}
      source={source}
      style={styles.thumbnailImage}
      resizeMode="cover"
      onError={() => setIndex((current) => current === index ? index + 1 : current)}
    />
  );
}

export default function VideoLearningScreen() {
  const { theme } = useAppTheme();
  const colors = Colors[theme];
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.screen, { backgroundColor: colors.cardBackground }]}>
      <VideoLearningContent />
    </SafeAreaView>
  );
}

function VideoLearningContent() {
  const { theme } = useAppTheme();
  const { buddyVideoId, buddyVideoView, buddyRequest } = useLocalSearchParams<{
    buddyVideoId?: string; buddyVideoView?: string; buddyRequest?: string;
  }>();
  const lastBuddyRequest = useRef<string | null>(null);
  const setBuddyPage = useSetBuddyVideoPage();
  const colors = Colors[theme];
  const [screen, setScreen] = useState<Screen>('library');
  const [videos, setVideos] = useState<VideoLessonSummary[]>([]);
  const [words, setWords] = useState<SavedWord[]>([]);
  const [video, setVideo] = useState<VideoLessonDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [importModel, setImportModel] = useState<VideoAnalysisModel>('bolt');
  const [importing, setImporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [segmentIndex, setSegmentIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [practiceFinished, setPracticeFinished] = useState(false);
  const [completionState, setCompletionState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const [completion, setCompletion] = useState<CompleteVideoResult | null>(null);
  const [playToken, setPlayToken] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [appActive, setAppActive] = useState(true);
  const [playerError, setPlayerError] = useState<{ message: string; reload: boolean } | null>(null);
  const [playerAttempt, setPlayerAttempt] = useState(0);
  const [thumbnailAttempt, setThumbnailAttempt] = useState(0);
  const [savingWord, setSavingWord] = useState<string | null>(null);
  const [watchedSeconds, setWatchedSeconds] = useState(0);
  const [progressError, setProgressError] = useState<string | null>(null);
  const [reviewDeck, setReviewDeck] = useState<SavedWord[]>([]);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [reviewRevealed, setReviewRevealed] = useState(false);
  const [reviewResults, setReviewResults] = useState<boolean[]>([]);
  const [notebookError, setNotebookError] = useState<string | null>(null);
  const savedWordsRef = useRef(words);
  const watchRef = useRef(0);
  const savedWatchRef = useRef(0);
  const previousTimeRef = useRef<number | null>(null);
  const videoIdRef = useRef<number | null>(null);
  const durationRef = useRef(0);
  const savingProgressRef = useRef(false);
  const completingVideos = useRef(new Set<number>());
  const detailRequest = useRef(0);

  const palette = useMemo(() => ({
    background: colors.background,
    card: colors.cardBackground,
    border: colors.border,
    text: colors.text,
    muted: colors.textMuted,
    tint: colors.tint,
  }), [colors]);

  const loadLibrary = useCallback(async () => {
    try {
      setError(null);
      const [loadedVideos, loadedWords] = await Promise.all([getVideos(), getSavedWords()]);
      setVideos(loadedVideos);
      setWords(loadedWords);
      savedWordsRef.current = loadedWords;
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Không thể tải thư viện video.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  useEffect(() => {
    savedWordsRef.current = words;
  }, [words]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const applyProgress = useCallback((id: number, result: CompleteVideoResult) => {
    if (videoIdRef.current === id) {
      savedWatchRef.current = Math.max(savedWatchRef.current, result.progress.watched_seconds);
      watchRef.current = Math.max(watchRef.current, savedWatchRef.current);
      setWatchedSeconds(watchRef.current);
      setProgressError(null);
    }
    setVideos((current) => current.map((item) => item.id === id && (!item.progress?.completed || result.progress.completed)
      ? { ...item, progress: result.progress }
      : item));
    if (result.progress.completed) {
      setVideo((current) => current?.id === id ? { ...current, progress: result.progress } : current);
    }
    if (result.xp_earned > 0) {
      setNotice(`Hoàn thành video! Bạn nhận được +${result.xp_earned} XP.`);
    }
  }, []);

  const persistProgress = useCallback(async () => {
    const currentVideoId = videoIdRef.current;
    const seconds = Math.min(durationRef.current, Math.floor(watchRef.current));
    if (!currentVideoId || seconds <= savedWatchRef.current || savingProgressRef.current) return;
    savingProgressRef.current = true;
    try {
      applyProgress(currentVideoId, await saveVideoProgress(currentVideoId, seconds));
    } catch (saveError) {
      if (videoIdRef.current === currentVideoId) {
        setProgressError(saveError instanceof Error ? saveError.message : 'Chưa lưu được tiến độ. Hãy thử lại.');
      }
    } finally {
      savingProgressRef.current = false;
    }
  }, [applyProgress]);

  useEffect(() => {
    if (screen !== 'detail' || !video) return;
    const timer = setInterval(() => { void persistProgress(); }, 6000);
    return () => {
      clearInterval(timer);
      void persistProgress();
    };
  }, [screen, video?.id, persistProgress]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        setAppActive(false);
        setPlaying(false);
        setPlayToken(0);
        void persistProgress();
      } else {
        setAppActive(true);
      }
    });
    return () => subscription.remove();
  }, [persistProgress]);

  const openVideo = useCallback(async (videoId: number) => {
    const requestId = ++detailRequest.current;
    void persistProgress();
    setScreen('detail');
    setDetailLoading(true);
    setError(null);
    setVideo(null);
    setProgressError(null);
    setAnswer('');
    setSegmentIndex(0);
    setPracticeFinished(false);
    setCompletionState('idle');
    setCompletion(null);
    setPlayToken(0);
    setPlaying(false);
    setPlayerError(null);
    previousTimeRef.current = null;
    videoIdRef.current = videoId;
    watchRef.current = 0;
    savedWatchRef.current = 0;
    durationRef.current = 0;
    try {
      const detail = await getVideo(videoId);
      if (detailRequest.current !== requestId) return;
      setVideo(detail);
      watchRef.current = detail.progress?.watched_seconds ?? 0;
      savedWatchRef.current = watchRef.current;
      setWatchedSeconds(watchRef.current);
      durationRef.current = detail.duration_seconds;
    } catch (loadError) {
      if (detailRequest.current !== requestId) return;
      setError(loadError instanceof Error ? loadError.message : 'Không thể tải bài học video.');
    } finally {
      if (detailRequest.current === requestId) setDetailLoading(false);
    }
  }, [persistProgress]);

  useFocusEffect(useCallback(() => {
    const id = routeId(buddyVideoId);
    const view = typeof buddyVideoView === 'string' ? buddyVideoView : '';
    const key = `${buddyRequest ?? ''}:${view}:${id ?? ''}`;
    if ((!view && id === null) || lastBuddyRequest.current === key) return;
    lastBuddyRequest.current = key;
    if (view === 'notebook' || view === 'library' || view === 'owned') {
      ++detailRequest.current;
      void persistProgress();
      setPlaying(false);
      setError(null);
      setOwnedOnly(view === 'owned');
      setQuery('');
      setScreen(view === 'notebook' ? 'notebook' : 'library');
    } else if (id !== null) {
      void openVideo(id);
    }
  }, [buddyVideoId, buddyVideoView, buddyRequest, openVideo, persistProgress]));

  const videoTitle = video?.title;
  const videoTopic = video?.topic;
  const videoLevel = video?.cefr_level;
  useFocusEffect(useCallback(() => {
    if (screen === 'detail' && videoTitle) {
      setBuddyPage({ focus: `Video: ${videoTitle}`, detail: `Chủ đề: ${videoTopic}. Trình độ: ${videoLevel}.` });
    } else {
      const focus = screen === 'notebook' ? 'Sổ từ' : screen === 'review' ? 'Ôn từ trong Sổ từ'
        : ownedOnly ? 'Video của tôi' : 'Thư viện video';
      setBuddyPage({ focus });
    }
    return () => setBuddyPage(null);
  }, [ownedOnly, screen, setBuddyPage, videoTitle, videoTopic, videoLevel]));

  const handlePlayerTime = useCallback((time: PlayerTime) => {
    if (time.seeked || previousTimeRef.current === null) {
      previousTimeRef.current = time.seconds;
      return;
    }
    const previous = previousTimeRef.current;
    previousTimeRef.current = time.seconds;
    if (!time.playing) return;
    const delta = time.seconds - previous;
    if (delta <= 0 || delta > 2) return;
    watchRef.current = Math.min(durationRef.current, watchRef.current + delta);
    setWatchedSeconds(Math.floor(watchRef.current));
  }, []);

  const currentSegment = video?.segments[segmentIndex];
  const scriptTokens = useMemo(() => tokenize(currentSegment?.text_en ?? ''), [currentSegment?.text_en]);
  const typedTokens = useMemo(() => tokenize(answer), [answer]);
  const matchedCount = useMemo(() => {
    let count = 0;
    while (count < scriptTokens.length && typedTokens[count]?.clean === scriptTokens[count].clean) count += 1;
    return count;
  }, [scriptTokens, typedTokens]);
  const isComplete = scriptTokens.length > 0 && matchedCount === scriptTokens.length;
  const savedWordKeys = useMemo(
    () => new Set(words.map((word) => normalizeWord(word.word))),
    [words],
  );
  const filteredVideos = useMemo(() => {
    const value = query.trim().toLocaleLowerCase();
    return videos.filter((item) => (!ownedOnly || item.is_owned) && (!value
      || `${item.title} ${item.description ?? ''} ${item.topic} ${item.cefr_level}`.toLocaleLowerCase().includes(value)));
  }, [videos, query, ownedOnly]);

  const handlePlayerError = useCallback((message: string, reload = true) => {
    setPlayerError({ message, reload });
    setPlaying(false);
  }, []);

  function playSegment() {
    if (playerError?.reload) setPlayerAttempt((attempt) => attempt + 1);
    setPlayerError(null);
    setPlayToken((token) => token + 1);
  }

  function refreshLibrary() {
    setThumbnailAttempt((attempt) => attempt + 1);
    setLoading(true);
    void loadLibrary();
  }

  async function handleImport() {
    const url = importUrl.trim();
    if (!url || importing) return;
    setImporting(true);
    setError(null);
    try {
      const imported = await importVideo(url, importModel);
      setVideos((current) => [imported, ...current.filter((item) => item.id !== imported.id)]);
      setImportUrl('');
      setImportOpen(false);
      setNotice('Đã thêm video. Bắt đầu luyện nghe nhé!');
      await openVideo(imported.id);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Không thể phân tích video. Hãy thử lại.');
    } finally {
      setImporting(false);
    }
  }

  function handleDelete(item: VideoLessonSummary) {
    Alert.alert('Xóa video đã nhập?', `Bạn có chắc muốn xóa “${item.title}” khỏi thư viện?`, [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: () => { void (async () => {
          setDeletingId(item.id);
          try {
            await deleteVideo(item.id);
            setVideos((current) => current.filter((entry) => entry.id !== item.id));
            setNotice('Đã xóa video khỏi thư viện.');
          } catch (deleteError) {
            setError(deleteError instanceof Error ? deleteError.message : 'Không xóa được video.');
          } finally {
            setDeletingId(null);
          }
        })(); },
      },
    ]);
  }

  async function saveScriptWord(token: { raw: string; clean: string }) {
    if (token.clean.length < 3 || savedWordKeys.has(token.clean) || savingWord || !video) return;
    setSavingWord(token.clean);
    try {
      const known = video.vocabulary.find((entry) => normalizeWord(entry.word) === token.clean);
      let payload = {
        word: token.raw,
        ipa: known?.ipa || undefined,
        meaningVi: known?.meaning_vi || undefined,
        detailVi: known?.detail_vi || undefined,
        videoId: video.id,
      };
      if (!known) {
        const translation = await translateText(token.raw, 'en', 'vi');
        const detail = translation.wordDetails;
        payload = {
          ...payload,
          ipa: detail?.phonetic || undefined,
          meaningVi: detail?.meaning || translation.translatedText || undefined,
          detailVi: [detail?.partOfSpeech, detail?.example].filter(Boolean).join(' · ') || undefined,
        };
      }
      const saved = await saveWord(payload);
      setWords((current) => [saved, ...current.filter((entry) => entry.id !== saved.id)]);
      setNotice(`Đã lưu từ “${saved.word}” vào sổ từ.`);
    } catch (saveError) {
      setNotice(saveError instanceof Error ? saveError.message : 'Không lưu được từ này. Hãy thử lại.');
    } finally {
      setSavingWord(null);
    }
  }

  async function submitCompletion(detail: VideoLessonDetail) {
    if (completingVideos.current.has(detail.id)) return;
    completingVideos.current.add(detail.id);
    setCompletionState('saving');
    try {
      const result = await completeVideo(detail.id, detail.duration_seconds);
      applyProgress(detail.id, result);
      if (videoIdRef.current === detail.id) {
        setCompletion(result);
        setCompletionState('idle');
      }
    } catch {
      if (videoIdRef.current === detail.id) setCompletionState('failed');
    } finally {
      completingVideos.current.delete(detail.id);
    }
  }

  function nextSegment() {
    if (!isComplete || !video) return;
    if (segmentIndex + 1 >= video.segments.length) {
      setPlaying(false);
      setPracticeFinished(true);
      void submitCompletion(video);
      return;
    }
    setSegmentIndex((index) => index + 1);
    setAnswer('');
    setPlayerError(null);
    previousTimeRef.current = null;
    setPlaying(false);
    setPlayToken((token) => token + 1);
  }

  function startReview(selection: SavedWord[] = words) {
    if (selection.length === 0) return;
    const shuffled = [...selection];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
    }
    setReviewDeck(shuffled);
    setReviewIndex(0);
    setReviewRevealed(false);
    setReviewResults([]);
    setScreen('review');
  }

  function rateReview(remembered: boolean) {
    setReviewResults((current) => [...current, remembered]);
    setReviewIndex((index) => index + 1);
    setReviewRevealed(false);
  }

  const headerStyle = { backgroundColor: colors.cardBackground, borderBottomColor: colors.tabHeaderBorder };
  const cardStyle = { backgroundColor: palette.card, borderColor: palette.border };
  const completedCount = videos.filter((item) => item.progress?.completed).length;
  const earnedXp = videos.filter((item) => item.progress?.completed).reduce((sum, item) => sum + item.xp_reward, 0);
  const playLabel = playerError?.reload ? 'Thử phát lại'
    : playing ? 'Phát lại câu'
    : playToken === 0 ? 'Bắt đầu nghe' : 'Nghe lại câu';

  if (screen === 'detail') {
    if (detailLoading) {
      return (
        <View style={[styles.screen, { backgroundColor: palette.background }]}>
          <View style={styles.centerState}><ActivityIndicator color={palette.tint} /><Text style={[styles.stateText, { color: palette.muted }]}>Đang tải bài học…</Text></View>
        </View>
      );
    }
    if (error || !video) {
      return (
        <View style={[styles.screen, { backgroundColor: palette.background }]}>
          <View style={[styles.header, headerStyle]}>
            <Pressable onPress={() => setScreen('library')}><Text style={[styles.backText, { color: palette.tint }]}>‹  Thư viện video</Text></Pressable>
          </View>
          <View style={styles.centerState}>
            <Text style={[styles.stateText, { color: palette.text }]}>{error ?? 'Không tìm thấy video.'}</Text>
            <Pressable style={[styles.button, { backgroundColor: palette.tint }]} onPress={() => videoIdRef.current && void openVideo(videoIdRef.current)}><Text style={styles.buttonText}>Thử lại</Text></Pressable>
          </View>
        </View>
      );
    }
    const ratio = video.duration_seconds > 0 ? Math.min(100, Math.round((watchedSeconds / video.duration_seconds) * 100)) : 0;
    return (
      <KeyboardAvoidingView style={[styles.screen, { backgroundColor: palette.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.header, headerStyle]}>
          <Pressable onPress={() => { setPlaying(false); setScreen('library'); void loadLibrary(); void persistProgress(); }}>
            <Text style={[styles.backText, { color: palette.tint }]}>‹  Thư viện video</Text>
          </Pressable>
          <Pressable onPress={() => setScreen('notebook')} style={styles.headerAction}>
            <Text style={[styles.headerActionText, { color: palette.tint }]}>📖 Sổ từ</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={[styles.eyebrow, { color: palette.tint }]}>LUYỆN NGHE QUA VIDEO · {video.cefr_level}</Text>
          <Text style={[styles.pageTitle, { color: palette.text }]}>{video.title}</Text>
          {video.description ? <Text style={[styles.description, { color: palette.muted }]}>{video.description}</Text> : null}
          <View style={styles.metaRow}>
            <Text style={[styles.pill, { color: palette.tint, backgroundColor: palette.card, borderColor: palette.border }]}>{video.topic}</Text>
            <Text style={[styles.pill, { color: palette.muted, backgroundColor: palette.card, borderColor: palette.border }]}>{video.segments.length} câu</Text>
            {video.progress?.completed ? <Text style={[styles.pill, { color: '#16A34A', backgroundColor: palette.card, borderColor: palette.border }]}>✓ Đã hoàn thành</Text> : null}
          </View>

          {video.segments.length === 0 ? (
            <View style={[styles.card, cardStyle]}><Text style={[styles.bodyText, { color: palette.muted }]}>Video này chưa có phụ đề để luyện nghe.</Text></View>
          ) : practiceFinished ? (
            <View style={[styles.reviewCard, cardStyle]}>
              <Text style={{ fontSize: 44, textAlign: 'center' }}>🏆</Text>
              <Text style={[styles.eyebrow, { color: palette.tint, textAlign: 'center' }]}>BÀI LUYỆN HOÀN TẤT</Text>
              <Text style={[styles.pageTitle, { color: palette.text, textAlign: 'center' }]}>Bạn đã hoàn thành {video.segments.length} câu!</Text>
              {completionState === 'saving' && <Text accessibilityLiveRegion="polite" style={{ color: palette.text }}>Đang lưu kết quả…</Text>}
              {completionState === 'failed' && (
                <>
                  <Text accessibilityRole="alert" style={styles.errorText}>Chưa lưu được kết quả bài luyện.</Text>
                  <Pressable accessibilityRole="button" style={[styles.secondaryButton, { borderColor: palette.border }]}
                    onPress={() => void submitCompletion(video)}>
                    <Text style={{ color: palette.tint }}>Thử lưu lại</Text>
                  </Pressable>
                </>
              )}
              {completion && (
                <View accessibilityLiveRegion="polite">
                  <Text style={{ color: palette.text }}>
                    {completion.already_completed ? 'Bạn đã nhận thưởng cho video này.' : `+${completion.xp_earned} XP · +${completion.rc_earned} RC`}
                  </Text>
                  {completion.badges_awarded.map((badge) => (
                    <Text key={badge.code} style={{ color: palette.text }}>Huy hiệu: {badge.name}</Text>
                  ))}
                </View>
              )}
              <View style={styles.reviewActions}>
                <Pressable accessibilityRole="button" disabled={completionState === 'saving'}
                  style={[styles.button, { backgroundColor: palette.tint, opacity: completionState === 'saving' ? 0.55 : 1 }]} onPress={() => {
                  setSegmentIndex(0);
                  setAnswer('');
                  setPracticeFinished(false);
                  setCompletionState('idle');
                  setCompletion(null);
                  setPlayToken(0);
                  previousTimeRef.current = null;
                }}><Text style={styles.buttonText}>Luyện lại từ đầu</Text></Pressable>
                <Pressable style={[styles.secondaryButton, { borderColor: palette.border }]} onPress={() => { setScreen('library'); void loadLibrary(); }}><Text style={{ color: palette.text, fontWeight: '700' }}>Về thư viện video</Text></Pressable>
              </View>
            </View>
          ) : currentSegment ? (
            <>
              <View style={[styles.playerCard, cardStyle]}>
                <View style={styles.playerHeading}>
                  <Text style={[styles.playerIndex, { color: palette.text }]}>{String(segmentIndex + 1).padStart(2, '0')} / {String(video.segments.length).padStart(2, '0')}</Text>
                  <Text style={[styles.playerTime, { color: palette.muted }]}>{formatClock(currentSegment.start_ms / 1000)} – {formatClock(currentSegment.end_ms / 1000)}</Text>
                </View>
                {appActive ? (
                  <PracticePlayer
                    key={`${video.id}-${playerAttempt}`}
                    video={video}
                    segment={currentSegment}
                    playToken={playToken}
                    onTime={handlePlayerTime}
                    onPlaying={setPlaying}
                    onPlayerError={handlePlayerError}
                  />
                ) : (
                  <View style={[styles.playerFrame, styles.playerPaused]}>
                    <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>Video đã tạm dừng khi rời ứng dụng.</Text>
                  </View>
                )}
                {appActive ? (
                  <Pressable
                    style={[styles.secondaryButton, styles.playButton, { borderColor: palette.border }]}
                    onPress={playSegment}
                    accessibilityRole="button"
                    accessibilityLabel={playLabel}
                  >
                    <MaterialCommunityIcons name={playToken === 0 ? 'play' : 'replay'} size={20} color={palette.tint} />
                    <Text style={[styles.headerActionText, { color: palette.text }]}>{playLabel}</Text>
                  </Pressable>
                ) : null}
                {playerError ? <Text accessibilityRole="alert" style={styles.errorText}>{playerError.message}</Text> : null}
                <Text style={[styles.helperText, { color: palette.muted }]}>Nghe câu, rồi gõ lại. Video tự dừng ở cuối câu.</Text>
              </View>

              <View style={[styles.card, cardStyle]}>
                <Text style={[styles.sectionTitle, { color: palette.text }]}>Nghe & gõ lại</Text>
                <View style={styles.scriptWrap}>
                  {scriptTokens.map((token, index) => {
                    const revealed = index < matchedCount;
                    const saved = savedWordKeys.has(token.clean);
                    return (
                      <Pressable
                        key={`${token.clean}-${index}`}
                        disabled={!revealed || token.clean.length < 3 || saved || Boolean(savingWord)}
                        onPress={() => void saveScriptWord(token)}
                        style={[styles.wordChip, revealed ? styles.wordRevealed : styles.wordHidden]}
                      >
                        <Text style={[styles.wordText, { color: revealed ? palette.text : palette.muted }]}>
                          {revealed ? token.raw : '•'.repeat(Math.min(8, token.raw.length))}
                        </Text>
                        {revealed && saved ? <Text style={styles.savedMark}>✓</Text> : null}
                        {savingWord === token.clean ? <ActivityIndicator size="small" color={palette.tint} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={[styles.helperText, { color: palette.muted }]}>Chạm vào từ đã mở để lưu vào sổ từ.</Text>
                <TextInput
                  value={answer}
                  onChangeText={setAnswer}
                  placeholder="Nhập câu bạn nghe được…"
                  placeholderTextColor={palette.muted}
                  multiline
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  style={[styles.answerInput, { color: palette.text, borderColor: palette.border, backgroundColor: palette.background }]}
                />
                <View style={styles.progressRow}>
                  <Text style={[styles.helperText, { color: palette.muted }]}>{matchedCount}/{scriptTokens.length} từ khớp</Text>
                  <Text style={[styles.progressPercent, { color: palette.tint }]}>{scriptTokens.length ? Math.round((matchedCount / scriptTokens.length) * 100) : 0}%</Text>
                </View>
                <View style={[styles.progressTrack, { backgroundColor: palette.border }]}><View style={[styles.progressFill, { width: `${scriptTokens.length ? (matchedCount / scriptTokens.length) * 100 : 0}%`, backgroundColor: palette.tint }]} /></View>
                <Pressable
                  accessibilityRole="button"
                  disabled={!isComplete}
                  onPress={nextSegment}
                  style={[styles.button, { backgroundColor: isComplete ? palette.tint : palette.border }]}
                >
                  <Text style={[styles.buttonText, !isComplete && { color: palette.muted }]}>{segmentIndex + 1 === video.segments.length ? 'Hoàn thành bài luyện' : 'Câu tiếp theo  →'}</Text>
                </Pressable>
              </View>
            </>
          ) : null}

          <View style={[styles.card, cardStyle]}>
            <View style={styles.progressRow}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Tiến độ video</Text>
              <Text style={[styles.progressPercent, { color: palette.tint }]}>{ratio}%</Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: palette.border }]}><View style={[styles.progressFill, { width: `${ratio}%`, backgroundColor: palette.tint }]} /></View>
            <Text style={[styles.helperText, { color: palette.muted }]}>{formatClock(watchedSeconds)} / {formatClock(video.duration_seconds)} đã xem{video.xp_reward > 0 ? ` · +${video.xp_reward} XP khi hoàn thành` : ''}</Text>
            {progressError ? <Text style={styles.errorText}>{progressError}</Text> : null}
            <Pressable onPress={() => void persistProgress()}><Text style={[styles.helperText, { color: palette.tint, marginTop: 10 }]}>Lưu tiến độ ngay</Text></Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  if (screen === 'notebook' || screen === 'review') {
    const reviewDone = reviewIndex >= reviewDeck.length;
    const currentWord = reviewDeck[reviewIndex];
    const missedWords = reviewDeck.filter((_, index) => reviewResults[index] === false);
    const remembered = reviewResults.filter(Boolean).length;
    return (
      <View style={[styles.screen, { backgroundColor: palette.background }]}>
        <View style={[styles.header, headerStyle]}>
          <Pressable onPress={() => setScreen('library')}><Text style={[styles.backText, { color: palette.tint }]}>‹  Thư viện video</Text></Pressable>
          {screen === 'review' ? (
            <Pressable onPress={() => setScreen('notebook')}><Text style={[styles.headerActionText, { color: palette.tint }]}>Sổ từ</Text></Pressable>
          ) : (
            <Pressable onPress={() => startReview()} disabled={!words.length}><Text style={[styles.headerActionText, { color: words.length ? palette.tint : palette.muted }]}>Ôn tập</Text></Pressable>
          )}
        </View>
        {screen === 'notebook' ? (
          <ScrollView contentContainerStyle={styles.content}>
            <Text style={[styles.eyebrow, { color: palette.tint }]}>SỔ TỪ CỦA BẠN</Text>
            <Text style={[styles.pageTitle, { color: palette.text }]}>Ôn lại những từ bạn đã lưu.</Text>
            <Text style={[styles.description, { color: palette.muted }]}>{words.length} từ · {words.filter((word) => word.meaning_vi).length} từ có nghĩa</Text>
            {notebookError ? <Text style={styles.errorText}>{notebookError}</Text> : null}
            {words.length === 0 ? (
              <View style={[styles.emptyCard, cardStyle]}><Text style={{ fontSize: 34 }}>📖</Text><Text style={[styles.bodyText, { color: palette.text }]}>Chưa có từ nào được lưu.</Text><Text style={[styles.helperText, { color: palette.muted }]}>Trong bài video, chạm vào từ đã mở sau khi gõ đúng để lưu.</Text></View>
            ) : words.map((word) => (
              <View key={word.id} style={[styles.wordCard, cardStyle]}>
                <View style={styles.wordCardMain}>
                  <Text style={[styles.notebookWord, { color: palette.text }]}>{word.word}</Text>
                  {word.ipa ? <Text style={[styles.helperText, { color: palette.muted }]}>{word.ipa}</Text> : null}
                  <Text style={[styles.bodyText, { color: palette.text }]}>{word.meaning_vi || 'Chưa có nghĩa cho từ này.'}</Text>
                  {word.detail_vi ? <Text style={[styles.helperText, { color: palette.muted }]}>{word.detail_vi}</Text> : null}
                </View>
                <View style={styles.wordActions}>
                  <Pressable onPress={() => Speech.speak(word.word, { language: 'en-US', rate: 0.92 })} style={styles.iconButton}><Text style={{ fontSize: 18 }}>🔊</Text></Pressable>
                  <Pressable onPress={() => Alert.alert('Xóa từ?', `Xóa “${word.word}” khỏi sổ từ?`, [
                    { text: 'Hủy', style: 'cancel' },
                    { text: 'Xóa', style: 'destructive', onPress: () => { void (async () => {
                      try {
                        await deleteSavedWord(word.word);
                        setWords((current) => current.filter((entry) => entry.id !== word.id));
                      } catch (removeError) {
                        setNotebookError(removeError instanceof Error ? removeError.message : 'Không xóa được từ. Hãy thử lại.');
                      }
                    })(); } },
                  ])} style={styles.iconButton}><Text style={{ fontSize: 18 }}>⌫</Text></Pressable>
                </View>
              </View>
            ))}
          </ScrollView>
        ) : reviewDone ? (
          <ScrollView contentContainerStyle={styles.content}>
            <View style={[styles.reviewCard, cardStyle]}>
              <Text style={{ fontSize: 44, textAlign: 'center' }}>🏆</Text>
              <Text style={[styles.eyebrow, { color: palette.tint, textAlign: 'center' }]}>ÔN TẬP SỔ TỪ</Text>
              <Text style={[styles.pageTitle, { color: palette.text, textAlign: 'center' }]}>Xong một lượt ôn!</Text>
              <Text style={[styles.description, { color: palette.muted, textAlign: 'center' }]}>Bạn đã nhớ {remembered}/{reviewDeck.length} từ trong lượt này.</Text>
              <View style={styles.reviewActions}>
                {missedWords.length > 0 ? <Pressable style={[styles.button, { backgroundColor: palette.tint }]} onPress={() => startReview(missedWords)}><Text style={styles.buttonText}>Ôn lại {missedWords.length} từ chưa nhớ</Text></Pressable> : null}
                <Pressable style={[styles.secondaryButton, { borderColor: palette.border }]} onPress={() => startReview()}><Text style={{ color: palette.text, fontWeight: '700' }}>Ôn lại tất cả</Text></Pressable>
                <Pressable onPress={() => setScreen('notebook')}><Text style={[styles.backText, { color: palette.tint }]}>Về sổ từ</Text></Pressable>
              </View>
            </View>
          </ScrollView>
        ) : currentWord ? (
          <ScrollView contentContainerStyle={styles.content}>
            <View style={[styles.reviewCard, cardStyle]}>
              <Text style={[styles.eyebrow, { color: palette.tint }]}>ÔN TẬP · {reviewIndex + 1}/{reviewDeck.length}</Text>
              <View style={[styles.progressTrack, { backgroundColor: palette.border }]}><View style={[styles.progressFill, { width: `${(reviewIndex / reviewDeck.length) * 100}%`, backgroundColor: palette.tint }]} /></View>
              <View style={styles.reviewWordRow}>
                <Text style={[styles.pageTitle, { color: palette.text }]}>{currentWord.word}</Text>
                <Pressable onPress={() => Speech.speak(currentWord.word, { language: 'en-US', rate: 0.92 })}><Text style={{ fontSize: 22 }}>🔊</Text></Pressable>
              </View>
              {currentWord.ipa ? <Text style={[styles.description, { color: palette.muted }]}>{currentWord.ipa}</Text> : null}
              {reviewRevealed ? (
                <View style={[styles.answerCard, { backgroundColor: palette.background, borderColor: palette.border }]}>
                  <Text style={[styles.helperText, { color: palette.muted }]}>Nghĩa tiếng Việt</Text>
                  <Text style={[styles.bodyText, { color: palette.text }]}>{currentWord.meaning_vi || 'Chưa có nghĩa cho từ này.'}</Text>
                  {currentWord.detail_vi ? <Text style={[styles.helperText, { color: palette.muted }]}>{currentWord.detail_vi}</Text> : null}
                </View>
              ) : (
                <View style={styles.revealArea}>
                  <Text style={[styles.description, { color: palette.muted, textAlign: 'center' }]}>Hãy tự nhớ nghĩa trước, rồi mở đáp án.</Text>
                  <Pressable style={[styles.button, { backgroundColor: palette.tint }]} onPress={() => setReviewRevealed(true)}><Text style={styles.buttonText}>Hiện nghĩa</Text></Pressable>
                  <Pressable onPress={() => rateReview(false)}><Text style={[styles.backText, { color: palette.muted }]}>Bỏ qua từ này</Text></Pressable>
                </View>
              )}
              {reviewRevealed ? (
                <View style={styles.reviewActions}>
                  <Pressable style={[styles.secondaryButton, { borderColor: '#F59E0B' }]} onPress={() => rateReview(false)}><Text style={{ color: '#D97706', fontWeight: '700' }}>Chưa nhớ</Text></Pressable>
                  <Pressable style={[styles.button, { backgroundColor: '#16A34A' }]} onPress={() => rateReview(true)}><Text style={styles.buttonText}>Đã nhớ</Text></Pressable>
                </View>
              ) : null}
            </View>
          </ScrollView>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <TabHeader title="Video">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Thêm video"
          accessibilityState={{ expanded: importOpen }}
          onPress={() => { setError(null); setImportOpen((open) => !open); }}
          style={({ pressed }) => [styles.headerButton, { backgroundColor: colors.tabHeaderAction, opacity: pressed ? 0.76 : 1 }]}
        >
          <MaterialCommunityIcons name={importOpen ? 'minus' : 'plus'} size={19} color={colors.tabHeaderActionInk} />
          <Text maxFontSizeMultiplier={1.35} style={[styles.headerActionText, { color: colors.tabHeaderActionInk }]}>Thêm video</Text>
        </Pressable>
      </TabHeader>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {notice ? <Pressable onPress={() => setNotice(null)} style={styles.notice}><Text style={styles.noticeText}>{notice}</Text></Pressable> : null}
        {importOpen ? (
          <View style={[styles.card, cardStyle]}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>Tạo bài luyện từ YouTube</Text>
            <Text style={[styles.helperText, { color: palette.muted }]}>Dán video dưới 5 phút có phụ đề tiếng Anh. Tối đa 20 video đã nhập.</Text>
            <TextInput
              value={importUrl}
              onChangeText={setImportUrl}
              placeholder="https://www.youtube.com/watch?v=..."
              placeholderTextColor={palette.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={[styles.answerInput, { color: palette.text, borderColor: palette.border, backgroundColor: palette.background }]}
            />
            <View style={styles.metaRow}>
              {(['bolt', 'gemini'] as const).map((model) => (
                <Pressable key={model} onPress={() => setImportModel(model)} style={[styles.modelButton, { borderColor: importModel === model ? palette.tint : palette.border, backgroundColor: palette.card }]}>
                  <Text style={{ color: importModel === model ? palette.tint : palette.text, fontWeight: '700' }}>{importModel === model ? '● ' : '○ '}{model === 'bolt' ? 'Bolt' : 'Gemini'}</Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.reviewActions}>
              <Pressable accessibilityRole="button" style={[styles.button, { backgroundColor: palette.tint, opacity: importing || !importUrl.trim() ? 0.55 : 1 }]} onPress={() => void handleImport()} disabled={importing || !importUrl.trim()}>
                {importing ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Phân tích video</Text>}
              </Pressable>
              <Pressable accessibilityRole="button" style={[styles.secondaryButton, { borderColor: palette.border }]} disabled={importing} onPress={() => setImportOpen(false)}><Text style={{ color: palette.text, fontWeight: '700' }}>Đóng</Text></Pressable>
            </View>
          </View>
        ) : null}

        <View style={styles.libraryActions}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            accessibilityLabel="Tìm video, chủ đề hoặc trình độ"
            placeholder="Tìm video, chủ đề, trình độ…"
            placeholderTextColor={palette.muted}
            style={[styles.searchInput, { color: palette.text, borderColor: palette.border, backgroundColor: palette.card }]}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Làm mới thư viện video" onPress={refreshLibrary}
            style={[styles.refreshButton, { borderColor: palette.border, backgroundColor: palette.card }]}>
            <MaterialCommunityIcons name="refresh" size={21} color={palette.text} />
          </Pressable>
        </View>
        <View style={styles.librarySummary}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Sổ từ (${words.length})`}
            onPress={() => setScreen('notebook')} style={styles.notebookAction}>
            <MaterialCommunityIcons name="book-open-outline" size={18} color={palette.text} />
            <Text style={[styles.headerActionText, { color: palette.text }]}>Sổ từ ({words.length})</Text>
          </Pressable>
          {!loading && videos.length > 0 && (
            <Text style={[styles.helperText, { color: palette.muted, textAlign: 'right', flexShrink: 1 }]}>
              {completedCount}/{videos.length} hoàn thành{earnedXp > 0 ? ` · +${earnedXp} XP` : ''}
            </Text>
          )}
        </View>
        {ownedOnly ? (
          <Pressable accessibilityRole="button" onPress={() => setOwnedOnly(false)} style={[styles.secondaryButton, { borderColor: palette.border }]}>
            <Text style={{ color: palette.tint, fontWeight: '700' }}>Xem tất cả video</Text>
          </Pressable>
        ) : null}
        {error ? <View style={[styles.card, cardStyle]}><Text style={styles.errorText}>{error}</Text><Pressable onPress={refreshLibrary}><Text style={[styles.backText, { color: palette.tint, marginTop: 10 }]}>Thử lại</Text></Pressable></View> : null}
        {loading ? <View style={styles.centerState}><ActivityIndicator color={palette.tint} /><Text style={[styles.stateText, { color: palette.muted }]}>Đang tải thư viện video…</Text></View> : null}
        {!loading && !error && filteredVideos.length === 0 ? (
          <View style={[styles.emptyCard, cardStyle]}><Text style={{ fontSize: 34 }}>🎬</Text><Text style={[styles.bodyText, { color: palette.text }]}>{videos.length ? 'Không tìm thấy video phù hợp.' : 'Thư viện video đang trống.'}</Text><Text style={[styles.helperText, { color: palette.muted }]}>Thêm một video YouTube ngắn có phụ đề tiếng Anh để bắt đầu.</Text></View>
        ) : null}
        {filteredVideos.map((item) => {
          const progress = item.progress?.watched_seconds ?? 0;
          const percent = item.duration_seconds ? Math.min(100, Math.round(progress / item.duration_seconds * 100)) : 0;
          const thumbnails = videoThumbnailUrls(item, API_BASE_URL);
          const previewId = item.provider === 'youtube' ? youtubeId(item.video_url) : null;
          const cover = previewId ? libraryVideoPreviews.get(previewId) : undefined;
          const sources: ImageSourcePropType[] = thumbnails.map((uri) => ({ uri }));
          if (cover !== undefined) sources.unshift(cover);
          return (
            <View key={item.id} style={[styles.videoCard, cardStyle]}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Mở video ${item.title}`}
                onPress={() => void openVideo(item.id)} style={styles.thumbnail}>
                <ThumbnailImage key={`${thumbnailAttempt}:${thumbnails.join('|')}`} sources={sources} />
                <View style={styles.thumbnailPlay}><MaterialCommunityIcons name="play" color="#FFFFFF" size={25} /></View>
                <Text style={styles.durationLabel}>{formatClock(item.duration_seconds)}</Text>
              </Pressable>
              <View style={styles.videoBody}>
                <View style={styles.metaRow}>
                  <Text style={[styles.pill, { color: palette.tint, backgroundColor: palette.background, borderColor: palette.border }]}>{item.cefr_level}</Text>
                  <Text style={[styles.pill, { color: palette.muted, backgroundColor: palette.background, borderColor: palette.border }]} numberOfLines={1}>{item.topic}</Text>
                  {item.is_owned ? <Text style={[styles.pill, { color: '#B45309', backgroundColor: palette.background, borderColor: palette.border }]}>Của bạn</Text> : null}
                </View>
                <Text style={[styles.videoTitle, { color: palette.text }]}>{item.title}</Text>
                {item.description ? <Text style={[styles.videoDescription, { color: palette.muted }]} numberOfLines={2}>{item.description}</Text> : null}
                <View style={styles.progressRow}><Text style={[styles.helperText, { color: palette.muted }]}>{item.progress?.completed ? 'Đã hoàn thành' : `${percent}% đã xem`}</Text><Text style={[styles.helperText, { color: palette.tint }]}>{item.xp_reward > 0 ? `+${item.xp_reward} XP` : 'Luyện tập'}</Text></View>
                <View style={[styles.progressTrack, { backgroundColor: palette.border }]}><View style={[styles.progressFill, { width: `${percent}%`, backgroundColor: palette.tint }]} /></View>
                <View style={styles.videoActions}>
                  <Pressable onPress={() => void openVideo(item.id)} style={[styles.button, styles.videoOpenButton, { backgroundColor: palette.tint }]}><Text style={styles.buttonText}>{item.progress?.completed ? 'Ôn lại' : 'Bắt đầu luyện'}</Text></Pressable>
                  {item.is_owned ? <Pressable disabled={deletingId === item.id} onPress={() => handleDelete(item)} style={styles.deleteButton}><Text style={{ color: '#DC2626', fontWeight: '700' }}>{deletingId === item.id ? '…' : 'Xóa'}</Text></Pressable> : null}
                </View>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  header: { minHeight: tabHeaderLayout.minHeight, paddingHorizontal: tabHeaderLayout.paddingHorizontal, paddingVertical: 8, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headerAction: { padding: 8 },
  headerActionText: { fontSize: 14, fontWeight: '800' },
  headerButton: { ...tabHeaderControlStyle, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 5 },
  content: { padding: 16, gap: 14, paddingBottom: 28 },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  pageTitle: { fontSize: 24, lineHeight: 30, fontWeight: '800' },
  description: { fontSize: 14, lineHeight: 20 },
  bodyText: { fontSize: 15, lineHeight: 21 },
  helperText: { fontSize: 12, lineHeight: 17 },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  card: { borderWidth: 1, borderRadius: 18, padding: 15, gap: 12 },
  libraryActions: { flexDirection: 'row', gap: 9 },
  librarySummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginVertical: -7 },
  notebookAction: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  refreshButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1 },
  secondaryButton: { minHeight: 42, borderRadius: 12, borderWidth: 1, paddingHorizontal: 13, alignItems: 'center', justifyContent: 'center' },
  searchInput: { flex: 1, minWidth: 0, minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, fontSize: 14 },
  videoCard: { overflow: 'hidden', borderWidth: 1, borderRadius: 18 },
  thumbnail: { aspectRatio: 16 / 9, backgroundColor: '#17344A', justifyContent: 'center', alignItems: 'center' },
  thumbnailImage: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  thumbnailPlay: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.68)', alignItems: 'center', justifyContent: 'center' },
  durationLabel: { position: 'absolute', right: 10, bottom: 10, color: '#FFFFFF', fontSize: 12, fontWeight: '800', backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6 },
  videoBody: { padding: 14, gap: 9 },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7 },
  pill: { overflow: 'hidden', borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 11, fontWeight: '800' },
  videoTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800' },
  videoDescription: { fontSize: 13, lineHeight: 18 },
  progressRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  progressTrack: { height: 6, overflow: 'hidden', borderRadius: 6 },
  progressFill: { height: '100%', borderRadius: 6 },
  videoActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 },
  button: { minHeight: 44, borderRadius: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  videoOpenButton: { flex: 1 },
  deleteButton: { paddingHorizontal: 12, paddingVertical: 10 },
  emptyCard: { borderWidth: 1, borderRadius: 18, padding: 24, alignItems: 'center', gap: 9 },
  centerState: { flex: 1, minHeight: 220, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  stateText: { fontSize: 14, textAlign: 'center' },
  backText: { fontSize: 14, fontWeight: '800' },
  playerCard: { borderWidth: 1, borderRadius: 18, padding: 12, gap: 10 },
  playerHeading: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  playerIndex: { fontSize: 13, fontWeight: '800' },
  playerTime: { flex: 1, fontSize: 12, textAlign: 'right' },
  playerFrame: { width: '100%', minHeight: 200, aspectRatio: 16 / 9, backgroundColor: '#000000', overflow: 'hidden', borderRadius: 12 },
  playerPaused: { alignItems: 'center', justifyContent: 'center', padding: 18 },
  webView: { flex: 1, backgroundColor: '#000000' },
  playButton: { minHeight: 44, flexDirection: 'row', gap: 6 },
  playerError: { padding: 12, color: '#DC2626', fontSize: 13 },
  errorText: { color: '#DC2626', fontSize: 13, lineHeight: 19 },
  scriptWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  wordChip: { minHeight: 34, paddingHorizontal: 8, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  wordHidden: { backgroundColor: 'rgba(148,163,184,0.12)' },
  wordRevealed: { backgroundColor: 'rgba(0,199,255,0.12)' },
  wordText: { fontSize: 14, fontWeight: '700' },
  savedMark: { color: '#16A34A', fontSize: 12, fontWeight: '800' },
  answerInput: { minHeight: 100, borderWidth: 1, borderRadius: 12, padding: 12, textAlignVertical: 'top', fontSize: 15, lineHeight: 21 },
  progressPercent: { fontSize: 13, fontWeight: '800' },
  notice: { borderRadius: 12, backgroundColor: '#DCFCE7', padding: 12 },
  noticeText: { color: '#166534', fontSize: 13, fontWeight: '700' },
  modelButton: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  wordCard: { borderWidth: 1, borderRadius: 15, padding: 14, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  wordCardMain: { flex: 1, gap: 5 },
  notebookWord: { fontSize: 19, fontWeight: '800' },
  wordActions: { flexDirection: 'row', gap: 4 },
  iconButton: { padding: 7 },
  reviewCard: { borderWidth: 1, borderRadius: 20, padding: 18, gap: 15 },
  reviewWordRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  answerCard: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 7 },
  revealArea: { alignItems: 'center', gap: 14, paddingVertical: 12 },
  reviewActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, alignItems: 'center' },
});
