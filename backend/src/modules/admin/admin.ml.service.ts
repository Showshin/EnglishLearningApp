import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RowDataPacket } from 'mysql2';
import { pool } from '../../db/pool';
import { HttpError } from '../../middleware/error-handler';
import {
  MODEL_WEIGHTS,
  reloadModelWeights,
  type AdaptivePolicyConfig,
  type BktParams,
  type HlrWeights,
  type KnowledgeModelWeights,
} from '../learning/knowledge-tracing';

export interface MlBenchmarkMetrics {
  roc_auc: number;
  brier: number;
  mae: number;
}

export interface MlRetrainReport {
  retrained_at: string;
  duration_ms: number;
  engine: 'node_native_ts';
  data_source: 'real_db' | 'calibrated_cohort';
  real_db_attempts: number;
  real_db_users: number;
  dataset_size: number;
  train_size: number;
  test_size: number;
  metrics: {
    baseline: MlBenchmarkMetrics;
    bkt: MlBenchmarkMetrics;
    hlr: MlBenchmarkMetrics | null;
  };
  weights: KnowledgeModelWeights;
}

export interface MlModelStatusResponse {
  weights: KnowledgeModelWeights;
  retraining_in_progress: boolean;
  db_stats: {
    total_attempts: number;
    distinct_users: number;
    total_decisions: number;
    min_attempts_for_real_db: number;
    min_users_for_real_db: number;
  };
  last_retrain: MlRetrainReport | null;
}

interface TrainRecord {
  user_id: number;
  skill: string;
  question_id: number;
  question_type: string;
  difficulty: number;
  is_correct: number; // 0 | 1
  response_ms: number;
  days_since_last: number;
  right_so_far: number;
  wrong_so_far: number;
  slow_ratio: number;
}

const RECOGNITION_TYPES = new Set(['multiple_choice', 'fill_choice', 'listen_choice']);
const MIN_HL = 0.05;
const MAX_HL = 274.0;
const MIN_REAL_ATTEMPTS = 150;
const MIN_REAL_USERS = 3;

