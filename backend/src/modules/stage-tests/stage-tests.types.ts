import type { RowDataPacket } from 'mysql2';
import type { QuestionType } from '../learning/learning.types';

export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];

export const QUESTION_SKILLS = [
  'vocabulary',
  'grammar',
  'reading',
  'listening',
  'speaking',
  'writing',
] as const;
export type QuestionSkill = (typeof QUESTION_SKILLS)[number];

export const COGNITIVE_LEVELS = ['remember', 'understand', 'apply', 'analyze'] as const;
export type CognitiveLevel = (typeof COGNITIVE_LEVELS)[number];

export const STAGE_PROGRESS_STATUSES = ['locked', 'unlocked', 'in_progress', 'completed'] as const;
export type StageProgressStatus = (typeof STAGE_PROGRESS_STATUSES)[number];

export interface TestBlueprint {
  /** Target counts (or weights) per skill, e.g. { vocabulary: 4, grammar: 4, reading: 2 } */
  skills: Partial<Record<QuestionSkill, number>>;
  /** Target percentages or counts for easy (1-2), medium (3), hard (4-5) */
  difficulties: {
    easy: number;
    medium: number;
    hard: number;
  };
}

export const DEFAULT_TEST_BLUEPRINT: TestBlueprint = {
  skills: {
    vocabulary: 4,
    grammar: 4,
    reading: 2,
  },
  difficulties: {
    easy: 3,
    medium: 5,
    hard: 2,
  },
};

export interface StageTestRow extends RowDataPacket {
  id: number;
  stage_id: number;
  title: string;
  description: string | null;
  pass_score: number;
  min_lesson_completion_pct: number;
  time_limit_minutes: number;
  question_count: number;
  shuffle_questions: number | boolean;
  shuffle_options: number | boolean;
  retake_cooldown_minutes: number;
  blueprint_json: string | TestBlueprint | null;
  is_published: number | boolean;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
  stage_code?: string;
  stage_title?: string;
  stage_cefr_level?: CefrLevel;
  pool_count?: number;
  attempt_count?: number;
}

export interface BankQuestionRow extends RowDataPacket {
  id: number;
  stage_id: number;
  lesson_id: number | null;
  question_text: string;
  question_type: QuestionType;
  explanation: string | null;
  audio_url: string | null;
  word_bank: string[] | string | null;
  difficulty: string;
  cefr_level: CefrLevel;
  skill: QuestionSkill;
  topic: string | null;
  grammar_point: string | null;
  difficulty_level: number;
  cognitive_level: CognitiveLevel;
  source_reference: string | null;
  is_for_final_test: number | boolean;
  sort_order: number;
  archived_at: Date | null;
}

export interface StageTestAttemptRow extends RowDataPacket {
  id: number;
  user_id: number;
  stage_test_id: number;
  stage_id: number;
  status: 'in_progress' | 'submitted' | 'expired';
  question_ids_json: string | number[];
  option_order_json: string | Record<string, number[]> | null;
  answers_json: string | GradedAttemptItem[] | null;
  skill_breakdown_json: string | SkillBreakdownSummary | null;
  recommended_lesson_ids_json: string | number[] | null;
  score: number | string | null;
  correct_count: number | null;
  total_questions: number;
  passed: number | boolean;
  started_at: Date;
  expires_at: Date;
  submitted_at: Date | null;
  submitted_at_ms?: number | string | null;
  db_now_ms?: number | string | null;
}

export interface UserStageProgressRow extends RowDataPacket {
  user_id: number;
  stage_id: number;
  status: StageProgressStatus;
  unlocked_at: Date | null;
  completed_at: Date | null;
  best_score: number | string | null;
  passed_attempt_id: number | null;
  updated_at: Date;
}

export interface StageTestSummary {
  id: number;
  stage_id: number;
  title: string;
  description: string | null;
  pass_score: number;
  min_lesson_completion_pct: number;
  time_limit_minutes: number;
  question_count: number;
  retake_cooldown_minutes: number;
  blueprint: TestBlueprint;
  is_published: boolean;
  completed_lessons: number;
  total_lessons: number;
  completed_lesson_pct: number;
  eligible: boolean;
  jump_ahead_eligible?: boolean;
  eligibility_reason: string | null;
  attempts_count: number;
  best_score: number | null;
  passed: boolean;
  cooldown_remaining_seconds: number;
  next_retake_at: string | null;
  active_attempt_id: number | null;
}

export interface AttemptQuestionOption {
  id: number;
  answer_text: string;
}

export interface AttemptQuestionView {
  id: number;
  question_text: string;
  question_type: QuestionType;
  audio_url: string | null;
  word_bank: string[];
  cefr_level: CefrLevel;
  skill: QuestionSkill;
  topic: string | null;
  difficulty_level: number;
  answers: AttemptQuestionOption[];
}

export interface StartedAttemptResponse {
  attempt_id: number;
  stage_test_id: number;
  stage_id: number;
  title: string;
  pass_score: number;
  time_limit_minutes: number;
  started_at: string;
  expires_at: string;
  remaining_seconds: number;
  saved_answers: Record<string, string>;
  flagged_question_ids: number[];
  questions: AttemptQuestionView[];
}

export interface GradedAttemptItem {
  question_id: number;
  question_text: string;
  question_type: QuestionType;
  skill: QuestionSkill;
  topic: string | null;
  grammar_point: string | null;
  source_reference: string | null;
  cefr_level: CefrLevel;
  difficulty_level: number;
  lesson_id: number | null;
  options: Array<{ id: number; answer_text: string; is_correct: boolean }>;
  submitted_answer: string;
  submitted_label: string;
  correct_answer: string;
  is_correct: boolean;
  explanation: string | null;
}

export interface BreakdownBucket {
  key: string;
  correct: number;
  total: number;
  accuracy_pct: number;
}

export interface SkillBreakdownSummary {
  by_skill: BreakdownBucket[];
  by_topic: BreakdownBucket[];
}

export interface RecommendedLesson {
  id: number;
  title: string;
  topic: string;
  missed_count: number;
}

export interface AttemptResultResponse {
  attempt_id: number;
  stage_test_id: number;
  stage_id: number;
  status: 'submitted' | 'expired';
  score: number;
  pass_score: number;
  correct_count: number;
  total_questions: number;
  passed: boolean;
  started_at: string;
  submitted_at: string;
  expired: boolean;
  skill_breakdown: SkillBreakdownSummary;
  recommended_lessons: RecommendedLesson[];
  items: GradedAttemptItem[];
  unlocked_next_stage: { id: number; code: string; title: string } | null;
  attempts_count: number;
  cooldown_remaining_seconds: number;
  next_retake_at: string | null;
}
