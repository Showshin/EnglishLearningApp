import type { CefrLevel, QuestionSkill } from '../stage-tests/stage-tests.types';
import type { QuestionType } from '../learning/learning.types';
import {
  CEFR_ORDER,
  DEFAULT_PLACEMENT_CONFIG,
  type PlacementConfig,
  type PlacementPartMeta,
  type PlacementQuestionPoolItem,
  type PlacementRecordedAnswer,
  type PlacementSkillBucket,
} from './placement.types';

export interface PlacementModuleSpec {
  part: number;
  code: PlacementPartMeta['code'];
  title_vi: string;
  question_count: number;
}

export interface CatSlotSpec {
  preferredSkills: QuestionSkill[];
  preferredTypes: QuestionType[];
}

export function buildPlacementModules(config: PlacementConfig = DEFAULT_PLACEMENT_CONFIG): PlacementModuleSpec[] {
  const mods: PlacementModuleSpec[] = [
    { part: 1, code: 'vocabulary', title_vi: 'Bài 1: Từ vựng', question_count: config.vocab_count },
    { part: 2, code: 'grammar', title_vi: 'Bài 2: Ngữ pháp & Ghép câu', question_count: config.grammar_count },
    { part: 3, code: 'listening', title_vi: 'Bài 3: Nghe hiểu', question_count: config.listening_count },
    { part: 4, code: 'reading_writing', title_vi: 'Bài 4: Đọc hiểu & Viết', question_count: config.reading_writing_count },
  ];
  return mods.filter((m) => m.question_count > 0);
}

export function buildCatSlots(config: PlacementConfig = DEFAULT_PLACEMENT_CONFIG): CatSlotSpec[] {
  const slots: CatSlotSpec[] = [];
  for (let i = 0; i < config.vocab_count; i += 1) {
    slots.push({
      preferredSkills: ['vocabulary'],
      preferredTypes: i % 2 === 0 ? ['multiple_choice'] : ['fill_choice', 'multiple_choice'],
    });
  }
  for (let i = 0; i < config.grammar_count; i += 1) {
    slots.push({
      preferredSkills: ['grammar'],
      preferredTypes: i % 2 === 0 ? ['fill_choice', 'multiple_choice'] : ['word_order'],
    });
  }
  for (let i = 0; i < config.listening_count; i += 1) {
    slots.push({
      preferredSkills: ['listening'],
      preferredTypes: i % 2 === 0 ? ['listen_choice'] : ['listening', 'listen_choice'],
    });
  }
  for (let i = 0; i < config.reading_writing_count; i += 1) {
    slots.push({
      preferredSkills: i % 2 === 0 ? ['reading'] : ['writing'],
      preferredTypes: i % 2 === 0 ? ['multiple_choice'] : ['translate', 'fill_blank'],
    });
  }
  return slots;
}

export const PLACEMENT_MODULES: PlacementModuleSpec[] = buildPlacementModules(DEFAULT_PLACEMENT_CONFIG);

export function getPlacementPartMeta(
  questionIndexZeroBased: number,
  config: PlacementConfig = DEFAULT_PLACEMENT_CONFIG,
): PlacementPartMeta {
  const modules = buildPlacementModules(config);
  let cursor = 0;
  for (let idx = 0; idx < modules.length; idx += 1) {
    const mod = modules[idx];
    if (questionIndexZeroBased < cursor + mod.question_count) {
      return {
        part: idx + 1,
        total_parts: modules.length,
        code: mod.code,
        title_vi: mod.title_vi,
        part_question_index: questionIndexZeroBased - cursor + 1,
        part_total: mod.question_count,
      };
    }
    cursor += mod.question_count;
  }
  const last = modules[modules.length - 1] ?? PLACEMENT_MODULES[PLACEMENT_MODULES.length - 1];
  return {
    part: modules.length || 4,
    total_parts: modules.length || 4,
    code: last.code,
    title_vi: last.title_vi,
    part_question_index: last.question_count,
    part_total: last.question_count,
  };
}

export const CAT_DIVERSITY_SLOTS: CatSlotSpec[] = buildCatSlots(DEFAULT_PLACEMENT_CONFIG);

export const PLACEMENT_EXCLUDED_TYPES = new Set<QuestionType>(['speaking']);

export function cefrIndex(level: CefrLevel): number {
  const idx = CEFR_ORDER.indexOf(level);
  return idx >= 0 ? idx : 0;
}

export function cefrAt(index: number): CefrLevel {
  const clamped = Math.max(0, Math.min(CEFR_ORDER.length - 1, Math.round(index)));
  return CEFR_ORDER[clamped];
}

export interface CatState {
  cefr: CefrLevel;
  difficulty: number;
}

/**
 * Pure CAT state transition:
 * - Correct answer increases difficulty or promotes CEFR band.
 * - Incorrect answer decreases difficulty or demotes CEFR band.
 * - Uses consecutive streak to move rapidly when a learner is clearly above
 *   or below the starting A2 anchor (e.g. a C1 learner reaches C1 within 6–7 items).
 */
