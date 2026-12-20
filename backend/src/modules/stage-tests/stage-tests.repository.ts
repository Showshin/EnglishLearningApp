import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { inTransaction, pool } from '../../db/pool';
import { playableLesson } from '../learning/lesson-visibility';
import type { AnswerRow } from '../learning/learning.types';
import type {
  BankQuestionRow,
  GradedAttemptItem,
  SkillBreakdownSummary,
  StageProgressStatus,
  StageTestAttemptRow,
  StageTestRow,
  UserStageProgressRow,
} from './stage-tests.types';

export interface OrderedStageRow extends RowDataPacket {
  id: number;
  code: string;
  title: string;
  sort_order: number;
  cefr_level: string;
  can_do_vi: string | null;
  can_do_en: string | null;
}

export async function getOrderedStages(): Promise<OrderedStageRow[]> {
  const [rows] = await pool.execute<OrderedStageRow[]>(
    `SELECT id, code, title, sort_order, cefr_level, can_do_vi, can_do_en
     FROM stages
     ORDER BY sort_order ASC, id ASC`,
  );
  return rows;
}

export async function getUserStageProgressRows(userId: number): Promise<UserStageProgressRow[]> {
  const [rows] = await pool.execute<UserStageProgressRow[]>(
    `SELECT user_id, stage_id, status, unlocked_at, completed_at, best_score, passed_attempt_id, updated_at
     FROM user_stage_progress
     WHERE user_id = ?`,
    [userId],
  );
  return rows;
}

export async function ensureFirstStageUnlocked(userId: number, firstStageId: number): Promise<void> {
  await pool.execute(
    `INSERT IGNORE INTO user_stage_progress (user_id, stage_id, status, unlocked_at)
     VALUES (?, ?, 'unlocked', NOW())`,
    [userId, firstStageId],
  );
}

export async function markStageInProgress(userId: number, stageId: number): Promise<void> {
  await pool.execute(
    `INSERT INTO user_stage_progress (user_id, stage_id, status, unlocked_at)
     VALUES (?, ?, 'in_progress', NOW())
     ON DUPLICATE KEY UPDATE
       status = IF(status = 'unlocked', 'in_progress', status),
       unlocked_at = COALESCE(unlocked_at, NOW())`,
    [userId, stageId],
  );
}

export async function getPublishedStageTestByStage(stageId: number): Promise<StageTestRow | undefined> {
  const [rows] = await pool.execute<StageTestRow[]>(
    `SELECT st.*, s.code AS stage_code, s.title AS stage_title, s.cefr_level AS stage_cefr_level
     FROM stage_tests st
     JOIN stages s ON s.id = st.stage_id
     WHERE st.stage_id = ? AND st.is_published = 1 AND st.archived_at IS NULL
     ORDER BY st.updated_at DESC, st.id DESC
     LIMIT 1`,
    [stageId],
  );
  return rows[0];
}

export async function getPublishedStageTestsAll(): Promise<StageTestRow[]> {
  const [rows] = await pool.execute<StageTestRow[]>(
    `SELECT st.*, s.code AS stage_code, s.title AS stage_title, s.cefr_level AS stage_cefr_level
     FROM stage_tests st
     JOIN stages s ON s.id = st.stage_id
     WHERE st.is_published = 1 AND st.archived_at IS NULL
     ORDER BY s.sort_order ASC, st.updated_at DESC, st.id DESC`,
  );
  return rows;
}

export async function getStageTestById(testId: number): Promise<StageTestRow | undefined> {
  const [rows] = await pool.execute<StageTestRow[]>(
    `SELECT st.*, s.code AS stage_code, s.title AS stage_title, s.cefr_level AS stage_cefr_level
     FROM stage_tests st
     JOIN stages s ON s.id = st.stage_id
     WHERE st.id = ?
     LIMIT 1`,
    [testId],
  );
  return rows[0];
}

/**
 * Returns eligible questions for a stage test, STRICTLY belonging to `stageId`.
 * If explicit mappings exist in `stage_test_questions`, draws from those (still
 * filtering `q.stage_id = ? AND q.archived_at IS NULL`). Otherwise draws from
 * `questions WHERE stage_id = ? AND is_for_final_test = 1 AND archived_at IS NULL`.
 */
export async function getTestQuestionPool(testId: number, stageId: number): Promise<BankQuestionRow[]> {
  const [linked] = await pool.execute<BankQuestionRow[]>(
    `SELECT q.*
     FROM stage_test_questions stq
     JOIN questions q ON q.id = stq.question_id
     WHERE stq.stage_test_id = ?
       AND q.stage_id = ?
       AND q.archived_at IS NULL
     ORDER BY stq.sort_order ASC, q.id ASC`,
    [testId, stageId],
  );
  if (linked.length > 0) return linked;

  const [stageBank] = await pool.execute<BankQuestionRow[]>(
    `SELECT q.*
     FROM questions q
     WHERE q.stage_id = ?
       AND q.is_for_final_test = 1
       AND q.archived_at IS NULL
     ORDER BY q.difficulty_level ASC, q.id ASC`,
    [stageId],
  );
  return stageBank;
}

