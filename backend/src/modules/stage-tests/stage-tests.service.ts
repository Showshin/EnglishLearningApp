import { HttpError } from '../../middleware/error-handler';
import { enqueue as enqueueReviewItem } from '../analytics/review.repository';
import { getStageMasteryMapForUser, isAnswerCorrect, resolveAudioUrl } from '../learning/learning.service';
import type { StageMasterySummary } from '../learning/adaptive-mastery';
import type { AnswerRow, SubmittedAnswer } from '../learning/learning.types';
import {
  buildSkillBreakdown,
  parseBlueprint,
  selectQuestionsByBlueprint,
  shuffleArray,
} from './stage-tests.blueprint';
import * as repo from './stage-tests.repository';
import type {
  AttemptQuestionView,
  AttemptResultResponse,
  BankQuestionRow,
  GradedAttemptItem,
  RecommendedLesson,
  SkillBreakdownSummary,
  StageProgressStatus,
  StageTestAttemptRow,
  StageTestRow,
  StageTestSummary,
  StartedAttemptResponse,
} from './stage-tests.types';

const GRACE_WINDOW_MS = 15_000;

function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toBool(v: number | boolean | null | undefined): boolean {
  return v === true || v === 1;
}

export interface UserStageStatusInfo {
  stage_id: number;
  status: StageProgressStatus;
  unlocked_at: string | null;
  completed_at: string | null;
  best_score: number | null;
}

/**
 * Returns stage status map for a user across all ordered stages.
 * Stage 1 (lowest sort_order) is always unlocked.
 * Stage N+1 is unlocked only if recorded in `user_stage_progress` with status != 'locked'
 * (which happens when Stage N's final test is passed, or grandfathered by migration).
 */
export async function getUserStageStatusMap(userId: number): Promise<Map<number, UserStageStatusInfo>> {
  const [stages, rows, lessonCompletions] = await Promise.all([
    repo.getOrderedStages(),
    repo.getUserStageProgressRows(userId),
    repo.getStageLessonCompletion(userId),
  ]);

  const rowByStage = new Map(rows.map((r) => [Number(r.stage_id), r]));
  const compByStage = new Map(lessonCompletions.map((c) => [Number(c.stage_id), Number(c.completed_lessons)]));
  const result = new Map<number, UserStageStatusInfo>();

  stages.forEach((stage, index) => {
    const existing = rowByStage.get(Number(stage.id));
    const completedLessons = compByStage.get(Number(stage.id)) ?? 0;

    if (index === 0) {
      let status: StageProgressStatus = existing?.status ?? 'unlocked';
      if (status === 'locked') status = 'unlocked';
      if (status === 'unlocked' && completedLessons > 0) status = 'in_progress';
      result.set(Number(stage.id), {
        stage_id: Number(stage.id),
        status,
        unlocked_at: existing?.unlocked_at ? new Date(existing.unlocked_at).toISOString() : null,
        completed_at: existing?.completed_at ? new Date(existing.completed_at).toISOString() : null,
        best_score: existing?.best_score !== null && existing?.best_score !== undefined ? Number(existing.best_score) : null,
      });
      return;
    }

    let status: StageProgressStatus = existing?.status ?? 'locked';
    if (status === 'unlocked' && completedLessons > 0) status = 'in_progress';
    result.set(Number(stage.id), {
      stage_id: Number(stage.id),
      status,
      unlocked_at: existing?.unlocked_at ? new Date(existing.unlocked_at).toISOString() : null,
      completed_at: existing?.completed_at ? new Date(existing.completed_at).toISOString() : null,
      best_score: existing?.best_score !== null && existing?.best_score !== undefined ? Number(existing.best_score) : null,
    });
  });

  if (stages[0] && !rowByStage.has(Number(stages[0].id))) {
    await repo.ensureFirstStageUnlocked(userId, Number(stages[0].id)).catch(() => { /* ignore race */ });
  }

  return result;
}

export async function assertStageUnlocked(userId: number, stageId: number): Promise<void> {
  const statusMap = await getUserStageStatusMap(userId);
  const info = statusMap.get(stageId);
  if (!info) throw new HttpError(404, 'Stage not found.');
  if (info.status === 'locked') {
    throw new HttpError(
      403,
      'Chặng này đang bị khóa. Hãy vượt qua bài kiểm tra cuối chặng trước để mở khóa.',
      ['STAGE_LOCKED'],
    );
  }
}

