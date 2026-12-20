import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Self-hosted Statistical Machine Learning Inference Engine (Node.js / TypeScript):
 *  1) BKT (Bayesian Knowledge Tracing) with response-time modulation for Guess/Learn rates
 *  2) HLR (Half-Life Regression, Settles & Meeder — Duolingo ACL 2016) for retention forecasting
 *
 * Weights are trained offline by `ml/train_bkt_hlr.py` and loaded from `model-weights.json`.
 * Inference runs in pure algebra (< 1 ms per lesson) with zero external AI API calls.
 */

export interface BktParams {
  pInit: number;
  pLearn: number;
  pGuess: number;
  pSlip: number;
}

export interface HlrWeights {
  bias: number;
  right: number;
  wrong: number;
  slowRatio: number;
  difficulty: number;
  minHalfLifeDays: number;
  maxHalfLifeDays: number;
  reviewThreshold: number;
}

export interface AdaptivePolicyConfig {
  /** HLR recall probability (%) below which an item is flagged as forgetting ("rơi rớt kiến thức"). Default 50. */
  hlrReviewThresholdPct: number;
  /** Minimum error rate (%) to enter Top 3 weak skills as "Hơi yếu" (+1 slot / 3 lessons). Default 15. */
  mildErrorPct: number;
  /** Minimum error rate (%) for "Yếu vừa" (+2 slots / 3 lessons). Default 30. */
  moderateErrorPct: number;
  /** Minimum error rate (%) for "Yếu nặng" (+3 slots / 3 lessons). Default 60. */
  severeErrorPct: number;
  /** Mastery gap (points below target threshold) for "Yếu vừa" (+2 slots). Default 13. */
  moderateGapPts: number;
  /** Mastery gap (points below target threshold) for "Yếu nặng" (+3 slots). Default 25. */
  severeGapPts: number;
}

export interface KnowledgeModelWeights {
  version: string;
  trained_at: string;
  bkt: {
    recognition: BktParams;
    production: BktParams;
    fastCorrectMs: number;
    slowCorrectMs: number;
  };
  hlr: HlrWeights;
  policy: AdaptivePolicyConfig;
}

export const DEFAULT_ADAPTIVE_POLICY: AdaptivePolicyConfig = {
  hlrReviewThresholdPct: 50,
  mildErrorPct: 15,
  moderateErrorPct: 30,
  severeErrorPct: 60,
  moderateGapPts: 13,
  severeGapPts: 25,
};

const DEFAULT_MODEL_WEIGHTS: KnowledgeModelWeights = {
  version: 'bkt_hlr_v1',
  trained_at: '2026-12-19T00:00:00Z',
  bkt: {
    recognition: { pInit: 0.3, pLearn: 0.22, pGuess: 0.25, pSlip: 0.1 },
    production: { pInit: 0.25, pLearn: 0.2, pGuess: 0.12, pSlip: 0.12 },
    fastCorrectMs: 1500,
    slowCorrectMs: 14000,
  },
  hlr: {
    bias: 0.45,
    right: 0.85,
    wrong: -0.92,
    slowRatio: -0.38,
    difficulty: -0.25,
    minHalfLifeDays: 0.05,
    maxHalfLifeDays: 274.0,
    reviewThreshold: 0.5,
  },
  policy: { ...DEFAULT_ADAPTIVE_POLICY },
};

function loadModelWeights(): KnowledgeModelWeights {
  const candidates: string[] = [
    resolve(__dirname, 'model-weights.json'),
    resolve(process.cwd(), 'src/modules/learning/model-weights.json'),
  ];
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<KnowledgeModelWeights>;
      if (parsed?.bkt && parsed?.hlr) {
        const mergedPolicy: AdaptivePolicyConfig = {
          ...DEFAULT_ADAPTIVE_POLICY,
          ...(parsed.policy ?? {}),
        };
        const mergedHlr: HlrWeights = {
          ...DEFAULT_MODEL_WEIGHTS.hlr,
          ...parsed.hlr,
          reviewThreshold: Number((mergedPolicy.hlrReviewThresholdPct / 100).toFixed(4)),
        };
        return {
          version: parsed.version ?? DEFAULT_MODEL_WEIGHTS.version,
          trained_at: parsed.trained_at ?? DEFAULT_MODEL_WEIGHTS.trained_at,
          bkt: { ...DEFAULT_MODEL_WEIGHTS.bkt, ...parsed.bkt },
          hlr: mergedHlr,
          policy: mergedPolicy,
        };
      }
    } catch {
      // Fall through to calibrated defaults
    }
  }
  return DEFAULT_MODEL_WEIGHTS;
}

