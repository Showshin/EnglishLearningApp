import type { CefrLevel, QuestionSkill } from '../stage-tests/stage-tests.types';
import {
  MIN_STEERING_CONFIDENCE,
  type AdaptiveDecisionSource,
  type AdaptiveSteeringDecision,
  type AdaptiveSteeringMode,
} from '../ai/ai.decisions';
import type { Question, QuestionType } from './learning.types';
import {
  MODEL_WEIGHTS,
  combinedAdaptivePriority,
  computeHlrItemMap,
  traceBktSkill,
  type HlrItemState,
} from './knowledge-tracing';
import {
  aggregateErrorDiagnostics,
  type AggregatedErrorTag,
} from './error-diagnosis';

export type MasterySkillAxis =
  | 'vocabulary'
  | 'grammar'
  | 'listening'
  | 'speaking'
  | 'reading_writing';

export const MASTERY_SKILL_AXES: readonly MasterySkillAxis[] = [
  'vocabulary',
  'grammar',
  'listening',
  'speaking',
  'reading_writing',
] as const;

export const MASTERY_AXIS_LABELS: Record<MasterySkillAxis, { vi: string; en: string }> = {
  vocabulary: { vi: 'Từ vựng', en: 'Vocabulary' },
  grammar: { vi: 'Ngữ pháp', en: 'Grammar' },
  listening: { vi: 'Nghe hiểu', en: 'Listening' },
  speaking: { vi: 'Nói', en: 'Speaking' },
  reading_writing: { vi: 'Đọc & Viết', en: 'Reading & Writing' },
};

/** CEFR mastery floor required across every core skill to unlock the Stage Gate early. */
export const CEFR_MASTERY_THRESHOLDS: Record<CefrLevel, number> = {
  A1: 70,
  A2: 72,
  B1: 75,
  B2: 78,
  C1: 80,
  C2: 82,
};

/** Minimum independent first-try samples before a skill is certified as meeting standard. */
export const MIN_EVIDENCE_PER_SKILL = 3;

/** Number of baseline lessons per stage before adaptive error-rate supplementation activates. */
export const BASELINE_CYCLE_LESSONS = 3;

/** Core balanced question count per lesson (covers all 5 skills cleanly without bloating). */
export const CORE_LESSON_SIZE = 7;

/** Maximum total questions per lesson (7 core + up to 3 proportional weak-skill/HLR supplements). */
export const MAX_LESSON_SIZE = 10;

/** Number of upcoming lessons over which the adaptive supplement budget is evenly distributed. */
export const CYCLE_DISTRIBUTION_LESSONS = 3;

/** Maximum share of a lesson dedicated to weak-skill supplementation (up to 3/10 = 30%, keeping >= 70% core balance). */
export const MAX_WEAK_SKILL_SHARE = 0.3;

/** Hard cap on weak-skill supplement questions added on top of the 7 core items (0..3 -> total 7..10). */
export const MAX_WEAK_SLOTS_PER_LESSON = 3;

export interface SkillMasteryMetric {
  skill: MasterySkillAxis;
  label_vi: string;
  label_en: string;
  score: number;
  threshold: number;
  evidence_count: number;
  min_evidence: number;
  total_attempts: number;
  wrong_count: number;
  /** Blended error rate: 70% from the last 3 lessons + 30% across the entire stage. */
  error_rate_pct: number;
  recent_error_rate_pct: number;
  stage_error_rate_pct: number;
  slow_count: number;
  avg_response_ms: number | null;
  /** BKT posterior mastery probability P(L_t) in [0, 1]. */
  bkt_mastery?: number;
  /** Minimum HLR retention probability p = 2^(-Δ/h) across items in this skill. */
  hlr_min_recall?: number | null;
  met: boolean;
  /** Soft adaptive selection weight in [0, 1], summing to ~1 across axes. */
  weight: number;
}

export interface StageMasterySummary {
  stage_id: number;
  cefr_level: CefrLevel;
  threshold: number;
  skills: SkillMasteryMetric[];
  met_count: number;
  total_skills: number;
  overall_mastery_pct: number;
  completed_lessons: number;
  min_lessons_required: number;
  total_lessons: number;
  gate_ready: boolean;
  weakest_skills: MasterySkillAxis[];
  struggle_grammar_points: string[];
  struggle_topics: string[];
  /** Question IDs whose HLR predicted recall dropped below the 0.50 review threshold. */
  hlr_due_question_ids?: number[];
  /** Root-cause NLP error tags diagnosed from free-response wrong attempts. */
  nlp_error_tags?: AggregatedErrorTag[];
  adaptive_focus_note_vi: string;
  adaptive_focus_note_en: string;
}

export interface MasteryAttemptSample {
  question_id: number;
  lesson_id?: number | null;
  skill: QuestionSkill | string | null;
  question_type: QuestionType | string;
  topic?: string | null;
  grammar_point?: string | null;
  difficulty_level: number;
  submitted_answer?: string | null;
  correct_answer_text?: string | null;
  is_correct: boolean;
  response_time_ms?: number | null;
  created_at_ms: number;
  source?: 'lesson' | 'stage_test';
}

export interface PlacementSkillSeed {
  skill: QuestionSkill | string;
  accuracy_pct: number;
  total: number;
}

export interface AiFeedbackErrorSample {
  feedback_type: string;
  count: number;
}

export interface LessonBriefingKeyItem {
  phrase: string;
  explanation: string | null;
  skill: MasterySkillAxis;
}

export interface LessonBriefing {
  topic: string;
  cefr_level: CefrLevel;
  adaptive_mode: 'standard' | 'targeted';
  decision_source?: AdaptiveDecisionSource;
  steering_mode?: AdaptiveSteeringMode;
  adaptive_banner_vi: string;
  adaptive_banner_en: string;
  weak_skills: MasterySkillAxis[];
  skill_mix: Array<{ skill: MasterySkillAxis; label_vi: string; label_en: string; count: number }>;
  key_items: LessonBriefingKeyItem[];
  grammar_tips: string[];
}

export interface PoolQuestionCandidate extends Question {
  lesson_id: number;
  skill: QuestionSkill;
  topic: string | null;
  grammar_point: string | null;
  difficulty_level: number;
  correct_answer_text: string;
}

export function toMasteryAxis(
  skill: QuestionSkill | string | null | undefined,
  questionType?: QuestionType | string,
): MasterySkillAxis {
  if (questionType === 'speaking' || skill === 'speaking') return 'speaking';
  if (questionType === 'listening' || questionType === 'listen_choice' || skill === 'listening') {
    return 'listening';
  }
  if (skill === 'vocabulary') return 'vocabulary';
  if (skill === 'grammar') return 'grammar';
  if (skill === 'reading' || skill === 'writing') return 'reading_writing';
  if (questionType === 'translate' || questionType === 'fill_blank') return 'reading_writing';
  if (questionType === 'word_order' || questionType === 'fill_choice') return 'grammar';
  return 'vocabulary';
}

export function aiFeedbackTypeToAxis(feedbackType: string): MasterySkillAxis {
  const upper = feedbackType.trim().toUpperCase();
  if (upper === 'VOCABULARY') return 'vocabulary';
  if (upper === 'GRAMMAR' || upper === 'TENSE' || upper === 'WORD_ORDER') return 'grammar';
  return 'speaking';
}

export function masteryThresholdForCefr(cefr: CefrLevel): number {
  return CEFR_MASTERY_THRESHOLDS[cefr] ?? 70;
}

/**
 * Fluency response-time threshold (ms) by exercise format:
 * - Recognition/choice items should be answered fluently within ~10s.
 * - Productive/multi-step items (word_order, translate, listening, speaking) allow ~18s.
 * Answering correctly above threshold indicates cognitive hesitation (low automaticity).
 */
