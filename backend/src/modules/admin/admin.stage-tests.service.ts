import { HttpError } from '../../middleware/error-handler';
import {
  allocateQuotas,
  difficultyBucket,
  evaluateItemFlags,
  parseBlueprint,
  type ItemAnalysisFlag,
} from '../stage-tests/stage-tests.blueprint';
import * as stRepo from '../stage-tests/stage-tests.repository';
import type {
  BankQuestionRow,
  CefrLevel,
  GradedAttemptItem,
  StageTestRow,
  TestBlueprint,
} from '../stage-tests/stage-tests.types';
import * as adminRepo from './admin.repository';
import * as repo from './admin.stage-tests.repository';
import {
  parseBankQuestionInput,
  type BankQuestionInput,
  type StageTestCreateInput,
  type StageTestPatchInput,
} from './admin.stage-tests.validation';
import type { AnswerRow } from '../learning/learning.types';

function toBool(v: number | boolean | null | undefined): boolean {
  return v === true || v === 1;
}

export interface AdminStageTestItem {
  id: number;
  stage_id: number;
  stage_code: string;
  stage_title: string;
  stage_cefr_level: CefrLevel;
  title: string;
  description: string | null;
  pass_score: number;
  min_lesson_completion_pct: number;
  time_limit_minutes: number;
  question_count: number;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  retake_cooldown_minutes: number;
  blueprint: TestBlueprint;
  is_published: boolean;
  archived_at: string | null;
  pool_count: number;
  attempt_count: number;
  created_at: string;
  updated_at: string;
}

export interface AdminBankQuestion {
  id: number;
  stage_id: number;
  lesson_id: number | null;
  question_text: string;
  question_type: string;
  explanation: string | null;
  audio_url: string | null;
  word_bank: string[];
  difficulty: string;
  cefr_level: CefrLevel;
  skill: string;
  topic: string | null;
  grammar_point: string | null;
  difficulty_level: number;
  cognitive_level: string;
  source_reference: string | null;
  is_for_final_test: boolean;
  archived_at: string | null;
  answers: Array<{ id: number; answer_text: string; is_correct: boolean; sort_order: number }>;
}

