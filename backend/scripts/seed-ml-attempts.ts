import 'dotenv/config';
import type { RowDataPacket } from 'mysql2';
import { pool } from '../src/db/pool';

interface DemoUserRow extends RowDataPacket {
  id: number;
  username: string;
  league_tier: string;
}

interface QuestionRow extends RowDataPacket {
  id: number;
  skill: string;
  question_type: string;
  difficulty_level: number;
}

interface AnswerRow extends RowDataPacket {
  question_id: number;
  answer_text: string;
  is_correct: number;
}

const RECOGNITION_TYPES = new Set(['multiple_choice', 'fill_choice', 'listen_choice']);
const MIN_HL = 0.05;
const MAX_HL = 274.0;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Deterministic PRNG (Mulberry32) so thesis demo metrics are 100% reproducible. */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeSkill(raw: string): string {
  if (raw === 'reading' || raw === 'writing') return 'reading_writing';
  return raw;
}

function toMySqlDateTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function makeWrongText(correct: string, distractors: string[], rand: () => number): string {
  if (distractors.length > 0) {
    return distractors[Math.floor(rand() * distractors.length)];
  }
  const words = correct.trim().split(/\s+/);
  if (words.length >= 2) {
    return [words[1], words[0], ...words.slice(2)].join(' ');
  }
  return correct.length > 2 ? `${correct.slice(0, -1)}x` : `${correct}s`;
}