let retrainingInProgress = false;
let lastRetrainReport: MlRetrainReport | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function resolveWeightsJsonPath(): string {
  const candidates = [
    resolve(__dirname, '../learning/model-weights.json'),
    resolve(process.cwd(), 'src/modules/learning/model-weights.json'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0];
}

// Deterministic PRNG (Mulberry32) for reproducible calibrated cohort when DB has few rows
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

function generateCalibratedCohort(nUsers = 120, seed = 42): TrainRecord[] {
  const rand = makeRng(seed);
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
  const randInt = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

  const skills = ['vocabulary', 'grammar', 'listening', 'speaking', 'reading_writing'] as const;
  const typesBySkill: Record<string, readonly string[]> = {
    vocabulary: ['multiple_choice', 'fill_choice'],
    grammar: ['fill_choice', 'word_order'],
    listening: ['listen_choice', 'listening'],
    speaking: ['speaking'],
    reading_writing: ['multiple_choice', 'translate'],
  };
  const gaps = [0.01, 0.02, 0.5, 1.0, 2.0, 4.0] as const;

  const records: TrainRecord[] = [];
  for (let uid = 1; uid <= nUsers; uid += 1) {
    for (let skIdx = 0; skIdx < skills.length; skIdx += 1) {
      const skill = skills[skIdx];
      let known = rand() < 0.28;
      const itemStats = new Map<number, [number, number, number, number, number]>();
      let day = 0;
      for (let step = 0; step < 18; step += 1) {
        day += pick(gaps);
        const qid = skIdx * 100 + (step % 7) + 1;
        const qtype = pick(typesBySkill[skill]);
        const isRecog = RECOGNITION_TYPES.has(qtype);
        const diff = randInt(1, 4);

        const st = itemStats.get(qid) ?? [0, 0, 0, 0, day];
        const delta = st[3] > 0 ? Math.max(0, day - st[4]) : 0;
        const slowRatio = st[3] > 0 ? st[2] / st[3] : 0;

        const trueHl = clamp(
          Math.pow(
            2,
            0.45
              + 0.85 * Math.sqrt(1 + st[0])
              - 0.9 * Math.sqrt(1 + st[1])
              - 0.35 * slowRatio
              - 0.22 * ((diff - 1) / 4),
          ),
          MIN_HL,
          MAX_HL,
        );
        const retention = st[3] > 0 ? Math.pow(2, -delta / trueHl) : 1;
        const pGuess = isRecog ? 0.25 : 0.05;
        const pSlip = isRecog ? 0.1 : 0.12;
        const effectiveKnown = known && rand() < retention;
        const pCorrect = effectiveKnown ? 1 - pSlip : pGuess;
        const correct = rand() < pCorrect ? 1 : 0;

        const rt = correct && !effectiveKnown && isRecog
          ? randInt(600, 1400)
          : effectiveKnown
            ? randInt(2500, 8500)
            : randInt(11000, 22000);

        records.push({
          user_id: uid,
          skill,
          question_id: qid,
          question_type: qtype,
          difficulty: diff,
          is_correct: correct,
          response_ms: rt,
          days_since_last: delta,
          right_so_far: st[0],
          wrong_so_far: st[1],
          slow_ratio: slowRatio,
        });

        itemStats.set(qid, [
          st[0] + correct,
          st[1] + (1 - correct),
          st[2] + (rt > 14_000 ? 1 : 0),
          st[3] + 1,
          day,
        ]);
        if (!known && rand() < 0.22) known = true;
      }
    }
  }
  return records;
}

function brierScore(yTrue: number[], yProb: number[]): number {
  if (yTrue.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < yTrue.length; i += 1) {
    const d = yTrue[i] - yProb[i];
    sum += d * d;
  }
  return sum / yTrue.length;
}

function maeScore(yTrue: number[], yProb: number[]): number {
  if (yTrue.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < yTrue.length; i += 1) sum += Math.abs(yTrue[i] - yProb[i]);
  return sum / yTrue.length;
}

function rocAuc(yTrue: number[], yProb: number[]): number {
  const nPos = yTrue.reduce((acc, y) => acc + (y === 1 ? 1 : 0), 0);
  const nNeg = yTrue.length - nPos;
  if (nPos === 0 || nNeg === 0) return 0.5;
  const pairs = yProb.map((p, i) => ({ p, y: yTrue[i] })).sort((a, b) => a.p - b.p);
  let rankSum = 0;
  let i = 0;
  while (i < pairs.length) {
    let j = i;
    while (j < pairs.length && pairs[j].p === pairs[i].p) j += 1;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k += 1) {
      if (pairs[k].y === 1) rankSum += avgRank;
    }
    i = j;
  }
  return (rankSum - (nPos * (nPos + 1)) / 2) / (nPos * nNeg);
}

function evaluateBaseline(records: TrainRecord[]): { yTrue: number[]; yProb: number[] } {
  const stats = new Map<string, [number, number]>();
  const yTrue: number[] = [];
  const yProb: number[] = [];
  for (const r of records) {
    const key = `${r.user_id}:${r.skill}`;
    const [ok, tot] = stats.get(key) ?? [0, 0];
    yProb.push(tot > 0 ? clamp(ok / tot, 0.05, 0.95) : 0.5);
    yTrue.push(r.is_correct);
    stats.set(key, [ok + r.is_correct, tot + 1]);
  }
  return { yTrue, yProb };
}

function predictBkt(
  records: TrainRecord[],
  recog: BktParams,
  prod: BktParams,
): { yTrue: number[]; yProb: number[] } {
  const pMap = new Map<string, number>();
  const yTrue: number[] = [];
  const yProb: number[] = [];

  for (const r of records) {
    const key = `${r.user_id}:${r.skill}`;
    const isRecog = RECOGNITION_TYPES.has(r.question_type);
    const params = isRecog ? recog : prod;
    const pL = pMap.get(key) ?? params.pInit;
    let pG = params.pGuess;
    let pT = params.pLearn;
    const pS = params.pSlip;

    const pPred = clamp(pL * (1 - pS) + (1 - pL) * pG, 0.001, 0.999);
    yTrue.push(r.is_correct);
    yProb.push(pPred);

    if (r.is_correct && isRecog && r.response_ms > 0 && r.response_ms < 1500) {
      pG = Math.min(0.45, pG + 0.15);
    } else if (r.is_correct && r.response_ms > 14_000) {
      pT *= 0.5;
    }

    const num = r.is_correct ? pL * (1 - pS) : pL * pS;
    const den = r.is_correct ? num + (1 - pL) * pG : num + (1 - pL) * (1 - pG);
    const post = den > 0 ? num / den : pL;
    pMap.set(key, clamp(post + (1 - post) * pT, 0.005, 0.995));
  }
  return { yTrue, yProb };
}