export function stepCatState(
  current: CatState,
  isCorrect: boolean,
  recentAnswers: Array<{ is_correct: boolean }>,
  switchingPart = false,
): CatState {
  // When crossing into a new skill domain (e.g., Grammar -> Listening),
  // softly pull high CEFR frontier 1 step toward A2/B1 so learners with
  // spiky skill profiles are not ambushed by C1 audio on their first listening item.
  const baseIdx = cefrIndex(current.cefr);
  const levelIdx = switchingPart && baseIdx > 2 ? baseIdx - 1 : baseIdx;
  const tailCorrect = !switchingPart && recentAnswers.length > 0 && recentAnswers[recentAnswers.length - 1].is_correct;

  if (isCorrect) {
    // Two consecutive right answers (or already at high difficulty) -> step up CEFR band
    if (tailCorrect || current.difficulty >= 3) {
      if (levelIdx < CEFR_ORDER.length - 1) {
        return { cefr: cefrAt(levelIdx + 1), difficulty: 2 };
      }
      return { cefr: 'C2', difficulty: Math.min(5, current.difficulty + 1) };
    }
    return { cefr: cefrAt(levelIdx), difficulty: Math.min(4, current.difficulty + 1) };
  }

  // Wrong answer
  if (!tailCorrect && recentAnswers.length > 0 && !switchingPart) {
    // Two consecutive misses -> step down CEFR band immediately
    if (levelIdx > 0) {
      return { cefr: cefrAt(levelIdx - 1), difficulty: 2 };
    }
    return { cefr: 'A1', difficulty: 1 };
  }

  if (current.difficulty > 2) {
    return { cefr: cefrAt(levelIdx), difficulty: current.difficulty - 1 };
  }
  if (levelIdx > 0) {
    return { cefr: cefrAt(levelIdx - 1), difficulty: 3 };
  }
  return { cefr: 'A1', difficulty: 1 };
}

/**
 * Selects the best next question from the pool matching target CEFR/difficulty
 * while maximizing multi-format (question_type) and multi-skill diversity.
 */
export function pickNextCatQuestion(
  pool: PlacementQuestionPoolItem[],
  askedIds: Set<number>,
  state: CatState,
  questionIndex: number,
  askedAnswers: Array<{ skill: QuestionSkill; question_type: QuestionType }>,
  slots: CatSlotSpec[] = CAT_DIVERSITY_SLOTS,
): PlacementQuestionPoolItem | null {
  const candidates = pool.filter(
    (q) => !askedIds.has(q.id) && !PLACEMENT_EXCLUDED_TYPES.has(q.question_type),
  );
  if (candidates.length === 0) return null;

  const activeSlots = slots.length > 0 ? slots : CAT_DIVERSITY_SLOTS;
  const slot = activeSlots[questionIndex % activeSlots.length];
  const targetIdx = cefrIndex(state.cefr);

  const typeCounts = new Map<QuestionType, number>();
  for (const prev of askedAnswers) {
    typeCounts.set(prev.question_type, (typeCounts.get(prev.question_type) ?? 0) + 1);
  }

  let best: PlacementQuestionPoolItem = candidates[0];
  let bestScore = -Infinity;

  for (const q of candidates) {
    const distCefr = Math.abs(cefrIndex(q.cefr_level) - targetIdx);
    const distDiff = Math.abs((q.difficulty_level || 2) - state.difficulty);
    const matchesSlotSkill = slot.preferredSkills.includes(q.skill);
    const matchesSlotType = slot.preferredTypes.includes(q.question_type);
    const seenTypeCount = typeCounts.get(q.question_type) ?? 0;

    // Higher score = better match
    let score = 0;
    score -= distCefr * 35;            // Strong CEFR fidelity
    score -= distDiff * 4;             // Difficulty closeness
    if (matchesSlotSkill) score += 60; // Strict part-skill alignment (Vocab -> Grammar -> Listening -> Reading/Writing)
    if (matchesSlotType) score += 22;  // Format rotation inside each part
    score -= seenTypeCount * 2;        // Light format variety preference

    // Listening items with actual audio_url are preferred over silent ones
    if ((q.question_type === 'listen_choice' || q.question_type === 'listening') && !q.audio_url) {
      score -= 12;
    }

    // Small deterministic tie-breaker using id + index so sessions feel varied yet testable
    score += ((q.id * 17 + questionIndex * 31) % 7) * 0.01;

    if (score > bestScore) {
      bestScore = score;
      best = q;
    }
  }

  return best;
}

export interface PlacementEvaluation {
  assignedCefr: CefrLevel;
  overallAccuracyPct: number;
  correctCount: number;
  totalQuestions: number;
  skillBreakdown: PlacementSkillBucket[];
  weakSkills: QuestionSkill[];
  strongSkills: QuestionSkill[];
}

