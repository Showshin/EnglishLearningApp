import { requestApi } from './apiClient'
import type {
  AnswerOption,
  CheckAnswerFeedback,
  CompleteLessonResult,
  LessonSessionData,
  Question,
  StageTestAttemptResult,
  StageTestSummary,
  StartedStageTestAttempt,
  SubmittedAnswer,
  UserProgress,
} from '../types/learning'

export async function getProgressApi(): Promise<UserProgress> {
  return requestApi<UserProgress>('/api/progress?scope=active')
}

export async function getLessonSessionApi(lessonId: number): Promise<LessonSessionData> {
  return requestApi<LessonSessionData>(`/api/lessons/${lessonId}/questions`)
}

export async function getLessonQuestionsApi(lessonId: number): Promise<Question[]> {
  const data = await getLessonSessionApi(lessonId)
  return data.questions
}

export async function checkLessonAnswerApi(
  lessonId: number,
  questionId: number,
  answer: string,
  responseMs?: number,
  renderedType?: Question['question_type'],
): Promise<CheckAnswerFeedback> {
  return requestApi<CheckAnswerFeedback>(
    `/api/lessons/${lessonId}/questions/${questionId}/check`,
    { method: 'POST', body: JSON.stringify({ answer, responseMs, renderedType }) },
  )
}

export async function submitLessonCompletionApi(
  lessonId: number,
  answers: SubmittedAnswer[],
  practiceSeconds?: number,
): Promise<CompleteLessonResult> {
  return requestApi<CompleteLessonResult>(
    `/api/lessons/${lessonId}/complete`,
    { method: 'POST', body: JSON.stringify({ answers, practiceSeconds }) },
  )
}

export async function getStageTestApi(stageId: number): Promise<{
  test: StageTestSummary
  recent_attempts: Array<{
    id: number
    status: string
    score: number | null
    correct_count: number | null
    total_questions: number
    passed: boolean
    started_at: string
    submitted_at: string | null
  }>
}> {
  return requestApi(`/api/stages/${stageId}/test`)
}

export async function startStageTestAttemptApi(
  stageId: number,
  mode: 'standard' | 'jump_ahead' = 'standard',
): Promise<StartedStageTestAttempt> {
  const data = await requestApi<{ attempt: StartedStageTestAttempt }>(
    `/api/stages/${stageId}/test/attempts`,
    { method: 'POST', body: JSON.stringify({ mode }) },
  )
  return data.attempt
}

export async function saveStageTestDraftApi(
  attemptId: number,
  answers: Record<number, string>,
  flaggedQuestionIds: number[],
): Promise<void> {
  await requestApi<{ saved: true }>(
    `/api/stage-tests/attempts/${attemptId}/draft`,
    {
      method: 'PATCH',
      body: JSON.stringify({ answers, flagged_question_ids: flaggedQuestionIds }),
    },
  )
}

export async function submitStageTestAttemptApi(
  attemptId: number,
  answers: SubmittedAnswer[],
): Promise<StageTestAttemptResult> {
  const data = await requestApi<{ result: StageTestAttemptResult }>(
    `/api/stage-tests/attempts/${attemptId}/submit`,
    { method: 'POST', body: JSON.stringify({ answers }) },
  )
  return data.result
}

export async function getStageTestAttemptResultApi(attemptId: number): Promise<StageTestAttemptResult> {
  const data = await requestApi<{ result: StageTestAttemptResult }>(
    `/api/stage-tests/attempts/${attemptId}`,
  )
  return data.result
}

export type { AnswerOption }