export function slowThresholdMs(questionType: QuestionType | string): number {
  if (
    questionType === 'multiple_choice'
    || questionType === 'fill_choice'
    || questionType === 'listen_choice'
  ) {
    return 10_000;
  }
  return 18_000;
}

export function isSlowAttempt(sample: Pick<MasteryAttemptSample, 'question_type' | 'response_time_ms'>): boolean {
  const ms = sample.response_time_ms;
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return false;
  return ms > slowThresholdMs(sample.question_type);
}

export function isVerySlowAttempt(sample: Pick<MasteryAttemptSample, 'question_type' | 'response_time_ms'>): boolean {
  const ms = sample.response_time_ms;
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return false;
  return ms > slowThresholdMs(sample.question_type) * 1.8;
}

/**
 * Minimum core lessons a strong learner must clear before mastery can unlock the Stage Gate early.
 * Learners who answer accurately can accelerate (e.g. 4–5 lessons in a 9-lesson stage);
 * learners with skill gaps naturally continue flexible lessons until skills reach the CEFR floor.
 */
export function minCoreLessonsForStage(totalLessons: number): number {
  if (totalLessons <= 0) return 0;
  return Math.min(totalLessons, Math.max(4, Math.ceil(totalLessons * 0.45)));
}

/**
 * Deduplicates rapid retries (within 20 minutes on the same question) so only the
 * learner's authentic FIRST attempt per session drives mastery — preventing the
 * "short-term memory retry = 100%" illusion of competence.
 */
export function extractFirstTryAttempts(
  samples: MasteryAttemptSample[],
  sessionWindowMs = 20 * 60_000,
): MasteryAttemptSample[] {
  const ordered = [...samples].sort((a, b) => a.created_at_ms - b.created_at_ms);
  const lastSeenByQuestion = new Map<number, number>();
  const kept: MasteryAttemptSample[] = [];

  for (const sample of ordered) {
    if (sample.source === 'stage_test') {
      kept.push(sample);
      continue;
    }
    const prevMs = lastSeenByQuestion.get(sample.question_id);
    if (prevMs !== undefined && sample.created_at_ms - prevMs < sessionWindowMs) {
      continue;
    }
    lastSeenByQuestion.set(sample.question_id, sample.created_at_ms);
    kept.push(sample);
  }
  return kept;
}

