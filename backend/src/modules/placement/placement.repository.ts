import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { inTransaction, pool } from '../../db/pool';
import type { AnswerRow, QuestionType } from '../learning/learning.types';
import type { CefrLevel, QuestionSkill } from '../stage-tests/stage-tests.types';
import {
  DEFAULT_PLACEMENT_CONFIG,
  type LearningGoal,
  type PlacementAttemptRow,
  type PlacementConfig,
  type PlacementQuestionPoolItem,
  type PlacementRecordedAnswer,
  type PlacementSkillBucket,
  type ProfileRow,
  type UpdateProfileInput,
  type UserLearningProfile,
} from './placement.types';

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function rowToProfile(row: ProfileRow): UserLearningProfile {
  return {
    user_id: Number(row.user_id),
    goal: row.goal,
    daily_minutes: Number(row.daily_minutes),
    target_cefr: row.target_cefr,
    diagnosed_cefr: row.diagnosed_cefr,
    focus_skills: safeJson<QuestionSkill[]>(row.focus_skills_json, []),
    placement_completed_at: row.placement_completed_at ? new Date(row.placement_completed_at).toISOString() : null,
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export function defaultProfile(userId: number): UserLearningProfile {
  return {
    user_id: userId,
    goal: 'general',
    daily_minutes: 15,
    target_cefr: 'B1',
    diagnosed_cefr: null,
    focus_skills: [],
    placement_completed_at: null,
    updated_at: null,
  };
}

export async function getUserProfile(userId: number): Promise<UserLearningProfile> {
  try {
    const [rows] = await pool.execute<ProfileRow[]>(
      `SELECT user_id, goal, daily_minutes, target_cefr, diagnosed_cefr,
              focus_skills_json, placement_completed_at, created_at, updated_at
       FROM user_learning_profiles
       WHERE user_id = ? LIMIT 1`,
      [userId],
    );
    return rows[0] ? rowToProfile(rows[0]) : defaultProfile(userId);
  } catch {
    return defaultProfile(userId);
  }
}

export async function upsertUserProfile(
  userId: number,
  patch: UpdateProfileInput & {
    diagnosed_cefr?: CefrLevel | null;
    placement_completed_at?: Date | null;
  },
): Promise<UserLearningProfile> {
  const existing = await getUserProfile(userId);
  const goal: LearningGoal = patch.goal ?? existing.goal;
  const dailyMinutes = patch.daily_minutes ?? existing.daily_minutes;
  const targetCefr: CefrLevel = patch.target_cefr ?? existing.target_cefr;
  const diagnosedCefr: CefrLevel | null = patch.diagnosed_cefr !== undefined
    ? patch.diagnosed_cefr
    : existing.diagnosed_cefr;
  const focusSkills: QuestionSkill[] = patch.focus_skills ?? existing.focus_skills;
  const placementCompletedAt = patch.placement_completed_at !== undefined
    ? patch.placement_completed_at
    : existing.placement_completed_at ? new Date(existing.placement_completed_at) : null;

  await pool.execute(
    `INSERT INTO user_learning_profiles
       (user_id, goal, daily_minutes, target_cefr, diagnosed_cefr, focus_skills_json, placement_completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       goal = VALUES(goal),
       daily_minutes = VALUES(daily_minutes),
       target_cefr = VALUES(target_cefr),
       diagnosed_cefr = VALUES(diagnosed_cefr),
       focus_skills_json = VALUES(focus_skills_json),
       placement_completed_at = VALUES(placement_completed_at)`,
    [
      userId,
      goal,
      dailyMinutes,
      targetCefr,
      diagnosedCefr,
      JSON.stringify(focusSkills),
      placementCompletedAt,
    ],
  );

  return getUserProfile(userId);
}

interface RawPoolQuestion extends RowDataPacket {
  id: number;
  stage_id: number;
  lesson_id: number;
  question_text: string;
  question_type: QuestionType;
  cefr_level: CefrLevel;
  skill: QuestionSkill;
  topic: string | null;
  grammar_point: string | null;
  difficulty_level: number;
  explanation: string | null;
  audio_url: string | null;
  word_bank: string | string[] | null;
}

interface PlacementConfigRow extends RowDataPacket {
  enabled: number;
  auto_prompt_on_register: number;
  standard_name: string;
  vocab_count: number;
  grammar_count: number;
  listening_count: number;
  reading_writing_count: number;
  pass_threshold_pct: number;
  min_skills_passed: number;
  updated_at: Date | null;
}

export async function getPlacementConfig(): Promise<PlacementConfig> {
  try {
    const [rows] = await pool.execute<PlacementConfigRow[]>(
      'SELECT * FROM placement_config WHERE id = 1 LIMIT 1',
    );
    const r = rows[0];
    if (!r) return DEFAULT_PLACEMENT_CONFIG;
    return {
      enabled: Boolean(r.enabled),
      auto_prompt_on_register: Boolean(r.auto_prompt_on_register),
      standard_name: r.standard_name || DEFAULT_PLACEMENT_CONFIG.standard_name,
      vocab_count: Number(r.vocab_count),
      grammar_count: Number(r.grammar_count),
      listening_count: Number(r.listening_count),
      reading_writing_count: Number(r.reading_writing_count),
      pass_threshold_pct: Number(r.pass_threshold_pct),
      min_skills_passed: Number(r.min_skills_passed),
      updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : null,
    };
  } catch {
    return DEFAULT_PLACEMENT_CONFIG;
  }
}

export async function updatePlacementConfig(patch: Partial<PlacementConfig>): Promise<PlacementConfig> {
  const cur = await getPlacementConfig();
  const next: PlacementConfig = {
    enabled: patch.enabled ?? cur.enabled,
    auto_prompt_on_register: patch.auto_prompt_on_register ?? cur.auto_prompt_on_register,
    standard_name: patch.standard_name ?? cur.standard_name,
    vocab_count: patch.vocab_count ?? cur.vocab_count,
    grammar_count: patch.grammar_count ?? cur.grammar_count,
    listening_count: patch.listening_count ?? cur.listening_count,
    reading_writing_count: patch.reading_writing_count ?? cur.reading_writing_count,
    pass_threshold_pct: patch.pass_threshold_pct ?? cur.pass_threshold_pct,
    min_skills_passed: patch.min_skills_passed ?? cur.min_skills_passed,
    updated_at: null,
  };
  await pool.execute(
    `INSERT INTO placement_config
       (id, enabled, auto_prompt_on_register, standard_name, vocab_count, grammar_count,
        listening_count, reading_writing_count, pass_threshold_pct, min_skills_passed)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = VALUES(enabled),
       auto_prompt_on_register = VALUES(auto_prompt_on_register),
       standard_name = VALUES(standard_name),
       vocab_count = VALUES(vocab_count),
       grammar_count = VALUES(grammar_count),
       listening_count = VALUES(listening_count),
       reading_writing_count = VALUES(reading_writing_count),
       pass_threshold_pct = VALUES(pass_threshold_pct),
       min_skills_passed = VALUES(min_skills_passed)`,
    [
      next.enabled ? 1 : 0,
      next.auto_prompt_on_register ? 1 : 0,
      next.standard_name,
      next.vocab_count,
      next.grammar_count,
      next.listening_count,
      next.reading_writing_count,
      next.pass_threshold_pct,
      next.min_skills_passed,
    ],
  );
  return getPlacementConfig();
}

export async function loadPlacementQuestionPool(): Promise<PlacementQuestionPoolItem[]> {
  let rows: RawPoolQuestion[] = [];
  try {
    const [flagged] = await pool.execute<RawPoolQuestion[]>(
      `SELECT q.id, COALESCE(q.stage_id, l.stage_id) AS stage_id, q.lesson_id,
              q.question_text, q.question_type,
              COALESCE(q.cefr_level, s.cefr_level, 'A1') AS cefr_level,
              COALESCE(q.skill, 'vocabulary') AS skill,
              COALESCE(q.topic, l.topic) AS topic,
              q.grammar_point,
              COALESCE(q.difficulty_level, 2) AS difficulty_level,
              q.explanation, q.audio_url, q.word_bank
       FROM questions q
       JOIN lessons l ON l.id = q.lesson_id
       JOIN stages s ON s.id = COALESCE(q.stage_id, l.stage_id)
       WHERE q.archived_at IS NULL
         AND q.is_for_placement = 1
         AND q.question_type <> 'speaking'
       ORDER BY q.id ASC`,
    );
    rows = flagged;
  } catch {
    rows = [];
  }

  if (rows.length < 10) {
    const [fallback] = await pool.execute<RawPoolQuestion[]>(
      `SELECT q.id, COALESCE(q.stage_id, l.stage_id) AS stage_id, q.lesson_id,
              q.question_text, q.question_type,
              COALESCE(q.cefr_level, s.cefr_level, 'A1') AS cefr_level,
              COALESCE(q.skill, 'vocabulary') AS skill,
              COALESCE(q.topic, l.topic) AS topic,
              q.grammar_point,
              COALESCE(q.difficulty_level, 2) AS difficulty_level,
              q.explanation, q.audio_url, q.word_bank
       FROM questions q
       JOIN lessons l ON l.id = q.lesson_id
       JOIN stages s ON s.id = COALESCE(q.stage_id, l.stage_id)
       WHERE q.archived_at IS NULL
         AND q.question_type <> 'speaking'
       ORDER BY q.id ASC`,
    );
    rows = fallback;
  }

  if (rows.length === 0) return [];
  const ids = rows.map((r) => Number(r.id));
  const placeholders = ids.map(() => '?').join(', ');
  const [answerRows] = await pool.execute<AnswerRow[]>(
    `SELECT id, question_id, answer_text, is_correct, sort_order
     FROM answers
     WHERE question_id IN (${placeholders})
     ORDER BY question_id ASC, sort_order ASC`,
    ids,
  );

  const answersByQuestion = new Map<number, PlacementQuestionPoolItem['answers']>();
  for (const a of answerRows) {
    const qid = Number(a.question_id);
    const list = answersByQuestion.get(qid) ?? [];
    list.push({
      id: Number(a.id),
      answer_text: a.answer_text,
      is_correct: a.is_correct === true || a.is_correct === 1,
      sort_order: Number(a.sort_order),
    });
    answersByQuestion.set(qid, list);
  }

  return rows
    .map((r): PlacementQuestionPoolItem => ({
      id: Number(r.id),
      stage_id: Number(r.stage_id),
      lesson_id: Number(r.lesson_id),
      question_text: r.question_text,
      question_type: r.question_type,
      cefr_level: r.cefr_level,
      skill: r.skill,
      topic: r.topic,
      grammar_point: r.grammar_point,
      difficulty_level: Number(r.difficulty_level || 2),
      explanation: r.explanation,
      audio_url: r.audio_url,
      word_bank: Array.isArray(r.word_bank)
        ? r.word_bank
        : typeof r.word_bank === 'string'
          ? safeJson<string[]>(r.word_bank, [])
          : [],
      answers: answersByQuestion.get(Number(r.id)) ?? [],
    }))
    .filter((q) => q.answers.length > 0);
}

export async function abandonInProgressAttempts(userId: number): Promise<void> {
  await pool.execute(
    `UPDATE placement_attempts
     SET status = 'abandoned'
     WHERE user_id = ? AND status = 'in_progress'`,
    [userId],
  );
}

export async function createPlacementAttempt(
  userId: number,
  initialCefr: CefrLevel,
  initialDifficulty: number,
  maxQuestions: number,
  firstQuestionId: number,
): Promise<number> {
  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO placement_attempts
       (user_id, status, current_cefr, current_difficulty, max_questions, asked_items_json, answers_json)
     VALUES (?, 'in_progress', ?, ?, ?, ?, ?)`,
    [userId, initialCefr, initialDifficulty, maxQuestions, JSON.stringify([firstQuestionId]), JSON.stringify([])],
  );
  return Number(res.insertId);
}

export async function getPlacementAttemptById(
  attemptId: number,
  userId: number,
): Promise<PlacementAttemptRow | undefined> {
  const [rows] = await pool.execute<PlacementAttemptRow[]>(
    `SELECT * FROM placement_attempts WHERE id = ? AND user_id = ? LIMIT 1`,
    [attemptId, userId],
  );
  return rows[0];
}

export async function getLatestCompletedPlacement(userId: number): Promise<PlacementAttemptRow | undefined> {
  try {
    const [rows] = await pool.execute<PlacementAttemptRow[]>(
      `SELECT * FROM placement_attempts
       WHERE user_id = ? AND status = 'completed'
       ORDER BY completed_at DESC, id DESC
       LIMIT 1`,
      [userId],
    );
    return rows[0];
  } catch {
    return undefined;
  }
}

export async function updatePlacementProgress(
  attemptId: number,
  currentCefr: CefrLevel,
  currentDifficulty: number,
  askedIds: number[],
  answers: PlacementRecordedAnswer[],
): Promise<void> {
  await pool.execute(
    `UPDATE placement_attempts
     SET current_cefr = ?, current_difficulty = ?, asked_items_json = ?, answers_json = ?
     WHERE id = ?`,
    [currentCefr, currentDifficulty, JSON.stringify(askedIds), JSON.stringify(answers), attemptId],
  );
}

export async function completePlacementAttempt(
  attemptId: number,
  userId: number,
  assignedCefr: CefrLevel,
  skillBreakdown: PlacementSkillBucket[],
  unlockedStageIds: number[],
  skippedStageIds: number[],
  aiSummary: string,
): Promise<void> {
  await inTransaction(async (conn) => {
    await conn.execute(
      `UPDATE placement_attempts
       SET status = 'completed',
           assigned_cefr = ?,
           skill_breakdown_json = ?,
           unlocked_stage_ids_json = ?,
           ai_summary = ?,
           completed_at = NOW()
       WHERE id = ? AND user_id = ?`,
      [
        assignedCefr,
        JSON.stringify(skillBreakdown),
        JSON.stringify(unlockedStageIds),
        aiSummary,
        attemptId,
        userId,
      ],
    );

    // Mark skipped lower stages as completed (placement skip-ahead) without overwriting existing higher best_score
    for (const stageId of skippedStageIds) {
      await conn.execute(
        `INSERT INTO user_stage_progress (user_id, stage_id, status, unlocked_at, completed_at, best_score)
         VALUES (?, ?, 'completed', NOW(), NOW(), 100)
         ON DUPLICATE KEY UPDATE
           status = 'completed',
           unlocked_at = COALESCE(unlocked_at, NOW()),
           completed_at = COALESCE(completed_at, NOW()),
           best_score = GREATEST(COALESCE(best_score, 0), 100)`,
        [userId, stageId],
      );
    }

    // Ensure target stage (and any unlocked stages not skipped) are unlocked
    for (const stageId of unlockedStageIds) {
      if (skippedStageIds.includes(stageId)) continue;
      await conn.execute(
        `INSERT INTO user_stage_progress (user_id, stage_id, status, unlocked_at)
         VALUES (?, ?, 'unlocked', NOW())
         ON DUPLICATE KEY UPDATE
           status = IF(status = 'locked', 'unlocked', status),
           unlocked_at = COALESCE(unlocked_at, NOW())`,
        [userId, stageId],
      );
    }
  });
}
