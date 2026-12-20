import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCatSlots,
  evaluatePlacementAnswers,
  pickNextCatQuestion,
  stepCatState,
} from '../src/modules/placement/placement.cat';
import {
  DEFAULT_PLACEMENT_CONFIG,
  type PlacementQuestionPoolItem,
  type PlacementRecordedAnswer,
} from '../src/modules/placement/placement.types';
import {
  CORE_LESSON_SIZE,
  MAX_WEAK_SKILL_SHARE,
  composeAdaptiveLesson,
  computeCycleSupplementPlan,
  computeStageMastery,
  extractFirstTryAttempts,
  morphCandidateForWeakSkill,
  type MasteryAttemptSample,
  type PoolQuestionCandidate,
} from '../src/modules/learning/adaptive-mastery';
import { applyStageGating, buildLessonStates } from '../src/modules/learning/learning.service';
import { buildStudyPlan, pickNextLesson } from '../src/modules/ai/ai.study';
import { parseProfileUpdateRequest } from '../src/modules/ai/ai.service';
import type { StudySnapshot } from '../src/modules/ai/ai.types';
import type { StudyStats } from '../src/modules/ai/ai.repository';
import type { CefrLevel, QuestionSkill } from '../src/modules/stage-tests/stage-tests.types';
import type { QuestionType } from '../src/modules/learning/learning.types';

function makePool(): PlacementQuestionPoolItem[] {
  const levels: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const templates: Array<{ skill: QuestionSkill; type: QuestionType }> = [
    { skill: 'vocabulary', type: 'multiple_choice' },
    { skill: 'grammar', type: 'fill_choice' },
    { skill: 'grammar', type: 'word_order' },
    { skill: 'listening', type: 'listen_choice' },
    { skill: 'reading', type: 'multiple_choice' },
    { skill: 'writing', type: 'translate' },
    { skill: 'speaking', type: 'speaking' },
  ];
  const pool: PlacementQuestionPoolItem[] = [];
  let id = 1;
  for (const cefr of levels) {
    for (const tpl of templates) {
      for (const diff of [2, 3]) {
        pool.push({
          id: id++,
          stage_id: levels.indexOf(cefr) + 1,
          lesson_id: id,
          question_text: `[${cefr}-${tpl.skill}-${tpl.type}] Sample prompt ${id}`,
          question_type: tpl.type,
          cefr_level: cefr,
          skill: tpl.skill,
          topic: tpl.skill,
          grammar_point: null,
          difficulty_level: diff,
          explanation: 'Giải thích mẫu',
          audio_url: tpl.type === 'listen_choice' ? 'https://cdn.example/audio.mp3' : null,
          word_bank: tpl.type === 'word_order' ? ['I', 'study', 'English', 'daily'] : [],
          answers: [
            { id: id * 10 + 1, answer_text: 'Correct option', is_correct: true, sort_order: 1 },
            { id: id * 10 + 2, answer_text: 'Wrong option', is_correct: false, sort_order: 2 },
          ],
        });
      }
    }
  }
  return pool;
}

function makeStageCandidates(): {
  lessonQuestions: PoolQuestionCandidate[];
  stagePool: PoolQuestionCandidate[];
} {
  const makeQ = (
    id: number,
    lessonId: number,
    skill: QuestionSkill,
    type: QuestionType,
    diff: number,
    text: string,
    correct: string,
  ): PoolQuestionCandidate => ({
    id,
    lesson_id: lessonId,
    question_text: text,
    question_type: type,
    skill,
    topic: 'Greetings',
    grammar_point: 'Present Simple',
    difficulty_level: diff,
    explanation: 'Cấu trúc chào hỏi cơ bản A1 dùng động từ to be phù hợp chủ ngữ.',
    audio_url: type === 'listen_choice' ? 'https://cdn.example/a.mp3' : null,
    word_bank: type === 'word_order' ? ['How', 'are', 'you'] : [],
    difficulty: 'beginner',
    sort_order: id,
    answers: [{ id: id * 10, answer_text: correct, sort_order: 1 }],
    correct_answer_text: correct,
  });

  // 10 canonical questions in lesson 1 (only 1 speaking)
  const lessonQuestions: PoolQuestionCandidate[] = [
    makeQ(1, 1, 'vocabulary', 'multiple_choice', 3, 'Vocab Q1', 'Good morning'),
    makeQ(2, 1, 'vocabulary', 'multiple_choice', 1, 'Vocab Q2', 'Thank you'),
    makeQ(3, 1, 'grammar', 'fill_choice', 2, 'How ___ you?', 'are'),
    makeQ(4, 1, 'grammar', 'word_order', 2, 'Order sentence', 'How are you'),
    makeQ(5, 1, 'listening', 'listen_choice', 2, 'Listen Q1', 'Hello there'),
    makeQ(6, 1, 'reading', 'multiple_choice', 2, 'Read Q1', 'Morning'),
    makeQ(7, 1, 'writing', 'translate', 3, 'Translate Q1', 'Nice to meet you'),
    makeQ(8, 1, 'vocabulary', 'multiple_choice', 2, 'Vocab Q3', 'Goodbye'),
    makeQ(9, 1, 'grammar', 'fill_choice', 3, 'She ___ fine.', 'is'),
    makeQ(10, 1, 'speaking', 'speaking', 1, 'Good morning, nice to meet you.', 'Good morning, nice to meet you.'),
  ];

  // Extra same-stage pool with additional speaking & listening items from lessons 2-5
  const stagePool: PoolQuestionCandidate[] = [
    ...lessonQuestions,
    makeQ(101, 2, 'speaking', 'speaking', 1, 'My name is Lan.', 'My name is Lan.'),
    makeQ(102, 3, 'speaking', 'speaking', 2, 'I am twenty years old.', 'I am twenty years old.'),
    makeQ(103, 4, 'speaking', 'speaking', 2, 'This is my mother.', 'This is my mother.'),
    makeQ(104, 5, 'speaking', 'speaking', 3, 'I would like some water please.', 'I would like some water please.'),
    makeQ(105, 2, 'listening', 'listen_choice', 1, 'Listen Q2', 'My name is Nam'),
    makeQ(106, 3, 'listening', 'listen_choice', 2, 'Listen Q3', 'Seven o clock'),
  ];

  return { lessonQuestions, stagePool };
}

