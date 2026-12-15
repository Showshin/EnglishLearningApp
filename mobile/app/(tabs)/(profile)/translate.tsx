import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import Colors from '@/constants/Colors';
import LearningWebScreen from '@/components/LearningWebScreen';
import { useAppDialog } from '@/contexts/app-dialog-context';
import { useAppTheme } from '@/contexts/theme-context';
import {
  clearTranslationHistory,
  listTranslationHistory,
  translateText,
  translateTxtFile,
  type LanguageCode,
  type Translation,
} from '@/services/translations';

type TranslateTab = 'text' | 'file';

const MAX_FILE_BYTES = 20 * 1024;
const MAX_CHARACTERS = 10_000;
const HISTORY_LIMIT = 10;
const HISTORY_PAGE_SIZE = 4;

function historyKey(entry: Translation): string {
  return JSON.stringify([entry.fileName, entry.sourceLanguage, entry.targetLanguage, entry.originalText]);
}

function mergeHistory(entries: Translation[]): Translation[] {
  const recent = new Map<string, Translation>();
  for (const entry of entries) {
    const key = historyKey(entry);
    if (!recent.has(key)) recent.set(key, entry);
    if (recent.size === HISTORY_LIMIT) break;
  }
  return [...recent.values()];
}

function languageName(language: LanguageCode): string {
  return language === 'en' ? 'English' : 'Tiếng Việt';
}

function partOfSpeechName(part: string): string {
  const names: Record<string, string> = {
    noun: 'Danh từ',
    verb: 'Động từ',
    adjective: 'Tính từ',
    adverb: 'Trạng từ',
    pronoun: 'Đại từ',
    preposition: 'Giới từ',
    conjunction: 'Liên từ',
    interjection: 'Thán từ',
    other: 'Từ loại khác',
  };
  return names[part] ?? part;
}

export default function TranslateScreen() {
  return <LearningWebScreen mode="translate" fallback={<NativeTranslateScreen />} />;
}

