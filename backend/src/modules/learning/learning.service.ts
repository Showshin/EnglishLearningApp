import { alignWords } from '../speech/speech.practice';
import { MAX_TRANSCRIPT_CHARS } from '../speech/speech.validation';
import { HttpError } from '../../middleware/error-handler';
import { env } from '../../config/env';
import { enqueue as enqueueReviewItem } from '../analytics/review.repository';
import { normalizeEnglishText } from '../../utils/english-text';
import * as repo from './learning.repository';
import * as gamificationRepo from '../gamification/gamification.repository';
import { levelForXp } from '../gamification/gamification.levels';
import { cefrIndex } from '../placement/placement.cat';
import { getLatestCompletedPlacement, getUserProfile } from '../placement/placement.repository';
import type { PlacementSkillBucket, UserLearningProfile } from '../placement/placement.types';
import {
  assertStageUnlocked,
  getStageTestSummariesForUser,
  getUserStageStatusMap,
} from '../stage-tests/stage-tests.service';
import type { CefrLevel, QuestionSkill } from '../stage-tests/stage-tests.types';
import {
  type AdaptiveSteeringDecision,
} from '../ai/ai.decisions';
import {
  CORE_LESSON_SIZE,
  composeAdaptiveLesson,
  computeStageMastery,
  deriveHeuristicSteeringDecision,
  isSlowAttempt,
  selectBalancedCore,
  type MasteryAttemptSample,
  type PoolQuestionCandidate,
  type StageMasterySummary,
} from './adaptive-mastery';
import { computeHlrItemMap, MODEL_WEIGHTS } from './knowledge-tracing';
import { diagnoseSubmittedError } from './error-diagnosis';
import type {
  Answer,
  CheckAnswerInput,
  CheckAnswerResult,
  CompleteLessonInput,
  CompleteLessonResult,
  Lesson,
  LessonQuestionsPayload,
  LessonState,
  Question,
  QuestionRow,
  Stage,
  StagePersonalizationBadge,
  StageWithLessons,
  SubmittedAnswer,
} from './learning.types';