function computeCooldown(
  attempts: StageTestAttemptRow[],
  cooldownMinutes: number,
  nowMs: number,
): { cooldownRemainingSeconds: number; nextRetakeAt: string | null } {
  if (cooldownMinutes <= 0) return { cooldownRemainingSeconds: 0, nextRetakeAt: null };
  // If user already passed, allow retake without cooldown or keep cooldown only after failed attempts
  const latestSubmitted = attempts.find((a) => a.status !== 'in_progress' && a.submitted_at);
  if (!latestSubmitted || toBool(latestSubmitted.passed) || !latestSubmitted.submitted_at) {
    return { cooldownRemainingSeconds: 0, nextRetakeAt: null };
  }
  const latestSubmittedMs = latestSubmitted.submitted_at_ms !== null && latestSubmitted.submitted_at_ms !== undefined
    ? Number(latestSubmitted.submitted_at_ms)
    : new Date(latestSubmitted.submitted_at).getTime();
  const effectiveNowMs = latestSubmitted.db_now_ms !== null && latestSubmitted.db_now_ms !== undefined
    ? Number(latestSubmitted.db_now_ms)
    : nowMs;
  const nextMs = latestSubmittedMs + cooldownMinutes * 60_000;
  if (nextMs <= effectiveNowMs) return { cooldownRemainingSeconds: 0, nextRetakeAt: null };
  const remainingSec = Math.ceil((nextMs - effectiveNowMs) / 1000);
  return {
    cooldownRemainingSeconds: remainingSec,
    nextRetakeAt: new Date(nowMs + remainingSec * 1000).toISOString(),
  };
}

function buildTestSummary(
  test: StageTestRow,
  stageStatus: StageProgressStatus,
  completedLessons: number,
  totalLessons: number,
  attempts: StageTestAttemptRow[],
  nowMs: number,
  mastery?: StageMasterySummary | null,
): StageTestSummary {
  const completedPct = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 100;
  const submitted = attempts.filter((a) => a.status !== 'in_progress');
  const activeAttempt = attempts.find(
    (a) => a.status === 'in_progress' && new Date(a.expires_at).getTime() > nowMs,
  );
  const bestScore = submitted.reduce<number | null>((best, a) => {
    if (a.score === null || a.score === undefined) return best;
    const s = Number(a.score);
    return best === null || s > best ? s : best;
  }, null);
  const passed = submitted.some((a) => toBool(a.passed)) || stageStatus === 'completed';
  const { cooldownRemainingSeconds, nextRetakeAt } = computeCooldown(
    attempts,
    Number(test.retake_cooldown_minutes),
    nowMs,
  );

  // Mastery-driven eligibility:
  // Unlock the Stage Gate once the learner meets the CEFR mastery floor across all
  // 5 skills (after min core lessons) OR completes 100% of stage lessons (safety valve).
  const masteryUnlocked = mastery ? mastery.gate_ready : completedPct >= Number(test.min_lesson_completion_pct);

  let eligible = true;
  let eligibilityReason: string | null = null;
  if (stageStatus === 'locked') {
    eligible = false;
    eligibilityReason = 'Chặng này đang bị khóa. Hãy vượt qua bài kiểm tra chặng trước.';
  } else if (!masteryUnlocked) {
    eligible = false;
    if (mastery) {
      const missingSkills = mastery.skills
        .filter((s) => !s.met)
        .slice(0, 3)
        .map((s) => s.label_vi)
        .join(', ');
      eligibilityReason = `Đạt ${mastery.met_count}/${mastery.total_skills} kỹ năng chuẩn ${mastery.cefr_level} (≥ ${mastery.threshold}%). Cần củng cố thêm: ${missingSkills}.`;
    } else {
      eligibilityReason = `Hoàn thành tối thiểu ${test.min_lesson_completion_pct}% bài học trong chặng để mở bài kiểm tra (hiện tại ${completedPct}%).`;
    }
  } else if (!activeAttempt && cooldownRemainingSeconds > 0) {
    eligible = false;
    const mins = Math.ceil(cooldownRemainingSeconds / 60);
    eligibilityReason = `Vui lòng ôn tập và thử lại sau ${mins} phút.`;
  }

  const jumpAheadEligible =
    stageStatus !== 'locked'
    && stageStatus !== 'completed'
    && !passed
    && (Boolean(activeAttempt) || cooldownRemainingSeconds === 0);

  return {
    id: Number(test.id),
    stage_id: Number(test.stage_id),
    title: test.title,
    description: test.description,
    pass_score: Number(test.pass_score),
    min_lesson_completion_pct: Number(test.min_lesson_completion_pct),
    time_limit_minutes: Number(test.time_limit_minutes),
    question_count: Number(test.question_count),
    retake_cooldown_minutes: Number(test.retake_cooldown_minutes),
    blueprint: parseBlueprint(test.blueprint_json),
    is_published: toBool(test.is_published),
    completed_lessons: completedLessons,
    total_lessons: totalLessons,
    completed_lesson_pct: completedPct,
    eligible,
    jump_ahead_eligible: jumpAheadEligible,
    eligibility_reason: eligibilityReason,
    attempts_count: submitted.length,
    best_score: bestScore,
    passed,
    cooldown_remaining_seconds: cooldownRemainingSeconds,
    next_retake_at: nextRetakeAt,
    active_attempt_id: activeAttempt ? Number(activeAttempt.id) : null,
  };
}

