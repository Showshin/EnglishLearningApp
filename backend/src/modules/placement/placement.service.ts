import { HttpError } from '../../middleware/error-handler';
import { isAnswerCorrect, resolveAudioUrl } from '../learning/learning.service';
import { getOrderedStages } from '../stage-tests/stage-tests.repository';
import type { CefrLevel, QuestionSkill } from '../stage-tests/stage-tests.types';
import {
  buildCatSlots,
  cefrIndex,
  evaluatePlacementAnswers,
  getPlacementPartMeta,
  pickNextCatQuestion,
  stepCatState,
} from './placement.cat';
import * as repo from './placement.repository';
import type {
  AnswerPlacementResponse,
  FinishPlacementResponse,
  PlacementQuestionPoolItem,
  PlacementQuestionView,
  PlacementRecordedAnswer,
  PlacementSkillBucket,
  StartPlacementResponse,
  UpdateProfileInput,
  UserLearningProfile,
} from './placement.types';

const DEFAULT_MAX_QUESTIONS = 20;
const START_CEFR: CefrLevel = 'A2';
const START_DIFFICULTY = 2;

/**
 * Maximum starting stage allowed via Placement skip-ahead (`B1` = Stage 3).
 * Learners diagnosed at B2/C1/C2 still receive their true CEFR diagnosis on their
 * profile, while starting from B1 so they experience the adaptive roadmap & stage gates.
 */
export const PLACEMENT_MAX_START_CEFR: CefrLevel = 'B1';

const SKILL_VI: Record<QuestionSkill, string> = {
  vocabulary: 'Từ vựng',
  grammar: 'Ngữ pháp',
  reading: 'Đọc hiểu',
  listening: 'Nghe hiểu',
  writing: 'Viết',
  speaking: 'Nói',
};

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toQuestionView(item: PlacementQuestionPoolItem): PlacementQuestionView {
  let audioUrl: string | null = item.audio_url;
  try {
    audioUrl = resolveAudioUrl(item.audio_url, item.question_type);
  } catch {
    audioUrl = item.audio_url;
  }

  return {
    id: item.id,
    question_text: item.question_text,
    question_type: item.question_type,
    cefr_level: item.cefr_level,
    skill: item.skill,
    topic: item.topic,
    difficulty_level: item.difficulty_level,
    audio_url: audioUrl,
    word_bank: item.word_bank,
    answers: item.question_type === 'listening'
      ? []
      : item.answers.map((a) => ({
          id: a.id,
          answer_text: a.answer_text,
          sort_order: a.sort_order,
        })),
  };
}

export async function getProfile(userId: number): Promise<{
  profile: UserLearningProfile;
  latest_placement: {
    attempt_id: number;
    assigned_cefr: CefrLevel | null;
    skill_breakdown: PlacementSkillBucket[];
    ai_summary: string | null;
    completed_at: string | null;
  } | null;
}> {
  const [profile, latest] = await Promise.all([
    repo.getUserProfile(userId),
    repo.getLatestCompletedPlacement(userId),
  ]);

  return {
    profile,
    latest_placement: latest
      ? {
          attempt_id: Number(latest.id),
          assigned_cefr: latest.assigned_cefr,
          skill_breakdown: safeParseJson<PlacementSkillBucket[]>(latest.skill_breakdown_json, []),
          ai_summary: latest.ai_summary,
          completed_at: latest.completed_at ? new Date(latest.completed_at).toISOString() : null,
        }
      : null,
  };
}

export async function updateProfile(
  userId: number,
  input: UpdateProfileInput,
): Promise<UserLearningProfile> {
  return repo.upsertUserProfile(userId, input);
}

export async function getPublicPlacementConfig() {
  return repo.getPlacementConfig();
}

export async function startPlacementAttempt(userId: number): Promise<StartPlacementResponse> {
  const [pool, config] = await Promise.all([
    repo.loadPlacementQuestionPool(),
    repo.getPlacementConfig(),
  ]);
  if (!config.enabled) {
    throw new HttpError(403, 'Bài kiểm tra đầu vào hiện đang tạm đóng.');
  }
  if (pool.length === 0) {
    throw new HttpError(503, 'Ngân hàng câu hỏi xếp lớp chưa sẵn sàng.');
  }

  const slots = buildCatSlots(config);
  const configuredTotal = slots.length || DEFAULT_MAX_QUESTIONS;
  const maxQuestions = Math.min(configuredTotal, pool.length);
  const firstQuestion = pickNextCatQuestion(
    pool,
    new Set(),
    { cefr: START_CEFR, difficulty: START_DIFFICULTY },
    0,
    [],
    slots,
  );
  if (!firstQuestion) {
    throw new HttpError(503, 'Không tìm thấy câu hỏi phù hợp để bắt đầu bài xếp lớp.');
  }

  await repo.abandonInProgressAttempts(userId);
  const attemptId = await repo.createPlacementAttempt(
    userId,
    START_CEFR,
    START_DIFFICULTY,
    maxQuestions,
    firstQuestion.id,
  );

  return {
    attempt_id: attemptId,
    current_index: 1,
    max_questions: maxQuestions,
    current_cefr: START_CEFR,
    current_difficulty: START_DIFFICULTY,
    part_meta: getPlacementPartMeta(0, config),
    question: toQuestionView(firstQuestion),
  };
}