function isPerfectlyCompleted(progress: { status: string; score: number | null }): boolean {
  return progress.status === 'completed' && Number(progress.score) === 100;
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (!raw) return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * The roadmap follows the learner's frontier — the slot right after the furthest
 * lesson they finished — so newly added content behind the frontier stays `available`
 * while future steps remain behind the Fog of War (`locked`) until reached.
 */
export function buildLessonStates(
  orderedLessonIds: number[],
  completedLessonIds: Set<number>,
): Map<number, LessonState> {
  let frontier = 0;
  orderedLessonIds.forEach((lessonId, index) => {
    if (completedLessonIds.has(lessonId)) frontier = Math.max(frontier, index + 1);
  });

  const states = new Map<number, LessonState>();
  orderedLessonIds.forEach((lessonId, index) => {
    if (completedLessonIds.has(lessonId)) {
      states.set(lessonId, { status: 'completed', score: null });
    } else if (index === frontier) {
      states.set(lessonId, { status: 'unlocked', score: null });
    } else if (index < frontier) {
      states.set(lessonId, { status: 'available', score: null });
    } else {
      states.set(lessonId, { status: 'locked', score: null });
    }
  });
  return states;
}

/**
 * Applies stage-gate locking on top of lesson states:
 * - Any lesson in a locked stage stays `locked`.
 * - If a learner jumped to a higher stage via Placement Test, unplayed lessons in
 *   skipped lower stages stay `available` (optional review), and the placed stage's
 *   first uncompleted lesson becomes the single `unlocked` active step.
 */
export function applyStageGating(
  states: Map<number, LessonState>,
  lessons: Array<{ id: number; stage_id: number }>,
  unlockedStageIds: Set<number>,
  completedStageIds?: Set<number>,
): Map<number, LessonState> {
  const gated = new Map<number, LessonState>();
  const lessonsByStage = new Map<number, Array<{ id: number; stage_id: number }>>();
  const hasActiveAheadStage = Array.from(unlockedStageIds).some(
    (sid) => !(completedStageIds?.has(sid) ?? false),
  );

  for (const lesson of lessons) {
    const sid = Number(lesson.stage_id);
    const list = lessonsByStage.get(sid) ?? [];
    list.push(lesson);
    lessonsByStage.set(sid, list);

    if (!unlockedStageIds.has(sid)) {
      gated.set(lesson.id, { status: 'locked', score: null });
    } else {
      const base = states.get(lesson.id) ?? { status: 'locked', score: null };
      if (hasActiveAheadStage && completedStageIds?.has(sid) && base.status !== 'completed') {
        gated.set(lesson.id, { status: 'available', score: null });
      } else {
        gated.set(lesson.id, base);
      }
    }
  }

  // Ensure every active unlocked stage has a clear frontier entry point (supports Placement skip-ahead)
  for (const [sid, stageLessons] of lessonsByStage.entries()) {
    if (!unlockedStageIds.has(sid) || stageLessons.length === 0) continue;
    if (hasActiveAheadStage && completedStageIds?.has(sid)) continue;
    const hasOpenOrDone = stageLessons.some((l) => {
      const st = gated.get(l.id)?.status;
      return st === 'unlocked' || st === 'completed';
    });
    if (!hasOpenOrDone) {
      gated.set(stageLessons[0].id, { status: 'unlocked', score: null });
    } else {
      let lastCompletedIdx = -1;
      stageLessons.forEach((l, idx) => {
        if (gated.get(l.id)?.status === 'completed') lastCompletedIdx = idx;
      });
      if (lastCompletedIdx >= 0 && lastCompletedIdx + 1 < stageLessons.length) {
        const nextInStage = stageLessons[lastCompletedIdx + 1];
        if (gated.get(nextInStage.id)?.status === 'locked') {
          gated.set(nextInStage.id, { status: 'unlocked', score: null });
        }
      }
    }
  }

  return gated;
}

/**
 * Computes real multi-skill mastery for every stage (or a single stage) by combining:
 * 1) First-try lesson attempts (including Speaking!),
 * 2) Stage Gate Test item outcomes,
 * 3) Placement Test initial diagnostic seed (for the diagnosed CEFR band),
 * 4) Recent AI conversation tutor error feedback (`ai_feedback`) — closing the feedback loop.
 */
export async function getStageMasteryMapForUser(
  userId: number,
  targetStageId?: number,
  prefetchedAttemptRows?: repo.RawAttemptMasteryRow[],
  unlockedStageIds?: Set<number>,
): Promise<Map<number, StageMasterySummary>> {
  const [stageRows, lessonRows, progressRows, attemptRows, stageTestRows, aiErrors, profile, latestPlacement] =
    await Promise.all([
      repo.getAllStages(),
      repo.getPlayableLessons(targetStageId),
      repo.getUserProgress(userId),
      prefetchedAttemptRows ? Promise.resolve(prefetchedAttemptRows) : repo.getUserAttemptSamples(userId, targetStageId),
      repo.getSubmittedStageTestAttempts(userId, targetStageId),
      repo.getRecentAiFeedbackErrors(userId),
      getUserProfile(userId),
      getLatestCompletedPlacement(userId),
    ]);

  const completedIds = new Set(progressRows.filter(isPerfectlyCompleted).map((p) => Number(p.lesson_id)));
  const placementSeeds = latestPlacement
    ? safeParseJson<PlacementSkillBucket[]>(latestPlacement.skill_breakdown_json, [])
    : [];
  const placementCefr = latestPlacement?.assigned_cefr ?? null;

  const attemptsByStage = new Map<number, MasteryAttemptSample[]>();
  for (const row of attemptRows) {
    const sid = Number(row.stage_id);
    const list = attemptsByStage.get(sid) ?? [];
    list.push({
      question_id: Number(row.question_id),
      lesson_id: row.lesson_id !== null && row.lesson_id !== undefined ? Number(row.lesson_id) : null,
      skill: row.skill,
      question_type: row.question_type,
      topic: row.topic ?? null,
      grammar_point: row.grammar_point ?? null,
      difficulty_level: Number(row.difficulty_level || 2),
      submitted_answer: row.submitted_answer ?? null,
      correct_answer_text: row.correct_answer_text ?? null,
      is_correct: row.is_correct === true || row.is_correct === 1,
      response_time_ms: row.response_time_ms !== null && row.response_time_ms !== undefined
        ? Number(row.response_time_ms)
        : null,
      created_at_ms: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
      source: 'lesson',
    });
    attemptsByStage.set(sid, list);
  }

  for (const stAttempt of stageTestRows) {
    const sid = Number(stAttempt.stage_id);
    const items = safeParseJson<Array<{
      question_id: number;
      skill: string;
      question_type: string;
      difficulty_level?: number;
      is_correct: boolean;
    }>>(stAttempt.answers_json, []);
    const ts = stAttempt.submitted_at ? new Date(stAttempt.submitted_at).getTime() : Date.now();
    const list = attemptsByStage.get(sid) ?? [];
    for (const item of items) {
      list.push({
        question_id: Number(item.question_id),
        skill: item.skill,
        question_type: item.question_type,
        difficulty_level: Number(item.difficulty_level || 3),
        is_correct: Boolean(item.is_correct),
        created_at_ms: ts,
        source: 'stage_test',
      });
    }
    attemptsByStage.set(sid, list);
  }

  const aiFeedbackErrors = aiErrors.map((e) => ({
    feedback_type: e.feedback_type,
    count: Number(e.cnt || 0),
  }));

  const lessonsByStage = new Map<number, number[]>();
  for (const l of lessonRows) {
    const sid = Number(l.stage_id);
    const list = lessonsByStage.get(sid) ?? [];
    list.push(Number(l.id));
    lessonsByStage.set(sid, list);
  }

  const result = new Map<number, StageMasterySummary>();
  const targetStages = targetStageId !== undefined
    ? stageRows.filter((s) => Number(s.id) === targetStageId)
    : unlockedStageIds
      ? stageRows.filter((s) => unlockedStageIds.has(Number(s.id)))
      : stageRows;

  // Cross-Stage Carryover: when computing all stages in order, carry forward
  // the previous stage's final skill scores as soft prior if the next stage has
  // no placement seed override, so unmet weaknesses (e.g. Speaking) don't vanish.
  let previousStageSeeds: Array<{ skill: string; accuracy_pct: number; total: number }> | undefined;

  for (const stage of targetStages) {
    const sid = Number(stage.id);
    const stageCefr = (stage.cefr_level || 'A1') as CefrLevel;
    const stageLessonIds = lessonsByStage.get(sid) ?? [];
    const completedInStage = stageLessonIds.filter((lid) => completedIds.has(lid)).length;

    const effectiveSeeds =
      placementCefr && cefrIndex(placementCefr) >= cefrIndex(stageCefr)
        ? placementSeeds
        : previousStageSeeds;

    const summary = computeStageMastery({
      stageId: sid,
      cefrLevel: stageCefr,
      completedLessons: completedInStage,
      totalLessons: stageLessonIds.length,
      attempts: attemptsByStage.get(sid) ?? [],
      placementSeeds: effectiveSeeds,
      aiFeedbackErrors,
      focusSkills: profile.focus_skills,
    });
    result.set(sid, summary);

    // Prepare carryover prior for the immediately following stage
    const testedSkills = summary.skills.filter((s) => s.evidence_count > 0);
    if (testedSkills.length > 0) {
      previousStageSeeds = testedSkills.map((s) => ({
        skill: s.skill === 'reading_writing' ? 'reading' : s.skill,
        accuracy_pct: s.score,
        total: Math.min(3, s.evidence_count),
      }));
    }
  }

  return result;
}

/** Reads the curriculum order, stage unlocks and the learner's completions in one go. */
async function loadLessonStates(userId: number): Promise<Map<number, LessonState>> {
  const [playableLessons, progressRows, stageStatuses] = await Promise.all([
    repo.getPlayableLessons(),
    repo.getUserProgress(userId),
    getUserStageStatusMap(userId),
  ]);
  const completedIds = new Set(
    progressRows.filter(isPerfectlyCompleted).map((p) => p.lesson_id),
  );
  const unlockedStageIds = new Set<number>();
  const completedStageIds = new Set<number>();
  for (const [stageId, info] of stageStatuses.entries()) {
    if (info.status !== 'locked') unlockedStageIds.add(stageId);
    if (info.status === 'completed') completedStageIds.add(stageId);
  }
  const baseStates = buildLessonStates(
    playableLessons.map((l) => l.id),
    completedIds,
  );
  return applyStageGating(baseStates, playableLessons, unlockedStageIds, completedStageIds);
}

export async function getStages(): Promise<Stage[]> {
  const rows = await repo.getAllStages();
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    title: r.title,
    description: r.description,
    cefr_level: r.cefr_level ?? 'A1',
    can_do_vi: r.can_do_vi ?? null,
    can_do_en: r.can_do_en ?? null,
    theme_key: r.theme_key,
    accent_color: r.accent_color,
    sort_order: r.sort_order,
    lesson_count: Number(r.lesson_count),
    question_count: Number(r.question_count),
  }));
}