export async function getStageTestSummariesForUser(
  userId: number,
  stageStatuses: Map<number, UserStageStatusInfo>,
  masteryMap?: Map<number, StageMasterySummary>,
): Promise<Map<number, StageTestSummary>> {
  const [tests, completions, attempts] = await Promise.all([
    repo.getPublishedStageTestsAll(),
    repo.getStageLessonCompletion(userId),
    repo.getUserAttemptsAll(userId),
  ]);

  const compMap = new Map(completions.map((c) => [Number(c.stage_id), c]));
  const attemptsByTest = new Map<number, StageTestAttemptRow[]>();
  for (const a of attempts) {
    const tid = Number(a.stage_test_id);
    const list = attemptsByTest.get(tid) ?? [];
    list.push(a);
    attemptsByTest.set(tid, list);
  }

  const nowMs = Date.now();
  const result = new Map<number, StageTestSummary>();
  for (const test of tests) {
    const stageId = Number(test.stage_id);
    if (result.has(stageId)) continue; // keep latest published test per stage
    const st = stageStatuses.get(stageId)?.status ?? 'locked';
    const comp = compMap.get(stageId);
    result.set(
      stageId,
      buildTestSummary(
        test,
        st,
        Number(comp?.completed_lessons ?? 0),
        Number(comp?.total_lessons ?? 0),
        attemptsByTest.get(Number(test.id)) ?? [],
        nowMs,
        masteryMap?.get(stageId) ?? null,
      ),
    );
  }
  return result;
}

export async function getStageTestForLearner(userId: number, stageId: number): Promise<{
  test: StageTestSummary;
  recent_attempts: Array<{
    id: number;
    status: string;
    score: number | null;
    correct_count: number | null;
    total_questions: number;
    passed: boolean;
    started_at: string;
    submitted_at: string | null;
  }>;
}> {
  const stageStatuses = await getUserStageStatusMap(userId);
  const stageInfo = stageStatuses.get(stageId);
  if (!stageInfo) throw new HttpError(404, 'Stage not found.');
  if (stageInfo.status === 'locked') {
    throw new HttpError(
      403,
      'Chặng này đang bị khóa. Hãy vượt qua bài kiểm tra cuối chặng trước để mở khóa.',
      ['STAGE_LOCKED'],
    );
  }

  const test = await repo.getPublishedStageTestByStage(stageId);
  if (!test) throw new HttpError(404, 'Chặng này chưa có bài kiểm tra được xuất bản.');

  const [completions, attempts, masteryMap] = await Promise.all([
    repo.getStageLessonCompletion(userId, stageId),
    repo.getUserAttemptsForTest(userId, Number(test.id)),
    getStageMasteryMapForUser(userId, stageId),
  ]);
  const comp = completions[0];
  const summary = buildTestSummary(
    test,
    stageInfo.status,
    Number(comp?.completed_lessons ?? 0),
    Number(comp?.total_lessons ?? 0),
    attempts,
    Date.now(),
    masteryMap.get(stageId) ?? null,
  );

  return {
    test: summary,
    recent_attempts: attempts.slice(0, 10).map((a) => ({
      id: Number(a.id),
      status: a.status,
      score: a.score !== null && a.score !== undefined ? Number(a.score) : null,
      correct_count: a.correct_count !== null && a.correct_count !== undefined ? Number(a.correct_count) : null,
      total_questions: Number(a.total_questions),
      passed: toBool(a.passed),
      started_at: new Date(a.started_at).toISOString(),
      submitted_at: a.submitted_at ? new Date(a.submitted_at).toISOString() : null,
    })),
  };
}