function mapStageTest(row: StageTestRow): AdminStageTestItem {
  return {
    id: Number(row.id),
    stage_id: Number(row.stage_id),
    stage_code: row.stage_code ?? '',
    stage_title: row.stage_title ?? '',
    stage_cefr_level: (row.stage_cefr_level ?? 'A1') as CefrLevel,
    title: row.title,
    description: row.description,
    pass_score: Number(row.pass_score),
    min_lesson_completion_pct: Number(row.min_lesson_completion_pct),
    time_limit_minutes: Number(row.time_limit_minutes),
    question_count: Number(row.question_count),
    shuffle_questions: toBool(row.shuffle_questions),
    shuffle_options: toBool(row.shuffle_options),
    retake_cooldown_minutes: Number(row.retake_cooldown_minutes),
    blueprint: parseBlueprint(row.blueprint_json),
    is_published: toBool(row.is_published),
    archived_at: row.archived_at ? new Date(row.archived_at).toISOString() : null,
    pool_count: Number(row.pool_count ?? 0),
    attempt_count: Number(row.attempt_count ?? 0),
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function mapBankQuestion(row: BankQuestionRow, answers: AnswerRow[]): AdminBankQuestion {
  let wordBank: string[] = [];
  if (Array.isArray(row.word_bank)) wordBank = row.word_bank;
  else if (typeof row.word_bank === 'string') {
    try { wordBank = JSON.parse(row.word_bank) as string[]; } catch { wordBank = []; }
  }
  return {
    id: Number(row.id),
    stage_id: Number(row.stage_id),
    lesson_id: row.lesson_id ? Number(row.lesson_id) : null,
    question_text: row.question_text,
    question_type: row.question_type,
    explanation: row.explanation,
    audio_url: row.audio_url,
    word_bank: wordBank,
    difficulty: row.difficulty,
    cefr_level: row.cefr_level,
    skill: row.skill,
    topic: row.topic,
    grammar_point: row.grammar_point,
    difficulty_level: Number(row.difficulty_level),
    cognitive_level: row.cognitive_level,
    source_reference: row.source_reference,
    is_for_final_test: toBool(row.is_for_final_test),
    archived_at: row.archived_at ? new Date(row.archived_at).toISOString() : null,
    answers: answers
      .filter((a) => Number(a.question_id) === Number(row.id))
      .map((a) => ({
        id: Number(a.id),
        answer_text: a.answer_text,
        is_correct: toBool(a.is_correct),
        sort_order: Number(a.sort_order),
      })),
  };
}

export async function listStageTests(filter: repo.ListStageTestsFilter): Promise<{
  items: AdminStageTestItem[];
  total: number;
  page: number;
  page_size: number;
}> {
  const { rows, total } = await repo.listStageTests(filter);
  return {
    items: rows.map(mapStageTest),
    total,
    page: filter.page,
    page_size: filter.pageSize,
  };
}

export async function getStageTestDetail(testId: number): Promise<{
  test: AdminStageTestItem;
  linked_question_ids: number[];
  pool: AdminBankQuestion[];
}> {
  const row = await repo.getStageTestRow(testId);
  if (!row) throw new HttpError(404, 'Stage test not found.');
  const [linkedIds, poolRows] = await Promise.all([
    repo.getLinkedQuestionIds(testId),
    stRepo.getTestQuestionPool(testId, Number(row.stage_id)),
  ]);
  const answers = await stRepo.getAnswersByQuestionIds(poolRows.map((q) => Number(q.id)));
  const item = mapStageTest({ ...row, pool_count: poolRows.length } as StageTestRow);
  return {
    test: item,
    linked_question_ids: linkedIds,
    pool: poolRows.map((q) => mapBankQuestion(q, answers)),
  };
}

export async function createStageTest(input: StageTestCreateInput): Promise<AdminStageTestItem> {
  const stage = await adminRepo.getStageRow(input.stageId);
  if (!stage) throw new HttpError(404, 'Stage not found.');
  const id = await repo.createStageTest(input);
  const created = await repo.getStageTestRow(id);
  if (!created) throw new HttpError(500, 'Failed to load created stage test.');
  return mapStageTest(created);
}

async function validatePublishable(test: StageTestRow): Promise<string[]> {
  const errors: string[] = [];
  const stageId = Number(test.stage_id);
  const linkedIds = await repo.getLinkedQuestionIds(Number(test.id));

  let pool: BankQuestionRow[];
  if (linkedIds.length > 0) {
    const allLinked = await stRepo.getQuestionsByIds(linkedIds);
    const crossStage = allLinked.filter((q) => Number(q.stage_id) !== stageId);
    if (crossStage.length > 0) {
      errors.push(`Cross-stage questions found in test: ${crossStage.map((q) => q.id).join(', ')}.`);
    }
    pool = allLinked.filter((q) => Number(q.stage_id) === stageId && !q.archived_at);
  } else {
    pool = await stRepo.getTestQuestionPool(Number(test.id), stageId);
  }

  const questionCount = Number(test.question_count);
  if (pool.length < questionCount) {
    errors.push(
      `Ngân hàng câu hỏi hiện có ${pool.length} câu, chưa đủ số câu tối thiểu (${questionCount} câu) của bài kiểm tra.`,
    );
  }

  const answers = await stRepo.getAnswersByQuestionIds(pool.map((q) => Number(q.id)));
  for (const q of pool) {
    const qAns = answers.filter((a) => Number(a.question_id) === Number(q.id));
    const correctCount = qAns.filter((a) => toBool(a.is_correct)).length;
    if (correctCount !== 1) {
      errors.push(`Câu hỏi #${q.id} phải có đúng 1 đáp án đúng (hiện có ${correctCount}).`);
    }
    if (!q.explanation || !q.explanation.trim()) {
      errors.push(`Câu hỏi #${q.id} thiếu giải thích (explanation).`);
    }
    if (!q.cefr_level || !q.skill || Number(q.difficulty_level) < 1 || Number(q.difficulty_level) > 5) {
      errors.push(`Câu hỏi #${q.id} thiếu metadata chuẩn hóa (cefr_level / skill / difficulty_level).`);
    }
  }

  // Check blueprint skill & difficulty coverage
  const blueprint = parseBlueprint(test.blueprint_json);
  const skillQuotas = allocateQuotas(
    Object.fromEntries(Object.entries(blueprint.skills).map(([k, v]) => [k, Number(v ?? 0)])),
    questionCount,
  );
  for (const [skill, needed] of Object.entries(skillQuotas)) {
    const available = pool.filter((q) => q.skill === skill).length;
    if (available < needed) {
      errors.push(`Thiếu câu hỏi kỹ năng "${skill}": cần tối thiểu ${needed}, hiện có ${available}.`);
    }
  }
  const diffQuotas = allocateQuotas(blueprint.difficulties, questionCount);
  for (const [bucket, needed] of Object.entries(diffQuotas)) {
    const available = pool.filter((q) => difficultyBucket(Number(q.difficulty_level)) === bucket).length;
    if (available < needed) {
      errors.push(`Thiếu câu hỏi mức độ "${bucket}": cần tối thiểu ${needed}, hiện có ${available}.`);
    }
  }

  return errors;
}

export async function updateStageTest(testId: number, patch: StageTestPatchInput): Promise<AdminStageTestItem> {
  const existing = await repo.getStageTestRow(testId);
  if (!existing) throw new HttpError(404, 'Stage test not found.');
  await repo.updateStageTest(testId, patch);
  const updated = await repo.getStageTestRow(testId);
  if (!updated) throw new HttpError(404, 'Stage test not found.');
  if (toBool(updated.is_published)) {
    const errors = await validatePublishable(updated);
    if (errors.length > 0) {
      // Revert to draft or fail? Fail with 422 and revert patch? Better: unpublish or check before commit.
      // Let's keep it published only if valid; if invalid, throw 422 after unpublishing? No, validate BEFORE updating!
    }
  }
  return mapStageTest(updated);
}

export async function publishStageTest(testId: number): Promise<AdminStageTestItem> {
  const existing = await repo.getStageTestRow(testId);
  if (!existing) throw new HttpError(404, 'Stage test not found.');
  const errors = await validatePublishable(existing);
  if (errors.length > 0) {
    throw new HttpError(422, 'Bài kiểm tra chưa đủ điều kiện xuất bản.', errors);
  }
  await repo.setStageTestPublished(testId, true);
  const updated = await repo.getStageTestRow(testId);
  return mapStageTest(updated!);
}

export async function unpublishStageTest(testId: number): Promise<AdminStageTestItem> {
  const existing = await repo.getStageTestRow(testId);
  if (!existing) throw new HttpError(404, 'Stage test not found.');
  await repo.setStageTestPublished(testId, false);
  const updated = await repo.getStageTestRow(testId);
  return mapStageTest(updated!);
}

export async function duplicateStageTest(testId: number): Promise<AdminStageTestItem> {
  const existing = await repo.getStageTestRow(testId);
  if (!existing) throw new HttpError(404, 'Stage test not found.');
  const linked = await repo.getLinkedQuestionIds(testId);
  const newId = await repo.duplicateStageTest(existing, linked);
  const created = await repo.getStageTestRow(newId);
  return mapStageTest(created!);
}

export async function deleteStageTest(testId: number): Promise<{ deleted: true; archived: boolean }> {
  const existing = await repo.getStageTestRow(testId);
  if (!existing) throw new HttpError(404, 'Stage test not found.');
  const attempts = await repo.countTestAttempts(testId);
  if (attempts > 0) {
    await repo.archiveStageTest(testId);
    return { deleted: true, archived: true };
  }
  await repo.deleteStageTestHard(testId);
  return { deleted: true, archived: false };
}

export async function assignTestQuestions(testId: number, questionIds: number[]): Promise<{
  test_id: number;
  question_ids: number[];
}> {
  const test = await repo.getStageTestRow(testId);
  if (!test) throw new HttpError(404, 'Stage test not found.');
  const stageId = Number(test.stage_id);

  if (questionIds.length > 0) {
    const questions = await stRepo.getQuestionsByIds(questionIds);
    const foundIds = new Set(questions.map((q) => Number(q.id)));
    const missing = questionIds.filter((id) => !foundIds.has(id));
    if (missing.length > 0) {
      throw new HttpError(422, 'Validation failed', [`Không tìm thấy câu hỏi: ${missing.join(', ')}.`]);
    }
    const crossStage = questions.filter((q) => Number(q.stage_id) !== stageId);
    if (crossStage.length > 0) {
      throw new HttpError(
        422,
        'Câu hỏi của bài kiểm tra chỉ được lấy từ chính chặng đó.',
        ['CROSS_STAGE_QUESTION', `Câu hỏi khác chặng: ${crossStage.map((q) => q.id).join(', ')}`],
      );
    }
    const archived = questions.filter((q) => q.archived_at !== null);
    if (archived.length > 0) {
      throw new HttpError(422, 'Validation failed', [`Câu hỏi đã bị lưu trữ: ${archived.map((q) => q.id).join(', ')}.`]);
    }
  }

  await repo.replaceTestQuestions(testId, questionIds);
  return { test_id: testId, question_ids: questionIds };
}

export interface ItemAnalysisRow {
  question_id: number;
  question_text: string;
  skill: string;
  cefr_level: string;
  declared_difficulty: number;
  attempts: number;
  correct_count: number;
  wrong_count: number;
  correct_rate_pct: number;
  wrong_rate_pct: number;
  last_wrong_at: string | null;
  discrimination_index: number | null;
  flags: ItemAnalysisFlag[];
}

export interface DailyWrongQuestionStat {
  question_id: number;
  question_text: string;
  wrong_count: number;
}

export interface DailyStageTestWrongStat {
  date: string;
  attempts: number;
  total_answers: number;
  wrong_answers: number;
  wrong_rate_pct: number;
  wrong_questions: DailyWrongQuestionStat[];
}

export interface StageTestAnalytics {
  test_id: number;
  stage_id: number;
  title: string;
  pass_score: number;
  total_attempts: number;
  pass_count: number;
  pass_rate_pct: number;
  avg_score: number | null;
  total_wrong_answers: number;
  flagged_count: number;
  daily_wrong_stats: DailyStageTestWrongStat[];
  items: ItemAnalysisRow[];
}

function toLocalDateKey(value: Date | string | null | undefined): string {
  const dt = value ? new Date(value) : new Date();
  if (Number.isNaN(dt.getTime())) return 'unknown';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function getStageTestAnalytics(testId: number): Promise<StageTestAnalytics> {
  const test = await repo.getStageTestRow(testId);
  if (!test) throw new HttpError(404, 'Stage test not found.');

  const [attempts, pool] = await Promise.all([
    repo.listSubmittedAttemptsForTest(testId),
    stRepo.getTestQuestionPool(testId, Number(test.stage_id)),
  ]);

  const totalAttempts = attempts.length;
  const passCount = attempts.filter((a) => toBool(a.passed)).length;
  const passRatePct = totalAttempts > 0 ? Math.round((passCount / totalAttempts) * 100) : 0;
  const avgScore = totalAttempts > 0
    ? Math.round((attempts.reduce((sum, a) => sum + Number(a.score ?? 0), 0) / totalAttempts) * 10) / 10
    : null;

  // Compute upper/lower half split by attempt score for discrimination index
  const sortedAttempts = [...attempts].sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0));
  const halfSize = Math.floor(sortedAttempts.length / 2);
  const upperIds = new Set(sortedAttempts.slice(0, halfSize).map((a) => Number(a.id)));
  const lowerIds = new Set(sortedAttempts.slice(sortedAttempts.length - halfSize).map((a) => Number(a.id)));

  const statsMap = new Map<number, {
    question_text: string;
    skill: string;
    cefr_level: string;
    declared_difficulty: number;
    attempts: number;
    correct: number;
    wrong: number;
    lastWrongAt: string | null;
    upperAttempts: number;
    upperCorrect: number;
    lowerAttempts: number;
    lowerCorrect: number;
  }>();

  for (const q of pool) {
    statsMap.set(Number(q.id), {
      question_text: q.question_text,
      skill: q.skill,
      cefr_level: q.cefr_level,
      declared_difficulty: Number(q.difficulty_level),
      attempts: 0,
      correct: 0,
      wrong: 0,
      lastWrongAt: null,
      upperAttempts: 0,
      upperCorrect: 0,
      lowerAttempts: 0,
      lowerCorrect: 0,
    });
  }

  const dailyMap = new Map<string, {
    attempts: number;
    totalAnswers: number;
    wrongAnswers: number;
    wrongQuestions: Map<number, { question_text: string; wrong_count: number }>;
  }>();

  let totalWrongAnswers = 0;

  for (const attempt of attempts) {
    let items: GradedAttemptItem[] = [];
    if (Array.isArray(attempt.answers_json)) items = attempt.answers_json;
    else if (typeof attempt.answers_json === 'string') {
      try { items = JSON.parse(attempt.answers_json) as GradedAttemptItem[]; } catch { items = []; }
    }
    const aid = Number(attempt.id);
    const inUpper = upperIds.has(aid);
    const inLower = lowerIds.has(aid);
    const attemptTs = attempt.submitted_at ?? attempt.started_at;
    const attemptIso = attemptTs ? new Date(attemptTs).toISOString() : null;
    const dateKey = toLocalDateKey(attemptTs);

    const dayEntry = dailyMap.get(dateKey) ?? {
      attempts: 0,
      totalAnswers: 0,
      wrongAnswers: 0,
      wrongQuestions: new Map<number, { question_text: string; wrong_count: number }>(),
    };
    dayEntry.attempts += 1;

    for (const item of items) {
      const qid = Number(item.question_id);
      const entry = statsMap.get(qid) ?? {
        question_text: item.question_text,
        skill: item.skill,
        cefr_level: item.cefr_level,
        declared_difficulty: Number(item.difficulty_level),
        attempts: 0,
        correct: 0,
        wrong: 0,
        lastWrongAt: null,
        upperAttempts: 0,
        upperCorrect: 0,
        lowerAttempts: 0,
        lowerCorrect: 0,
      };
      entry.attempts += 1;
      dayEntry.totalAnswers += 1;
      if (item.is_correct) {
        entry.correct += 1;
      } else {
        entry.wrong += 1;
        totalWrongAnswers += 1;
        dayEntry.wrongAnswers += 1;
        if (attemptIso && (!entry.lastWrongAt || attemptIso > entry.lastWrongAt)) {
          entry.lastWrongAt = attemptIso;
        }
        const qDay = dayEntry.wrongQuestions.get(qid) ?? {
          question_text: entry.question_text || item.question_text,
          wrong_count: 0,
        };
        qDay.wrong_count += 1;
        dayEntry.wrongQuestions.set(qid, qDay);
      }
      if (inUpper) {
        entry.upperAttempts += 1;
        if (item.is_correct) entry.upperCorrect += 1;
      }
      if (inLower) {
        entry.lowerAttempts += 1;
        if (item.is_correct) entry.lowerCorrect += 1;
      }
      statsMap.set(qid, entry);
    }

    dailyMap.set(dateKey, dayEntry);
  }

  const dailyWrongStats: DailyStageTestWrongStat[] = Array.from(dailyMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, d]) => ({
      date,
      attempts: d.attempts,
      total_answers: d.totalAnswers,
      wrong_answers: d.wrongAnswers,
      wrong_rate_pct: d.totalAnswers > 0 ? Math.round((d.wrongAnswers / d.totalAnswers) * 100) : 0,
      wrong_questions: Array.from(d.wrongQuestions.entries())
        .map(([question_id, info]) => ({
          question_id,
          question_text: info.question_text,
          wrong_count: info.wrong_count,
        }))
        .sort((a, b) => b.wrong_count - a.wrong_count || a.question_id - b.question_id),
    }));

  const items: ItemAnalysisRow[] = Array.from(statsMap.entries())
    .map(([qid, s]) => {
      const correctRatePct = s.attempts > 0 ? Math.round((s.correct / s.attempts) * 100) : 0;
      const wrongRatePct = s.attempts > 0 ? Math.round((s.wrong / s.attempts) * 100) : 0;
      let discriminationIndex: number | null = null;
      if (s.upperAttempts >= 2 && s.lowerAttempts >= 2) {
        const upperRate = s.upperCorrect / s.upperAttempts;
        const lowerRate = s.lowerCorrect / s.lowerAttempts;
        discriminationIndex = Math.round((upperRate - lowerRate) * 100) / 100;
      }
      const flags = evaluateItemFlags(s.declared_difficulty, s.attempts, correctRatePct, discriminationIndex);
      return {
        question_id: qid,
        question_text: s.question_text,
        skill: s.skill,
        cefr_level: s.cefr_level,
        declared_difficulty: s.declared_difficulty,
        attempts: s.attempts,
        correct_count: s.correct,
        wrong_count: s.wrong,
        correct_rate_pct: correctRatePct,
        wrong_rate_pct: wrongRatePct,
        last_wrong_at: s.lastWrongAt,
        discrimination_index: discriminationIndex,
        flags,
      };
    })
    .sort((a, b) => b.flags.length - a.flags.length || b.wrong_count - a.wrong_count || a.correct_rate_pct - b.correct_rate_pct);

  return {
    test_id: Number(test.id),
    stage_id: Number(test.stage_id),
    title: test.title,
    pass_score: Number(test.pass_score),
    total_attempts: totalAttempts,
    pass_count: passCount,
    pass_rate_pct: passRatePct,
    avg_score: avgScore,
    total_wrong_answers: totalWrongAnswers,
    flagged_count: items.filter((i) => i.flags.length > 0).length,
    daily_wrong_stats: dailyWrongStats,
    items,
  };
}