export function computeStageMastery(input: {
  stageId: number;
  cefrLevel: CefrLevel;
  completedLessons: number;
  totalLessons: number;
  attempts: MasteryAttemptSample[];
  placementSeeds?: PlacementSkillSeed[];
  aiFeedbackErrors?: AiFeedbackErrorSample[];
  focusSkills?: QuestionSkill[];
}): StageMasterySummary {
  const threshold = masteryThresholdForCefr(input.cefrLevel);
  const firstTry = extractFirstTryAttempts(input.attempts);
  const focusAxes = new Set<MasterySkillAxis>(
    (input.focusSkills ?? []).map((s) => toMasteryAxis(s)),
  );

  // Aggregate placement seeds by axis (soft prior so stage practice quickly overrides)
  const seedByAxis = new Map<MasterySkillAxis, { sum: number; count: number }>();
  for (const seed of input.placementSeeds ?? []) {
    if (seed.total <= 0) continue;
    const axis = toMasteryAxis(seed.skill);
    const cur = seedByAxis.get(axis) ?? { sum: 0, count: 0 };
    cur.sum += seed.accuracy_pct * seed.total;
    cur.count += seed.total;
    seedByAxis.set(axis, cur);
  }

  // Group first-try attempts by axis, AND track repeated mistakes + hesitation across ALL attempts
  const attemptsByAxis = new Map<MasterySkillAxis, MasteryAttemptSample[]>();
  for (const sample of firstTry) {
    const axis = toMasteryAxis(sample.skill, sample.question_type);
    const list = attemptsByAxis.get(axis) ?? [];
    list.push(sample);
    attemptsByAxis.set(axis, list);
  }

  // Identify the 3 most recently practiced lessons in this stage for the 70/30 recency blend
  const latestLessonTs = new Map<number, number>();
  for (const raw of input.attempts) {
    if (raw.lesson_id !== null && raw.lesson_id !== undefined && raw.lesson_id > 0) {
      const prev = latestLessonTs.get(raw.lesson_id) ?? -Infinity;
      if (raw.created_at_ms > prev) latestLessonTs.set(raw.lesson_id, raw.created_at_ms);
    }
  }
  const recentLessonIds = new Set(
    Array.from(latestLessonTs.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, BASELINE_CYCLE_LESSONS)
      .map(([lid]) => lid),
  );

  const totalAttemptsByAxis = new Map<MasterySkillAxis, number>();
  const wrongCountByAxis = new Map<MasterySkillAxis, number>();
  const recentAttemptsByAxis = new Map<MasterySkillAxis, number>();
  const recentWrongByAxis = new Map<MasterySkillAxis, number>();
  const slowCountByAxis = new Map<MasterySkillAxis, number>();
  const rtAggByAxis = new Map<MasterySkillAxis, { sum: number; count: number }>();
  const grammarStruggle = new Map<string, number>();
  const topicStruggle = new Map<string, number>();

  for (const raw of input.attempts) {
    const axis = toMasteryAxis(raw.skill, raw.question_type);
    totalAttemptsByAxis.set(axis, (totalAttemptsByAxis.get(axis) ?? 0) + 1);
    const inRecentLessons =
      recentLessonIds.size > 0
        ? Boolean(raw.lesson_id && recentLessonIds.has(raw.lesson_id))
        : true;
    if (inRecentLessons) {
      recentAttemptsByAxis.set(axis, (recentAttemptsByAxis.get(axis) ?? 0) + 1);
    }
    const slow = isSlowAttempt(raw);
    const verySlow = isVerySlowAttempt(raw);

    if (!raw.is_correct) {
      wrongCountByAxis.set(axis, (wrongCountByAxis.get(axis) ?? 0) + 1);
      if (inRecentLessons) {
        recentWrongByAxis.set(axis, (recentWrongByAxis.get(axis) ?? 0) + 1);
      }
    }
    if (slow) {
      slowCountByAxis.set(axis, (slowCountByAxis.get(axis) ?? 0) + 1);
    }
    if (raw.response_time_ms !== null && raw.response_time_ms !== undefined && raw.response_time_ms > 0) {
      const clampedMs = Math.min(raw.response_time_ms, 120_000);
      const cur = rtAggByAxis.get(axis) ?? { sum: 0, count: 0 };
      cur.sum += clampedMs;
      cur.count += 1;
      rtAggByAxis.set(axis, cur);
    }

    // Weight repeated misses & hesitation into grammar_point and topic struggle maps
    const struggleWeight = (!raw.is_correct ? 3 : 0) + (verySlow ? 2 : slow ? 1.2 : 0);
    if (struggleWeight > 0) {
      if (raw.grammar_point && raw.grammar_point.trim()) {
        const gp = raw.grammar_point.trim();
        grammarStruggle.set(gp, (grammarStruggle.get(gp) ?? 0) + struggleWeight);
      }
      if (raw.topic && raw.topic.trim()) {
        const tp = raw.topic.trim();
        topicStruggle.set(tp, (topicStruggle.get(tp) ?? 0) + struggleWeight);
      }
    }
  }

  // Run HLR retention forecast over all stage attempts and NLP error diagnosis over wrong free-response attempts
  const hlrMap = computeHlrItemMap(
    input.attempts.map((a) => ({
      question_id: a.question_id,
      is_correct: a.is_correct,
      difficulty_level: a.difficulty_level || 2,
      response_time_ms: a.response_time_ms ?? null,
      created_at_ms: a.created_at_ms,
    })),
  );
  const hlrDueQuestionIds = Array.from(hlrMap.values())
    .filter((item) => item.needsReview)
    .sort((a, b) => a.recallProb - b.recallProb)
    .slice(0, 8)
    .map((item) => item.question_id);

  const nlpErrorTags = aggregateErrorDiagnostics(
    input.attempts
      .filter((a) => !a.is_correct && a.submitted_answer && a.correct_answer_text)
      .map((a) => ({
        submitted_answer: a.submitted_answer,
        correct_answer: a.correct_answer_text,
        question_type: String(a.question_type),
      })),
  );

  // Track lowest HLR recall per skill axis
  const minRecallByAxis = new Map<MasterySkillAxis, number>();
  for (const a of input.attempts) {
    const hlr = hlrMap.get(a.question_id);
    if (!hlr) continue;
    const axis = toMasteryAxis(a.skill, a.question_type);
    const prev = minRecallByAxis.get(axis);
    if (prev === undefined || hlr.recallProb < prev) {
      minRecallByAxis.set(axis, hlr.recallProb);
    }
  }

  // Group AI conversation errors by axis (closed-loop feedback)
  const aiPenaltyByAxis = new Map<MasterySkillAxis, number>();
  for (const err of input.aiFeedbackErrors ?? []) {
    if (err.count <= 0) continue;
    const axis = aiFeedbackTypeToAxis(err.feedback_type);
    const cur = aiPenaltyByAxis.get(axis) ?? 0;
    aiPenaltyByAxis.set(axis, Math.min(15, cur + err.count * 4));
  }

  const rawMetrics = MASTERY_SKILL_AXES.map((axis) => {
    const samples = attemptsByAxis.get(axis) ?? [];
    const seed = seedByAxis.get(axis);
    const evidenceCount = samples.length;
    const totalAttempts = totalAttemptsByAxis.get(axis) ?? 0;
    const wrongCount = wrongCountByAxis.get(axis) ?? 0;
    const stageErrorRatePct = totalAttempts > 0 ? Math.round((wrongCount / totalAttempts) * 100) : 0;
    const recentTotal = recentAttemptsByAxis.get(axis) ?? 0;
    const recentWrong = recentWrongByAxis.get(axis) ?? 0;
    const recentErrorRatePct = recentTotal > 0
      ? Math.round((recentWrong / recentTotal) * 100)
      : stageErrorRatePct;
    // Blend 70% error rate from the last 3 lessons + 30% overall stage error rate
    const errorRatePct = Math.round(recentErrorRatePct * 0.7 + stageErrorRatePct * 0.3);
    const slowCount = slowCountByAxis.get(axis) ?? 0;
    const rtAgg = rtAggByAxis.get(axis);
    const avgResponseMs = rtAgg && rtAgg.count > 0 ? Math.round(rtAgg.sum / rtAgg.count) : null;

    // Run Bayesian Knowledge Tracing (BKT) over chronological first-try samples
    const priorFromSeed = seed && seed.count > 0
      ? Math.max(0.15, Math.min(0.75, (seed.sum / seed.count) / 100))
      : undefined;
    const bktTrace = traceBktSkill(
      samples.map((s) => ({
        is_correct: s.is_correct,
        question_type: String(s.question_type),
        response_time_ms: s.response_time_ms ?? null,
      })),
      priorFromSeed,
    );

    let score = 0;
    if (evidenceCount === 0) {
      score = seed && seed.count > 0 ? Math.round((seed.sum / seed.count) * 0.65) : 0;
    } else {
      let ema = seed && seed.count > 0
        ? Math.max(40, Math.min(75, seed.sum / seed.count))
        : 55;
      let fluencyCredits = 0;
      for (const s of samples) {
        const diff = Math.max(1, Math.min(5, Number(s.difficulty_level || 2)));
        const alpha = s.source === 'stage_test' ? 0.36 : 0.28;
        let target: number;
        if (s.is_correct) {
          // Fluent correct = ~100; slow hesitant correct = 74; very slow = 64
          const baseCorrect = diff >= 3 ? 100 : 94 + diff * 2;
          target = isVerySlowAttempt(s) ? Math.min(baseCorrect, 64)
            : isSlowAttempt(s) ? Math.min(baseCorrect, 74)
              : baseCorrect;
          fluencyCredits += isVerySlowAttempt(s) ? 0.65 : isSlowAttempt(s) ? 0.78 : 1;
        } else {
          target = Math.max(0, 12 - diff * 3);
        }
        ema = (1 - alpha) * ema + alpha * target;
      }
      // Repeated misses (beyond first-try) apply a small persistence penalty
      const extraRetryMisses = Math.max(0, wrongCount - samples.filter((s) => !s.is_correct).length);
      const retryPenalty = Math.min(12, extraRetryMisses * 3);
      const empirical = (fluencyCredits / evidenceCount) * 100;
      const empiricalWeight = Math.min(0.65, 0.35 + evidenceCount * 0.05);
      const fluencyScore = Math.round(ema * (1 - empiricalWeight) + empirical * empiricalWeight) - retryPenalty;
      // Blend 50% BKT posterior P(L_t) (guess/slip/RT aware) + 50% fluency score
      score = Math.round(bktTrace.pMasteryPct * 0.5 + fluencyScore * 0.5);
    }

    const penalty = aiPenaltyByAxis.get(axis) ?? 0;
    if (penalty > 0 && (evidenceCount > 0 || score > 0)) {
      score = Math.max(0, score - penalty);
    }
    score = Math.max(0, Math.min(100, score));

    const met = score >= threshold && evidenceCount >= MIN_EVIDENCE_PER_SKILL;
    return {
      skill: axis,
      label_vi: MASTERY_AXIS_LABELS[axis].vi,
      label_en: MASTERY_AXIS_LABELS[axis].en,
      score,
      threshold,
      evidence_count: evidenceCount,
      min_evidence: MIN_EVIDENCE_PER_SKILL,
      total_attempts: totalAttempts,
      wrong_count: wrongCount,
      error_rate_pct: errorRatePct,
      recent_error_rate_pct: recentErrorRatePct,
      stage_error_rate_pct: stageErrorRatePct,
      slow_count: slowCount,
      avg_response_ms: avgResponseMs,
      bkt_mastery: evidenceCount > 0 ? bktTrace.pMastery : 0,
      hlr_min_recall: minRecallByAxis.get(axis) ?? null,
      met,
      weight: 0.2,
    };
  });

  // Compute soft-bias weights: mistakes + slow response time smoothly raise selection weight
  const rawDemand = rawMetrics.map((m) => {
    const scoreDeficit = m.evidence_count > 0 ? Math.max(0, threshold - m.score) : 14;
    const evidenceDeficit = Math.max(0, MIN_EVIDENCE_PER_SKILL - m.evidence_count) * 6;
    const mistakePressure = Math.min(24, m.wrong_count * 4);
    const hesitationPressure = Math.min(18, m.slow_count * 3.5);
    const focusBoost = focusAxes.has(m.skill) && !m.met ? 8 : 0;
    return 10 + scoreDeficit * 1.4 + evidenceDeficit + mistakePressure + hesitationPressure + focusBoost;
  });
  const demandSum = rawDemand.reduce((a, b) => a + b, 0) || 1;
  const skills: SkillMasteryMetric[] = rawMetrics.map((m, idx) => ({
    ...m,
    weight: Math.round((rawDemand[idx] / demandSum) * 1000) / 1000,
  }));

  const struggleGrammarPoints = Array.from(grammarStruggle.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([gp]) => gp);
  const struggleTopics = Array.from(topicStruggle.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([tp]) => tp);

  const metCount = skills.filter((s) => s.met).length;
  const overallMasteryPct = Math.round(
    skills.reduce((sum, s) => sum + s.score, 0) / skills.length,
  );
  const minLessonsRequired = minCoreLessonsForStage(input.totalLessons);

  // Mastery-driven gate unlock with safety valve at 100% stage lessons completed
  const allSkillsMet = metCount === skills.length;
  const gateReady =
    input.totalLessons === 0
    || (input.completedLessons >= minLessonsRequired && allSkillsMet)
    || input.completedLessons >= input.totalLessons;

  // Weakest skills: skills with evidence below threshold first, then untested skills
  const weakestSkills = skills
    .filter((s) => !s.met)
    .sort((a, b) => {
      const aTestedWeak = a.evidence_count > 0 && a.score < a.threshold ? 1 : 0;
      const bTestedWeak = b.evidence_count > 0 && b.score < b.threshold ? 1 : 0;
      if (aTestedWeak !== bTestedWeak) return bTestedWeak - aTestedWeak;
      return a.score - b.score || a.evidence_count - b.evidence_count;
    })
    .map((s) => s.skill);

  const testedWeak = skills
    .filter((s) => s.evidence_count > 0 && s.score < s.threshold)
    .sort((a, b) => a.score - b.score);

  let noteVi: string;
  let noteEn: string;
  if (gateReady) {
    noteVi = `Các kỹ năng đã đạt chuẩn ${input.cefrLevel} (${threshold}%+). Hàng rào qua chương đã sẵn sàng!`;
    noteEn = `Your skills meet the ${input.cefrLevel} standard (${threshold}%+). The Stage Gate is ready!`;
  } else if (testedWeak.length > 0) {
    const namesVi = testedWeak.slice(0, 2).map((s) => s.label_vi).join(' & ');
    const namesEn = testedWeak.slice(0, 2).map((s) => s.label_en).join(' & ');
    noteVi = `Lộ trình đang nghiêng nhẹ về ${namesVi} để kéo điểm vượt chuẩn ${input.cefrLevel} (${threshold}%).`;
    noteEn = `Your flexible path is gently prioritizing ${namesEn} to reach the ${input.cefrLevel} floor (${threshold}%).`;
  } else {
    noteVi = `Tiếp tục giữ vững phong độ! Hoàn thành tối thiểu ${minLessonsRequired} bước và đạt chuẩn ${threshold}% ở 5 kỹ năng để mở hàng rào ${input.cefrLevel}.`;
    noteEn = `Great momentum! Clear at least ${minLessonsRequired} steps and hit ${threshold}% across all 5 skills to reach the ${input.cefrLevel} gate.`;
  }

  return {
    stage_id: input.stageId,
    cefr_level: input.cefrLevel,
    threshold,
    skills,
    met_count: metCount,
    total_skills: skills.length,
    overall_mastery_pct: overallMasteryPct,
    completed_lessons: input.completedLessons,
    min_lessons_required: minLessonsRequired,
    total_lessons: input.totalLessons,
    gate_ready: gateReady,
    weakest_skills: weakestSkills,
    struggle_grammar_points: struggleGrammarPoints,
    struggle_topics: struggleTopics,
    hlr_due_question_ids: hlrDueQuestionIds,
    nlp_error_tags: nlpErrorTags,
    adaptive_focus_note_vi: noteVi,
    adaptive_focus_note_en: noteEn,
  };
}

