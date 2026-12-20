/**
 * Local NLP Semantic Error Diagnosis for free-response English exercises
 * (`translate`, `word_order`, `fill_blank`, `speaking`, `listening`).
 *
 * Uses token-level alignment, multiset comparison, Levenshtein edit distance,
 * and closed-class grammatical lexicons to identify the root cause of a learner's
 * mistake in < 1 ms with zero external LLM API calls.
 */

export type ErrorDiagnosisTag =
  | 'WORD_ORDER'
  | 'ARTICLE_ERROR'
  | 'PREPOSITION_ERROR'
  | 'SV_AGREEMENT_TENSE'
  | 'MISSING_WORD'
  | 'SPELLING_TYPO'
  | 'LEXICAL_MISMATCH';

export interface ErrorDiagnosisResult {
  tag: ErrorDiagnosisTag;
  hint_vi: string;
  detail?: string;
}

const ARTICLES = new Set(['a', 'an', 'the']);
const PREPOSITIONS = new Set([
  'in', 'on', 'at', 'to', 'for', 'with', 'from', 'by', 'of', 'about',
  'into', 'onto', 'under', 'over', 'between', 'behind', 'near', 'during', 'since', 'until',
]);
const BE_AUX_FORMS = new Set([
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'have', 'has', 'had', 'will', 'would', 'can', 'could',
]);
const IRREGULAR_GROUPS: string[][] = [
  ['go', 'goes', 'went', 'gone', 'going'],
  ['eat', 'eats', 'ate', 'eaten', 'eating'],
  ['drink', 'drinks', 'drank', 'drunk', 'drinking'],
  ['see', 'sees', 'saw', 'seen', 'seeing'],
  ['come', 'comes', 'came', 'coming'],
  ['take', 'takes', 'took', 'taken', 'taking'],
  ['make', 'makes', 'made', 'making'],
  ['buy', 'buys', 'bought', 'buying'],
  ['write', 'writes', 'wrote', 'written', 'writing'],
  ['read', 'reads', 'reading'],
  ['run', 'runs', 'ran', 'running'],
  ['swim', 'swims', 'swam', 'swum', 'swimming'],
  ['give', 'gives', 'gave', 'given', 'giving'],
  ['get', 'gets', 'got', 'gotten', 'getting'],
  ['say', 'says', 'said', 'saying'],
  ['know', 'knows', 'knew', 'known', 'knowing'],
  ['think', 'thinks', 'thought', 'thinking'],
  ['speak', 'speaks', 'spoke', 'spoken', 'speaking'],
  ['feel', 'feels', 'felt', 'feeling'],
  ['sleep', 'sleeps', 'slept', 'sleeping'],
  ['wear', 'wears', 'wore', 'worn', 'wearing'],
  ['drive', 'drives', 'drove', 'driven', 'driving'],
  ['fly', 'flies', 'flew', 'flown', 'flying'],
];

const IRREGULAR_STEM_MAP = new Map<string, string>();
for (const group of IRREGULAR_GROUPS) {
  for (const form of group) {
    IRREGULAR_STEM_MAP.set(form, group[0]);
  }
}

const FREE_RESPONSE_TYPES = new Set([
  'translate', 'word_order', 'fill_blank', 'speaking', 'listening',
]);