export const MODEL_WEIGHTS: KnowledgeModelWeights = loadModelWeights();

/**
 * Hot-reloads `model-weights.json` from disk into the live `MODEL_WEIGHTS` singleton in RAM
 * without restarting the Node.js process.
 */
export function reloadModelWeights(): KnowledgeModelWeights {
  const fresh = loadModelWeights();
  MODEL_WEIGHTS.version = fresh.version;
  MODEL_WEIGHTS.trained_at = fresh.trained_at;
  MODEL_WEIGHTS.bkt = fresh.bkt;
  MODEL_WEIGHTS.hlr = fresh.hlr;
  MODEL_WEIGHTS.policy = fresh.policy;
  return MODEL_WEIGHTS;
}

const RECOGNITION_TYPES = new Set(['multiple_choice', 'fill_choice', 'listen_choice']);

export interface BktObservation {
  is_correct: boolean;
  question_type: string;
  response_time_ms?: number | null;
}

export interface BktTraceResult {
  pMastery: number;
  pMasteryPct: number;
  observationCount: number;
  fastGuessAdjusted: number;
  slowHesitantAdjusted: number;
}

function clampProb(p: number): number {
  return Math.min(0.995, Math.max(0.005, p));
}

/**
 * Runs sequential Bayesian Knowledge Tracing over chronologically ordered attempts.
 * - Separates recognition (MCQ, P(G)≈0.25) from production (translate/speaking, P(G)≈0.05).
 * - Modulates P(G) upward on suspiciously fast MCQ guesses (< 1.5s) and halves P(T) on
 *   slow hesitant answers (> 14s).
 */
export function traceBktSkill(
  observations: BktObservation[],
  priorMastery?: number,
  weights: KnowledgeModelWeights = MODEL_WEIGHTS,
): BktTraceResult {
  const defaultInit = priorMastery !== undefined
    ? clampProb(priorMastery)
    : weights.bkt.recognition.pInit;

  let pL = defaultInit;
  let fastGuessAdjusted = 0;
  let slowHesitantAdjusted = 0;

  for (const obs of observations) {
    const isRecog = RECOGNITION_TYPES.has(obs.question_type);
    const base = isRecog ? weights.bkt.recognition : weights.bkt.production;

    let pG = base.pGuess;
    let pT = base.pLearn;
    const pS = base.pSlip;

    const rt = obs.response_time_ms;
    if (obs.is_correct && rt !== null && rt !== undefined && rt > 0) {
      if (isRecog && rt < weights.bkt.fastCorrectMs) {
        // Suspiciously fast MCQ click -> likely lucky guess
        pG = Math.min(0.45, pG + 0.15);
        fastGuessAdjusted += 1;
      } else if (rt > weights.bkt.slowCorrectMs) {
        // Correct but hesitant -> lower transition gain
        pT = pT * 0.5;
        slowHesitantAdjusted += 1;
      }
    }

    // Posterior P(L_t | observation)
    let pPosterior: number;
    if (obs.is_correct) {
      const num = pL * (1 - pS);
      const den = num + (1 - pL) * pG;
      pPosterior = den > 0 ? num / den : pL;
    } else {
      const num = pL * pS;
      const den = num + (1 - pL) * (1 - pG);
      pPosterior = den > 0 ? num / den : pL;
    }

    // Learning transition P(L_{t+1}) = P(L_t | obs) + (1 - P(L_t | obs)) * P(T)
    pL = clampProb(pPosterior + (1 - pPosterior) * pT);
  }

  const pMastery = Number(pL.toFixed(4));
  return {
    pMastery,
    pMasteryPct: Math.round(pMastery * 100),
    observationCount: observations.length,
    fastGuessAdjusted,
    slowHesitantAdjusted,
  };
}

export interface HlrItemStats {
  rightCount: number;
  wrongCount: number;
  slowRatio: number;     // 0..1
  difficulty: number;    // 1..5
  daysSinceLast: number; // Δ in days (>= 0)
}