export async function getStageById(stageId: number): Promise<Stage> {
  const row = await repo.getStageById(stageId);
  if (!row) throw new HttpError(404, 'Stage not found.');
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    cefr_level: row.cefr_level ?? 'A1',
    can_do_vi: row.can_do_vi ?? null,
    can_do_en: row.can_do_en ?? null,
    theme_key: row.theme_key,
    accent_color: row.accent_color,
    sort_order: row.sort_order,
    lesson_count: Number(row.lesson_count),
    question_count: Number(row.question_count),
  };
}

export async function getLessonsByStage(
  stageId: number,
  userId: number,
): Promise<Lesson[]> {
  const stage = await repo.getStageById(stageId);
  if (!stage) throw new HttpError(404, 'Stage not found.');
  await assertStageUnlocked(userId, stageId);

  const [lessonRows, states] = await Promise.all([
    repo.getPlayableLessons(stageId),
    loadLessonStates(userId),
  ]);

  const lessons: Lesson[] = [];
  for (const l of lessonRows) {
    const state = states.get(l.id) ?? { status: 'locked' as const, score: null };

    lessons.push({
      id: l.id,
      stage_id: l.stage_id,
      code: l.code,
      title: l.title,
      topic: l.topic,
      sort_order: l.sort_order,
      state,
      total_questions: Number(l.question_count),
    });
  }

  return lessons;
}

export async function getLessonDetail(lessonId: number, userId: number): Promise<Lesson> {
  const lessonRow = await repo.getLessonById(lessonId);
  if (!lessonRow) throw new HttpError(404, 'Lesson not found.');
  await assertStageUnlocked(userId, lessonRow.stage_id);

  const states = await loadLessonStates(userId);
  const state = states.get(lessonId) ?? { status: 'locked' as const, score: null };

  return {
    id: lessonRow.id,
    stage_id: lessonRow.stage_id,
    code: lessonRow.code,
    title: lessonRow.title,
    topic: lessonRow.topic,
    sort_order: lessonRow.sort_order,
    state,
    total_questions: Number(lessonRow.question_count),
  };
}

