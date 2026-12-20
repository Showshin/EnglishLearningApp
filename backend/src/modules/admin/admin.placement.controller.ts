import type { RequestHandler } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../../db/pool';
import { HttpError } from '../../middleware/error-handler';
import { getPlacementConfig, updatePlacementConfig } from '../placement/placement.repository';
import type { PlacementConfig } from '../placement/placement.types';
import type { CefrLevel } from '../stage-tests/stage-tests.types';

const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

function parsePositiveInt(raw: unknown, label: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new HttpError(400, `Invalid ${label}.`);
  }
  return n;
}

function parseIntInRange(raw: unknown, label: string, min: number, max: number): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `${label} phải là số nguyên từ ${min} đến ${max}.`);
  }
  return n;
}

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface CoverageRow extends RowDataPacket {
  cefr_level: CefrLevel;
  skill_group: 'vocabulary' | 'grammar' | 'listening' | 'reading_writing';
  placement_count: number;
  total_count: number;
}

interface DistributionRow extends RowDataPacket {
  assigned_cefr: CefrLevel;
  cnt: number;
}

interface AttemptAggRow extends RowDataPacket {
  total_attempts: number;
  total_completed: number;
}

interface CompletedAnswersRow extends RowDataPacket {
  answers_json: string | null;
}

interface PostPlacementPassRow extends RowDataPacket {
  total_stage_tests: number;
  passed_stage_tests: number;
}

