import { requestApi } from './apiClient'
import type { CefrLevel, PlacementConfig } from '../types/adaptive'

export interface PlacementCoverageBucket {
  placement_count: number
  total_count: number
}

export interface PlacementCoverageRow {
  cefr: CefrLevel
  vocabulary: PlacementCoverageBucket
  grammar: PlacementCoverageBucket
  listening: PlacementCoverageBucket
  reading_writing: PlacementCoverageBucket
  total_placement: number
  total_bank: number
}

export interface AdminPlacementOverview {
  config: PlacementConfig
  coverage_matrix: PlacementCoverageRow[]
  distribution: Record<CefrLevel, number>
  stats: {
    total_attempts: number
    total_completed: number
    avg_accuracy_pct: number
    post_placement_stage_pass_rate_pct: number | null
    post_placement_stage_tests: number
  }
}

export interface AdminPlacementQuestionItem {
  id: number
  stage_id: number
  stage_title: string
  lesson_id: number
  lesson_title: string
  question_text: string
  question_type: string
  cefr_level: CefrLevel
  skill: string
  difficulty_level: number
  is_for_placement: boolean
}

export async function getAdminPlacementOverviewApi(): Promise<AdminPlacementOverview> {
  return requestApi<AdminPlacementOverview>('/api/admin/placement/overview')
}

export async function updateAdminPlacementConfigApi(
  patch: Partial<PlacementConfig>,
): Promise<PlacementConfig> {
  const data = await requestApi<{ config: PlacementConfig }>('/api/admin/placement/config', {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
  return data.config
}

export async function listAdminPlacementQuestionsApi(params: {
  cefr?: CefrLevel | ''
  skill?: string
  placementOnly?: 'all' | 'true' | 'false'
  q?: string
  page?: number
  pageSize?: number
}): Promise<{ items: AdminPlacementQuestionItem[]; total: number; page: number; pageSize: number }> {
  const qs = new URLSearchParams()
  if (params.cefr) qs.set('cefr', params.cefr)
  if (params.skill) qs.set('skill', params.skill)
  if (params.placementOnly && params.placementOnly !== 'all') qs.set('placementOnly', params.placementOnly)
  if (params.q?.trim()) qs.set('q', params.q.trim())
  if (params.page) qs.set('page', String(params.page))
  if (params.pageSize) qs.set('pageSize', String(params.pageSize))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return requestApi(`/api/admin/placement/questions${suffix}`)
}

export async function toggleAdminPlacementQuestionApi(
  questionId: number,
  isForPlacement: boolean,
): Promise<{ id: number; is_for_placement: boolean }> {
  const data = await requestApi<{ question: { id: number; is_for_placement: boolean } }>(
    `/api/admin/placement/questions/${questionId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ is_for_placement: isForPlacement }),
    },
  )
  return data.question
}

export interface MlBenchmarkMetrics {
  roc_auc: number
  brier: number
  mae: number
}

export interface AdaptivePolicyConfig {
  hlrReviewThresholdPct: number
  mildErrorPct: number
  moderateErrorPct: number
  severeErrorPct: number
  moderateGapPts: number
  severeGapPts: number
}

export interface MlWeightsPayload {
  version: string
  trained_at: string
  bkt: {
    recognition: { pInit: number; pLearn: number; pGuess: number; pSlip: number }
    production: { pInit: number; pLearn: number; pGuess: number; pSlip: number }
    fastCorrectMs: number
    slowCorrectMs: number
  }
  hlr: {
    bias: number
    right: number
    wrong: number
    slowRatio: number
    difficulty: number
    minHalfLifeDays: number
    maxHalfLifeDays: number
    reviewThreshold: number
  }
  policy: AdaptivePolicyConfig
}

export interface MlRetrainReport {
  retrained_at: string
  duration_ms: number
  engine: 'python_script' | 'node_native_ts'
  data_source: 'real_db' | 'calibrated_cohort'
  real_db_attempts: number
  real_db_users: number
  dataset_size: number
  train_size: number
  test_size: number
  metrics: {
    baseline: MlBenchmarkMetrics
    bkt: MlBenchmarkMetrics
    hlr: MlBenchmarkMetrics | null
  }
  weights: MlWeightsPayload
}

export interface AdminMlStatus {
  weights: MlWeightsPayload
  retraining_in_progress: boolean
  db_stats: {
    total_attempts: number
    distinct_users: number
    total_decisions: number
    min_attempts_for_real_db: number
    min_users_for_real_db: number
  }
  last_retrain: MlRetrainReport | null
}

export async function getAdminMlStatusApi(): Promise<AdminMlStatus> {
  return requestApi<AdminMlStatus>('/api/admin/ml/status')
}

export async function retrainAdminMlApi(): Promise<MlRetrainReport> {
  return requestApi<MlRetrainReport>('/api/admin/ml/retrain', {
    method: 'POST',
  })
}

export async function updateAdminMlPolicyApi(
  patch: Partial<AdaptivePolicyConfig>,
): Promise<MlWeightsPayload> {
  const data = await requestApi<{ weights: MlWeightsPayload }>('/api/admin/ml/policy', {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
  return data.weights
}