export function resolveAudioUrl(
  audioUrl: string | null,
  questionType: string,
  projectUrl = env.supabaseUrl,
  bucket = env.supabaseBucket,
): string | null {
  if (
    !audioUrl ||
    /^(?:https?:\/\/|tts:)/i.test(audioUrl) ||
    (questionType !== 'listening' && questionType !== 'listen_choice' && questionType !== 'speaking')
  ) {
    return audioUrl;
  }

  if (!projectUrl || !bucket) {
    throw new HttpError(500, 'Supabase storage is not configured for listening questions.');
  }

  const objectPath = audioUrl
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
  return `${projectUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objectPath}`;
}

function hydrateCandidates(
  rows: QuestionRow[],
  answersMap: Map<number, Answer[]>,
  correctTextMap: Map<number, string>,
): PoolQuestionCandidate[] {
  return rows.map((q): PoolQuestionCandidate => ({
    id: Number(q.id),
    lesson_id: Number(q.lesson_id ?? 0),
    question_text: q.question_text,
    question_type: q.question_type,
    skill: (q.skill ?? 'vocabulary') as QuestionSkill,
    topic: q.topic ?? null,
    grammar_point: q.grammar_point ?? null,
    difficulty_level: Number(q.difficulty_level ?? 2),
    explanation: q.explanation,
    audio_url: resolveAudioUrl(q.audio_url, q.question_type),
    word_bank: Array.isArray(q.word_bank)
      ? q.word_bank
      : typeof q.word_bank === 'string'
        ? safeParseJson<string[]>(q.word_bank, [])
        : [],
    difficulty: q.difficulty,
    sort_order: Number(q.sort_order),
    answers: q.question_type === 'listening' || q.question_type === 'speaking'
      ? []
      : answersMap.get(Number(q.id)) ?? [],
    correct_answer_text: correctTextMap.get(Number(q.id)) ?? '',
  }));
}

function toPublicQuestion(c: PoolQuestionCandidate): Question {
  return {
    id: c.id,
    question_text: c.question_text,
    question_type: c.question_type,
    ...(c.morphed_from_type ? { morphed_from_type: c.morphed_from_type } : {}),
    ...(c.adaptive_tag ? { adaptive_tag: c.adaptive_tag } : {}),
    ...(typeof c.review_recall_pct === 'number' ? { review_recall_pct: c.review_recall_pct } : {}),
    skill: c.skill,
    difficulty_level: c.difficulty_level,
    explanation: c.explanation,
    audio_url: c.audio_url,
    word_bank: c.word_bank,
    difficulty: c.difficulty,
    sort_order: c.sort_order,
    answers: c.answers,
  };
}

/**
 * Evaluates learner evidence for a stage using deterministic local rule-based
 * steering (70% last-3-lessons + 30% stage error rate, slow responses, AI chat errors)
 * and persists the decision audit trail into `user_adaptive_decisions`.
 * Runs completely locally with zero third-party AI API calls; ready to swap in BKT/HLR later.
 */
export async function computeAndPersistAdaptiveDecision(
  userId: number,
  stageId: number,
): Promise<AdaptiveSteeringDecision | null> {
  const [masteryMap, profile, aiErrors] = await Promise.all([
    getStageMasteryMapForUser(userId, stageId),
    getUserProfile(userId),
    repo.getRecentAiFeedbackErrors(userId),
  ]);
  const mastery = masteryMap.get(stageId);
  if (!mastery) return null;

  const finalDecision: AdaptiveSteeringDecision = deriveHeuristicSteeringDecision(mastery);

  await repo.saveAdaptiveDecision({
    userId,
    stageId,
    source: finalDecision.source,
    steeringMode: finalDecision.steering_mode,
    primaryFocusSkill: finalDecision.primary_focus_skill,
    difficultyBand: finalDecision.difficulty_band,
    focusGrammarPoint: finalDecision.focus_grammar_point,
    confidence: finalDecision.confidence,
    evidenceSnapshot: {
      model: MODEL_WEIGHTS.version,
      cefr_level: mastery.cefr_level,
      completed_lessons: mastery.completed_lessons,
      goal: profile.goal,
      focus_skills: profile.focus_skills,
      skills: mastery.skills.map((s) => ({
        skill: s.skill,
        score: s.score,
        bkt_mastery: s.bkt_mastery ?? 0,
        hlr_min_recall: s.hlr_min_recall ?? null,
        total_attempts: s.total_attempts,
        wrong_count: s.wrong_count,
        error_rate_pct: s.error_rate_pct,
        slow_count: s.slow_count,
        met: s.met,
      })),
      hlr_due_question_ids: mastery.hlr_due_question_ids ?? [],
      nlp_error_tags: mastery.nlp_error_tags ?? [],
      struggle_grammar_points: mastery.struggle_grammar_points,
      ai_chat_errors: aiErrors.map((e) => ({
        feedback_type: e.feedback_type,
        count: Number(e.cnt || 0),
      })),
    },
  });

  return finalDecision;
}