/** Bloom/Scaffolding tier: 0 = Recognition/Input, 1 = Guided Practice, 2 = Production/Output. */
function scaffoldingTier(type: QuestionType): number {
  if (type === 'multiple_choice' || type === 'listen_choice') return 0;
  if (type === 'fill_choice' || type === 'word_order' || type === 'listening') return 1;
  return 2; // translate, fill_blank, speaking
}

/**
 * Interleaves questions inside each scaffolding tier so no single weak skill or
 * question type is spammed consecutively (Rohrer & Taylor Interleaved Practice).
 */
export function orderWithScaffoldingAndInterleaving(
  questions: PoolQuestionCandidate[],
): PoolQuestionCandidate[] {
  const tiers: PoolQuestionCandidate[][] = [[], [], []];
  for (const q of questions) {
    tiers[scaffoldingTier(q.question_type)].push(q);
  }

  const ordered: PoolQuestionCandidate[] = [];
  for (const tier of tiers) {
    const remaining = [...tier].sort(
      (a, b) => a.difficulty_level - b.difficulty_level || a.sort_order - b.sort_order || a.id - b.id,
    );
    while (remaining.length > 0) {
      const prev = ordered[ordered.length - 1];
      const prevAxis = prev ? toMasteryAxis(prev.skill, prev.question_type) : null;
      // Prefer an item with a different axis than the immediately preceding one
      let pickIdx = 0;
      if (prevAxis && remaining.length > 1) {
        const diffIdx = remaining.findIndex(
          (cand) => toMasteryAxis(cand.skill, cand.question_type) !== prevAxis,
        );
        if (diffIdx >= 0) pickIdx = diffIdx;
      }
      ordered.push(remaining.splice(pickIdx, 1)[0]);
    }
  }

  return ordered.map((q, idx) => ({ ...q, sort_order: idx + 1 }));
}

function isGenericExplanation(expl: string | null): boolean {
  if (!expl) return true;
  const trimmed = expl.trim();
  if (trimmed.length < 22) return true;
  return /^Đáp án đúng là\s/i.test(trimmed);
}