function hydrateAttemptQuestions(
  questionIds: number[],
  optionOrder: Record<string, number[]>,
  questionRows: BankQuestionRow[],
  answerRows: AnswerRow[],
): AttemptQuestionView[] {
  const qMap = new Map(questionRows.map((q) => [Number(q.id), q]));
  const aMap = new Map<number, AnswerRow[]>();
  for (const a of answerRows) {
    const qid = Number(a.question_id);
    const list = aMap.get(qid) ?? [];
    list.push(a);
    aMap.set(qid, list);
  }

  const views: AttemptQuestionView[] = [];
  for (const qid of questionIds) {
    const q = qMap.get(qid);
    if (!q) continue;
    const rawAnswers = aMap.get(qid) ?? [];
    const order = optionOrder[String(qid)];
    const orderedAnswers = order
      ? order
          .map((aid) => rawAnswers.find((a) => Number(a.id) === aid))
          .filter((a): a is AnswerRow => Boolean(a))
      : rawAnswers;

    const wordBank = parseJson<string[]>(q.word_bank, []);
    const isChoice = q.question_type === 'multiple_choice'
      || q.question_type === 'fill_choice'
      || q.question_type === 'listen_choice';

    // NEVER send `is_correct` or `explanation` to client during an active attempt!
    views.push({
      id: Number(q.id),
      question_text: q.question_text,
      question_type: q.question_type,
      audio_url: resolveAudioUrl(q.audio_url, q.question_type),
      word_bank: wordBank,
      cefr_level: q.cefr_level,
      skill: q.skill,
      topic: q.topic,
      difficulty_level: Number(q.difficulty_level),
      answers: isChoice
        ? orderedAnswers.map((a) => ({ id: Number(a.id), answer_text: a.answer_text }))
        : [],
    });
  }
  return views;
}