/**
 * Composes a flexible lesson session for the learner:
 * - Reads the latest closed-set AI steering decision (`user_adaptive_decisions`) in < 5ms
 * - Adapts exercise mix gently toward weak skills (soft bias, <= 42%, never spam) or
 *   accelerates strong 100%-fluent learners via `challenge_accelerate`
 * - Scaffolds questions from easy recognition -> guided practice -> active production
 */
export async function getLessonSession(
  lessonId: number,
  userId: number,
): Promise<LessonQuestionsPayload> {
  const lesson = await getLessonDetail(lessonId, userId);
  await assertStageUnlocked(userId, lesson.stage_id);

  if (lesson.state.status === 'locked') {
    throw new HttpError(403, 'This lesson is locked. Complete the previous lesson first.');
  }

  // Single attempt query shared between mastery computation and per-question lookup (avoids duplicate DB scan)
  const [lessonRows, stageRows, attemptRows, latestDecisionRow] = await Promise.all([
    repo.getQuestionsByLesson(lessonId),
    repo.getQuestionsByStage(lesson.stage_id),
    repo.getUserAttemptSamples(userId, lesson.stage_id),
    repo.getLatestAdaptiveDecision(userId, lesson.stage_id),
  ]);
  const masteryMap = await getStageMasteryMapForUser(userId, lesson.stage_id, attemptRows);

  const mastery = masteryMap.get(lesson.stage_id);
  if (lessonRows.length === 0 || !mastery) {
    return {
      questions: [],
      briefing: {
        topic: lesson.topic,
        cefr_level: 'A1',
        adaptive_mode: 'standard',
        adaptive_banner_vi: '',
        adaptive_banner_en: '',
        weak_skills: [],
        skill_mix: [],
        key_items: [],
        grammar_tips: [],
      },
    };
  }

  const allIds = Array.from(
    new Set([...lessonRows.map((q) => Number(q.id)), ...stageRows.map((q) => Number(q.id))]),
  );
  const answerRows = await repo.getAnswersByQuestions(allIds);

  const answersMap = new Map<number, Answer[]>();
  const correctTextMap = new Map<number, string>();
  for (const a of answerRows) {
    const qid = Number(a.question_id);
    const list = answersMap.get(qid) ?? [];
    list.push({ id: a.id, answer_text: a.answer_text, sort_order: a.sort_order });
    answersMap.set(qid, list);
    if ((a.is_correct === true || a.is_correct === 1) && !correctTextMap.has(qid)) {
      correctTextMap.set(qid, a.answer_text);
    }
  }

  const recentCorrectIds = new Set<number>();
  const recentMissedIds = new Set<number>();
  const wrongCountByQuestionId = new Map<number, number>();
  const slowQuestionIds = new Set<number>();
  for (const row of attemptRows) {
    const qid = Number(row.question_id);
    if (row.is_correct === true || row.is_correct === 1) {
      recentCorrectIds.add(qid);
    } else {
      recentMissedIds.add(qid);
      wrongCountByQuestionId.set(qid, (wrongCountByQuestionId.get(qid) ?? 0) + 1);
    }
    const rt = row.response_time_ms !== null && row.response_time_ms !== undefined
      ? Number(row.response_time_ms)
      : null;
    if (isSlowAttempt({ question_type: row.question_type, response_time_ms: rt })) {
      slowQuestionIds.add(qid);
    }
  }

  const latestDecision: AdaptiveSteeringDecision | null = latestDecisionRow
    ? {
        source: latestDecisionRow.source,
        steering_mode:
          latestDecisionRow.steering_mode === 'remediate_foundation'
          || latestDecisionRow.steering_mode === 'reinforce_weakness'
            ? latestDecisionRow.steering_mode
            : 'standard_balanced',
        primary_focus_skill: latestDecisionRow.primary_focus_skill,
        difficulty_band:
          latestDecisionRow.difficulty_band === 'easy_scaffolding'
            ? 'easy_scaffolding'
            : 'grade_level',
        focus_grammar_point: latestDecisionRow.focus_grammar_point,
        confidence: Number(latestDecisionRow.confidence || 0),
      }
    : null;

  const lessonCandidates = hydrateCandidates(lessonRows, answersMap, correctTextMap);
  const stageCandidates = hydrateCandidates(stageRows, answersMap, correctTextMap);

  const hlrMap = computeHlrItemMap(
    attemptRows.map((row) => ({
      question_id: Number(row.question_id),
      is_correct: row.is_correct === true || row.is_correct === 1,
      difficulty_level: Number(row.difficulty_level || 2),
      response_time_ms: row.response_time_ms !== null && row.response_time_ms !== undefined
        ? Number(row.response_time_ms)
        : null,
      created_at_ms: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
    })),
  );

  const composed = composeAdaptiveLesson({
    lessonTopic: lesson.topic,
    lessonSortOrder: Number(lesson.sort_order),
    lessonQuestions: lessonCandidates,
    stagePool: stageCandidates,
    mastery,
    recentCorrectIds,
    recentMissedIds,
    wrongCountByQuestionId,
    slowQuestionIds,
    hlrMap,
    nlpErrorTags: mastery.nlp_error_tags,
    aiDecision: latestDecision,
  });

  return {
    questions: composed.questions.map(toPublicQuestion),
    briefing: composed.briefing,
  };
}

