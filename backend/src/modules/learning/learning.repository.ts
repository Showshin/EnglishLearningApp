import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../../db/pool';
import { awardEligibleBadges } from '../badges/badges.repository';
import type { Badge } from '../badges/badges.types';
import {
  bumpStandingCounter,
  grantInTx,
  recordActivityInTx,
} from '../gamification/gamification.repository';
import { levelForXp } from '../gamification/gamification.levels';
import { REWARDS } from '../gamification/gamification.rewards';
import type { LedgerEntry } from '../gamification/gamification.types';
import { HttpError } from '../../middleware/error-handler';
import { playableLesson } from './lesson-visibility';
import type {
  AnswerRow,
  LessonRow,
  ProgressRow,
  QuestionRow,
  StageRow,
} from './learning.types';

const lessonSelect = `l.id, l.stage_id, l.code, l.title, l.topic, l.sort_order,
  (SELECT COUNT(*) FROM questions q WHERE q.lesson_id = l.id) AS question_count`;

export async function getAllStages(): Promise<StageRow[]> {
  const [rows] = await pool.execute<StageRow[]>(
    `SELECT s.id, s.code, s.title, s.description, s.cefr_level, s.can_do_vi, s.can_do_en,
            s.theme_key, s.accent_color, s.sort_order,
            (SELECT COUNT(*) FROM lessons l WHERE l.stage_id = s.id AND ${playableLesson}) AS lesson_count,
            (SELECT COUNT(*) FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.stage_id = s.id AND q.archived_at IS NULL) AS question_count
     FROM stages s
     ORDER BY s.sort_order ASC, s.id ASC`,
  );
  return rows;
}

export async function getStageById(stageId: number): Promise<StageRow | undefined> {
  const [rows] = await pool.execute<StageRow[]>(
    `SELECT s.id, s.code, s.title, s.description, s.cefr_level, s.can_do_vi, s.can_do_en,
            s.theme_key, s.accent_color, s.sort_order,
            (SELECT COUNT(*) FROM lessons l WHERE l.stage_id = s.id AND ${playableLesson}) AS lesson_count,
            (SELECT COUNT(*) FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.stage_id = s.id AND q.archived_at IS NULL) AS question_count
     FROM stages s
     WHERE s.id = ? LIMIT 1`,
    [stageId],
  );
  return rows[0];
}

export async function getPlayableLessons(stageId?: number): Promise<LessonRow[]> {
  const [rows] = await pool.execute<LessonRow[]>(
    `SELECT ${lessonSelect} FROM lessons l JOIN stages s ON s.id = l.stage_id
     WHERE ${playableLesson} ${stageId === undefined ? '' : 'AND l.stage_id = ?'}
     ORDER BY s.sort_order, s.id, l.sort_order, l.id`,
    stageId === undefined ? [] : [stageId],
  );
  return rows;
}

/**
 * Every lesson id in curriculum order (stage sort order, then lesson sort order).
 * The learner's frontier is measured against this list, not against a single
 * stage, so adding a lesson to an old stage cannot move the road backwards.
 */
export async function getOrderedLessonIds(): Promise<number[]> {
  interface Row extends RowDataPacket {
    id: number;
  }
  const [rows] = await pool.execute<Row[]>(
    `SELECT l.id
     FROM lessons l
     JOIN stages s ON s.id = l.stage_id
     WHERE ${playableLesson}
     ORDER BY s.sort_order, s.id, l.sort_order, l.id`,
  );
  return rows.map((row) => Number(row.id));
}

export async function getLessonById(lessonId: number): Promise<LessonRow | undefined> {
  const [rows] = await pool.execute<LessonRow[]>(
    `SELECT ${lessonSelect} FROM lessons l WHERE l.id = ? AND ${playableLesson} LIMIT 1`,
    [lessonId],
  );
  return rows[0];
}

export async function getQuestionsByLesson(lessonId: number): Promise<QuestionRow[]> {
  const [rows] = await pool.execute<QuestionRow[]>(
    `SELECT q.id, COALESCE(q.stage_id, l.stage_id) AS stage_id, q.lesson_id,
            q.question_text, q.question_type,
            COALESCE(q.skill, 'vocabulary') AS skill,
            COALESCE(q.topic, l.topic) AS topic,
            q.grammar_point,
            COALESCE(q.difficulty_level, 2) AS difficulty_level,
            q.explanation, q.audio_url, q.word_bank, q.difficulty, q.sort_order
     FROM questions q
     JOIN lessons l ON l.id = q.lesson_id
     WHERE q.lesson_id = ? AND q.archived_at IS NULL
     ORDER BY q.difficulty_level ASC, q.sort_order ASC`,
    [lessonId],
  );
  return rows;
}

