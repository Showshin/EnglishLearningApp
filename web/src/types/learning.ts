import type {
  CefrLevel,
  MasterySkillAxis,
  QuestionSkill,
  StageMasterySummary,
  StagePersonalizationBadge,
  UserLearningProfile,
} from './adaptive'

export type LessonStatus = 'locked' | 'unlocked' | 'available' | 'completed'

export interface LessonState {
  status: LessonStatus
  score: number | null
}

export interface Lesson {
  id: number
  stage_id: number
  code: string
  title: string
  topic: string
  sort_order: number
  state: LessonState
  total_questions: number
  ai_recommended?: boolean
  ai_reason?: string | null
}

export type StageProgressStatus = 'locked' | 'unlocked' | 'in_progress' | 'completed'

export interface TestBlueprint {
  skills: Record<string, number>
  difficulties: { easy: number; medium: number; hard: number }
}

export interface StageTestSummary {
  id: number
  stage_id: number
  title: string
  description: string | null
  pass_score: number
  min_lesson_completion_pct: number
  time_limit_minutes: number
  question_count: number
  retake_cooldown_minutes: number
  blueprint: TestBlueprint
  is_published: boolean
  completed_lessons: number
  total_lessons: number
  completed_lesson_pct: number
  eligible: boolean
  jump_ahead_eligible?: boolean
  eligibility_reason: string | null
  attempts_count: number
  best_score: number | null
  passed: boolean
  cooldown_remaining_seconds: number
  next_retake_at: string | null
  active_attempt_id: number | null
}

export interface Stage {
  id: number
  code: string
  title: string
  description: string | null
  cefr_level?: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'
  can_do_vi?: string | null
  can_do_en?: string | null
  theme_key: string
  accent_color: string
  sort_order: number
  lesson_count?: number
  question_count?: number
  stage_status?: StageProgressStatus
  stage_best_score?: number | null
  stage_test?: StageTestSummary | null
  stage_badge?: StagePersonalizationBadge | null
  stage_mastery?: StageMasterySummary | null
  lessons: Lesson[]
}

export interface AttemptQuestionView {
  id: number
  question_text: string
  question_type: Question['question_type']
  audio_url: string | null
  word_bank: string[]
  cefr_level: string
  skill: string
  topic: string | null
  difficulty_level: number
  answers: Array<{ id: number; answer_text: string }>
}

export interface StartedStageTestAttempt {
  attempt_id: number
  stage_test_id: number
  stage_id: number
  title: string
  pass_score: number
  time_limit_minutes: number
  started_at: string
  expires_at: string
  remaining_seconds: number
  saved_answers?: Record<string, string>
  flagged_question_ids?: number[]
  questions: AttemptQuestionView[]
}

export interface GradedAttemptItem {
  question_id: number
  question_text: string
  question_type: string
  skill: string
  topic: string | null
  grammar_point: string | null
  source_reference?: string | null
  cefr_level: string
  difficulty_level: number
  lesson_id: number | null
  options?: Array<{ id: number; answer_text: string; is_correct: boolean }>
  submitted_answer: string
  submitted_label: string
  correct_answer: string
  is_correct: boolean
  explanation: string | null
}

export interface BreakdownBucket {
  key: string
  correct: number
  total: number
  accuracy_pct: number
}

export interface StageTestAttemptResult {
  attempt_id: number
  stage_test_id: number
  stage_id: number
  status: 'submitted' | 'expired'
  score: number
  pass_score: number
  correct_count: number
  total_questions: number
  passed: boolean
  started_at: string
  submitted_at: string
  expired: boolean
  skill_breakdown: {
    by_skill: BreakdownBucket[]
    by_topic: BreakdownBucket[]
  }
  recommended_lessons: Array<{ id: number; title: string; topic: string; missed_count: number }>
  items: GradedAttemptItem[]
  unlocked_next_stage: { id: number; code: string; title: string } | null
  attempts_count: number
  cooldown_remaining_seconds: number
  next_retake_at: string | null
}

export interface UserProgress {
  completed_lesson_ids: number[]
  total_xp: number
  profile?: UserLearningProfile
  stages: Stage[]
}

export interface AnswerOption {
  id: number
  answer_text: string
  sort_order: number
}

export interface LessonBriefingKeyItem {
  phrase: string
  explanation: string | null
  skill: MasterySkillAxis
}

export interface LessonBriefing {
  topic: string
  cefr_level: CefrLevel
  adaptive_mode: 'standard' | 'targeted'
  decision_source?: 'gemini_decision' | 'llm_json' | 'heuristic_fallback'
  steering_mode?: 'remediate_foundation' | 'reinforce_weakness' | 'standard_balanced'
  adaptive_banner_vi: string
  adaptive_banner_en: string
  weak_skills: MasterySkillAxis[]
  skill_mix: Array<{ skill: MasterySkillAxis; label_vi: string; label_en: string; count: number }>
  key_items: LessonBriefingKeyItem[]
  grammar_tips: string[]
}

export interface Question {
  id: number
  question_text: string
  question_type: 'multiple_choice' | 'fill_choice' | 'listen_choice' | 'word_order'
    | 'listening' | 'fill_blank' | 'translate' | 'speaking'
  morphed_from_type?: 'multiple_choice' | 'fill_choice' | 'listen_choice' | 'word_order'
    | 'listening' | 'fill_blank' | 'translate' | 'speaking'
  adaptive_tag?: 'hlr_review'
  review_recall_pct?: number
  skill?: QuestionSkill
  difficulty_level?: number
  explanation: string | null
  audio_url: string | null
  word_bank: string[]
  difficulty: 'beginner' | 'intermediate' | 'advanced'
  sort_order: number
  answers: AnswerOption[]
}

export interface LessonSessionData {
  questions: Question[]
  briefing?: LessonBriefing | null
}

export interface CheckAnswerFeedback {
  is_correct: boolean
  correct_answer: string
  meaning_vi: string | null
  error_tag?: string | null
  error_hint_vi?: string | null
}

export interface SubmittedAnswer {
  questionId: number
  answer: string
  renderedType?: Question['question_type']
}

export interface LessonBadge {
  code: string
  name: string
  description: string
  icon: string | null
}

export interface CompleteLessonResult {
  score: number
  correct_answers: number
  total_questions: number
  xp_earned: number
  rc_earned: number
  /** False when this was a replay of an already completed lesson. */
  is_first_completion: boolean
  lesson_status: 'completed' | 'retry'
  stage_completed: boolean
  /** Set when this completion finished the whole stage. */
  stage_reward: { rc: number; xp: number } | null
  level_before: number
  level_after: number
  badges_awarded: LessonBadge[]
}