export function buildLessonBriefing(
  lessonTopic: string,
  cefrLevel: CefrLevel,
  questions: PoolQuestionCandidate[],
  adaptiveMode: 'standard' | 'targeted',
  targetedWeakSkills: MasterySkillAxis[],
  mastery: StageMasterySummary,
  decisionMeta?: { source: AdaptiveDecisionSource; steering_mode: AdaptiveSteeringMode },
): LessonBriefing {
  const skillCounts = new Map<MasterySkillAxis, number>();
  for (const q of questions) {
    const axis = toMasteryAxis(q.skill, q.question_type);
    skillCounts.set(axis, (skillCounts.get(axis) ?? 0) + 1);
  }
  const skillMix = MASTERY_SKILL_AXES
    .filter((axis) => (skillCounts.get(axis) ?? 0) > 0)
    .map((axis) => ({
      skill: axis,
      label_vi: MASTERY_AXIS_LABELS[axis].vi,
      label_en: MASTERY_AXIS_LABELS[axis].en,
      count: skillCounts.get(axis) ?? 0,
    }));

  // Extract 4-5 authentic English target phrases/words for Phase 1 (PPP Presentation)
  const seenPhrases = new Set<string>();
  const keyItems: LessonBriefingKeyItem[] = [];
  for (const q of questions) {
    if (keyItems.length >= 5) break;
    const raw = (q.question_type === 'speaking' ? q.question_text : q.correct_answer_text || '').trim();
    if (!raw || raw.length < 2 || raw.length > 90) continue;
    // Prefer English phrases (contains ASCII letters, not pure Vietnamese options)
    if (!/[a-zA-Z]{2,}/.test(raw) || /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(raw)) {
      continue;
    }
    const key = raw.toLowerCase();
    if (seenPhrases.has(key)) continue;
    seenPhrases.add(key);
    keyItems.push({
      phrase: raw,
      explanation: q.explanation && !isGenericExplanation(q.explanation) ? q.explanation : null,
      skill: toMasteryAxis(q.skill, q.question_type),
    });
  }

  // Extract 2-3 concise pedagogical tips from high-quality explanations
  const grammarTips: string[] = [];
  const seenTips = new Set<string>();
  for (const q of questions) {
    if (grammarTips.length >= 3) break;
    if (!q.explanation || isGenericExplanation(q.explanation)) continue;
    const clean = q.explanation.trim();
    if (seenTips.has(clean.toLowerCase())) continue;
    seenTips.add(clean.toLowerCase());
    grammarTips.push(clean);
  }

  const weakNamesVi = targetedWeakSkills.map((s) => MASTERY_AXIS_LABELS[s].vi).join(' & ');
  const weakNamesEn = targetedWeakSkills.map((s) => MASTERY_AXIS_LABELS[s].en).join(' & ');
  const hasSlowSignal = targetedWeakSkills.some((s) => {
    const m = mastery.skills.find((x) => x.skill === s);
    return (m?.slow_count ?? 0) > 0;
  });
  const hasWrongSignal = targetedWeakSkills.some((s) => {
    const m = mastery.skills.find((x) => x.skill === s);
    return (m?.wrong_count ?? 0) > 0;
  });
  const reasonVi = hasWrongSignal && hasSlowSignal
    ? 'vì bạn vừa sai lặp lại và suy nghĩ khá lâu'
    : hasSlowSignal
      ? 'để cải thiện tốc độ phản xạ ở phần bạn vừa làm khá chậm'
      : 'dựa trên những lỗi sai gần đây của bạn';
  const reasonEn = hasWrongSignal && hasSlowSignal
    ? 'based on recent mistakes and hesitant response times'
    : hasSlowSignal
      ? 'to build faster recall fluency where response times were slow'
      : 'based on recent mistakes';
  const gpNoteVi = mastery.struggle_grammar_points.length > 0
    ? ` Trọng tâm kiến thức: ${mastery.struggle_grammar_points.slice(0, 2).join(', ')}.`
    : '';
  const gpNoteEn = mastery.struggle_grammar_points.length > 0
    ? ` Focus points: ${mastery.struggle_grammar_points.slice(0, 2).join(', ')}.`
    : '';

  const adaptiveBannerVi = adaptiveMode === 'targeted' && targetedWeakSkills.length > 0
    ? `Lộ trình linh hoạt đang bù nhẹ 1–2 câu về ${weakNamesVi} (${reasonVi}, giữ ≥ 82% bài gốc đủ 5 kỹ năng) nhằm vượt chuẩn ${cefrLevel} (${mastery.threshold}%).${gpNoteVi}`
    : `Lộ trình chuẩn ${cefrLevel}: đi từ nhận biết → luyện tập có gợi ý → vận dụng thực tế.`;

  const adaptiveBannerEn = adaptiveMode === 'targeted' && targetedWeakSkills.length > 0
    ? `Flexible path is gently reinforcing 1–2 items on ${weakNamesEn} (${reasonEn}, preserving >= 82% core 5-skill balance) to clear ${cefrLevel} (${mastery.threshold}%).${gpNoteEn}`
    : `Standard ${cefrLevel} path: scaffolded from recognition → guided practice → active production.`;

  return {
    topic: lessonTopic,
    cefr_level: cefrLevel,
    adaptive_mode: adaptiveMode,
    ...(decisionMeta ? { decision_source: decisionMeta.source, steering_mode: decisionMeta.steering_mode } : {}),
    adaptive_banner_vi: adaptiveBannerVi,
    adaptive_banner_en: adaptiveBannerEn,
    weak_skills: targetedWeakSkills,
    skill_mix: skillMix,
    key_items: keyItems,
    grammar_tips: grammarTips,
  };
}

function isCleanEnglishSentence(text: string, minWords = 2, maxWords = 14): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 100) return false;
  if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(trimmed)) {
    return false;
  }
  if (!/[a-zA-Z]{2,}/.test(trimmed)) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  return words.length >= minWords && words.length <= maxWords;
}

