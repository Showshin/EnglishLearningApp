import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  combinedAdaptivePriority,
  computeHlrItemMap,
  predictHlrRecall,
  traceBktSkill,
} from '../src/modules/learning/knowledge-tracing';
import {
  aggregateErrorDiagnostics,
  diagnoseSubmittedError,
} from '../src/modules/learning/error-diagnosis';
import { scheduleWithHlr, initialState } from '../src/modules/analytics/review.scheduler';
import {
  composeAdaptiveLesson,
  computeStageMastery,
  type PoolQuestionCandidate,
} from '../src/modules/learning/adaptive-mastery';

describe('BKT (Bayesian Knowledge Tracing)', () => {
  it('distinguishes MCQ lucky guess from genuine production mastery and slow hesitation', () => {
    // 1 fast MCQ click (< 1500ms) -> guess-adjusted, much lower posterior than 1 production answer
    const fastMcq = traceBktSkill([
      { is_correct: true, question_type: 'multiple_choice', response_time_ms: 800 },
    ]);
    const prodCorrect = traceBktSkill([
      { is_correct: true, question_type: 'translate', response_time_ms: 4500 },
    ]);
    assert.ok(
      prodCorrect.pMastery > fastMcq.pMastery + 0.15,
      `Production correct (${prodCorrect.pMastery}) must yield higher mastery than fast MCQ guess (${fastMcq.pMastery})`,
    );
    assert.equal(fastMcq.fastGuessAdjusted, 1);

    // Slow hesitant correct (> 14000ms) yields lower mastery than fluent correct
    const fluentMcq = traceBktSkill([
      { is_correct: true, question_type: 'multiple_choice', response_time_ms: 3500 },
    ]);
    const slowMcq = traceBktSkill([
      { is_correct: true, question_type: 'multiple_choice', response_time_ms: 19000 },
    ]);
    assert.ok(fluentMcq.pMastery > slowMcq.pMastery);
    assert.equal(slowMcq.slowHesitantAdjusted, 1);

    // Consecutive mistakes sharply drop posterior mastery
    const struggling = traceBktSkill([
      { is_correct: false, question_type: 'speaking', response_time_ms: 9000 },
      { is_correct: false, question_type: 'speaking', response_time_ms: 12000 },
    ]);
    assert.ok(struggling.pMastery < 0.35, `Expected low mastery after 2 misses, got ${struggling.pMastery}`);
  });
});