export async function startStageTestAttempt(
  userId: number,
  stageId: number,
  mode: 'standard' | 'jump_ahead' = 'standard',
): Promise<StartedAttemptResponse> {
  await assertStageUnlocked(userId, stageId);

  const test = await repo.getPublishedStageTestByStage(stageId);
  if (!test) {
    throw new HttpError(404, 'Chặng này chưa có bài kiểm tra được xuất bản.');
  }

  const [completions, attempts, masteryMap] = await Promise.all([
    repo.getStageLessonCompletion(userId, stageId),
    repo.getUserAttemptsForTest(userId, Number(test.id)),
    getStageMasteryMapForUser(userId, stageId),
  ]);
  const comp = completions[0];
  const totalLessons = Number(comp?.total_lessons ?? 0);
  const completedLessons = Number(comp?.completed_lessons ?? 0);
  const mastery = masteryMap.get(stageId);
  const gateUnlocked = mastery
    ? mastery.gate_ready
    : (totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 100) >= Number(test.min_lesson_completion_pct);

  if (mode !== 'jump_ahead' && !gateUnlocked) {
    const missingSkills = mastery?.skills.filter((s) => !s.met).slice(0, 3).map((s) => s.label_vi).join(', ');
    throw new HttpError(
      403,
      mastery
        ? `Cần đạt chuẩn (${mastery.threshold}%+) ở các kỹ năng trước khi thi qua chủ đề (còn thiếu: ${missingSkills || 'bài nền'}). Bạn cũng có thể chọn Thi học vượt chủ đề.`
        : `Bạn cần hoàn thành tối thiểu ${test.min_lesson_completion_pct}% bài học của chủ đề này trước khi làm bài kiểm tra.`,
      ['LESSONS_INCOMPLETE'],
    );
  }

  const nowMs = Date.now();

  // Resume unexpired in_progress attempt so timer cannot be reset by reloading (F5)
  const active = attempts.find(
    (a) => a.status === 'in_progress' && new Date(a.expires_at).getTime() > nowMs,
  );
  if (active) {
    const qIds = parseJson<number[]>(active.question_ids_json, []);
    const optOrder = parseJson<Record<string, number[]>>(active.option_order_json, {});
    const draft = parseJson<{ saved_answers?: Record<string, string>; flagged_question_ids?: number[] }>(
      active.answers_json,
      {},
    );
    const [qRows, aRows] = await Promise.all([
      repo.getQuestionsByIds(qIds),
      repo.getAnswersByQuestionIds(qIds),
    ]);
    return {
      attempt_id: Number(active.id),
      stage_test_id: Number(test.id),
      stage_id: stageId,
      title: test.title,
      pass_score: Number(test.pass_score),
      time_limit_minutes: Number(test.time_limit_minutes),
      started_at: new Date(active.started_at).toISOString(),
      expires_at: new Date(active.expires_at).toISOString(),
      remaining_seconds: Math.max(0, Math.floor((new Date(active.expires_at).getTime() - nowMs) / 1000)),
      saved_answers: draft.saved_answers ?? {},
      flagged_question_ids: Array.isArray(draft.flagged_question_ids) ? draft.flagged_question_ids : [],
      questions: hydrateAttemptQuestions(qIds, optOrder, qRows, aRows),
    };
  }

  // Enforce retake cooldown after failed attempt
  const { cooldownRemainingSeconds, nextRetakeAt } = computeCooldown(
    attempts,
    Number(test.retake_cooldown_minutes),
    nowMs,
  );
  if (cooldownRemainingSeconds > 0) {
    throw new HttpError(
      429,
      `Bạn đang trong thời gian chờ ôn tập. Có thể thi lại sau ${Math.ceil(cooldownRemainingSeconds / 60)} phút.`,
      ['RETAKE_COOLDOWN', `retry_after_seconds:${cooldownRemainingSeconds}`, `next_retake_at:${nextRetakeAt}`],
    );
  }

  // Load strictly stage-scoped question pool AND filter to only lessons/topics the learner has already completed
  const [fullPool, completedStageLessons] = await Promise.all([
    repo.getTestQuestionPool(Number(test.id), stageId),
    repo.getCompletedLessonsByStage(userId, stageId),
  ]);
  if (fullPool.length === 0) {
    throw new HttpError(409, 'Ngân hàng câu hỏi của bài kiểm tra đang trống.', ['EMPTY_QUESTION_POOL']);
  }

  // Verify strict stage ownership at runtime (defense-in-depth)
  const invalidCrossStage = fullPool.find((q) => Number(q.stage_id) !== stageId);
  if (invalidCrossStage) {
    throw new HttpError(500, 'Cross-stage question integrity violation detected.');
  }

  const completedLessonIds = new Set(completedStageLessons.map((l) => Number(l.id)));
  const completedTopics = new Set(
    completedStageLessons.map((l) => l.topic.trim().toLowerCase()).filter(Boolean),
  );

  // In standard mode, only include questions from lessons/topics already studied so unstudied lessons are never tested.
  // In jump_ahead mode, test across the full topic bank to prove mastery of the whole topic.
  let pool = fullPool;
  if (mode !== 'jump_ahead' && completedStageLessons.length > 0 && completedStageLessons.length < totalLessons) {
    const studiedPool = fullPool.filter((q) => {
      if (q.lesson_id !== null) return completedLessonIds.has(Number(q.lesson_id));
      if (!q.topic) return true;
      const qTopic = q.topic.trim().toLowerCase();
      for (const t of completedTopics) {
        if (qTopic === t || qTopic.includes(t) || t.includes(qTopic)) return true;
      }
      return false;
    });
    if (studiedPool.length > 0) pool = studiedPool;
  }

  // Collect previously seen question IDs from the most recent attempt so retakes draw fresh questions
  const previouslySeenIds = new Set<number>();
  const lastAttempt = attempts.find((a) => a.status !== 'in_progress');
  if (lastAttempt) {
    for (const qid of parseJson<number[]>(lastAttempt.question_ids_json, [])) {
      previouslySeenIds.add(Number(qid));
    }
  }

  const questionCount = Math.min(Number(test.question_count), pool.length);
  const blueprint = parseBlueprint(test.blueprint_json);
  const selected = selectQuestionsByBlueprint({
    pool,
    questionCount,
    blueprint,
    previouslySeenIds,
    shuffleQuestions: toBool(test.shuffle_questions),
  });

  const selectedIds = selected.map((q) => Number(q.id));
  const answerRows = await repo.getAnswersByQuestionIds(selectedIds);
  const optionOrder: Record<string, number[]> = {};
  const shuffleOpts = toBool(test.shuffle_options);

  for (const q of selected) {
    const qAnswers = answerRows.filter((a) => Number(a.question_id) === Number(q.id));
    const ordered = shuffleOpts ? shuffleArray(qAnswers) : qAnswers;
    optionOrder[String(q.id)] = ordered.map((a) => Number(a.id));
  }

  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + Number(test.time_limit_minutes) * 60_000);

  const attemptId = await repo.createAttempt({
    userId,
    stageTestId: Number(test.id),
    stageId,
    questionIds: selectedIds,
    optionOrder,
    totalQuestions: selectedIds.length,
    expiresAt,
  });

  return {
    attempt_id: attemptId,
    stage_test_id: Number(test.id),
    stage_id: stageId,
    title: test.title,
    pass_score: Number(test.pass_score),
    time_limit_minutes: Number(test.time_limit_minutes),
    started_at: startedAt.toISOString(),
    expires_at: expiresAt.toISOString(),
    remaining_seconds: Number(test.time_limit_minutes) * 60,
    saved_answers: {},
    flagged_question_ids: [],
    questions: hydrateAttemptQuestions(selectedIds, optionOrder, selected, answerRows),
  };
}