describe('Adaptive CAT Placement Engine', () => {
  it('promotes CEFR band on consecutive correct answers and recalibrates softly when switching skill parts', () => {
    const up1 = stepCatState({ cefr: 'A2', difficulty: 2 }, true, []);
    assert.equal(up1.cefr, 'A2');
    assert.equal(up1.difficulty, 3);

    const up2 = stepCatState(up1, true, [{ is_correct: true }]);
    assert.equal(up2.cefr, 'B1');
    assert.equal(up2.difficulty, 2);

    // Switching from C1 Grammar to Listening pulls frontier gently so spiky learners aren't ambushed
    const partSwitch = stepCatState({ cefr: 'C1', difficulty: 2 }, false, [{ is_correct: false }], true);
    assert.equal(partSwitch.cefr, 'B1');
  });

  it('picks a diverse 20-question 4-part multi-format and multi-skill session without repeats or speaking', () => {
    const pool = makePool();
    const askedIds = new Set<number>();
    const askedMeta: Array<{ skill: QuestionSkill; question_type: QuestionType }> = [];
    let state: { cefr: CefrLevel; difficulty: number } = { cefr: 'A2', difficulty: 2 };

    for (let i = 0; i < 20; i += 1) {
      const next = pickNextCatQuestion(pool, askedIds, state, i, askedMeta);
      assert.ok(next, `Expected question at index ${i}`);
      assert.ok(!askedIds.has(next.id), 'Must never repeat question ID');
      assert.notEqual(next.question_type, 'speaking', 'Must exclude speaking from placement');
      askedIds.add(next.id);
      askedMeta.push({ skill: next.skill, question_type: next.question_type });
      state = stepCatState(state, i % 2 === 0, [{ is_correct: i % 2 === 0 }]);
    }

    const distinctSkills = new Set(askedMeta.map((m) => m.skill));
    const distinctTypes = new Set(askedMeta.map((m) => m.question_type));
    assert.ok(distinctSkills.size >= 5);
    assert.ok(distinctTypes.size >= 4);
  });

  it('enforces Cross-Skill Floor when learner is strong in only 1 skill and weak in others', () => {
    const skewedAnswers: PlacementRecordedAnswer[] = [
      { question_id: 1, cefr_level: 'B1', skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 3, topic: 'V', submitted_answer: 'y', correct_answer: 'y', is_correct: true, explanation: null },
      { question_id: 2, cefr_level: 'B2', skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 3, topic: 'V', submitted_answer: 'y', correct_answer: 'y', is_correct: true, explanation: null },
      { question_id: 3, cefr_level: 'B2', skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 3, topic: 'V', submitted_answer: 'y', correct_answer: 'y', is_correct: true, explanation: null },
      { question_id: 4, cefr_level: 'B2', skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 3, topic: 'V', submitted_answer: 'y', correct_answer: 'y', is_correct: true, explanation: null },
      { question_id: 5, cefr_level: 'B1', skill: 'grammar', question_type: 'fill_choice', difficulty_level: 3, topic: 'G', submitted_answer: 'y', correct_answer: 'y', is_correct: true, explanation: null },
      { question_id: 6, cefr_level: 'B1', skill: 'grammar', question_type: 'fill_choice', difficulty_level: 3, topic: 'G', submitted_answer: 'x', correct_answer: 'y', is_correct: false, explanation: null },
      { question_id: 7, cefr_level: 'B1', skill: 'listening', question_type: 'listen_choice', difficulty_level: 3, topic: 'L', submitted_answer: 'x', correct_answer: 'y', is_correct: false, explanation: null },
      { question_id: 8, cefr_level: 'A2', skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, topic: 'L', submitted_answer: 'x', correct_answer: 'y', is_correct: false, explanation: null },
    ];
    const noFloor = evaluatePlacementAnswers(skewedAnswers, 'B2', { passThresholdPct: 70, minSkillsPassed: 1 });
    const withFloor = evaluatePlacementAnswers(skewedAnswers, 'B2', { passThresholdPct: 70, minSkillsPassed: 2 });
    assert.ok(
      ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].indexOf(withFloor.assignedCefr)
        < ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].indexOf(noFloor.assignedCefr),
    );
  });

  it('builds dynamic CAT slots from admin PlacementConfig', () => {
    const customSlots = buildCatSlots({
      ...DEFAULT_PLACEMENT_CONFIG,
      vocab_count: 3,
      grammar_count: 4,
      listening_count: 2,
      reading_writing_count: 3,
    });
    assert.equal(customSlots.length, 12);
    assert.deepEqual(customSlots[0].preferredSkills, ['vocabulary']);
    assert.deepEqual(customSlots[3].preferredSkills, ['grammar']);
    assert.deepEqual(customSlots[7].preferredSkills, ['listening']);
  });
});

