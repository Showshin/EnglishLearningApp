import type { Question } from './learning'

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'
export type LearningGoal = 'general' | 'communication' | 'school' | 'fun'
export type QuestionSkill = 'vocabulary' | 'grammar' | 'reading' | 'listening' | 'writing' | 'speaking'
export type StagePersonalizationBadge = 'placed_skip' | 'recommended_focus' | 'completed' | 'locked'

export interface PlacementConfig {
  enabled: boolean
  auto_prompt_on_register: boolean
  standard_name: string
  vocab_count: number
  grammar_count: number
  listening_count: number
  reading_writing_count: number
  pass_threshold_pct: number
  min_skills_passed: number
  updated_at: string | null
}

export interface UserLearningProfile {
  user_id: number
  goal: LearningGoal
  daily_minutes: number
  target_cefr: CefrLevel
  diagnosed_cefr: CefrLevel | null
  focus_skills: QuestionSkill[]
  placement_completed_at: string | null
  updated_at: string | null
}

export interface PlacementSkillBucket {
  skill: QuestionSkill
  correct: number
  total: number
  accuracy_pct: number
}

export interface PlacementProfileResponse {
  profile: UserLearningProfile
  latest_placement: {
    attempt_id: number
    assigned_cefr: CefrLevel | null
    skill_breakdown: PlacementSkillBucket[]
    ai_summary: string | null
    completed_at: string | null
  } | null
}

export interface PlacementQuestionView {
  id: number
  question_text: string
  question_type: Question['question_type']
  cefr_level: CefrLevel
  skill: QuestionSkill
  topic: string | null
  difficulty_level: number
  audio_url: string | null
  word_bank: string[]
  answers: Array<{ id: number; answer_text: string; sort_order: number }>
}

export interface PlacementPartMeta {
  part: number
  total_parts: number
  code: 'vocabulary' | 'grammar' | 'listening' | 'reading_writing'
  title_vi: string
  part_question_index: number
  part_total: number
}

export interface StartPlacementResponse {
  attempt_id: number
  current_index: number
  max_questions: number
  current_cefr: CefrLevel
  current_difficulty: number
  part_meta: PlacementPartMeta
  question: PlacementQuestionView
}

export interface AnswerPlacementResponse {
  attempt_id: number
  is_correct: boolean
  correct_answer: string
  explanation: string | null
  answered_count: number
  max_questions: number
  current_cefr: CefrLevel
  current_difficulty: number
  ready_to_finish: boolean
  next_part_meta: PlacementPartMeta | null
  next_question: PlacementQuestionView | null
}

export interface FinishPlacementResponse {
  attempt_id: number
  assigned_cefr: CefrLevel
  overall_accuracy_pct: number
  correct_count: number
  total_questions: number
  skill_breakdown: PlacementSkillBucket[]
  weak_skills: QuestionSkill[]
  strong_skills: QuestionSkill[]
  unlocked_stage_ids: number[]
  skipped_stage_ids: number[]
  target_stage: {
    id: number
    code: string
    title: string
    cefr_level: CefrLevel
    can_do_vi: string | null
    can_do_en: string | null
  } | null
  ai_summary: string
  profile: UserLearningProfile
}

export type MasterySkillAxis = 'vocabulary' | 'grammar' | 'listening' | 'speaking' | 'reading_writing'

export interface SkillMasteryMetric {
  skill: MasterySkillAxis
  label_vi: string
  label_en: string
  score: number
  threshold: number
  evidence_count: number
  min_evidence: number
  total_attempts?: number
  wrong_count?: number
  error_rate_pct?: number
  recent_error_rate_pct?: number
  stage_error_rate_pct?: number
  slow_count?: number
  avg_response_ms?: number | null
  met: boolean
  weight: number
}

export interface StageMasterySummary {
  stage_id: number
  cefr_level: CefrLevel
  threshold: number
  skills: SkillMasteryMetric[]
  met_count: number
  total_skills: number
  overall_mastery_pct: number
  completed_lessons: number
  min_lessons_required: number
  total_lessons: number
  gate_ready: boolean
  weakest_skills: MasterySkillAxis[]
  struggle_grammar_points?: string[]
  struggle_topics?: string[]
  adaptive_focus_note_vi: string
  adaptive_focus_note_en: string
}

export interface StudyPlanStep {
  id: string
  kind: 'lesson' | 'review' | 'vocab' | 'video' | 'arena' | 'translate'
  title: string
  reason: string
  minutes: number
  target: {
    tab: string
    lessonId?: number
    lessonTitle?: string
    videoId?: number
  }
}

export interface StudyPlanResponse {
  steps: StudyPlanStep[]
  aiNote: string | null
  profile?: UserLearningProfile
  generatedAt: string
}