/**
 * Evaluates a completed CAT placement attempt into a CEFR placement level
 * (`A1`..`C2`) and per-skill diagnostic breakdown.
 */
export function evaluatePlacementAnswers(
  answers: PlacementRecordedAnswer[],
  finalCatCefr: CefrLevel,
  options: { passThresholdPct?: number; minSkillsPassed?: number } = {},
): PlacementEvaluation {
  const passThresholdPct = options.passThresholdPct ?? 70;
  const minSkillsPassed = options.minSkillsPassed ?? 2;
  const totalQuestions = answers.length;
  const correctCount = answers.filter((a) => a.is_correct).length;
  const overallAccuracyPct = totalQuestions > 0
    ? Math.round((correctCount / totalQuestions) * 100)
    : 0;

  const bySkill = new Map<QuestionSkill, { correct: number; total: number }>();
  for (const item of answers) {
    const cur = bySkill.get(item.skill) ?? { correct: 0, total: 0 };
    cur.total += 1;
    if (item.is_correct) cur.correct += 1;
    bySkill.set(item.skill, cur);
  }

  const skillBreakdown: PlacementSkillBucket[] = Array.from(bySkill.entries())
    .map(([skill, stats]) => ({
      skill,
      correct: stats.correct,
      total: stats.total,
      accuracy_pct: Math.round((stats.correct / stats.total) * 100),
    }))
    .sort((a, b) => a.accuracy_pct - b.accuracy_pct);

  const weakSkills = skillBreakdown
    .filter((b) => b.accuracy_pct < passThresholdPct)
    .map((b) => b.skill);
  const strongSkills = skillBreakdown
    .filter((b) => b.accuracy_pct >= 80)
    .map((b) => b.skill);

  if (totalQuestions === 0 || correctCount === 0) {
    return {
      assignedCefr: 'A1',
      overallAccuracyPct,
      correctCount,
      totalQuestions,
      skillBreakdown,
      weakSkills,
      strongSkills,
    };
  }

  // Ability estimate blends weighted item mastery + final CAT frontier level
  let weightedSum = 0;
  let weightTotal = 0;
  for (const item of answers) {
    const lvl = cefrIndex(item.cefr_level);
    const w = 1 + (item.difficulty_level - 1) * 0.15;
    if (item.is_correct) {
      weightedSum += (lvl + 0.5) * w;
    } else {
      weightedSum += Math.max(0, lvl - 0.8) * w;
    }
    weightTotal += w;
  }

  const theta = weightTotal > 0 ? weightedSum / weightTotal : 0;
  const blended = theta * 0.65 + cefrIndex(finalCatCefr) * 0.35;

  let assignedIdx = Math.floor(blended);
  if (overallAccuracyPct < 35) {
    assignedIdx = 0;
  } else if (overallAccuracyPct < 50) {
    assignedIdx = Math.min(assignedIdx, 1);
  } else if (overallAccuracyPct >= 95 && cefrIndex(finalCatCefr) >= 5) {
    // Sustained 95-100% accuracy at C2 ceiling -> true C2 diagnosis
    assignedIdx = Math.max(assignedIdx, 5);
  } else if (overallAccuracyPct >= 90 && cefrIndex(finalCatCefr) >= 4) {
    assignedIdx = Math.max(assignedIdx, 4);
  } else if (overallAccuracyPct >= 58 && cefrIndex(finalCatCefr) >= 4) {
    // True C1 learner hovering at the C1/C2 CAT frontier (>= 75% on C1 band, >= 4 C1 samples)
    const c1Items = answers.filter((a) => a.cefr_level === 'C1');
    const c1Acc = c1Items.length > 0
      ? (c1Items.filter((a) => a.is_correct).length / c1Items.length) * 100
      : 0;
    if (c1Items.length >= 4 && c1Acc >= 75) {
      assignedIdx = Math.max(assignedIdx, 4);
    }
  }

  // Cross-Skill Floor: to place above A1, learner must demonstrate >= passThresholdPct
  // across at least `minSkillsPassed` distinct skills on items at or below their assigned CEFR
  // (do not penalize a learner for missing stretch items above their assigned band).
  const skillsPassing = skillBreakdown.filter((b) => {
    const atOrBelow = answers.filter(
      (a) => a.skill === b.skill && cefrIndex(a.cefr_level) <= assignedIdx,
    );
    const pct = atOrBelow.length > 0
      ? Math.round((atOrBelow.filter((a) => a.is_correct).length / atOrBelow.length) * 100)
      : b.accuracy_pct;
    return pct >= passThresholdPct;
  }).length;
  if (skillBreakdown.length >= minSkillsPassed && skillsPassing < minSkillsPassed && assignedIdx > 0) {
    assignedIdx = Math.max(0, assignedIdx - 1);
  }

  const assignedCefr = cefrAt(assignedIdx);

  return {
    assignedCefr,
    overallAccuracyPct,
    correctCount,
    totalQuestions,
    skillBreakdown,
    weakSkills,
    strongSkills,
  };
}