export async function saveStageTestDraft(
  userId: number,
  attemptId: number,
  savedAnswers: Record<string, string>,
  flaggedQuestionIds: number[],
): Promise<{ saved: true }> {
  const attempt = await repo.getAttemptById(attemptId);
  if (!attempt || Number(attempt.user_id) !== userId) {
    throw new HttpError(404, 'Không tìm thấy lượt làm bài kiểm tra.');
  }
  if (attempt.status !== 'in_progress') {
    throw new HttpError(409, 'Lượt làm bài này đã kết thúc.');
  }
  const allowedIds = new Set(parseJson<number[]>(attempt.question_ids_json, []).map(Number));
  const cleanAnswers: Record<string, string> = {};
  for (const [k, v] of Object.entries(savedAnswers)) {
    const qid = Number(k);
    if (allowedIds.has(qid) && typeof v === 'string') cleanAnswers[String(qid)] = v.slice(0, 500);
  }
  const cleanFlags = Array.from(new Set(flaggedQuestionIds.map(Number).filter((id) => allowedIds.has(id))));
  await repo.saveAttemptDraft(attemptId, {
    saved_answers: cleanAnswers,
    flagged_question_ids: cleanFlags,
  });
  return { saved: true };
}

export async function submitStageTestAttempt(
  userId: number,
  attemptId: number,
  answers: SubmittedAnswer[],
): Promise<AttemptResultResponse> {
  const attempt = await repo.getAttemptById(attemptId);
  if (!attempt || Number(attempt.user_id) !== userId) {
    throw new HttpError(404, 'Không tìm thấy lượt làm bài kiểm tra.');
  }
  if (attempt.status !== 'in_progress') {
    throw new HttpError(409, 'Lượt làm bài này đã được nộp trước đó.', ['ATTEMPT_ALREADY_SUBMITTED']);
  }

  const test = await repo.getStageTestById(Number(attempt.stage_test_id));
  if (!test) throw new HttpError(404, 'Stage test not found.');

  const nowMs = Date.now();
  const expiresMs = new Date(attempt.expires_at).getTime();
  const expired = nowMs > expiresMs + GRACE_WINDOW_MS;

  const questionIds = parseJson<number[]>(attempt.question_ids_json, []);
  const [questionRows, answerRows, stageLessons] = await Promise.all([
    repo.getQuestionsByIds(questionIds),
    repo.getAnswersByQuestionIds(questionIds),
    repo.getLessonsBriefByStage(Number(attempt.stage_id)),
  ]);

  const qMap = new Map(questionRows.map((q) => [Number(q.id), q]));
  const submittedMap = new Map(answers.map((a) => [Number(a.questionId), String(a.answer ?? '').trim()]));

  const items: GradedAttemptItem[] = [];
  let correctCount = 0;
  const missedLessonCounts = new Map<number, number>();
  const missedTopics = new Map<string, number>();

  for (const qid of questionIds) {
    const q = qMap.get(qid);
    if (!q) continue;
    const rawSubmitted = submittedMap.get(qid) ?? '';
    const qAnswers = answerRows.filter((a) => Number(a.question_id) === qid);
    const correctAnswerRow = qAnswers.find((a) => a.is_correct === true || a.is_correct === 1);

    const isCorrect = rawSubmitted.length > 0 && isAnswerCorrect(
      { id: qid, question_type: q.question_type },
      { questionId: qid, answer: rawSubmitted },
      qAnswers,
    );
    if (isCorrect) correctCount += 1;

    // Resolve human-readable label for submitted MCQ answer ID
    let submittedLabel = rawSubmitted;
    const numericId = Number(rawSubmitted);
    if (Number.isInteger(numericId) && numericId > 0) {
      const matched = qAnswers.find((a) => Number(a.id) === numericId);
      if (matched) submittedLabel = matched.answer_text;
    }

    items.push({
      question_id: qid,
      question_text: q.question_text,
      question_type: q.question_type,
      skill: q.skill,
      topic: q.topic,
      grammar_point: q.grammar_point,
      source_reference: q.source_reference ?? null,
      cefr_level: q.cefr_level,
      difficulty_level: Number(q.difficulty_level),
      lesson_id: q.lesson_id ? Number(q.lesson_id) : null,
      options: qAnswers.map((a) => ({
        id: Number(a.id),
        answer_text: a.answer_text,
        is_correct: a.is_correct === true || a.is_correct === 1,
      })),
      submitted_answer: rawSubmitted,
      submitted_label: submittedLabel,
      correct_answer: correctAnswerRow?.answer_text ?? '',
      is_correct: isCorrect,
      explanation: q.explanation,
    });

    if (!isCorrect) {
      if (q.lesson_id) {
        const lid = Number(q.lesson_id);
        missedLessonCounts.set(lid, (missedLessonCounts.get(lid) ?? 0) + 1);
      } else if (q.topic) {
        const key = q.topic.trim().toLowerCase();
        missedTopics.set(key, (missedTopics.get(key) ?? 0) + 1);
      }
      // Enqueue missed question into spaced-repetition review queue
      await enqueueReviewItem(userId, 'question', qid, 'mistake').catch(() => { /* non-blocking */ });
    }
  }

  // Match missed topics to stage lessons if question wasn't directly attached to a lesson
  for (const [topicKey, count] of missedTopics.entries()) {
    const matchedLesson = stageLessons.find(
      (l) => l.topic.toLowerCase().includes(topicKey) || topicKey.includes(l.topic.toLowerCase()),
    );
    if (matchedLesson) {
      const lid = Number(matchedLesson.id);
      missedLessonCounts.set(lid, (missedLessonCounts.get(lid) ?? 0) + count);
    }
  }

  const recommendedLessons: RecommendedLesson[] = Array.from(missedLessonCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([lid, missedCount]) => {
      const lesson = stageLessons.find((l) => Number(l.id) === lid);
      return lesson
        ? { id: Number(lesson.id), title: lesson.title, topic: lesson.topic, missed_count: missedCount }
        : null;
    })
    .filter((entry): entry is RecommendedLesson => entry !== null);

  const totalQuestions = items.length;
  const score = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
  const passed = !expired && score >= Number(test.pass_score);
  const skillBreakdown = buildSkillBreakdown(items);

  const { unlockedNextStage } = await repo.finalizeAttemptInTx({
    attemptId,
    userId,
    stageId: Number(attempt.stage_id),
    status: expired ? 'expired' : 'submitted',
    items,
    skillBreakdown,
    recommendedLessonIds: recommendedLessons.map((l) => l.id),
    score,
    correctCount,
    passed,
  });

  const allAttempts = await repo.getUserAttemptsForTest(userId, Number(test.id));
  const submittedCount = allAttempts.filter((a) => a.status !== 'in_progress').length;
  const { cooldownRemainingSeconds, nextRetakeAt } = computeCooldown(
    allAttempts,
    Number(test.retake_cooldown_minutes),
    Date.now(),
  );

  return {
    attempt_id: attemptId,
    stage_test_id: Number(test.id),
    stage_id: Number(attempt.stage_id),
    status: expired ? 'expired' : 'submitted',
    score,
    pass_score: Number(test.pass_score),
    correct_count: correctCount,
    total_questions: totalQuestions,
    passed,
    started_at: new Date(attempt.started_at).toISOString(),
    submitted_at: new Date().toISOString(),
    expired,
    skill_breakdown: skillBreakdown,
    recommended_lessons: recommendedLessons,
    items,
    unlocked_next_stage: unlockedNextStage,
    attempts_count: submittedCount,
    cooldown_remaining_seconds: cooldownRemainingSeconds,
    next_retake_at: nextRetakeAt,
  };
}