function fitBkt(train: TrainRecord[]): { recognition: BktParams; production: BktParams } {
  const recog: BktParams = { pInit: 0.3, pLearn: 0.22, pGuess: 0.25, pSlip: 0.1 };
  const prod: BktParams = { pInit: 0.25, pLearn: 0.2, pGuess: 0.12, pSlip: 0.12 };
  const bounds: Record<keyof BktParams, [number, number]> = {
    pInit: [0.1, 0.55],
    pLearn: [0.08, 0.45],
    pGuess: [0.03, 0.35],
    pSlip: [0.04, 0.25],
  };

  const logLoss = (r: BktParams, p: BktParams): number => {
    const { yTrue, yProb } = predictBkt(train, r, p);
    let total = 0;
    for (let i = 0; i < yTrue.length; i += 1) {
      const prob = clamp(yProb[i], 1e-6, 1 - 1e-6);
      total -= yTrue[i] ? Math.log(prob) : Math.log(1 - prob);
    }
    return total / Math.max(1, yTrue.length);
  };

  let bestLoss = logLoss(recog, prod);
  const keys: Array<keyof BktParams> = ['pInit', 'pLearn', 'pGuess', 'pSlip'];
  for (const step of [0.05, 0.02]) {
    for (const [group, isRecog] of [[recog, true], [prod, false]] as const) {
      for (const k of keys) {
        let [lo, hi] = bounds[k];
        if (!isRecog && k === 'pGuess') [lo, hi] = [0.12, 0.18];
        for (const delta of [-step, step]) {
          const cand: BktParams = { ...group, [k]: Number(clamp(group[k] + delta, lo, hi).toFixed(4)) };
          const curLoss = isRecog ? logLoss(cand, prod) : logLoss(recog, cand);
          if (curLoss < bestLoss) {
            bestLoss = curLoss;
            group[k] = cand[k];
          }
        }
      }
    }
  }
  return { recognition: recog, production: prod };
}

function hlrFeatures(r: TrainRecord): [number, number, number, number, number] {
  return [
    1,
    Math.sqrt(1 + r.right_so_far),
    Math.sqrt(1 + r.wrong_so_far),
    clamp(r.slow_ratio, 0, 1),
    clamp((r.difficulty - 1) / 4, 0, 1),
  ];
}

function fitHlr(train: TrainRecord[], epochs = 12, lr = 0.012, alpha = 0.01, l2 = 0.001): HlrWeights {
  const theta = [0.45, 0.8, -0.85, -0.35, -0.2];
  const reviewRows = train.filter((r) => r.days_since_last > 0);
  const sample = reviewRows.length > 0 ? reviewRows : train;

  for (let epoch = 0; epoch < epochs; epoch += 1) {
    for (const r of sample) {
      const x = hlrFeatures(r);
      let dot = 0;
      for (let j = 0; j < 5; j += 1) dot += theta[j] * x[j];
      const h = clamp(Math.pow(2, clamp(dot, -6, 8)), MIN_HL, MAX_HL);
      const delta = Math.max(0.01, r.days_since_last);
      const pHat = clamp(Math.pow(2, -delta / h), 0.001, 0.999);
      const pTrue = r.is_correct ? 0.98 : 0.02;
      const hTrue = clamp(-delta / Math.log2(pTrue), MIN_HL, MAX_HL);

      const dpDh = pHat * ((delta * Math.LN2) / (h * h));
      const dhDdot = h * Math.LN2;
      const dLDp = 2 * (pHat - pTrue);
      const dLDh = 2 * alpha * (h - hTrue);
      const gradDot = clamp((dLDp * dpDh + dLDh) * dhDdot, -2, 2);

      for (let j = 0; j < 5; j += 1) {
        theta[j] -= lr * (gradDot * x[j] + l2 * theta[j]);
      }
    }
  }

  return {
    bias: Number(clamp(theta[0], -0.4, 0.7).toFixed(4)),
    right: Number(clamp(theta[1], 0.35, 1.5).toFixed(4)),
    wrong: Number(clamp(theta[2], -1.6, -0.55).toFixed(4)),
    slowRatio: Number(clamp(theta[3], -0.8, -0.15).toFixed(4)),
    difficulty: Number(clamp(theta[4], -0.6, -0.1).toFixed(4)),
    minHalfLifeDays: MIN_HL,
    maxHalfLifeDays: MAX_HL,
    reviewThreshold: 0.5,
  };
}