describe('HLR (Half-Life Regression)', () => {
  it('computes exponential decay p = 2^(-Δ/h), shrinks half-life on mistakes, and solves same-day Δ≈0', () => {
    const strong = predictHlrRecall({
      rightCount: 4,
      wrongCount: 0,
      slowRatio: 0,
      difficulty: 2,
      daysSinceLast: 2,
    });
    const weak = predictHlrRecall({
      rightCount: 1,
      wrongCount: 3,
      slowRatio: 0.75,
      difficulty: 3,
      daysSinceLast: 2,
    });

    assert.ok(strong.halfLifeDays > weak.halfLifeDays, 'More correct answers must yield longer half-life');
    assert.ok(strong.recallProb > weak.recallProb, 'Strong item must have higher retention after 2 days');
    assert.equal(weak.needsReview, true, 'Weak item after 2 days must trigger needsReview (p < 0.50)');

    // Same-day Δ ≈ 0: HLR recall stays high (~0.99), so combinedAdaptivePriority relies on (1 - BKT)
    const sameDay = predictHlrRecall({
      rightCount: 0,
      wrongCount: 2,
      slowRatio: 1,
      difficulty: 2,
      daysSinceLast: 0.01,
    });
    const joint = combinedAdaptivePriority(0.28, sameDay.recallProb);
    assert.ok(joint >= 0.70, `Combined priority must catch same-day low BKT mastery (got ${joint})`);

    // Batch HLR item map + scheduleWithHlr
    const now = Date.now();
    const map = computeHlrItemMap(
      [
        { question_id: 50, is_correct: false, difficulty_level: 3, response_time_ms: 16000, created_at_ms: now - 3 * 86_400_000 },
        { question_id: 51, is_correct: true, difficulty_level: 1, response_time_ms: 2500, created_at_ms: now - 10_000 },
      ],
      now,
    );
    assert.equal(map.get(50)?.needsReview, true);
    assert.equal(map.get(51)?.needsReview, false);

    const nextReview = scheduleWithHlr(initialState(new Date(now)), 'good', 2, new Date(now));
    assert.ok(nextReview.intervalDays >= 1);
  });

  it('tags pulled HLR anti-forgetting items from earlier lessons with adaptive_tag = hlr_review', () => {
    const now = Date.now();
    const dayMs = 86_400_000;
    const makeQ = (id: number, lessonId: number, skill: PoolQuestionCandidate['skill'], type: PoolQuestionCandidate['question_type']): PoolQuestionCandidate => ({
      id,
      lesson_id: lessonId,
      question_text: `Q${id}`,
      question_type: type,
      skill,
      topic: lessonId === 1 ? 'Màu sắc' : 'Động vật trang trại',
      grammar_point: null,
      difficulty_level: 2,
      explanation: null,
      audio_url: null,
      word_bank: [],
      difficulty: 'beginner',
      sort_order: id,
      answers: [{ id: id * 10, answer_text: 'ok', sort_order: 1 }],
      correct_answer_text: 'ok',
    });

    const oldDueQ = makeQ(101, 1, 'vocabulary', 'multiple_choice');
    const lesson4Qs: PoolQuestionCandidate[] = [
      makeQ(401, 4, 'vocabulary', 'multiple_choice'),
      makeQ(402, 4, 'vocabulary', 'multiple_choice'),
      makeQ(403, 4, 'grammar', 'fill_choice'),
      makeQ(404, 4, 'grammar', 'word_order'),
      makeQ(405, 4, 'listening', 'listen_choice'),
      makeQ(406, 4, 'listening', 'listen_choice'),
      makeQ(407, 4, 'speaking', 'speaking'),
      makeQ(408, 4, 'reading', 'multiple_choice'),
      makeQ(409, 4, 'writing', 'translate'),
      makeQ(410, 4, 'vocabulary', 'multiple_choice'),
    ];
    const attempts = [
      { question_id: 101, lesson_id: 1, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: false, response_time_ms: 15000, created_at_ms: now - 5.2 * dayMs },
      { question_id: 101, lesson_id: 1, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 14000, created_at_ms: now - 5 * dayMs },
      { question_id: 102, lesson_id: 2, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3000, created_at_ms: now - 60_000 },
      { question_id: 103, lesson_id: 3, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3000, created_at_ms: now - 60_000 },
    ];
    const hlrMap = computeHlrItemMap(attempts, now);
    const mastery = computeStageMastery({
      stageId: 7,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts,
    });
    const result = composeAdaptiveLesson({
      lessonTopic: 'Động vật trang trại',
      lessonQuestions: lesson4Qs,
      stagePool: [oldDueQ, ...lesson4Qs],
      mastery,
      hlrMap,
    });
    const pulled = result.questions.find((q) => q.id === 101);
    assert.ok(pulled, 'HLR-due question 101 from Lesson 1 should be pulled into Lesson 4');
    assert.equal(pulled.adaptive_tag, 'hlr_review');
    assert.ok(typeof pulled.review_recall_pct === 'number' && pulled.review_recall_pct < 50);
    const nativeItem = result.questions.find((q) => q.id === 403);
    assert.equal(nativeItem?.adaptive_tag, undefined);
  });
});

describe('Local NLP Semantic Error Diagnosis', () => {
  it('classifies all 7 grammatical/lexical error categories cleanly without external LLM calls', () => {
    assert.equal(
      diagnoseSubmittedError('blue is my bag', 'My bag is blue', 'word_order')?.tag,
      'WORD_ORDER',
    );
    assert.equal(
      diagnoseSubmittedError('I have orange pencil', 'I have an orange pencil', 'translate')?.tag,
      'ARTICLE_ERROR',
    );
    assert.equal(
      diagnoseSubmittedError('We go in school every day', 'We go to school every day', 'translate')?.tag,
      'PREPOSITION_ERROR',
    );
    assert.equal(
      diagnoseSubmittedError('She go to school yesterday', 'She went to school yesterday', 'translate')?.tag,
      'SV_AGREEMENT_TENSE',
    );
    assert.equal(
      diagnoseSubmittedError('The sky blue', 'The sky is blue today', 'speaking')?.tag,
      'MISSING_WORD',
    );
    assert.equal(
      diagnoseSubmittedError('My bag is blu', 'My bag is blue', 'translate')?.tag,
      'SPELLING_TYPO',
    );
    assert.equal(
      diagnoseSubmittedError('Hello good morning', 'The sun is yellow', 'translate')?.tag,
      'LEXICAL_MISMATCH',
    );
    // Option-ID multiple choice must return null
    assert.equal(diagnoseSubmittedError('1234', 'màu đỏ', 'multiple_choice'), null);

    const agg = aggregateErrorDiagnostics([
      { submitted_answer: 'blue is my bag', correct_answer: 'My bag is blue', question_type: 'word_order' },
      { submitted_answer: 'red is apple the', correct_answer: 'The apple is red', question_type: 'word_order' },
      { submitted_answer: 'She go home', correct_answer: 'She went home', question_type: 'translate' },
    ]);
    assert.equal(agg[0]?.tag, 'WORD_ORDER');
    assert.equal(agg[0]?.count, 2);
  });
});