export async function getAttemptResult(userId: number, attemptId: number): Promise<AttemptResultResponse> {
  const attempt = await repo.getAttemptById(attemptId);
  if (!attempt || Number(attempt.user_id) !== userId) {
    throw new HttpError(404, 'Không tìm thấy lượt làm bài kiểm tra.');
  }
  if (attempt.status === 'in_progress') {
    throw new HttpError(409, 'Lượt làm bài này chưa được nộp.');
  }
  const test = await repo.getStageTestById(Number(attempt.stage_test_id));
  if (!test) throw new HttpError(404, 'Stage test not found.');

  const [stageLessons, allAttempts] = await Promise.all([
    repo.getLessonsBriefByStage(Number(attempt.stage_id)),
    repo.getUserAttemptsForTest(userId, Number(test.id)),
  ]);

  const items = parseJson<GradedAttemptItem[]>(attempt.answers_json, []);
  const skillBreakdown = parseJson<SkillBreakdownSummary>(
    attempt.skill_breakdown_json,
    buildSkillBreakdown(items),
  );
  const recIds = parseJson<number[]>(attempt.recommended_lesson_ids_json, []);
  const recommendedLessons: RecommendedLesson[] = recIds
    .map((lid) => {
      const l = stageLessons.find((s) => Number(s.id) === Number(lid));
      return l ? { id: Number(l.id), title: l.title, topic: l.topic, missed_count: 1 } : null;
    })
    .filter((entry): entry is RecommendedLesson => entry !== null);

  const submittedCount = allAttempts.filter((a) => a.status !== 'in_progress').length;
  const { cooldownRemainingSeconds, nextRetakeAt } = computeCooldown(
    allAttempts,
    Number(test.retake_cooldown_minutes),
    Date.now(),
  );

  return {
    attempt_id: Number(attempt.id),
    stage_test_id: Number(attempt.stage_test_id),
    stage_id: Number(attempt.stage_id),
    status: attempt.status === 'expired' ? 'expired' : 'submitted',
    score: Number(attempt.score ?? 0),
    pass_score: Number(test.pass_score),
    correct_count: Number(attempt.correct_count ?? 0),
    total_questions: Number(attempt.total_questions),
    passed: toBool(attempt.passed),
    started_at: new Date(attempt.started_at).toISOString(),
    submitted_at: attempt.submitted_at ? new Date(attempt.submitted_at).toISOString() : new Date().toISOString(),
    expired: attempt.status === 'expired',
    skill_breakdown: skillBreakdown,
    recommended_lessons: recommendedLessons,
    items,
    unlocked_next_stage: null,
    attempts_count: submittedCount,
    cooldown_remaining_seconds: cooldownRemainingSeconds,
    next_retake_at: nextRetakeAt,
  };
}