function NativeTranslateScreen() {
  const { theme } = useAppTheme();
  const { showAppDialog } = useAppDialog();
  const colors = Colors[theme];
  const dark = theme === 'dark';
  const [tab, setTab] = useState<TranslateTab>('text');
  const [sourceLanguage, setSourceLanguage] = useState<LanguageCode>('en');
  const [input, setInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [result, setResult] = useState<Translation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Translation[]>([]);
  const [historyPage, setHistoryPage] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const targetLanguage: LanguageCode = sourceLanguage === 'en' ? 'vi' : 'en';
  const cardStyle = { backgroundColor: colors.cardBackground, borderColor: colors.border };
  const busy = loading || clearing;
  const canTranslate = Boolean(input.trim()) && input.length <= MAX_CHARACTERS && !busy;
  const pageCount = Math.ceil(history.length / HISTORY_PAGE_SIZE);
  const page = Math.min(historyPage, Math.max(0, pageCount - 1));
  const visibleHistory = history.slice(page * HISTORY_PAGE_SIZE, (page + 1) * HISTORY_PAGE_SIZE);

  useEffect(() => {
    const controller = new AbortController();
    void listTranslationHistory(controller.signal)
      .then((entries) => {
        if (!controller.signal.aborted) setHistory((recent) => mergeHistory([...recent, ...entries]));
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoryError('Không tải được lịch sử dịch.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingHistory(false);
      });
    return () => controller.abort();
  }, []);

  function remember(entry: Translation) {
    setResult(entry);
    setHistory((recent) => mergeHistory([entry, ...recent]));
    setHistoryPage(0);
  }

  function restoreHistory(entry: Translation) {
    const sameDirection = entry.sourceLanguage === sourceLanguage;
    const originalText = sameDirection ? entry.originalText : entry.translatedText;
    setTab('text');
    setSelectedFile(null);
    setInput(originalText);
    setResult({
      ...entry,
      originalText,
      translatedText: sameDirection ? entry.translatedText : entry.originalText,
      sourceLanguage,
      targetLanguage,
      wordDetails: sameDirection ? entry.wordDetails : null,
    });
    setError(null);
  }

  async function clearHistory() {
    setClearing(true);
    setHistoryError(null);
    try {
      await clearTranslationHistory();
      setHistory([]);
      setHistoryPage(0);
    } catch {
      setHistoryError('Không xóa được lịch sử dịch. Hãy thử lại.');
    } finally {
      setClearing(false);
    }
  }

  function confirmClearHistory() {
    showAppDialog({
      title: 'Xóa lịch sử dịch?',
      message: 'Tất cả bản dịch đã lưu trong lịch sử sẽ bị xóa.',
      buttons: [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Xóa lịch sử', style: 'destructive', onPress: () => void clearHistory() },
      ],
    });
  }

  function switchTab(nextTab: TranslateTab) {
    setTab(nextTab);
    setError(null);
  }

  function toggleDirection() {
    setSourceLanguage((current) => current === 'en' ? 'vi' : 'en');
    setResult(null);
    setError(null);
  }

  async function submitText() {
    if (!canTranslate) return;
    Keyboard.dismiss();
    try {
      setLoading(true);
      setError(null);
      remember(await translateText(input, sourceLanguage, targetLanguage));
    } catch (translateError) {
      setError(translateError instanceof Error ? translateError.message : 'Đã xảy ra lỗi khi dịch.');
    } finally {
      setLoading(false);
    }
  }

  async function chooseFile() {
    try {
      setError(null);
      const selection = await DocumentPicker.getDocumentAsync({
        type: ['text/plain', 'text/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (selection.canceled) return;
      const file = selection.assets[0];
      if (!file.name.toLowerCase().endsWith('.txt')) {
        throw new Error('Chỉ hỗ trợ tệp .txt.');
      }
      if (file.size !== undefined && file.size > MAX_FILE_BYTES) {
        throw new Error(`Tệp quá lớn. Giới hạn tối đa là ${MAX_FILE_BYTES / 1024} KB.`);
      }
      setSelectedFile(file);
      setResult(null);
    } catch (pickError) {
      setError(pickError instanceof Error ? pickError.message : 'Không thể mở tệp đã chọn.');
    }
  }

  async function submitFile() {
    if (!selectedFile || busy) return;
    try {
      setLoading(true);
      setError(null);
      remember(await translateTxtFile(selectedFile, sourceLanguage, targetLanguage));
    } catch (translateError) {
      setError(translateError instanceof Error ? translateError.message : 'Không thể dịch tệp.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.text }]}>Dịch thuật</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>Dịch với AI, nhanh và tự nhiên</Text>
      </View>

      <View style={styles.tabs}>
        {([
          ['text', 'Văn bản'],
          ['file', 'Tệp .txt'],
        ] as const).map(([id, label]) => (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === id }}
            disabled={busy}
            onPress={() => switchTab(id)}
            style={[styles.tab, tab === id && { borderBottomColor: colors.tint }]}
          >
            <Text style={[styles.tabText, { color: tab === id ? colors.tint : colors.textMuted }]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={styles.formContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.languageBar, cardStyle]}>
          <Text style={[styles.language, { color: colors.text }]}>{languageName(sourceLanguage)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đổi chiều dịch"
            disabled={busy}
            onPress={toggleDirection}
            style={[styles.swapButton, { backgroundColor: dark ? '#18333C' : '#E6F9FF' }]}
          >
            <Text style={[styles.swapIcon, { color: colors.tint }]}>⇄</Text>
          </Pressable>
          <Text style={[styles.language, { color: colors.text }]}>{languageName(targetLanguage)}</Text>
        </View>

        {tab === 'text' ? (
          <>
            <TextInput
              accessibilityLabel="Văn bản cần dịch"
              editable={!busy}
              maxLength={MAX_CHARACTERS}
              multiline
              onChangeText={(text) => {
                setInput(text);
                setResult(null);
              }}
              placeholder={sourceLanguage === 'en' ? 'Nhập tiếng Anh cần dịch...' : 'Nhập tiếng Việt cần dịch...'}
              placeholderTextColor={colors.textMuted}
              style={[styles.textInput, cardStyle, { color: colors.text }]}
              textAlignVertical="top"
              value={input}
            />
            <Text style={[styles.characterCount, { color: colors.textMuted }]}>{input.length.toLocaleString('vi-VN')} / {MAX_CHARACTERS.toLocaleString('vi-VN')}</Text>
            <Pressable
              accessibilityRole="button"
              disabled={!canTranslate}
              onPress={() => void submitText()}
              style={[styles.primaryButton, { backgroundColor: colors.tint, opacity: canTranslate ? 1 : 0.55 }]}
            >
              {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Dịch văn bản</Text>}
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void chooseFile()}
              style={[styles.filePicker, cardStyle]}
            >
              <Text style={styles.filePickerIcon}>📄</Text>
              <Text style={[styles.filePickerTitle, { color: colors.text }]}>
                {selectedFile?.name ?? 'Chọn tệp văn bản'}
              </Text>
              <Text style={[styles.filePickerHint, { color: colors.textMuted }]}>Chỉ hỗ trợ .txt · tối đa {MAX_FILE_BYTES / 1024} KB</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!selectedFile || busy}
              onPress={() => void submitFile()}
              style={[styles.primaryButton, { backgroundColor: colors.tint, opacity: !selectedFile || busy ? 0.55 : 1 }]}
            >
              {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Tải lên và dịch</Text>}
            </Pressable>
            {selectedFile && !loading ? (
              <Text style={[styles.filePickerHint, { color: colors.textMuted }]}>Tệp dài sẽ mất khoảng 30 giây đến 2 phút để dịch xong.</Text>
            ) : null}
          </>
        )}

        {error ? (
          <View style={[styles.errorCard, { backgroundColor: dark ? '#351C1C' : '#FFF1F0' }]}>
            <Text style={[styles.errorText, { color: dark ? '#FF9A93' : '#A52E3C' }]}>{error}</Text>
          </View>
        ) : null}

        {result ? <TranslationResultView result={result} dark={dark} colors={colors} /> : null}

        <View style={styles.history}>
          <View style={[styles.historyRow, styles.historyHeading]}>
            <Text accessibilityRole="header" style={[styles.historyTitle, { color: colors.text }]}>Lịch sử dịch</Text>
            {history.length > 0 && (
              <Pressable accessibilityRole="button" disabled={busy || loadingHistory} onPress={confirmClearHistory}
                style={[styles.historyAction, (busy || loadingHistory) && styles.disabledAction]}>
                <Text style={{ color: colors.text }}>{clearing ? 'Đang xóa…' : 'Xóa lịch sử'}</Text>
              </Pressable>
            )}
          </View>
          {historyError && <Text accessibilityRole="alert" style={{ color: colors.text }}>{historyError}</Text>}
          {loadingHistory ? <ActivityIndicator accessibilityLabel="Đang tải lịch sử dịch" color={colors.tint} />
            : history.length === 0 && !historyError && <Text style={{ color: colors.textMuted }}>Chưa có bản dịch.</Text>}
          {visibleHistory.map((entry) => (
            <Pressable accessibilityRole="button" key={entry.id ?? historyKey(entry)} disabled={busy}
              accessibilityState={{ selected: result != null && (result.id != null ? result.id === entry.id : historyKey(result) === historyKey(entry)) }}
              onPress={() => restoreHistory(entry)} style={[styles.historyEntry, { borderColor: colors.border }]}>
              <Text numberOfLines={2} style={{ color: colors.text }}>{entry.fileName ?? entry.originalText}</Text>
              {entry.createdAt && (
                <Text style={{ color: colors.textMuted }}>{new Date(entry.createdAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}</Text>
              )}
            </Pressable>
          ))}
          {pageCount > 1 && (
            <View style={styles.historyRow}>
              <Pressable accessibilityRole="button" disabled={page === 0} onPress={() => setHistoryPage(page - 1)}
                style={[styles.historyAction, page === 0 && styles.disabledAction]}>
                <Text style={{ color: colors.text }}>Trang trước</Text>
              </Pressable>
              <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted }}>{page + 1}/{pageCount}</Text>
              <Pressable accessibilityRole="button" disabled={page + 1 >= pageCount} onPress={() => setHistoryPage(page + 1)}
                style={[styles.historyAction, page + 1 >= pageCount && styles.disabledAction]}>
                <Text style={{ color: colors.text }}>Trang sau</Text>
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function TranslationResultView({
  result,
  dark,
  colors,
}: {
  result: Translation;
  dark: boolean;
  colors: typeof Colors.light;
}) {
  return (
    <View style={styles.resultContainer}>
      <View style={[styles.resultCard, { backgroundColor: colors.cardBackground, borderColor: colors.border }]}>
        <Text style={[styles.resultLabel, { color: colors.textMuted }]}>BẢN GỐC</Text>
        <Text style={[styles.resultText, { color: colors.text }]}>{result.originalText}</Text>
        {result.fileName ? <Text style={[styles.fileName, { color: colors.textMuted }]}>📄 {result.fileName}</Text> : null}
      </View>
      <View style={[styles.resultCard, styles.translatedCard, { backgroundColor: dark ? '#132B32' : '#E9F9FC', borderColor: dark ? '#28515D' : '#B6EAF4' }]}>
        <Text style={[styles.resultLabel, { color: colors.tint }]}>BẢN DỊCH</Text>
        <Text style={[styles.resultText, { color: colors.text }]}>{result.translatedText}</Text>
      </View>
      {result.wordDetails ? (
        <View style={[styles.wordCard, { backgroundColor: colors.cardBackground, borderColor: colors.border }]}>
          <View style={styles.wordHeading}>
            <Text style={[styles.wordTitle, { color: colors.text }]}>{result.wordDetails.word}</Text>
            {result.wordDetails.phonetic ? (
              <Text style={[styles.phonetic, { color: colors.textMuted }]}>/{result.wordDetails.phonetic}/</Text>
            ) : null}
          </View>
          <Text style={[styles.partOfSpeech, { color: colors.tint }]}>{partOfSpeechName(result.wordDetails.partOfSpeech)}</Text>
          <Text style={[styles.wordMeaning, { color: colors.text }]}>{result.wordDetails.meaning}</Text>
          <Text style={[styles.wordExample, { color: colors.textMuted }]}>{result.wordDetails.example}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { alignItems: 'center', paddingHorizontal: 18, paddingTop: 20, paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 25, fontWeight: '900', textAlign: 'center' },
  subtitle: { fontSize: 13, marginTop: 4, textAlign: 'center' },
  tabs: { flexDirection: 'row', paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#30363D' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 13, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabText: { fontSize: 12, fontWeight: '800' },
  formContent: { padding: 18, paddingBottom: 88 },
  languageBar: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderWidth: 1, borderRadius: 14, marginBottom: 16 },
  language: { fontSize: 14, fontWeight: '800' },
  swapButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19 },
  swapIcon: { fontSize: 23, fontWeight: '800' },
  textInput: { minHeight: 170, borderWidth: 1, borderRadius: 14, padding: 14, fontSize: 15, lineHeight: 22 },
  characterCount: { textAlign: 'right', fontSize: 11, marginTop: 7, marginBottom: 12 },
  primaryButton: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 13, marginTop: 4 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '900' },
  filePicker: { minHeight: 170, alignItems: 'center', justifyContent: 'center', padding: 18, borderWidth: 1, borderStyle: 'dashed', borderRadius: 14 },
  filePickerIcon: { fontSize: 35, marginBottom: 10 },
  filePickerTitle: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
  filePickerHint: { fontSize: 12, marginTop: 6 },
  errorCard: { padding: 12, borderRadius: 10, marginTop: 14 },
  errorText: { fontSize: 13, lineHeight: 19 },
  resultContainer: { gap: 12, marginTop: 20 },
  history: { gap: 6, marginTop: 20 },
  historyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, minHeight: 44 },
  historyHeading: { justifyContent: 'space-between' },
  historyTitle: { fontSize: 16, fontWeight: '800' },
  historyAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  disabledAction: { opacity: 0.55 },
  historyEntry: { minHeight: 48, justifyContent: 'center', gap: 4, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  resultCard: { padding: 15, borderWidth: 1, borderRadius: 14 },
  translatedCard: { borderWidth: 1 },
  resultLabel: { fontSize: 10, fontWeight: '900', letterSpacing: 0.8, marginBottom: 7 },
  resultText: { fontSize: 15, lineHeight: 23 },
  fileName: { fontSize: 11, marginTop: 8 },
  wordCard: { padding: 15, borderWidth: 1, borderRadius: 14 },
  wordHeading: { flexDirection: 'row', alignItems: 'baseline', gap: 9 },
  wordTitle: { fontSize: 20, fontWeight: '900' },
  phonetic: { fontSize: 13 },
  partOfSpeech: { fontSize: 11, fontWeight: '800', marginTop: 4 },
  wordMeaning: { fontSize: 14, fontWeight: '700', marginTop: 10 },
  wordExample: { fontSize: 13, lineHeight: 19, marginTop: 7, fontStyle: 'italic' },
});