export async function submitPlacementAnswer(
  userId: number,
  attemptId: number,
  questionId: number,
  submittedAnswer: string,
): Promise<AnswerPlacementResponse> {
  const attempt = await repo.getPlacementAttemptById(attemptId, userId);
  if (!attempt) throw new HttpError(404, 'Không tìm thấy lượt kiểm tra xếp lớp.');
  if (attempt.status !== 'in_progress') {
    throw new HttpError(400, 'Lượt kiểm tra xếp lớp này đã kết thúc.');
  }

  const askedIds = safeParseJson<number[]>(attempt.asked_items_json, []);
  const answers = safeParseJson<PlacementRecordedAnswer[]>(attempt.answers_json, []);

  if (!askedIds.includes(questionId)) {
    throw new HttpError(400, 'Câu hỏi này không thuộc lượt kiểm tra hiện tại.');
  }
  if (answers.some((a) => a.question_id === questionId)) {
    throw new HttpError(400, 'Bạn đã trả lời câu hỏi này rồi.');
  }

  const [pool, config] = await Promise.all([
    repo.loadPlacementQuestionPool(),
    repo.getPlacementConfig(),
  ]);
  const question = pool.find((q) => q.id === questionId);
  if (!question) throw new HttpError(404, 'Không tìm thấy câu hỏi trong ngân hàng đề.');

  const isCorrect = isAnswerCorrect(
    { id: question.id, question_type: question.question_type },
    { questionId: question.id, answer: submittedAnswer },
    question.answers.map((a) => ({
      id: a.id,
      question_id: question.id,
      answer_text: a.answer_text,
      is_correct: a.is_correct,
    })),
  );
  const correctRow = question.answers.find((a) => a.is_correct);

  const recorded: PlacementRecordedAnswer = {
    question_id: question.id,
    cefr_level: question.cefr_level,
    skill: question.skill,
    question_type: question.question_type,
    difficulty_level: question.difficulty_level,
    topic: question.topic,
    submitted_answer: submittedAnswer,
    correct_answer: correctRow?.answer_text ?? '',
    is_correct: isCorrect,
    explanation: question.explanation,
  };

  const prevPart = getPlacementPartMeta(answers.length, config).code;
  const nextPart = getPlacementPartMeta(answers.length + 1, config).code;
  const nextState = stepCatState(
    { cefr: attempt.current_cefr, difficulty: Number(attempt.current_difficulty) },
    isCorrect,
    answers,
    prevPart !== nextPart,
  );
  const nextAnswers = [...answers, recorded];
  const readyToFinish = nextAnswers.length >= Number(attempt.max_questions);

  let nextQuestion: PlacementQuestionPoolItem | null = null;
  const nextAskedIds = [...askedIds];

  const slots = buildCatSlots(config);
  if (!readyToFinish) {
    nextQuestion = pickNextCatQuestion(
      pool,
      new Set(nextAskedIds),
      nextState,
      nextAnswers.length,
      nextAnswers,
      slots,
    );
    if (nextQuestion) {
      nextAskedIds.push(nextQuestion.id);
    }
  }

  await repo.updatePlacementProgress(
    attemptId,
    nextState.cefr,
    nextState.difficulty,
    nextAskedIds,
    nextAnswers,
  );

  return {
    attempt_id: attemptId,
    is_correct: isCorrect,
    correct_answer: recorded.correct_answer,
    explanation: question.explanation,
    answered_count: nextAnswers.length,
    max_questions: Number(attempt.max_questions),
    current_cefr: nextState.cefr,
    current_difficulty: nextState.difficulty,
    ready_to_finish: readyToFinish || !nextQuestion,
    next_part_meta: nextQuestion ? getPlacementPartMeta(nextAnswers.length, config) : null,
    next_question: nextQuestion ? toQuestionView(nextQuestion) : null,
  };
}

const TIER_LABEL_VI: Record<CefrLevel, string> = {
  A1: 'Mức 1 – Khởi đầu',
  A2: 'Mức 2 – Cơ bản',
  B1: 'Mức 3 – Trung cấp',
  B2: 'Mức 4 – Thành thạo',
  C1: 'Mức 5 – Chuyên sâu',
  C2: 'Mức 6 – Nâng cao',
};