export async function getLessonQuestions(
  lessonId: number,
  userId: number,
): Promise<Question[]> {
  const session = await getLessonSession(lessonId, userId);
  return session.questions;
}

interface BalanceLike {
  xp: number;
  coins: number;
  streak: number;
}

/** Read the single source of XP/coin/streak without importing the economy service. */
async function fetchBalance(userId: number): Promise<BalanceLike | undefined> {
  return gamificationRepo.getBalance(userId);
}

export interface UserProgressResponse {
  completed_lesson_ids: number[];
  total_xp: number;
  coins: number;
  level: number;
  streak: number;
  profile: UserLearningProfile;
  stages: StageWithLessons[];
}

export async function getUserProgress(
  userId: number,
  options: { activeOnly?: boolean } = {},
): Promise<UserProgressResponse> {
  const [stageRows, lessonRows, progressRows, balance, stageStatuses, profile] =
    await Promise.all([
      repo.getAllStages(),
      repo.getPlayableLessons(),
      repo.getUserProgress(userId),
      fetchBalance(userId),
      getUserStageStatusMap(userId),
      getUserProfile(userId),
    ]);

  const unlockedStageIds = new Set<number>();
  const completedStageIds = new Set<number>();
  for (const [sid, info] of stageStatuses.entries()) {
    if (info.status !== 'locked') unlockedStageIds.add(sid);
    if (info.status === 'completed') completedStageIds.add(sid);
  }

  const masteryMap = await getStageMasteryMapForUser(userId, undefined, undefined, unlockedStageIds);
  const stageTestSummaries = await getStageTestSummariesForUser(userId, stageStatuses, masteryMap);

  const completedIds = new Set(
    progressRows.filter(isPerfectlyCompleted).map((p) => p.lesson_id),
  );
  const baseStates = buildLessonStates(lessonRows.map((row) => row.id), completedIds);
  const states = applyStageGating(
    baseStates,
    lessonRows,
    unlockedStageIds,
    completedStageIds,
  );

  const totalXp = Number(balance?.xp ?? 0);

  // Determine the highest unlocked stage index so activeOnly partial-loading
  // only ships lessons/tests for unlocked stages + 1 compact locked horizon preview.
  let highestUnlockedIdx = 0;
  stageRows.forEach((stage, idx) => {
    const st = stageStatuses.get(stage.id)?.status ?? 'locked';
    if (st !== 'locked') highestUnlockedIdx = idx;
  });

  const lessonsByStage = new Map<number, Lesson[]>();
  for (const row of lessonRows) {
    const lessons = lessonsByStage.get(row.stage_id) ?? [];
    lessons.push({
      id: row.id,
      stage_id: row.stage_id,
      code: row.code,
      title: row.title,
      topic: row.topic,
      sort_order: row.sort_order,
      state: states.get(row.id) ?? { status: 'locked', score: null },
      total_questions: Number(row.question_count),
    });
    lessonsByStage.set(row.stage_id, lessons);
  }
  const diagnosedIdx = profile.diagnosed_cefr ? cefrIndex(profile.diagnosed_cefr) : -1;
  const stages: StageWithLessons[] = stageRows.map((stage, idx) => {
    const allStageLessons = lessonsByStage.get(stage.id) ?? [];
    const statusInfo = stageStatuses.get(stage.id);
    const stageStatus = statusInfo?.status ?? 'locked';
    const stageCefr = stage.cefr_level ?? 'A1';
    const stageIdx = cefrIndex(stageCefr);
    const completedInStage = allStageLessons.filter((l) => l.state.status === 'completed').length;

    const isBeyondLoadedHorizon = Boolean(
      options.activeOnly && stageStatus === 'locked' && idx > highestUnlockedIdx + 1,
    );
    const isHorizonPreview = Boolean(
      options.activeOnly && stageStatus === 'locked' && idx === highestUnlockedIdx + 1,
    );
    const lessons = isBeyondLoadedHorizon
      ? []
      : isHorizonPreview
        ? allStageLessons.slice(0, 2)
        : allStageLessons;

    let stageBadge: StagePersonalizationBadge | null = null;
    if (stageStatus === 'locked') {
      stageBadge = 'locked';
    } else if (stageStatus === 'completed' && diagnosedIdx > stageIdx && completedInStage === 0) {
      stageBadge = 'placed_skip';
    } else if (stageStatus === 'completed') {
      stageBadge = 'completed';
    } else if (profile.diagnosed_cefr && stageCefr === profile.diagnosed_cefr) {
      stageBadge = 'recommended_focus';
    }

    return {
      id: stage.id,
      code: stage.code,
      title: stage.title,
      description: stage.description,
      cefr_level: stageCefr,
      can_do_vi: stage.can_do_vi ?? null,
      can_do_en: stage.can_do_en ?? null,
      theme_key: stage.theme_key,
      accent_color: stage.accent_color,
      sort_order: stage.sort_order,
      lesson_count: allStageLessons.length,
      question_count: allStageLessons.reduce((total, lesson) => total + lesson.total_questions, 0),
      stage_status: stageStatus,
      stage_best_score: statusInfo?.best_score ?? null,
      stage_test: stageStatus === 'locked' && options.activeOnly ? null : (stageTestSummaries.get(stage.id) ?? null),
      stage_badge: stageBadge,
      stage_mastery: stageStatus === 'locked' ? null : (masteryMap.get(stage.id) ?? null),
      lessons,
    };
  });

  return {
    completed_lesson_ids: Array.from(completedIds),
    total_xp: totalXp,
    coins: Number(balance?.coins ?? 0),
    level: levelForXp(totalXp),
    streak: Number(balance?.streak ?? 0),
    profile,
    stages,
  };
}

