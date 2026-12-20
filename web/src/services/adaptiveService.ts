import { requestApi } from './apiClient'
import type {
  AnswerPlacementResponse,
  CefrLevel,
  FinishPlacementResponse,
  LearningGoal,
  PlacementConfig,
  PlacementProfileResponse,
  QuestionSkill,
  StartPlacementResponse,
  StudyPlanResponse,
  UserLearningProfile,
} from '../types/adaptive'

export async function getPlacementConfigApi(): Promise<PlacementConfig> {
  const data = await requestApi<{ config: PlacementConfig }>('/api/placement/config')
  return data.config
}

export async function getLearningProfileApi(): Promise<PlacementProfileResponse> {
  return requestApi<PlacementProfileResponse>('/api/placement/profile')
}

export async function updateLearningProfileApi(input: {
  goal?: LearningGoal
  daily_minutes?: number
  target_cefr?: CefrLevel
  focus_skills?: QuestionSkill[]
}): Promise<UserLearningProfile> {
  const data = await requestApi<{ profile: UserLearningProfile }>('/api/placement/profile', {
    method: 'PUT',
    body: JSON.stringify(input),
  })
  return data.profile
}

export async function startPlacementTestApi(): Promise<StartPlacementResponse> {
  return requestApi<StartPlacementResponse>('/api/placement/attempts', { method: 'POST' })
}

export async function submitPlacementAnswerApi(
  attemptId: number,
  questionId: number,
  answer: string,
): Promise<AnswerPlacementResponse> {
  return requestApi<AnswerPlacementResponse>(`/api/placement/attempts/${attemptId}/answer`, {
    method: 'POST',
    body: JSON.stringify({ questionId, answer }),
  })
}

export async function finishPlacementTestApi(attemptId: number): Promise<FinishPlacementResponse> {
  return requestApi<FinishPlacementResponse>(`/api/placement/attempts/${attemptId}/finish`, {
    method: 'POST',
  })
}

export async function getStudyPlanApi(): Promise<StudyPlanResponse> {
  return requestApi<StudyPlanResponse>('/api/ai/study-plan')
}