export const getPlacementOverview: RequestHandler = async (_req, res, next) => {
  try {
    const [
      config,
      [coverageRows],
      [distRows],
      [attemptAggRows],
      [completedAnswerRows],
      [postPassRows],
    ] = await Promise.all([
      getPlacementConfig(),
      pool.execute<CoverageRow[]>(
        `SELECT COALESCE(q.cefr_level, s.cefr_level, 'A1') AS cefr_level,
                CASE
                  WHEN q.skill = 'vocabulary' THEN 'vocabulary'
                  WHEN q.skill = 'grammar' THEN 'grammar'
                  WHEN q.skill = 'listening' THEN 'listening'
                  ELSE 'reading_writing'
                END AS skill_group,
                SUM(CASE WHEN q.is_for_placement = 1 THEN 1 ELSE 0 END) AS placement_count,
                COUNT(*) AS total_count
         FROM questions q
         JOIN lessons l ON l.id = q.lesson_id
         JOIN stages s ON s.id = COALESCE(q.stage_id, l.stage_id)
         WHERE q.archived_at IS NULL
           AND q.question_type <> 'speaking'
         GROUP BY cefr_level, skill_group`,
      ),
      pool.execute<DistributionRow[]>(
        `SELECT assigned_cefr, COUNT(*) AS cnt
         FROM placement_attempts
         WHERE status = 'completed' AND assigned_cefr IS NOT NULL
         GROUP BY assigned_cefr`,
      ),
      pool.execute<AttemptAggRow[]>(
        `SELECT COUNT(*) AS total_attempts,
                SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS total_completed
         FROM placement_attempts`,
      ),
      pool.execute<CompletedAnswersRow[]>(
        `SELECT answers_json
         FROM placement_attempts
         WHERE status = 'completed'
         ORDER BY completed_at DESC
         LIMIT 200`,
      ),
      pool.execute<PostPlacementPassRow[]>(
        `SELECT COUNT(*) AS total_stage_tests,
                SUM(CASE WHEN sta.passed = 1 THEN 1 ELSE 0 END) AS passed_stage_tests
         FROM stage_test_attempts sta
         JOIN user_learning_profiles ulp ON ulp.user_id = sta.user_id
         WHERE ulp.placement_completed_at IS NOT NULL
           AND sta.status = 'submitted'
           AND sta.submitted_at >= ulp.placement_completed_at`,
      ),
    ]);

    const coverageMap = new Map<string, { placement_count: number; total_count: number }>();
    for (const row of coverageRows) {
      coverageMap.set(`${row.cefr_level}:${row.skill_group}`, {
        placement_count: Number(row.placement_count || 0),
        total_count: Number(row.total_count || 0),
      });
    }

    const coverage_matrix = CEFR_LEVELS.map((cefr) => {
      const vocab = coverageMap.get(`${cefr}:vocabulary`) ?? { placement_count: 0, total_count: 0 };
      const grammar = coverageMap.get(`${cefr}:grammar`) ?? { placement_count: 0, total_count: 0 };
      const listening = coverageMap.get(`${cefr}:listening`) ?? { placement_count: 0, total_count: 0 };
      const reading_writing = coverageMap.get(`${cefr}:reading_writing`) ?? { placement_count: 0, total_count: 0 };
      return {
        cefr,
        vocabulary: vocab,
        grammar,
        listening,
        reading_writing,
        total_placement:
          vocab.placement_count + grammar.placement_count + listening.placement_count + reading_writing.placement_count,
        total_bank: vocab.total_count + grammar.total_count + listening.total_count + reading_writing.total_count,
      };
    });

    const distribution: Record<CefrLevel, number> = { A1: 0, A2: 0, B1: 0, B2: 0, C1: 0, C2: 0 };
    for (const r of distRows) {
      if (r.assigned_cefr in distribution) {
        distribution[r.assigned_cefr] = Number(r.cnt || 0);
      }
    }

    let totalAnswered = 0;
    let totalCorrect = 0;
    for (const row of completedAnswerRows) {
      const arr = safeJson<Array<{ is_correct?: boolean }>>(row.answers_json, []);
      for (const item of arr) {
        totalAnswered += 1;
        if (item.is_correct) totalCorrect += 1;
      }
    }
    const avg_accuracy_pct = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

    const totalStageTests = Number(postPassRows[0]?.total_stage_tests || 0);
    const passedStageTests = Number(postPassRows[0]?.passed_stage_tests || 0);
    const post_placement_stage_pass_rate_pct =
      totalStageTests > 0 ? Math.round((passedStageTests / totalStageTests) * 100) : null;

    res.json({
      success: true,
      data: {
        config,
        coverage_matrix,
        distribution,
        stats: {
          total_attempts: Number(attemptAggRows[0]?.total_attempts || 0),
          total_completed: Number(attemptAggRows[0]?.total_completed || 0),
          avg_accuracy_pct,
          post_placement_stage_pass_rate_pct,
          post_placement_stage_tests: totalStageTests,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const putPlacementConfig: RequestHandler = async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Partial<PlacementConfig> = {};

    if (body.enabled !== undefined) {
      if (typeof body.enabled !== 'boolean') {
        throw new HttpError(400, 'enabled phải là boolean.');
      }
      patch.enabled = body.enabled;
    }
    if (body.auto_prompt_on_register !== undefined) {
      if (typeof body.auto_prompt_on_register !== 'boolean') {
        throw new HttpError(400, 'auto_prompt_on_register phải là boolean.');
      }
      patch.auto_prompt_on_register = body.auto_prompt_on_register;
    }
    if (body.standard_name !== undefined) {
      if (typeof body.standard_name !== 'string' || !body.standard_name.trim() || body.standard_name.trim().length > 120) {
        throw new HttpError(400, 'Tên chuẩn đánh giá phải từ 1 đến 120 ký tự.');
      }
      patch.standard_name = body.standard_name.trim();
    }

    const vocabCount = parseIntInRange(body.vocab_count, 'Số câu Từ vựng', 1, 10);
    const grammarCount = parseIntInRange(body.grammar_count, 'Số câu Ngữ pháp', 1, 10);
    const listeningCount = parseIntInRange(body.listening_count, 'Số câu Nghe hiểu', 1, 10);
    const rwCount = parseIntInRange(body.reading_writing_count, 'Số câu Đọc & Viết', 1, 10);
    const passPct = parseIntInRange(body.pass_threshold_pct, 'Ngưỡng đạt (%)', 40, 95);
    const minSkills = parseIntInRange(body.min_skills_passed, 'Số kỹ năng tối thiểu đạt chuẩn', 1, 4);

    if (vocabCount !== undefined) patch.vocab_count = vocabCount;
    if (grammarCount !== undefined) patch.grammar_count = grammarCount;
    if (listeningCount !== undefined) patch.listening_count = listeningCount;
    if (rwCount !== undefined) patch.reading_writing_count = rwCount;
    if (passPct !== undefined) patch.pass_threshold_pct = passPct;
    if (minSkills !== undefined) patch.min_skills_passed = minSkills;

    const config = await updatePlacementConfig(patch);
    res.json({ success: true, data: { config } });
  } catch (error) {
    next(error);
  }
};

interface AdminPlacementQuestionRow extends RowDataPacket {
  id: number;
  stage_id: number;
  stage_title: string;
  lesson_id: number;
  lesson_title: string;
  question_text: string;
  question_type: string;
  cefr_level: CefrLevel;
  skill: string;
  difficulty_level: number;
  is_for_placement: number;
}

interface CountRow extends RowDataPacket {
  total: number;
}

export const listPlacementQuestions: RequestHandler = async (req, res, next) => {
  try {
    const cefr = typeof req.query.cefr === 'string' && CEFR_LEVELS.includes(req.query.cefr as CefrLevel)
      ? (req.query.cefr as CefrLevel)
      : undefined;
    const skill = typeof req.query.skill === 'string' && req.query.skill.trim() ? req.query.skill.trim() : undefined;
    const placementOnly = typeof req.query.placementOnly === 'string' ? req.query.placementOnly : 'all';
    const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 25) || 25));
    const offset = (page - 1) * pageSize;

    const clauses: string[] = ["q.archived_at IS NULL", "q.question_type <> 'speaking'"];
    const params: Array<string | number> = [];

    if (cefr) {
      clauses.push("COALESCE(q.cefr_level, s.cefr_level, 'A1') = ?");
      params.push(cefr);
    }
    if (skill) {
      if (skill === 'reading_writing') {
        clauses.push("q.skill IN ('reading', 'writing')");
      } else if (['vocabulary', 'grammar', 'listening', 'reading', 'writing'].includes(skill)) {
        clauses.push('q.skill = ?');
        params.push(skill);
      }
    }
    if (placementOnly === 'true' || placementOnly === '1') {
      clauses.push('q.is_for_placement = 1');
    } else if (placementOnly === 'false' || placementOnly === '0') {
      clauses.push('q.is_for_placement = 0');
    }
    if (q) {
      clauses.push('(q.question_text LIKE ? OR l.title LIKE ? OR l.topic LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }

    const whereSql = clauses.join(' AND ');

    const [[countRows], [rows]] = await Promise.all([
      pool.execute<CountRow[]>(
        `SELECT COUNT(*) AS total
         FROM questions q
         JOIN lessons l ON l.id = q.lesson_id
         JOIN stages s ON s.id = COALESCE(q.stage_id, l.stage_id)
         WHERE ${whereSql}`,
        params,
      ),
      pool.execute<AdminPlacementQuestionRow[]>(
        `SELECT q.id, COALESCE(q.stage_id, l.stage_id) AS stage_id, s.title AS stage_title,
                q.lesson_id, l.title AS lesson_title,
                q.question_text, q.question_type,
                COALESCE(q.cefr_level, s.cefr_level, 'A1') AS cefr_level,
                COALESCE(q.skill, 'vocabulary') AS skill,
                COALESCE(q.difficulty_level, 2) AS difficulty_level,
                COALESCE(q.is_for_placement, 0) AS is_for_placement
         FROM questions q
         JOIN lessons l ON l.id = q.lesson_id
         JOIN stages s ON s.id = COALESCE(q.stage_id, l.stage_id)
         WHERE ${whereSql}
         ORDER BY q.is_for_placement DESC, s.sort_order ASC, l.sort_order ASC, q.id ASC
         LIMIT ${pageSize} OFFSET ${offset}`,
        params,
      ),
    ]);

    res.json({
      success: true,
      data: {
        items: rows.map((r) => ({
          id: Number(r.id),
          stage_id: Number(r.stage_id),
          stage_title: r.stage_title,
          lesson_id: Number(r.lesson_id),
          lesson_title: r.lesson_title,
          question_text: r.question_text,
          question_type: r.question_type,
          cefr_level: r.cefr_level,
          skill: r.skill,
          difficulty_level: Number(r.difficulty_level || 2),
          is_for_placement: Boolean(r.is_for_placement),
        })),
        total: Number(countRows[0]?.total || 0),
        page,
        pageSize,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const patchPlacementQuestionFlag: RequestHandler = async (req, res, next) => {
  try {
    const questionId = parsePositiveInt(req.params.questionId, 'question ID');
    const isForPlacement = (req.body as { is_for_placement?: unknown } | undefined)?.is_for_placement;
    if (typeof isForPlacement !== 'boolean') {
      throw new HttpError(400, 'is_for_placement phải là boolean.');
    }

    const [result] = await pool.execute<ResultSetHeader>(
      'UPDATE questions SET is_for_placement = ? WHERE id = ? AND archived_at IS NULL',
      [isForPlacement ? 1 : 0, questionId],
    );
    if (result.affectedRows === 0) {
      throw new HttpError(404, 'Không tìm thấy câu hỏi.');
    }

    res.json({
      success: true,
      data: { question: { id: questionId, is_for_placement: isForPlacement } },
    });
  } catch (error) {
    next(error);
  }
};