describe('Mastery-Driven Flexible Roadmap & Soft-Bias Composer', () => {
  it('deduplicates rapid retries so short-term memory retries cannot fake 100% mastery', () => {
    const now = Date.now();
    const samples: MasteryAttemptSample[] = [
      { question_id: 10, skill: 'grammar', question_type: 'fill_choice', difficulty_level: 2, is_correct: false, created_at_ms: now },
      // Retried 30 seconds later after seeing the answer -> must be ignored for mastery
      { question_id: 10, skill: 'grammar', question_type: 'fill_choice', difficulty_level: 2, is_correct: true, created_at_ms: now + 30_000 },
      // Next day genuine recall -> counts
      { question_id: 10, skill: 'grammar', question_type: 'fill_choice', difficulty_level: 2, is_correct: true, created_at_ms: now + 86_400_000 },
    ];
    const kept = extractFirstTryAttempts(samples);
    assert.equal(kept.length, 2);
    assert.equal(kept[0].is_correct, false);
    assert.equal(kept[1].is_correct, true);
  });

  it('accelerates strong learners to Stage Gate early while holding back learners with weak Speaking', () => {
    const baseTime = Date.now() - 10_000_000;
    const perfectAttempts: MasteryAttemptSample[] = [];
    const skills: Array<{ skill: QuestionSkill; type: QuestionType }> = [
      { skill: 'vocabulary', type: 'multiple_choice' },
      { skill: 'grammar', type: 'fill_choice' },
      { skill: 'listening', type: 'listen_choice' },
      { skill: 'speaking', type: 'speaking' },
      { skill: 'reading', type: 'multiple_choice' },
    ];
    let qid = 1;
    for (const s of skills) {
      for (let k = 0; k < 4; k += 1) {
        perfectAttempts.push({
          question_id: qid++,
          skill: s.skill,
          question_type: s.type,
          difficulty_level: 2,
          is_correct: true,
          created_at_ms: baseTime + qid * 60_000,
        });
      }
    }

    // Strong learner completed 5/9 lessons and aced all 5 skills -> Gate unlocks early!
    const strong = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 5,
      totalLessons: 9,
      attempts: perfectAttempts,
    });
    assert.equal(strong.met_count, 5);
    assert.equal(strong.gate_ready, true);

    // Weak-speaking learner (missed all 4 speaking items) -> Gate stays blocked despite 6/9 lessons!
    const weakSpeakingAttempts = perfectAttempts.map((a) =>
      a.skill === 'speaking' ? { ...a, is_correct: false } : a,
    );
    const weak = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 6,
      totalLessons: 9,
      attempts: weakSpeakingAttempts,
    });
    assert.equal(weak.gate_ready, false);
    assert.equal(weak.weakest_skills[0], 'speaking');

    // Closed-loop AI feedback errors reduce grammar mastery score
    const withAiErrors = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 5,
      totalLessons: 9,
      attempts: perfectAttempts,
      aiFeedbackErrors: [{ feedback_type: 'GRAMMAR', count: 4 }],
    });
    const strongGrammar = strong.skills.find((s) => s.skill === 'grammar')!.score;
    const penalizedGrammar = withAiErrors.skills.find((s) => s.skill === 'grammar')!.score;
    assert.ok(penalizedGrammar < strongGrammar, 'AI conversation grammar errors must lower grammar mastery');
  });

  it('keeps baseline scaffolded path when strong, and applies non-spam soft bias when weak in Speaking', () => {
    const { lessonQuestions, stagePool } = makeStageCandidates();
    const now = Date.now();

    // 1. Strong learner (even after 3 lessons) -> stays standard (no challenge_accelerate!)
    const strongMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts: [
        { question_id: 1, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 2, skill: 'grammar', question_type: 'fill_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 3, skill: 'speaking', question_type: 'speaking', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 4, skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 5, skill: 'reading', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 6, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 7, skill: 'grammar', question_type: 'fill_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 8, skill: 'speaking', question_type: 'speaking', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 9, skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 10, skill: 'reading', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 11, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 12, skill: 'grammar', question_type: 'fill_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 13, skill: 'speaking', question_type: 'speaking', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 14, skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 15, skill: 'reading', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
      ],
    });
    const baseline = composeAdaptiveLesson({
      lessonTopic: 'Greetings',
      lessonQuestions,
      stagePool,
      mastery: strongMastery,
    });
    assert.equal(baseline.briefing.adaptive_mode, 'standard');
    assert.ok(baseline.briefing.key_items.length >= 3, 'PPP briefing must surface key phrases');
    assert.equal(baseline.questions.filter((q) => q.question_type === 'speaking').length, 1);

    // 2. During the first 3 baseline lessons (completedLessons < 3), lesson stays 100% canonical standard
    const duringBaselineMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 2,
      totalLessons: 9,
      attempts: [
        { question_id: 10, skill: 'speaking', question_type: 'speaking', difficulty_level: 1, is_correct: false, created_at_ms: now },
        { question_id: 101, skill: 'speaking', question_type: 'speaking', difficulty_level: 1, is_correct: false, created_at_ms: now },
        { question_id: 1, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
      ],
    });
    const lesson3Baseline = composeAdaptiveLesson({
      lessonTopic: 'Greetings',
      lessonQuestions,
      stagePool,
      mastery: duringBaselineMastery,
    });
    assert.equal(lesson3Baseline.briefing.adaptive_mode, 'standard', 'First 3 lessons must serve as standard diagnostic baseline');

    // 3. After completing 3 baseline lessons -> error_rate_pct activates 25% cap (max 3 slots) + prerequisite support for Speaking
    const weakSpeakingMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts: [
        // 3 speaking attempts, 2 wrong -> error_rate_pct = 67%
        { question_id: 10, skill: 'speaking', question_type: 'speaking', difficulty_level: 1, is_correct: false, created_at_ms: now },
        { question_id: 101, skill: 'speaking', question_type: 'speaking', difficulty_level: 1, is_correct: false, created_at_ms: now },
        { question_id: 102, skill: 'speaking', question_type: 'speaking', difficulty_level: 1, is_correct: true, created_at_ms: now },
        // Other 4 skills all solid (>= 3 samples, 0% error)
        { question_id: 1, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 2, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 6, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 3, skill: 'grammar', question_type: 'fill_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 4, skill: 'grammar', question_type: 'word_order', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 9, skill: 'grammar', question_type: 'fill_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 5, skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 8, skill: 'listening', question_type: 'listening', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 104, skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 7, skill: 'reading', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 105, skill: 'writing', question_type: 'translate', difficulty_level: 2, is_correct: true, created_at_ms: now },
        { question_id: 106, skill: 'reading', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: now },
      ],
    });
    const spMetric = weakSpeakingMastery.skills.find((s) => s.skill === 'speaking')!;
    assert.equal(spMetric.total_attempts, 3);
    assert.equal(spMetric.wrong_count, 2);
    assert.equal(spMetric.error_rate_pct, 67);

    const shifted = composeAdaptiveLesson({
      lessonTopic: 'Greetings',
      lessonQuestions,
      stagePool,
      mastery: weakSpeakingMastery,
    });
    const speakingCount = shifted.questions.filter((q) => q.question_type === 'speaking').length;
    assert.equal(shifted.briefing.adaptive_mode, 'targeted');
    assert.ok(shifted.briefing.weak_skills.includes('speaking'));
    // Strict 25% cap on a 10-question lesson -> max 2 supplement slots (1 Speaking + 1 Listening/Grammar support) or <= 25% Speaking
    assert.ok(
      speakingCount <= Math.ceil(shifted.questions.length * MAX_WEAK_SKILL_SHARE),
      `Speaking must never bloat above 25% cap (${speakingCount}/${shifted.questions.length})`,
    );
    // All 4 other core skills must remain represented so they keep improving
    const distinctAxes = new Set(shifted.questions.map((q) => q.question_type === 'speaking' ? 'speaking' : q.skill));
    assert.ok(distinctAxes.size >= 4, 'Other skills must remain protected alongside weak-skill supplementation');

    // Deterministic re-entry: opening the same lesson again returns exact same question IDs
    const reopened = composeAdaptiveLesson({
      lessonTopic: 'Greetings',
      lessonQuestions,
      stagePool,
      mastery: weakSpeakingMastery,
    });
    assert.deepEqual(
      reopened.questions.map((q) => q.id),
      shifted.questions.map((q) => q.id),
      'Reopening the same lesson must return identical deterministic questions',
    );
  });

  it('detects slow response times and repeated mistakes after the 3-lesson cycle to bias toward struggled grammar points', () => {
    const { lessonQuestions, stagePool } = makeStageCandidates();
    // Add extra grammar items tagged with "Past Simple" in stagePool
    stagePool.push(
      {
        ...lessonQuestions[2],
        id: 201,
        lesson_id: 4,
        grammar_point: 'Past Simple',
        question_text: 'Yesterday I ___ to school.',
      },
      {
        ...lessonQuestions[2],
        id: 202,
        lesson_id: 5,
        grammar_point: 'Past Simple',
        question_text: 'She ___ dinner last night.',
      },
    );

    const now = Date.now();
    // After 3 lessons: learner answered grammar questions CORRECTLY, but took 24s each (very slow / hesitant!)
    const slowGrammarMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts: [
        { question_id: 3, skill: 'grammar', question_type: 'fill_choice', grammar_point: 'Past Simple', difficulty_level: 2, is_correct: true, response_time_ms: 24_000, created_at_ms: now },
        { question_id: 9, skill: 'grammar', question_type: 'fill_choice', grammar_point: 'Past Simple', difficulty_level: 2, is_correct: true, response_time_ms: 22_000, created_at_ms: now + 60_000 },
        { question_id: 4, skill: 'grammar', question_type: 'word_order', grammar_point: 'Past Simple', difficulty_level: 2, is_correct: true, response_time_ms: 36_000, created_at_ms: now + 120_000 },
        { question_id: 1, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3_000, created_at_ms: now + 180_000 },
        { question_id: 2, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3_000, created_at_ms: now + 190_000 },
        { question_id: 6, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3_000, created_at_ms: now + 200_000 },
        { question_id: 5, skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3_000, created_at_ms: now + 210_000 },
        { question_id: 8, skill: 'listening', question_type: 'listening', difficulty_level: 2, is_correct: true, response_time_ms: 4_000, created_at_ms: now + 220_000 },
        { question_id: 104, skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3_000, created_at_ms: now + 230_000 },
        { question_id: 10, skill: 'speaking', question_type: 'speaking', difficulty_level: 2, is_correct: true, response_time_ms: 4_000, created_at_ms: now + 240_000 },
        { question_id: 101, skill: 'speaking', question_type: 'speaking', difficulty_level: 2, is_correct: true, response_time_ms: 4_000, created_at_ms: now + 250_000 },
        { question_id: 102, skill: 'speaking', question_type: 'speaking', difficulty_level: 2, is_correct: true, response_time_ms: 4_000, created_at_ms: now + 260_000 },
        { question_id: 7, skill: 'reading', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3_000, created_at_ms: now + 270_000 },
        { question_id: 105, skill: 'writing', question_type: 'translate', difficulty_level: 2, is_correct: true, response_time_ms: 5_000, created_at_ms: now + 280_000 },
        { question_id: 106, skill: 'reading', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3_000, created_at_ms: now + 290_000 },
      ],
    });

    const grammarMetric = slowGrammarMastery.skills.find((s) => s.skill === 'grammar')!;
    const vocabMetric = slowGrammarMastery.skills.find((s) => s.skill === 'vocabulary')!;
    assert.equal(grammarMetric.slow_count, 3);
    assert.ok(grammarMetric.score < vocabMetric.score, 'Very slow correct answers must score lower fluency than fast fluent answers');
    assert.ok(slowGrammarMastery.struggle_grammar_points.includes('Past Simple'));

    const nextLesson = composeAdaptiveLesson({
      lessonTopic: 'Greetings',
      lessonQuestions,
      stagePool,
      mastery: slowGrammarMastery,
      slowQuestionIds: new Set([3, 9]),
    });
    assert.equal(nextLesson.briefing.adaptive_mode, 'targeted');
    assert.ok(nextLesson.briefing.weak_skills.includes('grammar'));
    assert.ok(
      nextLesson.questions.some((q) => q.id === 201 || q.id === 202),
      'Next lesson must pull fresh transfer items on the exact grammar_point where the learner hesitated',
    );
    assert.ok(
      nextLesson.briefing.adaptive_banner_vi.includes('phản xạ') || nextLesson.briefing.adaptive_banner_vi.includes('Past Simple'),
      'Briefing must explain the slow-response / grammar-point adaptation transparently',
    );
  });

  it('honors closed-set AI Decision Steering, enforces Confidence Gate & Guardrails, and splits 25% slots proportionally across 2 weak skills', () => {
    const { lessonQuestions, stagePool } = makeStageCandidates();
    const now = Date.now();

    // 1. After 3 lessons: two weak skills (Grammar 67% error + Speaking 50% error) -> proportional split capped at 25%
    const twoWeakMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts: [
        { question_id: 2, skill: 'grammar', question_type: 'fill_choice', grammar_point: 'Conditionals', difficulty_level: 2, is_correct: false, response_time_ms: 15000, created_at_ms: now },
        { question_id: 3, skill: 'grammar', question_type: 'word_order', grammar_point: 'Conditionals', difficulty_level: 2, is_correct: false, response_time_ms: 21000, created_at_ms: now + 60000 },
        { question_id: 9, skill: 'grammar', question_type: 'fill_choice', grammar_point: 'Conditionals', difficulty_level: 2, is_correct: true, response_time_ms: 6000, created_at_ms: now + 120000 },
        { question_id: 10, skill: 'speaking', question_type: 'speaking', difficulty_level: 2, is_correct: false, response_time_ms: 19000, created_at_ms: now + 180000 },
        { question_id: 101, skill: 'speaking', question_type: 'speaking', difficulty_level: 2, is_correct: true, response_time_ms: 8000, created_at_ms: now + 240000 },
        { question_id: 1, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3000, created_at_ms: now + 300000 },
        { question_id: 6, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3000, created_at_ms: now + 310000 },
        { question_id: 107, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3000, created_at_ms: now + 320000 },
        { question_id: 5, skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3000, created_at_ms: now + 330000 },
        { question_id: 8, skill: 'listening', question_type: 'listening', difficulty_level: 2, is_correct: true, response_time_ms: 4000, created_at_ms: now + 340000 },
        { question_id: 104, skill: 'listening', question_type: 'listen_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3000, created_at_ms: now + 350000 },
        { question_id: 7, skill: 'reading', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3000, created_at_ms: now + 360000 },
        { question_id: 105, skill: 'writing', question_type: 'translate', difficulty_level: 2, is_correct: true, response_time_ms: 4000, created_at_ms: now + 370000 },
        { question_id: 106, skill: 'reading', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, response_time_ms: 3000, created_at_ms: now + 380000 },
      ],
    });

    const aiSteered = composeAdaptiveLesson({
      lessonTopic: 'Greetings',
      lessonQuestions,
      stagePool,
      mastery: twoWeakMastery,
      aiDecision: {
        source: 'gemini_decision',
        steering_mode: 'remediate_foundation',
        primary_focus_skill: 'grammar',
        difficulty_band: 'easy_scaffolding',
        focus_grammar_point: 'Conditionals',
        confidence: 0.89,
      },
    });
    assert.equal(aiSteered.briefing.adaptive_mode, 'targeted');
    assert.equal(aiSteered.briefing.decision_source, 'gemini_decision');
    assert.ok(aiSteered.briefing.weak_skills.includes('grammar'));
    assert.ok(aiSteered.briefing.weak_skills.includes('speaking'));

    // 2. Hard Guardrail: when learner has real Grammar weakness, AI `standard_balanced` MUST be overridden
    const guarded = composeAdaptiveLesson({
      lessonTopic: 'Greetings',
      lessonQuestions,
      stagePool,
      mastery: twoWeakMastery,
      aiDecision: {
        source: 'gemini_decision',
        steering_mode: 'standard_balanced',
        primary_focus_skill: 'balanced',
        difficulty_band: 'grade_level',
        focus_grammar_point: null,
        confidence: 0.95,
      },
    });
    assert.equal(guarded.briefing.adaptive_mode, 'targeted', 'Hard guardrail must override standard_balanced when skill gaps exist');
    assert.equal(guarded.briefing.decision_source, 'heuristic_fallback');

    // 3. Confidence Gate: low-confidence AI decision (< 0.60) falls back cleanly to heuristic
    const lowConf = composeAdaptiveLesson({
      lessonTopic: 'Greetings',
      lessonQuestions,
      stagePool,
      mastery: twoWeakMastery,
      aiDecision: {
        source: 'gemini_decision',
        steering_mode: 'reinforce_weakness',
        primary_focus_skill: 'listening',
        difficulty_band: 'easy_scaffolding',
        focus_grammar_point: null,
        confidence: 0.42,
      },
    });
    assert.equal(lowConf.briefing.decision_source, 'heuristic_fallback');
    assert.ok(lowConf.briefing.weak_skills.includes('grammar'));
  });

  it('blends 70% last-3-lessons error rate with 30% overall stage error rate and keeps supplementation at 1-2 items', () => {
    const base = Date.now() - 10_000_000;
    // Lessons 1-2 (older): 0/2 speaking errors (0%); Lessons 3-5 (most recent 3): 2/2 speaking errors (100%)
    // Overall stage error rate = 2/4 = 50%; recent 3 lessons error rate = 2/2 = 100%
    // Blended = round(100 * 0.7 + 50 * 0.3) = 85%
    const blendedMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 5,
      totalLessons: 9,
      attempts: [
        { question_id: 10, lesson_id: 1, skill: 'speaking', question_type: 'speaking', difficulty_level: 1, is_correct: true, created_at_ms: base },
        { question_id: 11, lesson_id: 2, skill: 'speaking', question_type: 'speaking', difficulty_level: 1, is_correct: true, created_at_ms: base + 100_000 },
        { question_id: 12, lesson_id: 3, skill: 'speaking', question_type: 'speaking', difficulty_level: 1, is_correct: false, created_at_ms: base + 200_000 },
        { question_id: 13, lesson_id: 4, skill: 'speaking', question_type: 'speaking', difficulty_level: 1, is_correct: false, created_at_ms: base + 300_000 },
        { question_id: 1, lesson_id: 5, skill: 'vocabulary', question_type: 'multiple_choice', difficulty_level: 2, is_correct: true, created_at_ms: base + 400_000 },
      ],
    });
    const sp = blendedMastery.skills.find((s) => s.skill === 'speaking')!;
    assert.equal(sp.stage_error_rate_pct, 50);
    assert.equal(sp.recent_error_rate_pct, 100);
    assert.equal(sp.error_rate_pct, 85);
  });

  it('diagnoses true C1 and C2 accuracy cleanly in Placement CAT evaluation', () => {
    const c2Answers: PlacementRecordedAnswer[] = Array.from({ length: 20 }, (_, i) => ({
      question_id: i + 1,
      cefr_level: i < 2 ? 'A2' : i === 2 ? 'B1' : i === 3 ? 'B2' : i < 6 ? 'C1' : 'C2',
      skill: (['vocabulary', 'grammar', 'listening', 'reading', 'writing'] as QuestionSkill[])[i % 5],
      question_type: 'multiple_choice',
      difficulty_level: i >= 6 ? 4 : 2,
      topic: 'T',
      submitted_answer: 'ok',
      correct_answer: 'ok',
      is_correct: true,
      explanation: null,
    }));
    const c2Eval = evaluatePlacementAnswers(c2Answers, 'C2');
    assert.equal(c2Eval.assignedCefr, 'C2');

    const c1Answers: PlacementRecordedAnswer[] = Array.from({ length: 20 }, (_, i) => {
      const lvl = i < 2 ? 'A2' : i === 2 ? 'B1' : i === 3 ? 'B2' : i % 2 === 0 ? 'C1' : 'C2';
      return {
        question_id: i + 1,
        cefr_level: lvl,
        skill: (['vocabulary', 'grammar', 'listening', 'reading', 'writing'] as QuestionSkill[])[i % 5],
        question_type: 'multiple_choice',
        difficulty_level: 3,
        topic: 'T',
        submitted_answer: lvl === 'C2' ? 'x' : 'ok',
        correct_answer: 'ok',
        is_correct: lvl !== 'C2',
        explanation: null,
      };
    });
    const c1Eval = evaluatePlacementAnswers(c1Answers, 'C1');
    assert.equal(c1Eval.assignedCefr, 'C1');
  });
});

