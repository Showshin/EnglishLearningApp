import type { RowDataPacket } from 'mysql2';
import type { CefrLevel, QuestionSkill } from '../stage-tests/stage-tests.types';
import type { QuestionType } from '../learning/learning.types';

export type LearningGoal = 'general' | 'communication' | 'school' | 'fun';

export const LEARNING_GOALS: LearningGoal[] = ['general', 'communication', 'school', 'fun'];
export const CEFR_ORDER: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const FOCUS_SKILLS: QuestionSkill[] = ['vocabulary', 'grammar', 'reading', 'listening', 'writing', 'speaking'];

export interface PlacementConfig {
  enabled: boolean;
  auto_prompt_on_register: boolean;
  standard_name: string;
  vocab_count: number;
  grammar_count: number;
  listening_count: number;
  reading_writing_count: number;
  pass_threshold_pct: number;
  min_skills_passed: number;
  updated_at: string | null;
}

export const DEFAULT_PLACEMENT_CONFIG: PlacementConfig = {
  enabled: true,
  auto_prompt_on_register: true,
  standard_name: 'CEFR / Cambridge Young Learners & Schools',
  vocab_count: 5,
  grammar_count: 5,
  listening_count: 5,
  reading_writing_count: 5,
  pass_threshold_pct: 70,
  min_skills_passed: 2,
  updated_at: null,
};

export interface UserLearningProfile {
  user_id: number;
  goal: LearningGoal;
  daily_minutes: number;
  target_cefr: CefrLevel;
  diagnosed_cefr: CefrLevel | null;
  focus_skills: QuestionSkill[];
  placement_completed_at: string | null;
  updated_at: string | null;
}

export interface UpdateProfileInput {
  goal?: LearningGoal;
  daily_minutes?: number;
  target_cefr?: CefrLevel;
  focus_skills?: QuestionSkill[];
}

export interface ProfileRow extends RowDataPacket {
  user_id: number;
  goal: LearningGoal;
  daily_minutes: number;
  target_cefr: CefrLevel;
  diagnosed_cefr: CefrLevel | null;
  focus_skills_json: string | null;
  placement_completed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface PlacementQuestionPoolItem {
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
  word_bank: string[];
  answers: Array<{ id: number; answer_text: string; is_correct: boolean; sort_order: number }>;
}

export interface PlacementQuestionView {
  id: number;
  question_text: string;
  question_type: QuestionType;
  cefr_level: CefrLevel;
  skill: QuestionSkill;
  topic: string | null;
  difficulty_level: number;
  audio_url: string | null;
  word_bank: string[];
  answers: Array<{ id: number; answer_text: string; sort_order: number }>;
}

export interface PlacementRecordedAnswer {
  question_id: number;
  cefr_level: CefrLevel;
  skill: QuestionSkill;
  question_type: QuestionType;
  difficulty_level: number;
  topic: string | null;
  submitted_answer: string;
  correct_answer: string;
  is_correct: boolean;
  explanation: string | null;
}

export interface PlacementSkillBucket {
  skill: QuestionSkill;
  correct: number;
  total: number;
  accuracy_pct: number;
}

export interface PlacementAttemptRow extends RowDataPacket {
  id: number;
  user_id: number;
  status: 'in_progress' | 'completed' | 'abandoned';
  current_cefr: CefrLevel;
  current_difficulty: number;
  max_questions: number;
  asked_items_json: string | null;
  answers_json: string | null;
  skill_breakdown_json: string | null;
  assigned_cefr: CefrLevel | null;
  unlocked_stage_ids_json: string | null;
  ai_summary: string | null;
  started_at: Date;
  completed_at: Date | null;
}

export interface PlacementPartMeta {
  part: number;
  total_parts: number;
  code: 'vocabulary' | 'grammar' | 'listening' | 'reading_writing';
  title_vi: string;
  part_question_index: number;
  part_total: number;
}

export interface StartPlacementResponse {
  attempt_id: number;
  current_index: number;
  max_questions: number;
  current_cefr: CefrLevel;
  current_difficulty: number;
  part_meta: PlacementPartMeta;
  question: PlacementQuestionView;
}

export interface AnswerPlacementResponse {
  attempt_id: number;
  is_correct: boolean;
  correct_answer: string;
  explanation: string | null;
  answered_count: number;
  max_questions: number;
  current_cefr: CefrLevel;
  current_difficulty: number;
  ready_to_finish: boolean;
  next_part_meta: PlacementPartMeta | null;
  next_question: PlacementQuestionView | null;
}

export interface FinishPlacementResponse {
  attempt_id: number;
  assigned_cefr: CefrLevel;
  overall_accuracy_pct: number;
  correct_count: number;
  total_questions: number;
  skill_breakdown: PlacementSkillBucket[];
  weak_skills: QuestionSkill[];
  strong_skills: QuestionSkill[];
  unlocked_stage_ids: number[];
  skipped_stage_ids: number[];
  target_stage: {
    id: number;
    code: string;
    title: string;
    cefr_level: CefrLevel;
    can_do_vi: string | null;
    can_do_en: string | null;
  } | null;
  ai_summary: string;
  profile: UserLearningProfile;
}