export interface HlrPrediction {
  halfLifeDays: number;  // h = clamp(2^(θ · x), min, max)
  recallProb: number;    // p = 2^(-Δ / h) ∈ (0, 1]
  needsReview: boolean;  // p < reviewThreshold
}

/**
 * Duolingo Half-Life Regression (HLR) retention inference:
 *   h = 2^(θ · x)
 *   p = 2^(-Δ / h)
 */
export function predictHlrRecall(
  stats: HlrItemStats,
  w: HlrWeights = MODEL_WEIGHTS.hlr,
): HlrPrediction {
  const normDiff = Math.max(0, Math.min(1, (stats.difficulty - 1) / 4));
  const slowRatio = Math.max(0, Math.min(1, stats.slowRatio));

  const dot =
    w.bias +
    w.right * Math.sqrt(1 + Math.max(0, stats.rightCount)) +
    w.wrong * Math.sqrt(1 + Math.max(0, stats.wrongCount)) +
    w.slowRatio * slowRatio +
    w.difficulty * normDiff;

  const rawHalfLife = Math.pow(2, dot);
  const halfLifeDays = Math.min(w.maxHalfLifeDays, Math.max(w.minHalfLifeDays, rawHalfLife));
  const delta = Math.max(0, stats.daysSinceLast);
  const recallProb = Math.min(1, Math.max(0.0001, Math.pow(2, -delta / halfLifeDays)));

  return {
    halfLifeDays: Number(halfLifeDays.toFixed(3)),
    recallProb: Number(recallProb.toFixed(4)),
    needsReview: recallProb < w.reviewThreshold,
  };
}

export interface HlrAttemptRecord {
  question_id: number;
  is_correct: boolean;
  difficulty_level: number;
  response_time_ms?: number | null;
  created_at_ms: number;
}

export interface HlrItemState extends HlrPrediction {
  question_id: number;
  rightCount: number;
  wrongCount: number;
  daysSinceLast: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Aggregates attempt history per question and evaluates HLR forgetting probability at `nowMs`.
 */
export function computeHlrItemMap(
  attempts: HlrAttemptRecord[],
  nowMs: number = Date.now(),
  weights: KnowledgeModelWeights = MODEL_WEIGHTS,
): Map<number, HlrItemState> {
  const grouped = new Map<number, {
    right: number;
    wrong: number;
    slow: number;
    total: number;
    difficulty: number;
    lastMs: number;
  }>();

  for (const a of attempts) {
    const cur = grouped.get(a.question_id) ?? {
      right: 0,
      wrong: 0,
      slow: 0,
      total: 0,
      difficulty: a.difficulty_level || 2,
      lastMs: a.created_at_ms,
    };
    cur.total += 1;
    if (a.is_correct) cur.right += 1;
    else cur.wrong += 1;
    if ((a.response_time_ms ?? 0) >= weights.bkt.slowCorrectMs) cur.slow += 1;
    if (a.created_at_ms > cur.lastMs) cur.lastMs = a.created_at_ms;
    cur.difficulty = a.difficulty_level || cur.difficulty;
    grouped.set(a.question_id, cur);
  }

  const out = new Map<number, HlrItemState>();
  for (const [qid, g] of grouped.entries()) {
    const daysSinceLast = Math.max(0, (nowMs - g.lastMs) / MS_PER_DAY);
    const pred = predictHlrRecall(
      {
        rightCount: g.right,
        wrongCount: g.wrong,
        slowRatio: g.total > 0 ? g.slow / g.total : 0,
        difficulty: g.difficulty,
        daysSinceLast,
      },
      weights.hlr,
    );
    out.set(qid, {
      question_id: qid,
      rightCount: g.right,
      wrongCount: g.wrong,
      daysSinceLast: Number(daysSinceLast.toFixed(3)),
      ...pred,
    });
  }
  return out;
}

/**
 * Joint short-term + long-term adaptive priority (solves the same-day Δ≈0 blind spot):
 * - Same session (Δ ≈ 0): (1 - bktMastery) drives immediate remediation.
 * - Multi-day gap (Δ >= 1): (1 - hlrRecall) surfaces items about to be forgotten.
 */
export function combinedAdaptivePriority(bktMastery: number, hlrRecall: number): number {
  return Number(Math.max(1 - bktMastery, 1 - hlrRecall).toFixed(4));
}