describe('Dynamic Roadmap Gating, Study Plan & Bác Turbo Goal Parser', () => {
  it('advances both the racing car and Study Plan straight to the placed CEFR stage when Stage 1 was skipped', () => {
    const lessons = [
      { id: 1, stage_id: 1 },
      { id: 2, stage_id: 1 },
      { id: 3, stage_id: 2 },
      { id: 4, stage_id: 2 },
      { id: 5, stage_id: 3 },
    ];
    const base = buildLessonStates(lessons.map((l) => l.id), new Set<number>());
    const gated = applyStageGating(base, lessons, new Set([1, 2]), new Set([1]));

    assert.equal(gated.get(1)?.status, 'available');
    assert.equal(gated.get(3)?.status, 'unlocked');
    assert.equal(gated.get(4)?.status, 'locked');
    assert.equal(gated.get(5)?.status, 'locked');

    // Study plan pickNextLesson must also respect placement skip-ahead!
    const stats = {
      lessons: [
        { id: 1, stageId: 1, stageTitle: 'A1', title: 'Greetings', topic: 'Greetings' },
        { id: 3, stageId: 2, stageTitle: 'A2', title: 'Food', topic: 'Food' },
      ],
      completedLessonIds: [],
      unlockedStageIds: [1, 2],
      completedStageIds: [1],
    } as unknown as StudyStats;
    const next = pickNextLesson(stats);
    assert.equal(next?.id, 3, 'Study Plan must recommend placed Stage 2 lesson, not skipped Stage 1');

    const snapshot = {
      level: 'intermediate',
      xp: 100,
      streak: 1,
      completedLessons: 0,
      totalLessons: 54,
      weakTopics: [],
      recentMistakes: [],
      nextLesson: next,
      videosCompleted: 0,
      videosTotal: 10,
      nextVideo: null,
      ownedVideos: 0,
      ownedVideoTitles: [],
      savedWords: 0,
      translations: 0,
      battlesPlayed: 0,
      battleWins: 0,
      badges: 0,
      reviewDue: 0,
      reviewTotal: 0,
      reviewWords: 0,
    } as StudySnapshot;
    const plan = buildStudyPlan(snapshot, stats);
    assert.equal(plan[0].kind, 'lesson');
    assert.equal(plan[0].target.lessonId, 3);
  });

  it('parses Bác Turbo Vietnamese and English goal-update requests cleanly', () => {
    const vi = parseProfileUpdateRequest('Đổi mục tiêu sang học tốt trên lớp, mỗi ngày học 15 phút, ưu tiên kỹ năng Nghe và Ngữ pháp');
    assert.deepEqual(vi, {
      goal: 'school',
      daily_minutes: 15,
      focus_skills: ['listening', 'grammar'],
    });

    const en = parseProfileUpdateRequest('Change my goal to fun B1 10 minutes focus reading');
    assert.deepEqual(en, {
      goal: 'fun',
      daily_minutes: 10,
      target_cefr: 'B1',
      focus_skills: ['reading'],
    });

    assert.equal(parseProfileUpdateRequest('Xin chào Bác Turbo, hôm nay trời đẹp quá'), null);
  });

  it('morphs an eligible native English sentence into speaking or word_order without creating DB rows', () => {
    const baseCandidate: PoolQuestionCandidate = {
      id: 777,
      lesson_id: 12,
      question_text: 'Dịch câu sau sang tiếng Anh: "Chú chó con chạy rất nhanh."',
      question_type: 'translate',
      explanation: 'Mẫu câu về thú cưng.',
      audio_url: null,
      word_bank: [],
      difficulty: 'beginner',
      skill: 'writing',
      topic: 'Pets',
      grammar_point: 'Present Simple',
      difficulty_level: 1,
      cognitive_level: 'apply',
      sort_order: 10,
      correct_answer_text: 'The small puppy runs fast',
      answers: [{ id: 9001, answer_text: 'The small puppy runs fast', sort_order: 1 }],
    };

    const morphedSpeaking = morphCandidateForWeakSkill(baseCandidate, 'speaking');
    assert.ok(morphedSpeaking, 'Clean English sentence must morph cleanly to speaking');
    assert.equal(morphedSpeaking!.id, 777, 'Morphed item keeps exact same DB question id');
    assert.equal(morphedSpeaking!.question_type, 'speaking');
    assert.equal(morphedSpeaking!.morphed_from_type, 'translate');
    assert.equal(morphedSpeaking!.question_text, 'The small puppy runs fast');
    assert.equal(morphedSpeaking!.correct_answer_text, 'The small puppy runs fast');

    const morphedOrder = morphCandidateForWeakSkill(baseCandidate, 'grammar');
    assert.ok(morphedOrder, 'Clean English sentence must morph cleanly to word_order');
    assert.equal(morphedOrder!.question_type, 'word_order');
    assert.equal(morphedOrder!.morphed_from_type, 'translate');
    assert.equal(morphedOrder!.word_bank.length, 5);
    assert.deepEqual([...morphedOrder!.word_bank].sort(), ['The', 'fast', 'puppy', 'runs', 'small'].sort());
  });

  it('allocates up to 9 cycle slots across Top 3 weak skills (1/2/3 per skill) and spreads evenly across 3 upcoming lessons (7..10 total)', () => {
    const { lessonQuestions, stagePool } = makeStageCandidates();
    const now = Date.now();
    const solidSkill = (sk: QuestionSkill, type: QuestionType, startId: number): MasteryAttemptSample[] => [
      { question_id: startId, skill: sk, question_type: type, difficulty_level: 2, is_correct: true, response_time_ms: 3500, created_at_ms: now },
      { question_id: startId + 1, skill: sk, question_type: type, difficulty_level: 2, is_correct: true, response_time_ms: 3500, created_at_ms: now + 1000 },
      { question_id: startId + 2, skill: sk, question_type: type, difficulty_level: 2, is_correct: true, response_time_ms: 3500, created_at_ms: now + 2000 },
    ];
    const makeRate = (sk: QuestionSkill, type: QuestionType, startId: number, wrong: number, total: number): MasteryAttemptSample[] =>
      Array.from({ length: total }, (_, i) => ({
        question_id: startId + i,
        skill: sk,
        question_type: type,
        difficulty_level: 2,
        is_correct: i >= wrong,
        response_time_ms: i < wrong ? 10000 : 4000,
        created_at_ms: now + i * 1000,
      }));

    // 1. All 5 skills meet standard -> 0 cycle slots -> [7, 7, 7]
    const strongMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts: [
        ...solidSkill('vocabulary', 'multiple_choice', 1),
        ...solidSkill('grammar', 'fill_choice', 10),
        ...solidSkill('listening', 'listen_choice', 20),
        ...solidSkill('speaking', 'speaking', 30),
        ...solidSkill('reading', 'multiple_choice', 40),
      ],
    });
    const strongLens = [4, 5, 6].map((ord) => composeAdaptiveLesson({ lessonTopic: 'Greetings', lessonSortOrder: ord, lessonQuestions, stagePool, mastery: strongMastery }).questions.length);
    assert.deepEqual(strongLens, [CORE_LESSON_SIZE, CORE_LESSON_SIZE, CORE_LESSON_SIZE]);

    // 2. 1 skill slightly weak (Grammar 20% = 1/5) -> 1 slot across the ENTIRE 3-lesson cycle -> [8, 7, 7]!
    const mild1Mastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts: [
        ...solidSkill('vocabulary', 'multiple_choice', 1),
        ...solidSkill('listening', 'listen_choice', 20),
        ...solidSkill('speaking', 'speaking', 30),
        ...solidSkill('reading', 'multiple_choice', 40),
        ...makeRate('grammar', 'fill_choice', 10, 1, 5),
      ],
    });
    const mild1Lens = [4, 5, 6].map((ord) => composeAdaptiveLesson({ lessonTopic: 'Greetings', lessonSortOrder: ord, lessonQuestions, stagePool, mastery: mild1Mastery }).questions.length);
    assert.deepEqual(mild1Lens, [8, 7, 7], '1 slightly weak skill adds +1 to ONLY 1 of the next 3 lessons');

    // 3. 2 skills slightly weak (Grammar 20% + Vocab 20%) -> 1 + 1 = 2 slots across 3 lessons -> [8, 8, 7]!
    const dualMildMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts: [
        ...solidSkill('listening', 'listen_choice', 20),
        ...solidSkill('speaking', 'speaking', 30),
        ...solidSkill('reading', 'multiple_choice', 40),
        ...makeRate('grammar', 'fill_choice', 10, 1, 5),
        ...makeRate('vocabulary', 'multiple_choice', 1, 1, 5),
      ],
    });
    const dualMildLens = [4, 5, 6].map((ord) => composeAdaptiveLesson({ lessonTopic: 'Greetings', lessonSortOrder: ord, lessonQuestions, stagePool, mastery: dualMildMastery }).questions.length);
    assert.deepEqual(dualMildLens, [8, 8, 7], '2 slightly weak skills (1+1=2 slots) spread cleanly as [8, 8, 7]');

    // 4. 1 severely weak (Speaking 60% = 3 slots) + 1 moderately weak (Grammar 40% = 2 slots) -> 5 slots -> [9, 9, 8]!
    const fiveSlotMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts: [
        ...solidSkill('vocabulary', 'multiple_choice', 1),
        ...solidSkill('listening', 'listen_choice', 20),
        ...solidSkill('reading', 'multiple_choice', 40),
        ...makeRate('speaking', 'speaking', 30, 3, 5),
        ...makeRate('grammar', 'fill_choice', 10, 2, 5),
      ],
    });
    const plan5 = computeCycleSupplementPlan({ weakSkillsToTarget: ['speaking', 'grammar'], mastery: fiveSlotMastery, lessonSortOrder: 4 });
    assert.equal(plan5.cycleBudget, 5);
    assert.equal(plan5.cycleTotalsBySkill.get('speaking'), 3);
    assert.equal(plan5.cycleTotalsBySkill.get('grammar'), 2);
    const fiveSlotLens = [4, 5, 6].map((ord) => composeAdaptiveLesson({ lessonTopic: 'Greetings', lessonSortOrder: ord, lessonQuestions, stagePool, mastery: fiveSlotMastery }).questions.length);
    assert.deepEqual(fiveSlotLens, [9, 9, 8], '3+2=5 cycle slots spread cleanly as [9, 9, 8]');

    // 5. Top 3 skills all severely weak (3 + 3 + 3 = 9 slots max!) -> [10, 10, 10]
    const maxNineMastery = computeStageMastery({
      stageId: 1,
      cefrLevel: 'A1',
      completedLessons: 3,
      totalLessons: 9,
      attempts: [
        ...solidSkill('listening', 'listen_choice', 20),
        ...solidSkill('reading', 'multiple_choice', 40),
        ...makeRate('speaking', 'speaking', 30, 4, 5),
        ...makeRate('grammar', 'fill_choice', 10, 4, 5),
        ...makeRate('vocabulary', 'multiple_choice', 1, 4, 5),
      ],
    });
    const plan9 = computeCycleSupplementPlan({ weakSkillsToTarget: ['speaking', 'grammar', 'vocabulary'], mastery: maxNineMastery, lessonSortOrder: 4 });
    assert.equal(plan9.cycleBudget, 9);
    const maxNineLens = [4, 5, 6].map((ord) => composeAdaptiveLesson({ lessonTopic: 'Greetings', lessonSortOrder: ord, lessonQuestions, stagePool, mastery: maxNineMastery }).questions.length);
    assert.deepEqual(maxNineLens, [10, 10, 10], 'Top 3 severely weak skills (3+3+3=9 slots) cap every lesson at exact 10');
  });
});