function deterministicWordBank(sentence: string, seed: number): string[] {
  const words = sentence.replace(/[.?!,;:]+$/g, '').trim().split(/\s+/).filter(Boolean);
  const copy = [...words];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.abs((seed * 31 + i * 17) % (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  // Ensure bank isn't already identical to original order when >= 2 words
  if (copy.length >= 2 && copy.every((w, i) => w === words[i])) {
    [copy[0], copy[1]] = [copy[1], copy[0]];
  }
  return copy;
}

const MORPHABLE_ENGLISH_TYPES = new Set<QuestionType>([
  'word_order',
  'listening',
  'translate',
  'speaking',
]);

/**
 * Dynamic Format Morphing ("câu đó vẫn là câu đó nhưng đổi thành dạng Speaking / Word-Order"):
 * Morphs an eligible English sentence item already in the lesson into the learner's weak
 * modality without duplicating DB rows or straying from the current topic.
 * Only morphs question types whose `correct_answer_text` is guaranteed to be a full English sentence
 * (never Vietnamese multiple-choice translations like "con voi").
 */
export function morphCandidateForWeakSkill(
  candidate: PoolQuestionCandidate,
  weakAxis: MasterySkillAxis,
): PoolQuestionCandidate | null {
  if (!MORPHABLE_ENGLISH_TYPES.has(candidate.question_type)) return null;
  const text = (candidate.correct_answer_text ?? candidate.answers[0]?.answer_text ?? '').trim();
  if (!text) return null;
  if (weakAxis === 'speaking' && candidate.question_type !== 'speaking') {
    if (!isCleanEnglishSentence(text, 3, 12)) return null;
    return {
      ...candidate,
      morphed_from_type: candidate.question_type,
      question_type: 'speaking',
      skill: 'speaking',
      question_text: text,
      answers: [],
      word_bank: [],
    };
  }
  if (weakAxis === 'grammar' && candidate.question_type !== 'word_order') {
    if (!isCleanEnglishSentence(text, 4, 12)) return null;
    return {
      ...candidate,
      morphed_from_type: candidate.question_type,
      question_type: 'word_order',
      skill: 'grammar',
      question_text: 'Sắp xếp các từ sau thành câu đúng',
      answers: [],
      word_bank: deterministicWordBank(text, candidate.id),
    };
  }
  return null;
}

function rankWeakSkills(mastery: StageMasterySummary): SkillMasteryMetric[] {
  const mildErr = MODEL_WEIGHTS.policy.mildErrorPct;
  const hlrThreshold = MODEL_WEIGHTS.hlr.reviewThreshold;
  return mastery.skills
    .filter((s) =>
      (s.evidence_count > 0 && s.score < s.threshold)
      || s.error_rate_pct >= mildErr
      || s.wrong_count >= 2
      || s.slow_count >= 2
      || (s.hlr_min_recall != null && s.hlr_min_recall < hlrThreshold)
      || (mastery.completed_lessons >= BASELINE_CYCLE_LESSONS && s.evidence_count < s.min_evidence),
    )
    .sort((a, b) => {
      const aHlrUrgency = a.hlr_min_recall != null && a.hlr_min_recall < hlrThreshold ? (1 - a.hlr_min_recall) * 35 : 0;
      const bHlrUrgency = b.hlr_min_recall != null && b.hlr_min_recall < hlrThreshold ? (1 - b.hlr_min_recall) * 35 : 0;
      const aStruggle =
        a.error_rate_pct * 1.5
        + (a.evidence_count > 0 && a.score < a.threshold ? 45 : 0)
        + a.wrong_count * 6
        + a.slow_count * 5
        + aHlrUrgency
        - a.score * 0.4;
      const bStruggle =
        b.error_rate_pct * 1.5
        + (b.evidence_count > 0 && b.score < b.threshold ? 45 : 0)
        + b.wrong_count * 6
        + b.slow_count * 5
        + bHlrUrgency
        - b.score * 0.4;
      return bStruggle - aStruggle || a.evidence_count - b.evidence_count;
    });
}

/**
 * Deterministic fallback decision when the closed-set AI Decision model is
 * unavailable or returns below `MIN_STEERING_CONFIDENCE` (0.60).
 * Enforces the 3-lesson diagnostic baseline (`completed_lessons < 3` -> `standard_balanced`).
 */
export function deriveHeuristicSteeringDecision(
  mastery: StageMasterySummary,
): AdaptiveSteeringDecision {
  if (mastery.completed_lessons < BASELINE_CYCLE_LESSONS) {
    return {
      source: 'heuristic_fallback',
      steering_mode: 'standard_balanced',
      primary_focus_skill: 'balanced',
      difficulty_band: 'grade_level',
      focus_grammar_point: null,
      confidence: 1,
    };
  }

  const weakSkills = rankWeakSkills(mastery);
  if (weakSkills.length > 0) {
    const top = weakSkills[0];
    const severe =
      (top.evidence_count > 0 && top.score < 55)
      || top.error_rate_pct >= 30
      || top.wrong_count >= 3;
    return {
      source: 'heuristic_fallback',
      steering_mode: severe ? 'remediate_foundation' : 'reinforce_weakness',
      primary_focus_skill: top.skill,
      difficulty_band: severe ? 'easy_scaffolding' : 'grade_level',
      focus_grammar_point: mastery.struggle_grammar_points[0] ?? null,
      confidence: 1,
    };
  }

  return {
    source: 'heuristic_fallback',
    steering_mode: 'standard_balanced',
    primary_focus_skill: 'balanced',
    difficulty_band: 'grade_level',
    focus_grammar_point: null,
    confidence: 1,
  };
}

/**
 * Selects a deterministic, skill-balanced core of `coreCount` (default 7) canonical lesson questions.
 * Pass A guarantees 1 representative per distinct MasterySkillAxis present in the lesson (all 5 skills),
 * Pass B preserves distinct question formats (e.g. both `listening` and `listen_choice`),
 * and Pass C fills remaining slots in canonical sort order.
 */
export function selectBalancedCore<T extends { id: number; skill?: QuestionSkill | null; question_type: QuestionType; difficulty_level?: number | null; sort_order: number }>(
  lessonQuestions: T[],
  coreCount = CORE_LESSON_SIZE,
): T[] {
  if (lessonQuestions.length <= coreCount) return [...lessonQuestions];

  const sorted = [...lessonQuestions].sort(
    (a, b) =>
      scaffoldingTier(a.question_type) - scaffoldingTier(b.question_type)
      || Number(a.difficulty_level ?? 2) - Number(b.difficulty_level ?? 2)
      || a.sort_order - b.sort_order
      || a.id - b.id,
  );

  const picked: T[] = [];
  const pickedIds = new Set<number>();
  const coveredAxes = new Set<MasterySkillAxis>();
  const coveredTypes = new Set<QuestionType>();

  // Pass A: 1 question per distinct skill axis
  for (const q of sorted) {
    if (picked.length >= coreCount) break;
    const axis = toMasteryAxis(q.skill ?? null, q.question_type);
    if (coveredAxes.has(axis)) continue;
    coveredAxes.add(axis);
    coveredTypes.add(q.question_type);
    picked.push(q);
    pickedIds.add(q.id);
  }

  // Pass B: preserve uncovered interactive formats (e.g. listening vs listen_choice, word_order vs fill_choice)
  for (const q of sorted) {
    if (picked.length >= coreCount) break;
    if (pickedIds.has(q.id) || coveredTypes.has(q.question_type)) continue;
    coveredTypes.add(q.question_type);
    picked.push(q);
    pickedIds.add(q.id);
  }

  // Pass C: fill remaining slots in canonical sort order
  const byCanonicalOrder = [...lessonQuestions].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  for (const q of byCanonicalOrder) {
    if (picked.length >= coreCount) break;
    if (pickedIds.has(q.id)) continue;
    picked.push(q);
    pickedIds.add(q.id);
  }

  return picked;
}

export interface CycleSupplementPlan {
  slotsPerLesson: number;
  cycleBudget: number;
  cyclePosition: number;
  /** Per-skill total slot budget allocated across the full 3-lesson cycle (each 1..3, total 0..9). */
  cycleTotalsBySkill: Map<MasterySkillAxis, number>;
  /** Per-skill slots scheduled specifically for THIS lesson (`cyclePosition` in 0..2). */
  slotQuotas: Map<MasterySkillAxis, number>;
  /** Full 3-lesson distribution schedule [lesson+1, lesson+2, lesson+3] for transparency/testing. */
  lessonSchedule: Array<Map<MasterySkillAxis, number>>;
}

/**
 * Classifies one weak skill's cycle slot budget across the next 3 lessons:
 * - Slightly weak (gap <= 12 & err < 30%) -> 1 slot across 3 lessons (added to only 1 of the 3 lessons)
 * - Moderately weak (gap 13..25 or err 30..59%) -> 2 slots across 3 lessons (spread into 2 lessons)
 * - Severely weak (gap > 25 or err >= 60%) -> 3 slots across 3 lessons (1 slot in every lesson)
 */
export function computeSkillCycleSlots(metric: SkillMasteryMetric): 1 | 2 | 3 {
  const { severeErrorPct, moderateErrorPct, severeGapPts, moderateGapPts } = MODEL_WEIGHTS.policy;
  const gap = metric.evidence_count > 0 ? Math.max(0, metric.threshold - metric.score) : 0;
  const err = metric.error_rate_pct;
  if (gap > severeGapPts || err >= severeErrorPct) return 3;
  if (gap >= moderateGapPts || err >= moderateErrorPct) return 2;
  return 1;
}

/**
 * Computes the 9-slot 3-lesson cycle supplement plan for up to the Top 3 weak skills below standard:
 * - Each of the Top 3 weak skills receives 1 (slightly weak), 2 (moderately weak), or 3 (severely weak)
 *   slots across the ENTIRE 3-lesson cycle -> total cycle budget is naturally 0..9 slots (max 3x3 = 9).
 * - Slots are distributed via balanced rolling round-robin across the 3 upcoming lessons
 *   so every lesson receives 0..3 supplements on top of the 7 core questions (total 7..10),
 *   and no single skill ever gets spammed more than once in the same lesson.
 */
export function computeCycleSupplementPlan(input: {
  weakSkillsToTarget: MasterySkillAxis[];
  mastery: StageMasterySummary;
  lessonSortOrder?: number;
}): CycleSupplementPlan {
  const { weakSkillsToTarget, mastery } = input;
  const cyclePosition = Math.max(
    0,
    ((input.lessonSortOrder ?? mastery.completed_lessons + 1) - 1) % CYCLE_DISTRIBUTION_LESSONS,
  );
  const cycleTotalsBySkill = new Map<MasterySkillAxis, number>();
  const lessonSchedule: Array<Map<MasterySkillAxis, number>> = [
    new Map(),
    new Map(),
    new Map(),
  ];

  const topSkills = weakSkillsToTarget.slice(0, 3);
  if (topSkills.length === 0) {
    return {
      slotsPerLesson: 0,
      cycleBudget: 0,
      cyclePosition,
      cycleTotalsBySkill,
      slotQuotas: new Map(),
      lessonSchedule,
    };
  }

  const skillBudgets = topSkills
    .map((axis) => {
      const metric = mastery.skills.find((s) => s.skill === axis);
      const slots: 1 | 2 | 3 = metric ? computeSkillCycleSlots(metric) : 1;
      return { axis, slots };
    })
    // Place heavier skills (3, then 2, then 1) first so rolling placement stays perfectly balanced
    .sort((a, b) => b.slots - a.slots);

  let cycleBudget = 0;
  let cursor = 0;
  for (const { axis, slots } of skillBudgets) {
    cycleTotalsBySkill.set(axis, slots);
    cycleBudget += slots;
    for (let k = 0; k < slots; k += 1) {
      const targetPos = (cursor + k) % CYCLE_DISTRIBUTION_LESSONS;
      const bucket = lessonSchedule[targetPos];
      bucket.set(axis, (bucket.get(axis) ?? 0) + 1);
    }
    cursor = (cursor + slots) % CYCLE_DISTRIBUTION_LESSONS;
  }

  const slotQuotas = new Map(lessonSchedule[cyclePosition]);
  let slotsPerLesson = 0;
  for (const count of slotQuotas.values()) slotsPerLesson += count;
  slotsPerLesson = Math.min(MAX_WEAK_SLOTS_PER_LESSON, slotsPerLesson);

  return {
    slotsPerLesson,
    cycleBudget,
    cyclePosition,
    cycleTotalsBySkill,
    slotQuotas,
    lessonSchedule,
  };
}

/**
 * Flexible Lesson Composer (7 Balanced Core + 0..3 Proportional Cycle Supplements -> 7–10 Questions):
 * - First 3 lessons of each stage (`completed_lessons < 3`) serve as the diagnostic baseline
 *   (7 balanced core questions covering all 5 skills) to gather reliable per-skill BKT/error metrics.
 * - Strong learners with no skill gaps stay on concise 7-question balanced lessons (`0/7`).
 * - After 3 lessons, learners with weak skills or HLR-due items receive +1, +2, or +3 targeted
 *   supplements on top of the 7 core items (total 8, 9, or 10 questions), allocated proportionally
 *   across the next 3 lessons (`3`, `6`, or `9` supplement budget per 3-lesson cycle):
 *   1) Mild 1-skill gap / BKT hesitation / HLR forgetting review -> +1/lesson (`0/8`).
 *   2) 2 moderate weak skills (e.g. 20% + 20%) or moderate 1-skill -> +2/lesson (`0/9`, e.g. 1+1 per lesson).
 *   3) Severe weakness (>= 60% or dual severe) -> +3/lesson (`0/10`, capped strictly at 10).
 * - 100% deterministic: exiting and reopening the same lesson always serves the exact same questions.
 */
export function composeAdaptiveLesson(input: {
  lessonTopic: string;
  lessonSortOrder?: number;
  lessonQuestions: PoolQuestionCandidate[];
  stagePool: PoolQuestionCandidate[];
  mastery: StageMasterySummary;
  recentCorrectIds?: Set<number>;
  recentMissedIds?: Set<number>;
  wrongCountByQuestionId?: Map<number, number>;
  slowQuestionIds?: Set<number>;
  hlrMap?: Map<number, HlrItemState>;
  nlpErrorTags?: AggregatedErrorTag[];
  aiDecision?: AdaptiveSteeringDecision | null;
}): {
  questions: PoolQuestionCandidate[];
  briefing: LessonBriefing;
} {
  const { lessonQuestions, stagePool, mastery } = input;
  const recentCorrectIds = input.recentCorrectIds ?? new Set<number>();
  const recentMissedIds = input.recentMissedIds ?? new Set<number>();
  const wrongCountByQuestionId = input.wrongCountByQuestionId ?? new Map<number, number>();
  const slowQuestionIds = input.slowQuestionIds ?? new Set<number>();
  const hlrMap = input.hlrMap ?? new Map<number, HlrItemState>();
  const nlpErrorTags = input.nlpErrorTags ?? mastery.nlp_error_tags ?? [];

  if (lessonQuestions.length === 0) {
    const briefing = buildLessonBriefing(input.lessonTopic, mastery.cefr_level, [], 'standard', [], mastery);
    return { questions: [], briefing };
  }

  const coreQuestions = selectBalancedCore(lessonQuestions, CORE_LESSON_SIZE);
  const heuristicDecision = deriveHeuristicSteeringDecision(mastery);

  // Rule 1: First 3 lessons of each stage are the diagnostic baseline -> 7 balanced core questions (`0/7`)
  if (mastery.completed_lessons < BASELINE_CYCLE_LESSONS) {
    const ordered = orderWithScaffoldingAndInterleaving(coreQuestions);
    const briefing = buildLessonBriefing(
      input.lessonTopic,
      mastery.cefr_level,
      ordered,
      'standard',
      [],
      mastery,
      { source: 'heuristic_fallback', steering_mode: 'standard_balanced' },
    );
    return { questions: ordered, briefing };
  }

  const rankedWeakMetrics = rankWeakSkills(mastery);
  const psychometricWeakSkills = rankedWeakMetrics.slice(0, 3).map((s) => s.skill);

  // Confidence Gate: only trust AI decision when confidence >= MIN_STEERING_CONFIDENCE
  const trustedAiDecision = input.aiDecision && input.aiDecision.confidence >= MIN_STEERING_CONFIDENCE
    ? input.aiDecision
    : null;

  // Hard Pedagogical Guardrail: never let AI choose standard_balanced when clear psychometric gaps exist
  const effectiveDecision: AdaptiveSteeringDecision =
    trustedAiDecision && !(psychometricWeakSkills.length > 0 && trustedAiDecision.steering_mode === 'standard_balanced')
      ? trustedAiDecision
      : heuristicDecision;

  const decisionMeta = {
    source: effectiveDecision.source,
    steering_mode: effectiveDecision.steering_mode,
  };

  const weakSkillsToTarget: MasterySkillAxis[] = [];
  const wantsWeakTargeting =
    psychometricWeakSkills.length > 0
    || effectiveDecision.steering_mode === 'remediate_foundation'
    || effectiveDecision.steering_mode === 'reinforce_weakness';

  if (wantsWeakTargeting) {
    if (
      effectiveDecision.primary_focus_skill !== 'balanced'
      && (MASTERY_SKILL_AXES as readonly string[]).includes(effectiveDecision.primary_focus_skill)
    ) {
      weakSkillsToTarget.push(effectiveDecision.primary_focus_skill as MasterySkillAxis);
    }
    for (const s of psychometricWeakSkills) {
      if (weakSkillsToTarget.length >= 3) break;
      if (!weakSkillsToTarget.includes(s)) weakSkillsToTarget.push(s);
    }
  }

  // Standard concise 7-question lesson when learner is strong across all 5 skills (`0/7`)
  if (weakSkillsToTarget.length === 0) {
    const ordered = orderWithScaffoldingAndInterleaving(coreQuestions);
    const briefing = buildLessonBriefing(
      input.lessonTopic,
      mastery.cefr_level,
      ordered,
      'standard',
      [],
      mastery,
      decisionMeta,
    );
    return { questions: ordered, briefing };
  }

  // Targeted Supplementation: 7 core questions + 0..3 cycle-distributed supplements (9-slot 3-lesson budget -> total 7..10)
  const plan = computeCycleSupplementPlan({
    weakSkillsToTarget,
    mastery,
    lessonSortOrder: input.lessonSortOrder,
  });
  const hasDueHlr = Array.from(hlrMap.values()).some((st) => st.needsReview);
  const maxSupplementSlots = Math.min(
    MAX_LESSON_SIZE - coreQuestions.length,
    plan.slotsPerLesson === 0 && hasDueHlr ? 1 : plan.slotsPerLesson,
  );
  const slotQuotas = new Map(plan.slotQuotas);
  if (plan.slotsPerLesson === 0 && hasDueHlr && weakSkillsToTarget[0]) {
    slotQuotas.set(weakSkillsToTarget[0], 1);
  }

  // If this specific lesson in the 3-lesson cycle has 0 assigned slots (e.g. a slightly-weak +1
  // skill was already placed on an earlier lesson of the cycle) and no HLR item is due, keep it at 7 core!
  if (maxSupplementSlots === 0) {
    const ordered = orderWithScaffoldingAndInterleaving(coreQuestions);
    const briefing = buildLessonBriefing(
      input.lessonTopic,
      mastery.cefr_level,
      ordered,
      'standard',
      [],
      mastery,
      decisionMeta,
    );
    return { questions: ordered, briefing };
  }

  const struggleGrammarSet = new Set(mastery.struggle_grammar_points.map((g) => g.toLowerCase()));
  const aiFocusGrammarLower = effectiveDecision.focus_grammar_point?.trim().toLowerCase() ?? null;
  if (aiFocusGrammarLower) struggleGrammarSet.add(aiFocusGrammarLower);
  const struggleTopicSet = new Set(mastery.struggle_topics.map((t) => t.toLowerCase()));

  const primaryAxis = weakSkillsToTarget[0];
  const primaryMetric = mastery.skills.find((s) => s.skill === primaryAxis);

  const preferLowerDiff =
    effectiveDecision.difficulty_band === 'easy_scaffolding'
    || (primaryMetric?.score ?? 60) < 55
    || (primaryMetric?.error_rate_pct ?? 0) >= 30;

  const scoreCandidate = (q: PoolQuestionCandidate, targetAxis: MasterySkillAxis): number => {
    const axis = toMasteryAxis(q.skill, q.question_type);
    let score = axis === targetAxis ? 40 : 15;

    const qGp = q.grammar_point?.trim().toLowerCase() ?? '';
    if (qGp && aiFocusGrammarLower && qGp === aiFocusGrammarLower) {
      score += 30;
    } else if (qGp && struggleGrammarSet.has(qGp)) {
      score += 24;
    }
    if (q.topic && struggleTopicSet.has(q.topic.trim().toLowerCase())) {
      score += 14;
    }

    const wrongCnt = wrongCountByQuestionId.get(q.id) ?? (recentMissedIds.has(q.id) ? 1 : 0);
    if (wrongCnt > 0) score += Math.min(24, wrongCnt * 10);
    if (slowQuestionIds.has(q.id)) score += 16;

    // BKT + HLR joint adaptive priority: solves the same-day Δ≈0 blind spot AND surfaces
    // items whose Half-Life Regression retention probability p = 2^(-Δ/h) dropped below 0.50.
    const hlrState = hlrMap.get(q.id);
    const axisBkt = mastery.skills.find((s) => s.skill === axis)?.bkt_mastery ?? 0.5;
    if (hlrState) {
      const jointPriority = combinedAdaptivePriority(axisBkt, hlrState.recallProb);
      score += Math.round(jointPriority * 22);
      if (hlrState.needsReview) score += 26;
    } else if (!recentCorrectIds.has(q.id)) {
      score += 12; // Prefer unseen fresh items over already fluent ones
    }

    score += preferLowerDiff
      ? (6 - q.difficulty_level) * 3 // Shorter, easier items first to rebuild confidence
      : q.difficulty_level * 1.5;
    return score;
  };

  // Start with the 7 balanced core questions (preserving all 5 skills), then ADD 1..3 supplements!
  const nativeIdSet = new Set(lessonQuestions.map((q) => q.id));
  const coreIdSet = new Set(coreQuestions.map((q) => q.id));
  const selectedIds = new Set<number>(coreIdSet);
  const supplements: PoolQuestionCandidate[] = [];

  // Build external + unused-lesson supplement pool (never duplicating any of the 7 core questions)
  const supplementPoolById = new Map<number, PoolQuestionCandidate>();
  for (const q of stagePool) {
    if (!coreIdSet.has(q.id)) supplementPoolById.set(q.id, q);
  }
  for (const q of lessonQuestions) {
    if (!coreIdSet.has(q.id) && !supplementPoolById.has(q.id)) supplementPoolById.set(q.id, q);
  }
  const supplementPool = Array.from(supplementPoolById.values());

  // Dynamic Format Morphing check: reserve 1 supplement slot for on-the-fly format morphing when
  // Speaking or Grammar (WORD_ORDER / severe grammar) has an assigned slot in THIS lesson.
  const topNlpTag = nlpErrorTags[0]?.tag ?? null;
  const morphTargetAxis: MasterySkillAxis | null =
    topNlpTag === 'WORD_ORDER'
      ? 'grammar'
      : primaryAxis === 'speaking' || (primaryAxis === 'grammar' && (primaryMetric?.error_rate_pct ?? 0) >= 50)
        ? primaryAxis
        : null;

  let morphedCandidate: PoolQuestionCandidate | null = null;
  if (morphTargetAxis && (slotQuotas.get(morphTargetAxis) ?? 0) >= 1 && maxSupplementSlots >= 1) {
    // Prefer morphing an unused sentence from the current lesson first (keeps topic 100% cohesive!),
    // falling back to an eligible low-difficulty sentence in the stage pool.
    const unusedLessonItems = lessonQuestions
      .filter((q) => !coreIdSet.has(q.id) && q.difficulty_level <= 3)
      .sort((a, b) => a.difficulty_level - b.difficulty_level || a.id - b.id);
    const morphCandidates = [
      ...unusedLessonItems,
      ...supplementPool
        .filter((q) => !nativeIdSet.has(q.id) && q.difficulty_level <= 3)
        .sort((a, b) => a.difficulty_level - b.difficulty_level || a.id - b.id),
    ];
    for (const src of morphCandidates) {
      const morphed = morphCandidateForWeakSkill(src, morphTargetAxis);
      if (morphed) {
        morphedCandidate = morphed;
        break;
      }
    }
  }

  // If we prepared a morphed item for a targeted axis, count it toward that axis's quota cleanly
  if (morphedCandidate && morphTargetAxis) {
    supplements.push(morphedCandidate);
    selectedIds.add(morphedCandidate.id);
    const curQuota = slotQuotas.get(morphTargetAxis) ?? 0;
    if (curQuota > 0) slotQuotas.set(morphTargetAxis, curQuota - 1);
  }

  const pickForAxis = (axis: MasterySkillAxis, quota: number) => {
    let added = 0;
    const rankedMatches = supplementPool
      .filter((q) => !selectedIds.has(q.id) && toMasteryAxis(q.skill, q.question_type) === axis)
      .sort((a, b) => {
        const aScore = scoreCandidate(a, axis);
        const bScore = scoreCandidate(b, axis);
        return bScore - aScore || a.id - b.id;
      });

    for (const q of rankedMatches) {
      if (added >= quota || supplements.length >= maxSupplementSlots) break;
      supplements.push(q);
      selectedIds.add(q.id);
      added += 1;
    }
  };

  // Fill exact cycle-assigned weak-skill quotas for this lesson (0..3 supplements, max 1 per skill/lesson)
  for (const [axis, quota] of slotQuotas.entries()) {
    if (quota > 0) pickForAxis(axis, quota);
  }

  const combined = [...coreQuestions, ...supplements].slice(0, MAX_LESSON_SIZE);
  const annotated = combined.map((q): PoolQuestionCandidate => {
    const hlrState = hlrMap.get(q.id);
    if (!nativeIdSet.has(q.id) && hlrState?.needsReview) {
      return {
        ...q,
        adaptive_tag: 'hlr_review',
        review_recall_pct: Math.round(hlrState.recallProb * 100),
      };
    }
    return q;
  });

  const ordered = orderWithScaffoldingAndInterleaving(annotated);
  const briefing = buildLessonBriefing(
    input.lessonTopic,
    mastery.cefr_level,
    ordered,
    'targeted',
    weakSkillsToTarget,
    mastery,
    decisionMeta,
  );
  return { questions: ordered, briefing };
}