function predictHlr(records: TrainRecord[], w: HlrWeights): { yTrue: number[]; yProb: number[] } {
  const yTrue: number[] = [];
  const yProb: number[] = [];
  for (const r of records) {
    if (r.days_since_last <= 0) continue;
    const x = hlrFeatures(r);
    const dot = w.bias * x[0] + w.right * x[1] + w.wrong * x[2] + w.slowRatio * x[3] + w.difficulty * x[4];
    const h = clamp(Math.pow(2, clamp(dot, -6, 8)), MIN_HL, MAX_HL);
    const p = clamp(Math.pow(2, -r.days_since_last / h), 0.001, 0.999);
    yTrue.push(r.is_correct);
    yProb.push(p);
  }
  return { yTrue, yProb };
}

interface DbStatsRow extends RowDataPacket {
  total_attempts: number;
  distinct_users: number;
}

interface DecisionCountRow extends RowDataPacket {
  total_decisions: number;
}

interface ExportAttemptRow extends RowDataPacket {
  user_id: number;
  skill: string;
  question_id: number;
  question_type: string;
  difficulty_level: number;
  is_correct: number | boolean;
  response_time_ms: number | null;
  created_at: Date | string;
}

async function fetchDbStats(): Promise<{ total_attempts: number; distinct_users: number; total_decisions: number }> {
  const [[attStats], [decStats]] = await Promise.all([
    pool.execute<DbStatsRow[]>(
      `SELECT COUNT(*) AS total_attempts, COUNT(DISTINCT user_id) AS distinct_users
         FROM learning_answer_attempts`,
    ),
    pool.execute<DecisionCountRow[]>(
      `SELECT COUNT(*) AS total_decisions FROM user_adaptive_decisions`,
    ).catch(() => [[{ total_decisions: 0 } as DecisionCountRow]]),
  ]);
  return {
    total_attempts: Number(attStats[0]?.total_attempts ?? 0),
    distinct_users: Number(attStats[0]?.distinct_users ?? 0),
    total_decisions: Number(decStats[0]?.total_decisions ?? 0),
  };
}

export async function getMlModelStatus(): Promise<MlModelStatusResponse> {
  const dbStats = await fetchDbStats();
  return {
    weights: {
      version: MODEL_WEIGHTS.version,
      trained_at: MODEL_WEIGHTS.trained_at,
      bkt: MODEL_WEIGHTS.bkt,
      hlr: MODEL_WEIGHTS.hlr,
      policy: MODEL_WEIGHTS.policy,
    },
    retraining_in_progress: retrainingInProgress,
    db_stats: {
      ...dbStats,
      min_attempts_for_real_db: MIN_REAL_ATTEMPTS,
      min_users_for_real_db: MIN_REAL_USERS,
    },
    last_retrain: lastRetrainReport,
  };
}