export async function getQuestionsByIds(questionIds: number[]): Promise<BankQuestionRow[]> {
  if (questionIds.length === 0) return [];
  const placeholders = questionIds.map(() => '?').join(', ');
  const [rows] = await pool.execute<BankQuestionRow[]>(
    `SELECT * FROM questions WHERE id IN (${placeholders})`,
    questionIds,
  );
  return rows;
}

export async function getAnswersByQuestionIds(questionIds: number[]): Promise<AnswerRow[]> {
  if (questionIds.length === 0) return [];
  const placeholders = questionIds.map(() => '?').join(', ');
  const [rows] = await pool.execute<AnswerRow[]>(
    `SELECT id, question_id, answer_text, is_correct, sort_order
     FROM answers
     WHERE question_id IN (${placeholders})
     ORDER BY question_id ASC, sort_order ASC`,
    questionIds,
  );
  return rows;
}

export interface StageLessonCompletionRow extends RowDataPacket {
  stage_id: number;
  total_lessons: number;
  completed_lessons: number;
}

export async function getStageLessonCompletion(
  userId: number,
  stageId?: number,
): Promise<StageLessonCompletionRow[]> {
  const [rows] = await pool.execute<StageLessonCompletionRow[]>(
    `SELECT l.stage_id,
            COUNT(*) AS total_lessons,
            COALESCE(SUM(p.status = 'completed' AND p.score = 100), 0) AS completed_lessons
     FROM lessons l
     LEFT JOIN progress p ON p.lesson_id = l.id AND p.user_id = ?
     WHERE ${playableLesson} ${stageId !== undefined ? 'AND l.stage_id = ?' : ''}
     GROUP BY l.stage_id`,
    stageId !== undefined ? [userId, stageId] : [userId],
  );
  return rows;
}

export async function getUserAttemptsForTest(
  userId: number,
  stageTestId: number,
): Promise<StageTestAttemptRow[]> {
  const [rows] = await pool.execute<StageTestAttemptRow[]>(
    `SELECT *,
            UNIX_TIMESTAMP(submitted_at) * 1000 AS submitted_at_ms,
            UNIX_TIMESTAMP(NOW()) * 1000 AS db_now_ms
     FROM stage_test_attempts
     WHERE user_id = ? AND stage_test_id = ?
     ORDER BY started_at DESC, id DESC`,
    [userId, stageTestId],
  );
  return rows;
}

export async function getUserAttemptsAll(userId: number): Promise<StageTestAttemptRow[]> {
  const [rows] = await pool.execute<StageTestAttemptRow[]>(
    `SELECT *,
            UNIX_TIMESTAMP(submitted_at) * 1000 AS submitted_at_ms,
            UNIX_TIMESTAMP(NOW()) * 1000 AS db_now_ms
     FROM stage_test_attempts
     WHERE user_id = ?
     ORDER BY started_at DESC, id DESC`,
    [userId],
  );
  return rows;
}

export async function getAttemptById(attemptId: number): Promise<StageTestAttemptRow | undefined> {
  const [rows] = await pool.execute<StageTestAttemptRow[]>(
    `SELECT *,
            UNIX_TIMESTAMP(submitted_at) * 1000 AS submitted_at_ms,
            UNIX_TIMESTAMP(NOW()) * 1000 AS db_now_ms
     FROM stage_test_attempts
     WHERE id = ? LIMIT 1`,
    [attemptId],
  );
  return rows[0];
}

export async function createAttempt(input: {
  userId: number;
  stageTestId: number;
  stageId: number;
  questionIds: number[];
  optionOrder: Record<string, number[]>;
  totalQuestions: number;
  expiresAt: Date;
}): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `INSERT INTO stage_test_attempts
       (user_id, stage_test_id, stage_id, status, question_ids_json, option_order_json, total_questions, started_at, expires_at)
     VALUES (?, ?, ?, 'in_progress', ?, ?, ?, NOW(), ?)`,
    [
      input.userId,
      input.stageTestId,
      input.stageId,
      JSON.stringify(input.questionIds),
      JSON.stringify(input.optionOrder),
      input.totalQuestions,
      input.expiresAt,
    ],
  );
  return result.insertId;
}

export interface StageLessonsBriefRow extends RowDataPacket {
  id: number;
  title: string;
  topic: string;
  sort_order: number;
}

export async function getLessonsBriefByStage(stageId: number): Promise<StageLessonsBriefRow[]> {
  const [rows] = await pool.execute<StageLessonsBriefRow[]>(
    `SELECT id, title, topic, sort_order
     FROM lessons
     WHERE stage_id = ?
     ORDER BY sort_order ASC, id ASC`,
    [stageId],
  );
  return rows;
}