function normalizeAnswer(text: string): string {
  return normalizeEnglishText(text);
}

// For MCQ the submitted value is the answer_id as string; for text types it is a
// fuzzy case-insensitive comparison.
export function isAnswerCorrect(
  question: { id: number; question_type: string },
  submitted: SubmittedAnswer,
  answerRows: Array<{ id: number; question_id: number; answer_text: string; is_correct: boolean | 0 | 1 }>,
): boolean {
  const qAnswers = answerRows.filter((a) => a.question_id === question.id);
  const effectiveType = submitted.renderedType ?? question.question_type;

  if (
    effectiveType === 'multiple_choice' ||
    effectiveType === 'fill_choice' ||
    effectiveType === 'listen_choice'
  ) {
    const submittedId = Number(submitted.answer);
    if (Number.isInteger(submittedId) && submittedId > 0) {
      const match = qAnswers.find((a) => a.id === submittedId);
      return match !== undefined && (match.is_correct === true || match.is_correct === 1);
    }
    const match = qAnswers.find(
      (a) => normalizeAnswer(a.answer_text) === normalizeAnswer(submitted.answer),
    );
    return match !== undefined && (match.is_correct === true || match.is_correct === 1);
  }

  if (effectiveType === 'speaking') {
    const expected = qAnswers.find((answer) => answer.is_correct === true || answer.is_correct === 1);
    if (!expected || submitted.answer.length > MAX_TRANSCRIPT_CHARS) return false;
    const { matched, total } = alignWords(expected.answer_text, submitted.answer);
    return total > 0 && (total <= 3 ? matched === total : matched * 5 >= total * 4);
  }

  if (
    effectiveType === 'fill_blank' ||
    effectiveType === 'translate' ||
    effectiveType === 'word_order' ||
    effectiveType === 'listening'
  ) {
    const correctAnswer = qAnswers.find((a) => a.is_correct === true || a.is_correct === 1);
    if (!correctAnswer) return false;
    return normalizeAnswer(submitted.answer) === normalizeAnswer(correctAnswer.answer_text);
  }

  return false;
}

export async function checkLessonAnswer(
  lessonId: number,
  questionId: number,
  userId: number,
  input: CheckAnswerInput,
): Promise<CheckAnswerResult> {
  const lesson = await getLessonDetail(lessonId, userId);
  await assertStageUnlocked(userId, lesson.stage_id);
  if (lesson.state.status === 'locked') {
    throw new HttpError(403, 'This lesson is locked. Complete the previous lesson first.');
  }

  // Flexible lessons can include targeted weak-skill items from the same stage
  const question = await repo.getQuestionInStage(lesson.stage_id, questionId);
  if (!question) throw new HttpError(404, 'Question not found in this lesson.');

  const answerRows = await repo.getAnswersByQuestions([questionId]);
  const submitted: SubmittedAnswer = {
    questionId,
    answer: input.answer,
    ...(input.renderedType ? { renderedType: input.renderedType } : {}),
  };
  const isCorrect = isAnswerCorrect(question, submitted, answerRows);
  const correctAnswer = answerRows.find((answer) => answer.is_correct === true || answer.is_correct === 1);

  // Record ALL attempts — INCLUDING speaking — so multi-skill mastery updates accurately!
  await repo.recordAnswerAttempt(
    userId,
    questionId,
    String(input.answer ?? '').slice(0, 500),
    isCorrect,
    input.responseMs ?? null,
  );

  // Missed non-speaking questions immediately enter SM-2 spaced repetition review.
  const effectiveType = input.renderedType ?? question.question_type;
  if (!isCorrect && effectiveType !== 'speaking') {
    await enqueueReviewItem(userId, 'question', questionId, 'mistake').catch(() => {
      /* review scheduling must never fail the answer check */
    });
  }

  // Diagnose root-cause NLP error for free-response mistakes (< 1 ms, zero external LLM calls)
  const diagnosis = !isCorrect && correctAnswer
    ? diagnoseSubmittedError(String(input.answer ?? ''), correctAnswer.answer_text, effectiveType)
    : null;

  return {
    is_correct: isCorrect,
    correct_answer: correctAnswer?.answer_text ?? '',
    meaning_vi: question.explanation,
    error_tag: diagnosis?.tag ?? null,
    error_hint_vi: diagnosis?.hint_vi ?? null,
  };
}