export async function getQuestionsByStage(stageId: number): Promise<QuestionRow[]> {
  const [rows] = await pool.execute<QuestionRow[]>(
    `SELECT q.id, COALESCE(q.stage_id, l.stage_id) AS stage_id, q.lesson_id,
            q.question_text, q.question_type,
            COALESCE(q.skill, 'vocabulary') AS skill,
            COALESCE(q.topic, l.topic) AS topic,
            q.grammar_point,
            COALESCE(q.difficulty_level, 2) AS difficulty_level,
            q.explanation, q.audio_url, q.word_bank, q.difficulty, q.sort_order
     FROM questions q
     JOIN lessons l ON l.id = q.lesson_id
     WHERE l.stage_id = ? AND q.archived_at IS NULL
     ORDER BY q.lesson_id ASC, q.difficulty_level ASC, q.sort_order ASC`,
    [stageId],
  );
  return rows;
}

export async function getQuestionInStage(stageId: number, questionId: number): Promise<QuestionRow | undefined> {
  const [rows] = await pool.execute<QuestionRow[]>(
    `SELECT q.id, COALESCE(q.stage_id, l.stage_id) AS stage_id, q.lesson_id,
            q.question_text, q.question_type,
            COALESCE(q.skill, 'vocabulary') AS skill,
            COALESCE(q.topic, l.topic) AS topic,
            q.grammar_point,
            COALESCE(q.difficulty_level, 2) AS difficulty_level,
            q.explanation, q.audio_url, q.word_bank, q.difficulty, q.sort_order
     FROM questions q
     LEFT JOIN lessons l ON l.id = q.lesson_id
     WHERE q.id = ? AND COALESCE(q.stage_id, l.stage_id) = ? AND q.archived_at IS NULL
     LIMIT 1`,
    [questionId, stageId],
  );
  return rows[0];
}

export async function getQuestionsByIdsInStage(stageId: number, questionIds: number[]): Promise<QuestionRow[]> {
  if (questionIds.length === 0) return [];
  const placeholders = questionIds.map(() => '?').join(', ');
  const [rows] = await pool.execute<QuestionRow[]>(
    `SELECT q.id, COALESCE(q.stage_id, l.stage_id) AS stage_id, q.lesson_id,
            q.question_text, q.question_type,
            COALESCE(q.skill, 'vocabulary') AS skill,
            COALESCE(q.topic, l.topic) AS topic,
            q.grammar_point,
            COALESCE(q.difficulty_level, 2) AS difficulty_level,
            q.explanation, q.audio_url, q.word_bank, q.difficulty, q.sort_order
     FROM questions q
     LEFT JOIN lessons l ON l.id = q.lesson_id
     WHERE COALESCE(q.stage_id, l.stage_id) = ?
       AND q.id IN (${placeholders})
       AND q.archived_at IS NULL`,
    [stageId, ...questionIds],
  );
  return rows;
}

export interface RawAttemptMasteryRow extends RowDataPacket {
  stage_id: number;
  lesson_id: number | null;
  question_id: number;
  skill: string | null;
  question_type: string;
  topic: string | null;
  grammar_point: string | null;
  difficulty_level: number;
  submitted_answer: string | null;
  correct_answer_text: string | null;
  is_correct: number | boolean;
  response_time_ms: number | null;
  created_at: Date;
}

export async function getUserAttemptSamples(
  userId: number,
  stageId?: number,
): Promise<RawAttemptMasteryRow[]> {
  try {
    const [rows] = await pool.execute<RawAttemptMasteryRow[]>(
      `SELECT COALESCE(q.stage_id, l.stage_id) AS stage_id,
              q.lesson_id,
              a.question_id,
              COALESCE(q.skill, 'vocabulary') AS skill,
              q.question_type,
              COALESCE(q.topic, l.topic) AS topic,
              q.grammar_point,
              COALESCE(q.difficulty_level, 2) AS difficulty_level,
              a.submitted_answer,
              (SELECT ans.answer_text FROM answers ans WHERE ans.question_id = a.question_id AND ans.is_correct = 1 LIMIT 1) AS correct_answer_text,
              a.is_correct,
              a.response_time_ms,
              a.created_at
       FROM learning_answer_attempts a
       JOIN questions q ON q.id = a.question_id
       LEFT JOIN lessons l ON l.id = q.lesson_id
       WHERE a.user_id = ?
         AND a.created_at >= NOW() - INTERVAL 90 DAY
         ${stageId !== undefined ? 'AND COALESCE(q.stage_id, l.stage_id) = ?' : ''}
       ORDER BY a.created_at ASC, a.id ASC`,
      stageId !== undefined ? [userId, stageId] : [userId],
    );
    return rows;
  } catch {
    return [];
  }
}