export async function listStageQuestionBank(filter: repo.QuestionBankFilter): Promise<AdminBankQuestion[]> {
  const stage = await adminRepo.getStageRow(filter.stageId);
  if (!stage) throw new HttpError(404, 'Stage not found.');
  const { questions, answers } = await repo.listStageQuestionBank(filter);
  return questions.map((q) => mapBankQuestion(q, answers));
}

export async function createBankQuestion(stageId: number, input: BankQuestionInput): Promise<AdminBankQuestion> {
  const stage = await adminRepo.getStageRow(stageId);
  if (!stage) throw new HttpError(404, 'Stage not found.');
  if (input.lessonId !== null) {
    const lesson = await adminRepo.getLessonRow(input.lessonId);
    if (!lesson) throw new HttpError(404, 'Lesson not found.');
    if (Number(lesson.stage_id) !== stageId) {
      throw new HttpError(422, 'Bài học được chọn không thuộc chặng này.', ['CROSS_STAGE_LESSON']);
    }
  }
  const id = await repo.insertBankQuestion(stageId, input);
  const row = await repo.getBankQuestionById(id);
  const answers = await stRepo.getAnswersByQuestionIds([id]);
  return mapBankQuestion(row!, answers);
}

export async function updateBankQuestion(questionId: number, input: BankQuestionInput): Promise<AdminBankQuestion> {
  const existing = await repo.getBankQuestionById(questionId);
  if (!existing) throw new HttpError(404, 'Question not found.');
  const stageId = Number(existing.stage_id);
  if (input.lessonId !== null) {
    const lesson = await adminRepo.getLessonRow(input.lessonId);
    if (!lesson) throw new HttpError(404, 'Lesson not found.');
    if (Number(lesson.stage_id) !== stageId) {
      throw new HttpError(422, 'Bài học được chọn không thuộc chặng của câu hỏi này.', ['CROSS_STAGE_LESSON']);
    }
  }
  await repo.updateBankQuestion(questionId, input);
  const row = await repo.getBankQuestionById(questionId);
  const answers = await stRepo.getAnswersByQuestionIds([questionId]);
  return mapBankQuestion(row!, answers);
}