export async function getCompletedLessonsByStage(
  userId: number,
  stageId: number,
): Promise<StageLessonsBriefRow[]> {
  const [rows] = await pool.execute<StageLessonsBriefRow[]>(
    `SELECT l.id, l.title, l.topic, l.sort_order
     FROM lessons l
     JOIN progress p ON p.lesson_id = l.id AND p.user_id = ?
     WHERE l.stage_id = ? AND p.status = 'completed' AND p.score = 100
     ORDER BY l.sort_order ASC, l.id ASC`,
    [userId, stageId],
  );
  return rows;
}

export async function saveAttemptDraft(
  attemptId: number,
  draft: { saved_answers: Record<string, string>; flagged_question_ids: number[] },
): Promise<void> {
  await pool.execute(
    `UPDATE stage_test_attempts
     SET answers_json = ?
     WHERE id = ? AND status = 'in_progress'`,
    [JSON.stringify(draft), attemptId],
  );
}

export async function finalizeAttemptInTx(input: {
  attemptId: number;
  userId: number;
  stageId: number;
  status: 'submitted' | 'expired';
  items: GradedAttemptItem[];
  skillBreakdown: SkillBreakdownSummary;
  recommendedLessonIds: number[];
  score: number;
  correctCount: number;
  passed: boolean;
}): Promise<{ unlockedNextStage: { id: number; code: string; title: string } | null }> {
  return inTransaction(async (connection: PoolConnection) => {
    await connection.execute(
      `UPDATE stage_test_attempts
       SET status = ?,
           answers_json = ?,
           skill_breakdown_json = ?,
           recommended_lesson_ids_json = ?,
           score = ?,
           correct_count = ?,
           passed = ?,
           submitted_at = NOW()
       WHERE id = ?`,
      [
        input.status,
        JSON.stringify(input.items),
        JSON.stringify(input.skillBreakdown),
        JSON.stringify(input.recommendedLessonIds),
        input.score,
        input.correctCount,
        input.passed ? 1 : 0,
        input.attemptId,
      ],
    );

    // Update user_stage_progress for the current stage
    const nextStatus: StageProgressStatus = input.passed ? 'completed' : 'in_progress';
    await connection.execute(
      `INSERT INTO user_stage_progress
         (user_id, stage_id, status, unlocked_at, completed_at, best_score, passed_attempt_id)
       VALUES (?, ?, ?, NOW(), ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         status = IF(status = 'completed' OR VALUES(status) = 'completed', 'completed', VALUES(status)),
         unlocked_at = COALESCE(unlocked_at, NOW()),
         completed_at = IF(VALUES(status) = 'completed', COALESCE(completed_at, NOW()), completed_at),
         best_score = GREATEST(COALESCE(best_score, 0), VALUES(best_score)),
         passed_attempt_id = IF(VALUES(passed_attempt_id) IS NOT NULL, VALUES(passed_attempt_id), passed_attempt_id)`,
      [
        input.userId,
        input.stageId,
        nextStatus,
        input.passed ? new Date() : null,
        input.score,
        input.passed ? input.attemptId : null,
      ],
    );

    let unlockedNextStage: { id: number; code: string; title: string } | null = null;
    if (input.passed) {
      const [currentStageRows] = await connection.execute<Array<RowDataPacket & { sort_order: number }>>(
        'SELECT sort_order FROM stages WHERE id = ? LIMIT 1',
        [input.stageId],
      );
      const currentOrder = currentStageRows[0]?.sort_order;
      if (currentOrder !== undefined) {
        const [nextStageRows] = await connection.execute<Array<RowDataPacket & { id: number; code: string; title: string }>>(
          `SELECT id, code, title FROM stages WHERE sort_order > ? ORDER BY sort_order ASC LIMIT 1`,
          [currentOrder],
        );
        const nextStage = nextStageRows[0];
        if (nextStage) {
          const [existingNext] = await connection.execute<Array<RowDataPacket & { status: StageProgressStatus }>>(
            'SELECT status FROM user_stage_progress WHERE user_id = ? AND stage_id = ? LIMIT 1',
            [input.userId, nextStage.id],
          );
          const wasLocked = !existingNext[0] || existingNext[0].status === 'locked';
          await connection.execute(
            `INSERT INTO user_stage_progress (user_id, stage_id, status, unlocked_at)
             VALUES (?, ?, 'unlocked', NOW())
             ON DUPLICATE KEY UPDATE
               status = IF(status = 'locked', 'unlocked', status),
               unlocked_at = COALESCE(unlocked_at, NOW())`,
            [input.userId, nextStage.id],
          );
          if (wasLocked) {
            unlockedNextStage = {
              id: Number(nextStage.id),
              code: nextStage.code,
              title: nextStage.title,
            };
          }
        }
      }
    }

    return { unlockedNextStage };
  });
}