async function main() {
  const rand = makeRng(20261220);
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
  const randInt = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

  const [demoUsers] = await pool.execute<DemoUserRow[]>(
    `SELECT id, username, league_tier
       FROM users
      WHERE username LIKE 'demo_%'
      ORDER BY id ASC`,
  );

  if (demoUsers.length === 0) {
    console.error('No demo_* users found. Run `npm run seed:demo` first.');
    process.exit(1);
  }

  const [questionRows] = await pool.execute<QuestionRow[]>(
    `SELECT id,
            COALESCE(skill, 'vocabulary') AS skill,
            question_type,
            COALESCE(difficulty_level, 2) AS difficulty_level
       FROM questions
      WHERE archived_at IS NULL
        AND lesson_id IS NOT NULL
      ORDER BY id ASC`,
  );

  const [answerRows] = await pool.execute<AnswerRow[]>(
    `SELECT question_id, answer_text, is_correct
       FROM answers
      ORDER BY question_id ASC, sort_order ASC`,
  );

  const correctByQ = new Map<number, string>();
  const wrongByQ = new Map<number, string[]>();
  for (const a of answerRows) {
    if (a.is_correct === 1) {
      if (!correctByQ.has(a.question_id)) correctByQ.set(a.question_id, a.answer_text);
    } else {
      const list = wrongByQ.get(a.question_id) ?? [];
      list.push(a.answer_text);
      wrongByQ.set(a.question_id, list);
    }
  }

  const questionsBySkill = new Map<string, QuestionRow[]>();
  for (const q of questionRows) {
    const sk = normalizeSkill(q.skill);
    const list = questionsBySkill.get(sk) ?? [];
    list.push(q);
    questionsBySkill.set(sk, list);
  }

  const skills = ['vocabulary', 'grammar', 'listening', 'speaking', 'reading_writing'] as const;
  for (const sk of skills) {
    if ((questionsBySkill.get(sk)?.length ?? 0) < 10) {
      console.error(`Not enough lesson questions for skill=${sk}`);
      process.exit(1);
    }
  }

  // Idempotent cleanup: only wipe previous seeded rows for demo_* accounts
  const userIds = demoUsers.map((u) => u.id);
  const placeholders = userIds.map(() => '?').join(',');
  const [delResult] = await pool.execute(
    `DELETE FROM learning_answer_attempts WHERE user_id IN (${placeholders})`,
    userIds,
  );
  const deletedRows = (delResult as { affectedRows?: number }).affectedRows ?? 0;

  const nowMs = Date.now();
  const DAY_MS = 86_400_000;
  // Realistic within-session (few minutes) + cross-day (0.5..2.5 day) study rhythm
  const gapsDays = [0.003, 0.006, 0.015, 0.25, 0.75, 1.5] as const;

  // Each demo user plays 5 skills x 18 attempts = 90 attempts (5,400 rows total)
  const insertValues: Array<[number, number, string, number, number, string]> = [];

  for (const user of demoUsers) {
    // Mix learner baseline naturally across users so 80/20 user-split has balanced ability distribution
    const personalAptitude = (rand() - 0.5) * 0.16;
    const userStartMs = nowMs - 24 * DAY_MS + Math.floor(rand() * 3 * DAY_MS);

    for (let skIdx = 0; skIdx < skills.length; skIdx += 1) {
      const sk = skills[skIdx];
      const poolForSkill = questionsBySkill.get(sk)!;
      // Pick 4 recurring questions per skill so HLR observes realistic multi-day review intervals
      const activeQuestions: QuestionRow[] = [];
      const usedIdx = new Set<number>();
      while (activeQuestions.length < 4) {
        const idx = Math.floor(rand() * poolForSkill.length);
        if (!usedIdx.has(idx)) {
          usedIdx.add(idx);
          activeQuestions.push(poolForSkill[idx]);
        }
      }

      let known = rand() < clamp(0.32 + personalAptitude, 0.15, 0.5);
      // per-question memory state: [right, wrong, slow, total, lastDay]
      const itemState = new Map<number, [number, number, number, number, number]>();
      let dayOffset = skIdx * 0.04 + rand() * 0.3;

      for (let step = 0; step < 18; step += 1) {
        dayOffset += pick(gapsDays);
        const q = activeQuestions[step % activeQuestions.length];
        const isRecog = RECOGNITION_TYPES.has(q.question_type);
        const diff = clamp(Number(q.difficulty_level || 2), 1, 5);

        const st = itemState.get(q.id) ?? [0, 0, 0, 0, dayOffset];
        const delta = st[3] > 0 ? Math.max(0.01, dayOffset - st[4]) : 0;
        const slowRatio = st[3] > 0 ? st[2] / st[3] : 0;

        // Ground-truth cognitive decay + BKT knowledge state
        const trueHl = clamp(
          Math.pow(
            2,
            0.55
              + 0.9 * Math.sqrt(1 + st[0])
              - 0.85 * Math.sqrt(1 + st[1])
              - 0.35 * slowRatio
              - 0.22 * ((diff - 1) / 4),
          ),
          MIN_HL,
          MAX_HL,
        );
        const retention = st[3] > 0 ? Math.pow(2, -delta / trueHl) : 1;
        const pGuess = isRecog ? 0.24 : 0.05;
        const pSlip = isRecog ? 0.09 : 0.11;
        const effectiveKnown = known && rand() < retention;
        const pCorrect = effectiveKnown ? 1 - pSlip : pGuess;
        const isCorrect = rand() < pCorrect ? 1 : 0;

        const rtMs =
          isCorrect && !effectiveKnown && isRecog
            ? randInt(600, 1400)
            : effectiveKnown
              ? randInt(2400, 8200)
              : randInt(11000, 22000);

        const correctText = correctByQ.get(q.id) ?? 'answer';
        const submitted = isCorrect
          ? correctText
          : makeWrongText(correctText, wrongByQ.get(q.id) ?? [], rand);

        const attemptMs = Math.round(userStartMs + dayOffset * DAY_MS);
        insertValues.push([
          user.id,
          q.id,
          submitted.slice(0, 250),
          isCorrect,
          rtMs,
          toMySqlDateTime(attemptMs),
        ]);

        itemState.set(q.id, [
          st[0] + isCorrect,
          st[1] + (1 - isCorrect),
          st[2] + (rtMs > 14_000 ? 1 : 0),
          st[3] + 1,
          dayOffset,
        ]);
        if (!known && rand() < 0.24) known = true;
      }
    }
  }

  // Batch insert in chunks of 500
  const CHUNK_SIZE = 500;
  for (let i = 0; i < insertValues.length; i += CHUNK_SIZE) {
    const chunk = insertValues.slice(i, i + CHUNK_SIZE);
    const sqlPlaceholders = chunk.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
    const flatParams = chunk.flat();
    await pool.execute(
      `INSERT INTO learning_answer_attempts
         (user_id, question_id, submitted_answer, is_correct, response_time_ms, created_at)
       VALUES ${sqlPlaceholders}`,
      flatParams,
    );
  }

  const [summaryRows] = await pool.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total_attempts,
            COUNT(DISTINCT user_id) AS distinct_users,
            ROUND(AVG(is_correct) * 100, 1) AS avg_accuracy_pct
       FROM learning_answer_attempts`,
  );

  console.log('Seeded ML raw attempts successfully:', {
    cleared_old_demo_rows: deletedRows,
    inserted_rows: insertValues.length,
    demo_users_seeded: demoUsers.length,
    db_totals: summaryRows[0],
  });
  await pool.end();
}

main().catch((err) => {
  console.error('Failed to seed ML attempts:', err);
  process.exit(1);
});