export async function updateMlPolicy(patch: Partial<AdaptivePolicyConfig>): Promise<KnowledgeModelWeights> {
  const next: AdaptivePolicyConfig = {
    hlrReviewThresholdPct: Number(patch.hlrReviewThresholdPct ?? MODEL_WEIGHTS.policy.hlrReviewThresholdPct),
    mildErrorPct: Number(patch.mildErrorPct ?? MODEL_WEIGHTS.policy.mildErrorPct),
    moderateErrorPct: Number(patch.moderateErrorPct ?? MODEL_WEIGHTS.policy.moderateErrorPct),
    severeErrorPct: Number(patch.severeErrorPct ?? MODEL_WEIGHTS.policy.severeErrorPct),
    moderateGapPts: Number(patch.moderateGapPts ?? MODEL_WEIGHTS.policy.moderateGapPts),
    severeGapPts: Number(patch.severeGapPts ?? MODEL_WEIGHTS.policy.severeGapPts),
  };

  if (!Number.isFinite(next.hlrReviewThresholdPct) || next.hlrReviewThresholdPct < 10 || next.hlrReviewThresholdPct > 85) {
    throw new HttpError(400, 'Ngưỡng rơi rớt kiến thức (HLR) phải nằm trong khoảng 10% – 85%.');
  }
  if (
    next.mildErrorPct < 5
    || next.mildErrorPct >= next.moderateErrorPct
    || next.moderateErrorPct >= next.severeErrorPct
    || next.severeErrorPct > 95
  ) {
    throw new HttpError(400, 'Ngưỡng tỷ lệ sai phải tăng dần hợp lệ: 5% ≤ Hơi yếu < Yếu vừa < Yếu nặng ≤ 95%.');
  }
  if (next.moderateGapPts < 5 || next.moderateGapPts >= next.severeGapPts || next.severeGapPts > 60) {
    throw new HttpError(400, 'Ngưỡng thiếu hụt điểm phải hợp lệ: 5 ≤ Yếu vừa < Yếu nặng ≤ 60 điểm.');
  }

  const payload: KnowledgeModelWeights = {
    version: MODEL_WEIGHTS.version,
    trained_at: MODEL_WEIGHTS.trained_at,
    bkt: MODEL_WEIGHTS.bkt,
    hlr: {
      ...MODEL_WEIGHTS.hlr,
      reviewThreshold: Number((next.hlrReviewThresholdPct / 100).toFixed(4)),
    },
    policy: {
      hlrReviewThresholdPct: Math.round(next.hlrReviewThresholdPct),
      mildErrorPct: Math.round(next.mildErrorPct),
      moderateErrorPct: Math.round(next.moderateErrorPct),
      severeErrorPct: Math.round(next.severeErrorPct),
      moderateGapPts: Math.round(next.moderateGapPts),
      severeGapPts: Math.round(next.severeGapPts),
    },
  };

  writeFileSync(resolveWeightsJsonPath(), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return reloadModelWeights();
}

/**
 * Pure Node.js/TypeScript BKT + HLR Retraining Service (zero Python or external ML dependencies):
 *  1) Reads real attempt history from MariaDB `learning_answer_attempts` (or calibrated cohort when < 150 rows)
 *  2) Runs 80/20 user-split training: BKT Coordinate Search + HLR Duolingo SGD
 *  3) Persists updated weights to `model-weights.json` and hot-reloads `MODEL_WEIGHTS` in RAM immediately
 */
export async function retrainMlModels(): Promise<MlRetrainReport> {
  if (retrainingInProgress) {
    throw new HttpError(409, 'Mô hình BKT/HLR đang được huấn luyện, vui lòng chờ hoàn tất.');
  }

  retrainingInProgress = true;
  const startedAt = Date.now();

  try {
    const dbStats = await fetchDbStats();
    const useRealDb =
      dbStats.total_attempts >= MIN_REAL_ATTEMPTS && dbStats.distinct_users >= MIN_REAL_USERS;

    let records: TrainRecord[];
    if (useRealDb) {
      const [rows] = await pool.execute<ExportAttemptRow[]>(
        `SELECT a.user_id,
                COALESCE(q.skill, 'vocabulary') AS skill,
                a.question_id,
                q.question_type,
                COALESCE(q.difficulty_level, 2) AS difficulty_level,
                a.is_correct,
                a.response_time_ms,
                a.created_at
           FROM learning_answer_attempts a
           JOIN questions q ON q.id = a.question_id
          ORDER BY a.user_id ASC, a.created_at ASC, a.id ASC
          LIMIT 50000`,
      );
      const stateByPair = new Map<string, { right: number; wrong: number; slow: number; total: number; lastMs: number }>();
      records = [];
      for (const r of rows) {
        const key = `${r.user_id}:${r.question_id}`;
        const tsMs = r.created_at instanceof Date ? r.created_at.getTime() : new Date(r.created_at).getTime();
        const prev = stateByPair.get(key);
        const daysSinceLast = prev ? Math.max(0, (tsMs - prev.lastMs) / 86_400_000) : 0;
        const rightSoFar = prev?.right ?? 0;
        const wrongSoFar = prev?.wrong ?? 0;
        const slowRatio = prev && prev.total > 0 ? prev.slow / prev.total : 0;
        const isCorrect = r.is_correct === true || r.is_correct === 1 ? 1 : 0;
        const rt = r.response_time_ms ?? 5000;
        const diff = Math.max(1, Math.min(5, Number(r.difficulty_level || 2)));
        const skillNorm = r.skill === 'reading' || r.skill === 'writing' ? 'reading_writing' : r.skill;

        records.push({
          user_id: Number(r.user_id),
          skill: skillNorm,
          question_id: Number(r.question_id),
          question_type: r.question_type,
          difficulty: diff,
          is_correct: isCorrect,
          response_ms: rt,
          days_since_last: daysSinceLast,
          right_so_far: rightSoFar,
          wrong_so_far: wrongSoFar,
          slow_ratio: slowRatio,
        });

        const next = prev ?? { right: 0, wrong: 0, slow: 0, total: 0, lastMs: tsMs };
        next.total += 1;
        if (isCorrect) next.right += 1;
        else next.wrong += 1;
        if (rt > 14_000) next.slow += 1;
        next.lastMs = tsMs;
        stateByPair.set(key, next);
      }
    } else {
      records = generateCalibratedCohort();
    }

    const users = Array.from(new Set(records.map((r) => r.user_id))).sort((a, b) => a - b);
    const split = Math.max(1, Math.floor(users.length * 0.8));
    const trainUsers = new Set(users.slice(0, split));
    const train = records.filter((r) => trainUsers.has(r.user_id));
    const test = records.filter((r) => !trainUsers.has(r.user_id));
    const evalSet = test.length > 0 ? test : train;

    const { recognition, production } = fitBkt(train);
    const hlrWeights = fitHlr(train);

    const baseEval = evaluateBaseline(evalSet);
    const bktEval = predictBkt(evalSet, recognition, production);
    const hlrEval = predictHlr(evalSet, hlrWeights);

    const metrics: MlRetrainReport['metrics'] = {
      baseline: {
        roc_auc: Number(rocAuc(baseEval.yTrue, baseEval.yProb).toFixed(4)),
        brier: Number(brierScore(baseEval.yTrue, baseEval.yProb).toFixed(4)),
        mae: Number(maeScore(baseEval.yTrue, baseEval.yProb).toFixed(4)),
      },
      bkt: {
        roc_auc: Number(rocAuc(bktEval.yTrue, bktEval.yProb).toFixed(4)),
        brier: Number(brierScore(bktEval.yTrue, bktEval.yProb).toFixed(4)),
        mae: Number(maeScore(bktEval.yTrue, bktEval.yProb).toFixed(4)),
      },
      hlr: hlrEval.yTrue.length > 0
        ? {
            roc_auc: Number(rocAuc(hlrEval.yTrue, hlrEval.yProb).toFixed(4)),
            brier: Number(brierScore(hlrEval.yTrue, hlrEval.yProb).toFixed(4)),
            mae: Number(maeScore(hlrEval.yTrue, hlrEval.yProb).toFixed(4)),
          }
        : null,
    };

    const currentPolicy = { ...MODEL_WEIGHTS.policy };
    const payload: KnowledgeModelWeights = {
      version: 'bkt_hlr_v1',
      trained_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      bkt: {
        recognition,
        production,
        fastCorrectMs: 1500,
        slowCorrectMs: 14000,
      },
      hlr: {
        ...hlrWeights,
        reviewThreshold: Number((currentPolicy.hlrReviewThresholdPct / 100).toFixed(4)),
      },
      policy: currentPolicy,
    };

    writeFileSync(resolveWeightsJsonPath(), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    const liveWeights = reloadModelWeights();

    const report: MlRetrainReport = {
      retrained_at: liveWeights.trained_at,
      duration_ms: Date.now() - startedAt,
      engine: 'node_native_ts',
      data_source: useRealDb ? 'real_db' : 'calibrated_cohort',
      real_db_attempts: dbStats.total_attempts,
      real_db_users: dbStats.distinct_users,
      dataset_size: records.length,
      train_size: train.length,
      test_size: evalSet.length,
      metrics,
      weights: {
        version: liveWeights.version,
        trained_at: liveWeights.trained_at,
        bkt: liveWeights.bkt,
        hlr: liveWeights.hlr,
        policy: liveWeights.policy,
      },
    };
    lastRetrainReport = report;
    return report;
  } finally {
    retrainingInProgress = false;
  }
}