export interface RawStageTestAttemptRow extends RowDataPacket {
  stage_id: number;
  answers_json: string | null;
  submitted_at: Date | null;
}

export async function getSubmittedStageTestAttempts(
  userId: number,
  stageId?: number,
): Promise<RawStageTestAttemptRow[]> {
  try {
    const [rows] = await pool.execute<RawStageTestAttemptRow[]>(
      `SELECT stage_id, answers_json, submitted_at
       FROM stage_test_attempts
       WHERE user_id = ? AND status <> 'in_progress'
         ${stageId !== undefined ? 'AND stage_id = ?' : ''}
       ORDER BY submitted_at ASC, id ASC`,
      stageId !== undefined ? [userId, stageId] : [userId],
    );
    return rows;
  } catch {
    return [];
  }
}

export interface RawAiFeedbackCountRow extends RowDataPacket {
  feedback_type: string;
  cnt: number;
}

export async function getRecentAiFeedbackErrors(userId: number): Promise<RawAiFeedbackCountRow[]> {
  try {
    const [rows] = await pool.execute<RawAiFeedbackCountRow[]>(
      `SELECT f.feedback_type, COUNT(*) AS cnt
       FROM ai_feedback f
       JOIN messages m ON m.id = f.message_id
       JOIN chats c ON c.id = m.chat_id
       WHERE c.user_id = ?
         AND f.created_at >= NOW() - INTERVAL 14 DAY
       GROUP BY f.feedback_type`,
      [userId],
    );
    return rows;
  } catch {
    return [];
  }
}

/**
 * Schedules newly learned questions into SM-2 spaced repetition (1 day out) if not
 * already queued, closing the Ebbinghaus forgetting gap for first-try-correct items.
 */
export async function scheduleLearnedReviewItems(
  userId: number,
  questionIds: number[],
): Promise<void> {
  if (questionIds.length === 0) return;
  for (const qid of questionIds.slice(0, 3)) {
    await pool.execute(
      `INSERT IGNORE INTO review_items
         (user_id, kind, ref_id, source, ease, interval_days, repetitions, lapses, mistake_count, due_at)
       VALUES (?, 'question', ?, 'manual', 2.50, 1, 1, 0, 0, DATE_ADD(NOW(), INTERVAL 1 DAY))`,
      [userId, qid],
    ).catch(() => { /* non-blocking */ });
  }
}

export async function getAnswersByQuestions(questionIds: number[]): Promise<AnswerRow[]> {
  if (questionIds.length === 0) return [];
  const placeholders = questionIds.map(() => '?').join(', ');
  const [rows] = await pool.execute<AnswerRow[]>(
    `SELECT id, question_id, answer_text, is_correct, sort_order
     FROM answers WHERE question_id IN (${placeholders}) ORDER BY question_id, sort_order ASC`,
    questionIds,
  );
  return rows;
}