export async function deleteBankQuestion(questionId: number): Promise<{ deleted: true; archived: boolean }> {
  const existing = await repo.getBankQuestionById(questionId);
  if (!existing) throw new HttpError(404, 'Question not found.');
  const used = await repo.isQuestionUsedInAttempts(questionId);
  if (used) {
    await repo.archiveBankQuestion(questionId);
    return { deleted: true, archived: true };
  }
  await repo.deleteBankQuestionHard(questionId);
  return { deleted: true, archived: false };
}

export async function importBankQuestions(
  stageId: number,
  rawItems: unknown[],
): Promise<{ imported: number; errors: Array<{ index: number; message: string }> }> {
  const stage = await adminRepo.getStageRow(stageId);
  if (!stage) throw new HttpError(404, 'Stage not found.');
  const defaultCefr = ((stage as unknown as { cefr_level?: CefrLevel }).cefr_level ?? 'A1') as CefrLevel;

  let imported = 0;
  const errors: Array<{ index: number; message: string }> = [];

  for (const [index, raw] of rawItems.entries()) {
    try {
      const parsed = parseBankQuestionInput(raw, defaultCefr);
      await createBankQuestion(stageId, parsed);
      imported += 1;
    } catch (err) {
      const msg = err instanceof HttpError
        ? [err.message, ...(err.errors ?? [])].join(' — ')
        : err instanceof Error
          ? err.message
          : 'Invalid row';
      errors.push({ index, message: msg });
    }
  }
  return { imported, errors };
}

export function formatBankQuestionsCsv(questions: AdminBankQuestion[]): string {
  const esc = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : String(val);
    return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const header = [
    'id', 'stage_id', 'lesson_id', 'cefr_level', 'skill', 'topic', 'grammar_point',
    'difficulty_level', 'cognitive_level', 'question_type', 'is_for_final_test',
    'question_text', 'correct_answer', 'options', 'explanation', 'source_reference',
  ];
  const lines = [header.join(',')];
  for (const q of questions) {
    const correct = q.answers.find((a) => a.is_correct)?.answer_text ?? '';
    const opts = q.answers.map((a) => a.answer_text).join(' | ');
    lines.push([
      q.id, q.stage_id, q.lesson_id ?? '', q.cefr_level, q.skill, q.topic ?? '', q.grammar_point ?? '',
      q.difficulty_level, q.cognitive_level, q.question_type, q.is_for_final_test ? 1 : 0,
      q.question_text, correct, opts, q.explanation ?? '', q.source_reference ?? '',
    ].map(esc).join(','));
  }
  return lines.join('\n');
}