function tokenizeEnglish(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function approxVerbStem(word: string): string {
  const irreg = IRREGULAR_STEM_MAP.get(word);
  if (irreg) return irreg;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ied') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && word.length > 3 && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function multisetDiff(expected: string[], submitted: string[]): { missing: string[]; extra: string[] } {
  const counts = new Map<string, number>();
  for (const w of expected) counts.set(w, (counts.get(w) ?? 0) + 1);
  const extra: string[] = [];
  for (const w of submitted) {
    const c = counts.get(w) ?? 0;
    if (c > 0) counts.set(w, c - 1);
    else extra.push(w);
  }
  const missing: string[] = [];
  for (const [w, c] of counts.entries()) {
    for (let i = 0; i < c; i += 1) missing.push(w);
  }
  return { missing, extra };
}

export const ERROR_HINT_VI: Record<ErrorDiagnosisTag, string> = {
  WORD_ORDER: 'Gợi ý: Bạn đã dùng đủ từ, nhưng thứ tự sắp xếp trong câu đang bị đảo.',
  ARTICLE_ERROR: 'Gợi ý: Chú ý cách dùng mạo từ (a / an / the) trong câu.',
  PREPOSITION_ERROR: 'Gợi ý: Chú ý giới từ đi kèm (in / on / at / to / for / with…).',
  SV_AGREEMENT_TENSE: 'Gợi ý: Chú ý chia động từ theo chủ ngữ hoặc thì của câu.',
  MISSING_WORD: 'Gợi ý: Câu trả lời đang bị thiếu từ khóa quan trọng.',
  SPELLING_TYPO: 'Gợi ý: Gần đúng rồi — hãy kiểm tra lại chính tả từng từ nhé.',
  LEXICAL_MISMATCH: 'Gợi ý: Chưa khớp từ vựng trọng tâm của câu — hãy xem kỹ đáp án mẫu.',
};

/**
 * Classifies a wrong learner submission against the expected English sentence.
 * Returns null for option-ID questions (multiple_choice / fill_choice) or empty input.
 */
export function diagnoseSubmittedError(
  submitted: string,
  expected: string,
  questionType: string,
): ErrorDiagnosisResult | null {
  if (!FREE_RESPONSE_TYPES.has(questionType)) return null;
  const subTokens = tokenizeEnglish(submitted);
  const expTokens = tokenizeEnglish(expected);
  if (expTokens.length === 0 || subTokens.length === 0) return null;
  if (subTokens.join(' ') === expTokens.join(' ')) return null;

  const { missing, extra } = multisetDiff(expTokens, subTokens);

  // 1. Exact same multiset of words, wrong order -> WORD_ORDER
  if (missing.length === 0 && extra.length === 0) {
    return { tag: 'WORD_ORDER', hint_vi: ERROR_HINT_VI.WORD_ORDER };
  }

  // 2. Article error: only articles differ or an article is swapped/dropped
  const allDiff = [...missing, ...extra];
  if (allDiff.length > 0 && allDiff.every((w) => ARTICLES.has(w))) {
    return { tag: 'ARTICLE_ERROR', hint_vi: ERROR_HINT_VI.ARTICLE_ERROR };
  }

  // 3. Preposition error: missing/extra includes swapped or omitted prepositions
  if (
    allDiff.length > 0
    && allDiff.length <= 2
    && (missing.some((w) => PREPOSITIONS.has(w)) || extra.some((w) => PREPOSITIONS.has(w)))
    && allDiff.every((w) => PREPOSITIONS.has(w))
  ) {
    return { tag: 'PREPOSITION_ERROR', hint_vi: ERROR_HINT_VI.PREPOSITION_ERROR };
  }

  // 4. Subject-Verb agreement / Verb tense error (be/aux swap or same verb stem)
  for (const m of missing) {
    for (const e of extra) {
      if (BE_AUX_FORMS.has(m) && BE_AUX_FORMS.has(e)) {
        return {
          tag: 'SV_AGREEMENT_TENSE',
          hint_vi: ERROR_HINT_VI.SV_AGREEMENT_TENSE,
          detail: `${e} -> ${m}`,
        };
      }
      if (m !== e && approxVerbStem(m) === approxVerbStem(e)) {
        return {
          tag: 'SV_AGREEMENT_TENSE',
          hint_vi: ERROR_HINT_VI.SV_AGREEMENT_TENSE,
          detail: `${e} -> ${m}`,
        };
      }
    }
  }

  // 5. Spelling typo: every extra word is within edit distance <= 2 of a missing word
  if (missing.length > 0 && missing.length === extra.length) {
    const allNearTypos = extra.every((e) =>
      missing.some((m) => levenshtein(e, m) <= (m.length <= 4 ? 1 : 2)),
    );
    if (allNearTypos) {
      return { tag: 'SPELLING_TYPO', hint_vi: ERROR_HINT_VI.SPELLING_TYPO };
    }
  }

  // 6. Missing words: learner got part of the sentence right (extra == 0) but omitted words
  if (missing.length > 0 && extra.length === 0 && subTokens.length < expTokens.length) {
    return {
      tag: 'MISSING_WORD',
      hint_vi: ERROR_HINT_VI.MISSING_WORD,
      detail: missing.slice(0, 3).join(', '),
    };
  }

  // 7. Fallback: word order if high token overlap (>= 70%) with minor mismatch, else lexical mismatch
  const matchedCount = expTokens.length - missing.length;
  if (expTokens.length >= 4 && matchedCount / expTokens.length >= 0.75) {
    if (missing.some((w) => ARTICLES.has(w))) {
      return { tag: 'ARTICLE_ERROR', hint_vi: ERROR_HINT_VI.ARTICLE_ERROR };
    }
    if (missing.some((w) => PREPOSITIONS.has(w))) {
      return { tag: 'PREPOSITION_ERROR', hint_vi: ERROR_HINT_VI.PREPOSITION_ERROR };
    }
  }

  return { tag: 'LEXICAL_MISMATCH', hint_vi: ERROR_HINT_VI.LEXICAL_MISMATCH };
}

export interface AggregatedErrorTag {
  tag: ErrorDiagnosisTag;
  count: number;
}

/**
 * Aggregates root-cause error tags from recent wrong attempts, sorted by frequency.
 */
export function aggregateErrorDiagnostics(
  wrongAttempts: Array<{
    submitted_answer: string | null | undefined;
    correct_answer: string | null | undefined;
    question_type: string;
  }>,
): AggregatedErrorTag[] {
  const counts = new Map<ErrorDiagnosisTag, number>();
  for (const item of wrongAttempts) {
    if (!item.submitted_answer || !item.correct_answer) continue;
    const diag = diagnoseSubmittedError(item.submitted_answer, item.correct_answer, item.question_type);
    if (!diag) continue;
    counts.set(diag.tag, (counts.get(diag.tag) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count);
}