export async function recordAnswerAttempt(
  userId: number,
  questionId: number,
  answer: string,
  isCorrect: boolean,
  responseTimeMs: number | null = null,
): Promise<void> {
  await pool.execute(
    `INSERT INTO learning_answer_attempts
       (user_id, question_id, submitted_answer, is_correct, response_time_ms)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, questionId, answer, isCorrect, responseTimeMs],
  );
}

export async function getUserProgress(userId: number): Promise<ProgressRow[]> {
  const [rows] = await pool.execute<ProgressRow[]>(
    `SELECT id, user_id, lesson_id, status, score, started_at, completed_at, updated_at, attempts
     FROM progress WHERE user_id = ?`,
    [userId],
  );
  return rows;
}

export interface CompletionData {
  correctAnswers: number;
  totalQuestions: number;
  score: number;
  xpEarned: number;
  rcEarned: number;
  isFirstCompletion: boolean;
  badgesAwarded: Badge[];
  practiceSeconds: number | null;
  stageCompleted: boolean;
  stageReward: { rc: number; xp: number } | null;
  levelBefore: number;
  levelAfter: number;
}

export async function completeLesson(
  userId: number,
  lessonId: number,
  correctAnswers: number,
  totalQuestions: number,
  score: number,
  practiceSeconds: number | null = null,
): Promise<CompletionData> {
  const connection: PoolConnection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // Serialize a user's completions so XP and badge milestones cannot race.
    interface UserXpRow extends RowDataPacket {
      xp: number;
    }
    const [userRows] = await connection.execute<UserXpRow[]>(
      'SELECT xp FROM users WHERE id = ? FOR UPDATE',
      [userId],
    );
    if (!userRows[0]) throw new Error('User not found while completing lesson.');
    const levelBefore = levelForXp(Number(userRows[0].xp));

    const [[lesson]] = await connection.execute<Array<RowDataPacket & { stage_id: number }>>(
      `SELECT l.stage_id FROM lessons l WHERE l.id = ? AND ${playableLesson} FOR UPDATE`,
      [lessonId],
    );
    if (!lesson) throw new HttpError(404, 'Lesson not found.');
    const stageId = Number(lesson.stage_id);

    const [progressRows] = await connection.execute<ProgressRow[]>(
      `SELECT id, status, attempts FROM progress WHERE user_id = ? AND lesson_id = ? LIMIT 1 FOR UPDATE`,
      [userId, lessonId],
    );
    const existing = progressRows[0];
    const isFirstCompletion = !existing || existing.status !== 'completed';
    const attemptNumber = Number(existing?.attempts ?? 0) + 1;

    const now = new Date();

    if (existing) {
      await connection.execute(
        `UPDATE progress
         SET status = 'completed', score = ?, completed_at = ?, updated_at = ?,
             practice_seconds = COALESCE(?, practice_seconds),
             attempts = attempts + 1
         WHERE user_id = ? AND lesson_id = ?`,
        [score, now, now, practiceSeconds, userId, lessonId],
      );
    } else {
      await connection.execute<ResultSetHeader>(
        `INSERT INTO progress (user_id, lesson_id, status, score, started_at, completed_at, updated_at, practice_seconds, attempts)
         VALUES (?, ?, 'completed', ?, ?, ?, ?, ?, 1)`,
        [userId, lessonId, score, now, now, now, practiceSeconds],
      );
    }

    // 2. The first completion pays the full lesson reward. A replay pays half
    //    XP only, keyed by lesson + attempt; RC, RP and the stage bonus stay
    //    one-time. Every currency still goes through the ledger.
    const lessonRewards: LedgerEntry[] = isFirstCompletion
      ? [
          { currency: 'xp', amount: REWARDS.lessonXp, sourceType: 'lesson', sourceId: String(lessonId) },
          { currency: 'rc', amount: REWARDS.lessonRc, sourceType: 'lesson', sourceId: String(lessonId) },
          { currency: 'rp', amount: REWARDS.rpLesson, sourceType: 'lesson', sourceId: String(lessonId) },
        ]
      : [
          {
            currency: 'xp',
            amount: REWARDS.lessonReplayXp,
            sourceType: 'lesson_replay',
            sourceId: `${lessonId}:${attemptNumber}`,
          },
        ];

    // 3. Stage completion is decided inside the transaction: the previous
    //    out-of-transaction check could see a stale, half-committed stage.
    const [stageProgress] = await connection.execute<Array<RowDataPacket & {
      total: number; done: number;
    }>>(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(p.status = 'completed' AND p.score = 100), 0) AS done
       FROM lessons l
       LEFT JOIN progress p ON p.lesson_id = l.id AND p.user_id = ?
       WHERE l.stage_id = ? AND ${playableLesson}`,
      [userId, stageId],
    );
    const stageTotal = Number(stageProgress[0]?.total ?? 0);
    const stageDone = Number(stageProgress[0]?.done ?? 0);
    const stageCompleted = stageTotal > 0 && stageDone === stageTotal;

    const stageRewards: LedgerEntry[] = stageCompleted
      ? [
          { currency: 'rc', amount: REWARDS.stageRc, sourceType: 'stage', sourceId: String(stageId) },
          { currency: 'xp', amount: REWARDS.stageXp, sourceType: 'stage', sourceId: String(stageId) },
        ]
      : [];

    const outcome = await grantInTx(connection, userId, [...lessonRewards, ...stageRewards]);

    if (isFirstCompletion) {
      await recordActivityInTx(connection, userId, 'lesson', String(lessonId));
      await recordActivityInTx(connection, userId, 'answers', null, totalQuestions);
      await bumpStandingCounter(connection, userId, 'lessons');
    }

    interface CompletedCountRow extends RowDataPacket {
      completed_count: number;
    }
    const [completedRows] = await connection.execute<CompletedCountRow[]>(
      `SELECT COUNT(*) AS completed_count
       FROM progress WHERE user_id = ? AND status = 'completed' AND score = 100`,
      [userId],
    );
    const totalXp = Number(userRows[0].xp) + outcome.xpEarned;
    const badgesAwarded = await awardEligibleBadges(
      connection,
      userId,
      Number(completedRows[0]?.completed_count ?? 0),
      totalXp,
    );

    // A new badge pays a small RC bonus, keyed by badge code so it is paid once.
    if (badgesAwarded.length > 0) {
      await grantInTx(
        connection,
        userId,
        badgesAwarded.map((badge) => ({
          currency: 'rc' as const,
          amount: REWARDS.badgeRc,
          sourceType: 'badge',
          sourceId: badge.code,
        })),
      );
    }

    await connection.commit();

    const stageRewardPaid = stageRewards.length > 0
      && outcome.granted.some((entry) => entry.sourceType === 'stage');

    return {
      correctAnswers,
      totalQuestions,
      score,
      xpEarned: outcome.xpEarned,
      rcEarned: outcome.rcEarned,
      isFirstCompletion,
      badgesAwarded,
      practiceSeconds,
      stageCompleted: stageRewardPaid,
      stageReward: stageRewardPaid ? { rc: REWARDS.stageRc, xp: REWARDS.stageXp } : null,
      levelBefore,
      levelAfter: levelForXp(totalXp),
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export interface AdaptiveDecisionRow extends RowDataPacket {
  id: number;
  user_id: number;
  stage_id: number;
  source: 'gemini_decision' | 'llm_json' | 'heuristic_fallback';
  steering_mode: 'remediate_foundation' | 'reinforce_weakness' | 'standard_balanced' | 'challenge_accelerate';
  primary_focus_skill: 'vocabulary' | 'grammar' | 'listening' | 'speaking' | 'reading_writing' | 'balanced';
  difficulty_band: 'easy_scaffolding' | 'grade_level' | 'stretch_challenge';
  focus_grammar_point: string | null;
  confidence: number;
  evidence_snapshot_json: string | null;
  created_at: Date;
}

export async function saveAdaptiveDecision(input: {
  userId: number;
  stageId: number;
  source: 'gemini_decision' | 'llm_json' | 'heuristic_fallback';
  steeringMode: 'remediate_foundation' | 'reinforce_weakness' | 'standard_balanced';
  primaryFocusSkill: 'vocabulary' | 'grammar' | 'listening' | 'speaking' | 'reading_writing' | 'balanced';
  difficultyBand: 'easy_scaffolding' | 'grade_level';
  focusGrammarPoint: string | null;
  confidence: number;
  evidenceSnapshot: Record<string, unknown>;
}): Promise<void> {
  try {
    await pool.execute(
      `INSERT INTO user_adaptive_decisions
         (user_id, stage_id, source, steering_mode, primary_focus_skill, difficulty_band, focus_grammar_point, confidence, evidence_snapshot_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.userId,
        input.stageId,
        input.source,
        input.steeringMode,
        input.primaryFocusSkill,
        input.difficultyBand,
        input.focusGrammarPoint ? input.focusGrammarPoint.slice(0, 160) : null,
        Math.min(1, Math.max(0, Number(input.confidence || 0))),
        JSON.stringify(input.evidenceSnapshot),
      ],
    );
  } catch {
    // Non-blocking audit persistence (in case schema has not migrated yet in an older env)
  }
}

export async function getLatestAdaptiveDecision(
  userId: number,
  stageId: number,
): Promise<AdaptiveDecisionRow | null> {
  try {
    const [rows] = await pool.execute<AdaptiveDecisionRow[]>(
      `SELECT id, user_id, stage_id, source, steering_mode, primary_focus_skill,
              difficulty_band, focus_grammar_point, confidence, evidence_snapshot_json, created_at
       FROM user_adaptive_decisions
       WHERE user_id = ? AND stage_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [userId, stageId],
    );
    return rows[0] ?? null;
  } catch {
    return null;
  }
}