export async function completeLesson(
  lessonId: number,
  userId: number,
  input: CompleteLessonInput,
): Promise<CompleteLessonResult> {
  const lesson = await getLessonDetail(lessonId, userId);
  await assertStageUnlocked(userId, lesson.stage_id);
  if (lesson.state.status === 'locked') {
    throw new HttpError(403, 'This lesson is locked. Complete the previous lesson first.');
  }

  const canonicalRows = await repo.getQuestionsByLesson(lessonId);
  if (canonicalRows.length === 0) {
    throw new HttpError(400, 'This lesson has no questions.');
  }

  const submittedIds = Array.from(new Set(input.answers.map((a) => Number(a.questionId)).filter(Boolean)));
  const submittedIdSet = new Set(submittedIds);
  const canonicalIdSet = new Set(canonicalRows.map((q) => Number(q.id)));
  const hasAdaptiveStageItems = submittedIds.some((id) => !canonicalIdSet.has(id));
  const coreRows = selectBalancedCore(canonicalRows, CORE_LESSON_SIZE);
  const coversAllCoreQuestions =
    submittedIds.length >= coreRows.length
    && coreRows.every((q) => submittedIdSet.has(Number(q.id)));

  let gradingRows: QuestionRow[] = canonicalRows;
  if (hasAdaptiveStageItems && submittedIds.length > 0) {
    const stageMatched = await repo.getQuestionsByIdsInStage(lesson.stage_id, submittedIds);
    const minRequired = Math.min(canonicalRows.length, CORE_LESSON_SIZE);
    if (stageMatched.length >= minRequired) {
      gradingRows = stageMatched;
    }
  } else if (coversAllCoreQuestions && submittedIds.length < canonicalRows.length) {
    gradingRows = canonicalRows.filter((q) => submittedIdSet.has(Number(q.id)));
  }

  const totalQuestions = gradingRows.length;
  const questionIds = gradingRows.map((q) => Number(q.id));
  const answerRows = await repo.getAnswersByQuestions(questionIds);
  const submittedMap = new Map(input.answers.map((a) => [Number(a.questionId), a]));

  let correctCount = 0;
  for (const question of gradingRows) {
    const submitted = submittedMap.get(Number(question.id));
    if (!submitted) continue;

    const correct = isAnswerCorrect(question, submitted, answerRows as Array<{
      id: number;
      question_id: number;
      answer_text: string;
      is_correct: boolean | 0 | 1;
    }>);
    if (correct) correctCount++;
  }

  const score = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  if (correctCount !== totalQuestions) {
    return {
      score,
      correct_answers: correctCount,
      total_questions: totalQuestions,
      xp_earned: 0,
      rc_earned: 0,
      is_first_completion: false,
      lesson_status: 'retry',
      stage_completed: false,
      stage_reward: null,
      level_before: 0,
      level_after: 0,
      badges_awarded: [],
    };
  }

  const result = await repo.completeLesson(
    userId,
    lessonId,
    correctCount,
    totalQuestions,
    score,
    input.practiceSeconds ?? null,
  );

  // Schedule 3 core non-speaking questions from this lesson into SM-2 (1 day out)
  // so mastered knowledge is also reinforced against Ebbinghaus forgetting.
  const reviewCandidates = gradingRows
    .filter((q) => q.question_type !== 'speaking')
    .slice(0, 3)
    .map((q) => Number(q.id));
  void repo.scheduleLearnedReviewItems(userId, reviewCandidates).catch(() => { /* non-blocking */ });

  // Refresh the closed-set AI steering decision for the learner's next lesson in this stage.
  // In production this runs asynchronously so lesson completion returns immediately;
  // in automated tests we await the fast heuristic/DB persistence so assertions never race.
  if (process.env.NODE_ENV === 'test') {
    await computeAndPersistAdaptiveDecision(userId, lesson.stage_id).catch(() => { /* non-blocking */ });
  } else {
    void computeAndPersistAdaptiveDecision(userId, lesson.stage_id).catch(() => { /* non-blocking */ });
  }

  return {
    score: result.score,
    correct_answers: result.correctAnswers,
    total_questions: result.totalQuestions,
    xp_earned: result.xpEarned,
    rc_earned: result.rcEarned,
    is_first_completion: result.isFirstCompletion,
    lesson_status: 'completed',
    stage_completed: result.stageCompleted,
    stage_reward: result.stageReward,
    level_before: result.levelBefore,
    level_after: result.levelAfter,
    badges_awarded: result.badgesAwarded,
  };
}