function deterministicPlacementSummary(
  assignedCefr: CefrLevel,
  accuracyPct: number,
  weakSkills: QuestionSkill[],
  strongSkills: QuestionSkill[],
  skippedCount: number,
  targetStageTitle: string | null,
): string {
  const tierLabel = TIER_LABEL_VI[assignedCefr] ?? assignedCefr;
  const weakText = weakSkills.length > 0
    ? weakSkills.map((s) => SKILL_VI[s]).join(', ')
    : 'chưa phát hiện lỗ hổng lớn';
  const strongText = strongSkills.length > 0
    ? strongSkills.map((s) => SKILL_VI[s]).join(', ')
    : 'đang ở mức cân bằng';
  const skipNote = skippedCount > 0
    ? ` Hệ thống đã mở khóa bỏ qua ${skippedCount} chủ đề nền tảng để bạn bắt đầu ngay ở "${targetStageTitle ?? tierLabel}".`
    : ` Bạn nên bắt đầu vững chắc từ chủ đề "${targetStageTitle ?? tierLabel}".`;

  return `Dựa trên kết quả kiểm tra đầu vào (${accuracyPct}% câu đúng), năng lực hiện tại của bạn đang ở ${tierLabel}. Điểm mạnh: ${strongText}. Kỹ năng nên ưu tiên củng cố: ${weakText}.${skipNote}`;
}

export async function finishPlacementAttempt(
  userId: number,
  attemptId: number,
): Promise<FinishPlacementResponse> {
  const attempt = await repo.getPlacementAttemptById(attemptId, userId);
  if (!attempt) throw new HttpError(404, 'Không tìm thấy lượt kiểm tra xếp lớp.');

  const answers = safeParseJson<PlacementRecordedAnswer[]>(attempt.answers_json, []);
  if (answers.length === 0) {
    throw new HttpError(400, 'Cần trả lời ít nhất 1 câu hỏi trước khi hoàn tất bài xếp lớp.');
  }

  const config = await repo.getPlacementConfig();
  const evaluation = evaluatePlacementAnswers(answers, attempt.current_cefr, {
    passThresholdPct: config.pass_threshold_pct,
    minSkillsPassed: config.min_skills_passed,
  });
  const stages = await getOrderedStages();
  const assignedIdx = cefrIndex(evaluation.assignedCefr);
  const startStageIdx = Math.min(assignedIdx, cefrIndex(PLACEMENT_MAX_START_CEFR));

  const skippedStageIds: number[] = [];
  const unlockedStageIds: number[] = [];
  let targetStage: FinishPlacementResponse['target_stage'] = null;

  for (const stage of stages) {
    const sCefr = (stage.cefr_level || 'A1') as CefrLevel;
    const sIdx = cefrIndex(sCefr);
    if (sIdx < startStageIdx) {
      skippedStageIds.push(Number(stage.id));
      unlockedStageIds.push(Number(stage.id));
    } else if (sIdx === startStageIdx && !targetStage) {
      // Only unlock the FIRST stage in the target difficulty tier so subsequent topics stay behind their Stage Gates
      unlockedStageIds.push(Number(stage.id));
      targetStage = {
        id: Number(stage.id),
        code: stage.code,
        title: stage.title,
        cefr_level: sCefr,
        can_do_vi: stage.can_do_vi ?? null,
        can_do_en: stage.can_do_en ?? null,
      };
    }
  }

  // Fallback: always unlock first stage if stages list had no exact CEFR match
  if (unlockedStageIds.length === 0 && stages[0]) {
    unlockedStageIds.push(Number(stages[0].id));
    targetStage = {
      id: Number(stages[0].id),
      code: stages[0].code,
      title: stages[0].title,
      cefr_level: (stages[0].cefr_level || 'A1') as CefrLevel,
      can_do_vi: stages[0].can_do_vi ?? null,
      can_do_en: stages[0].can_do_en ?? null,
    };
  }

  const currentProfile = await repo.getUserProfile(userId);
  const aiSummary = deterministicPlacementSummary(
    evaluation.assignedCefr,
    evaluation.overallAccuracyPct,
    evaluation.weakSkills,
    evaluation.strongSkills,
    skippedStageIds.length,
    targetStage?.title ?? null,
  );

  await repo.completePlacementAttempt(
    attemptId,
    userId,
    evaluation.assignedCefr,
    evaluation.skillBreakdown,
    unlockedStageIds,
    skippedStageIds,
    aiSummary,
  );

  // Auto-suggest next CEFR level as target if user's current target is <= diagnosed level
  const nextTargetCefr = cefrIndex(currentProfile.target_cefr) <= assignedIdx
    ? (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'][Math.min(5, assignedIdx + 1)] as CefrLevel)
    : currentProfile.target_cefr;

  const updatedProfile = await repo.upsertUserProfile(userId, {
    diagnosed_cefr: evaluation.assignedCefr,
    target_cefr: nextTargetCefr,
    focus_skills: evaluation.weakSkills.length > 0 ? evaluation.weakSkills.slice(0, 3) : currentProfile.focus_skills,
    placement_completed_at: new Date(),
  });

  return {
    attempt_id: attemptId,
    assigned_cefr: evaluation.assignedCefr,
    overall_accuracy_pct: evaluation.overallAccuracyPct,
    correct_count: evaluation.correctCount,
    total_questions: evaluation.totalQuestions,
    skill_breakdown: evaluation.skillBreakdown,
    weak_skills: evaluation.weakSkills,
    strong_skills: evaluation.strongSkills,
    unlocked_stage_ids: unlockedStageIds,
    skipped_stage_ids: skippedStageIds,
    target_stage: targetStage,
    ai_summary: aiSummary,
    profile: updatedProfile,
  };
}
