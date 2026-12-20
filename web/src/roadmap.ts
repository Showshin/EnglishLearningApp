import type { StageMasterySummary, StagePersonalizationBadge } from './types/adaptive'
import type { Stage, StageProgressStatus, StageTestSummary } from './types/learning'

export const STAGE_THEMES = ['forest', 'river', 'autumn', 'alpine', 'coast', 'sakura'] as const
export type StageThemeKey = (typeof STAGE_THEMES)[number]

/**
 * `new` marks a lesson that is open but sits behind the learner's frontier —
 * usually a lesson an admin inserted into an old stage. It can be studied
 * without pulling the journey back to it.
 */
export type MapLessonStatus = 'done' | 'current' | 'new' | 'locked'

export interface RoadmapLesson {
  id: number
  stageId: number
  stageCode: string
  stageTitle: string
  stageIndex: number
  stageTheme: StageThemeKey
  stageAccent: string
  title: string
  topic: string
  sortOrder: number
  lessonIndex: number
  status: MapLessonStatus
  totalQuestions: number
}

export interface RoadmapStage {
  id: number
  code: string
  title: string
  description: string | null
  cefrLevel: string
  canDoVi: string | null
  canDoEn: string | null
  stageStatus: StageProgressStatus
  stageBestScore: number | null
  stageTest: StageTestSummary | null
  stageBadge?: StagePersonalizationBadge | null
  stageMastery: StageMasterySummary | null
  theme: StageThemeKey
  accent: string
  sortOrder: number
  lessons: RoadmapLesson[]
  completedCount: number
  totalCount: number
}

export interface StageVisual {
  bg: string
  ink: string
  soft: string
  appBg: string
  glow: string
}

export const STAGE_VISUALS: Record<StageThemeKey, StageVisual> = {
  forest: { bg: '#EFF8EF', ink: '#2F4F3A', soft: '#8ECF9A', appBg: '#E6F2E7', glow: 'rgba(62, 155, 95, .22)' },
  river: { bg: '#EDF7FC', ink: '#2C5C72', soft: '#7CC8E8', appBg: '#E4F3FA', glow: 'rgba(46, 156, 196, .22)' },
  autumn: { bg: '#FFF3DE', ink: '#6B3D1F', soft: '#F0B86E', appBg: '#FFF0D8', glow: 'rgba(217, 119, 6, .22)' },
  alpine: { bg: '#F2FAFF', ink: '#23425A', soft: '#A8D8EE', appBg: '#EAF6FE', glow: 'rgba(46, 125, 168, .22)' },
  coast: { bg: '#EAF7FB', ink: '#2B5666', soft: '#8FD0DF', appBg: '#E6F5FA', glow: 'rgba(42, 157, 143, .22)' },
  sakura: { bg: '#FFF1F5', ink: '#6B3B4C', soft: '#F4B8C8', appBg: '#FFE9F0', glow: 'rgba(214, 90, 134, .22)' },
}

/**
 * Stage bands are measured, not fixed: a stage that grows past six lessons must
 * push its neighbours down instead of spilling its extra pins onto the next
 * scene. `minStageHeight` keeps the original six-lesson rhythm exactly as it was.
 */
export const ROADMAP_LAYOUT = {
  width: 1120,
  topPad: 0,
  minStageHeight: 670,
  stageTopPad: 110,
  lessonGap: 96,
  /** Room under the last pin so its caption never touches the next band. */
  stageBottomPad: 80,
  /** Breathing room under the final stage so the last pin clears the mobile nav. */
  bottomPad: 96,
} as const

const FALLBACK_ACCENTS: Record<StageThemeKey, string> = {
  forest: '#3E9B5F',
  river: '#2E9CC4',
  autumn: '#D97706',
  alpine: '#2E7DA8',
  coast: '#2A9D8F',
  sakura: '#D65A86',
}

function resolveTheme(themeKey: string, stageIndex: number): StageThemeKey {
  if ((STAGE_THEMES as readonly string[]).includes(themeKey)) return themeKey as StageThemeKey
  return STAGE_THEMES[stageIndex % STAGE_THEMES.length]
}

function mapStatus(status: string): MapLessonStatus {
  if (status === 'completed') return 'done'
  if (status === 'unlocked') return 'current'
  if (status === 'available') return 'new'
  return 'locked'
}

export function buildRoadmap(stages: Stage[]): RoadmapStage[] {
  return stages
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((stage, stageIndex) => {
      const theme = resolveTheme(stage.theme_key, stageIndex)
      const accent = stage.accent_color || FALLBACK_ACCENTS[theme]
      const lessons = stage.lessons
        .slice()
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((lesson, lessonIndex): RoadmapLesson => ({
          id: lesson.id,
          stageId: stage.id,
          stageCode: stage.code,
          stageTitle: stage.title,
          stageIndex,
          stageTheme: theme,
          stageAccent: accent,
          title: lesson.title,
          topic: lesson.topic,
          sortOrder: lesson.sort_order,
          lessonIndex,
          status: mapStatus(lesson.state.status),
          totalQuestions: lesson.total_questions,
        }))

      return {
        id: stage.id,
        code: stage.code,
        title: stage.title,
        description: stage.description,
        cefrLevel: stage.cefr_level ?? `A${Math.min(2, stageIndex + 1)}`,
        canDoVi: stage.can_do_vi ?? null,
        canDoEn: stage.can_do_en ?? null,
        stageStatus: stage.stage_status ?? (stageIndex === 0 ? 'unlocked' : 'locked'),
        stageBestScore: stage.stage_best_score ?? null,
        stageTest: stage.stage_test ?? null,
        stageBadge: stage.stage_badge ?? null,
        stageMastery: stage.stage_mastery ?? null,
        theme,
        accent,
        sortOrder: stage.sort_order,
        lessons,
        completedCount: lessons.filter((lesson) => lesson.status === 'done').length,
        totalCount: stage.lesson_count ?? lessons.length,
      }
    })
}

export function flattenLessons(stages: RoadmapStage[]): RoadmapLesson[] {
  return stages.flatMap((stage) => stage.lessons)
}

export function findCurrentLesson(stages: RoadmapStage[]): RoadmapLesson | undefined {
  const lessons = flattenLessons(stages)
  return (
    lessons.find((lesson) => lesson.status === 'current') ??
    [...lessons].reverse().find((lesson) => lesson.status === 'done') ??
    lessons[0]
  )
}

export function findCurrentStageIndex(stages: RoadmapStage[]): number {
  const current = findCurrentLesson(stages)
  if (!current) return 0
  const stageWithCurrent = stages.find((stage) => stage.id === current.stageId)
  return stageWithCurrent ? stages.indexOf(stageWithCurrent) : 0
}

export interface StageBand {
  index: number
  stageId?: number
  top: number
  height: number
  lessonCount: number
}

export interface RoadmapGeometry {
  bands: StageBand[]
  height: number
}

/** Height of one stage band for `lessonCount` pins (never below the 6-pin rhythm). */
export function stageHeightFor(lessonCount: number): number {
  const needed = ROADMAP_LAYOUT.stageTopPad
    + Math.max(0, lessonCount - 1) * ROADMAP_LAYOUT.lessonGap
    + ROADMAP_LAYOUT.stageBottomPad
  return Math.max(ROADMAP_LAYOUT.minStageHeight, needed)
}

export function buildRoadmapGeometry(
  stages: Array<{ id?: number; lessons: ArrayLike<unknown> }>,
): RoadmapGeometry {
  const bands: StageBand[] = []
  let top = ROADMAP_LAYOUT.topPad

  stages.forEach((stage, index) => {
    const lessonCount = stage.lessons.length
    const height = stageHeightFor(lessonCount)
    bands.push({ index, stageId: stage.id, top, height, lessonCount })
    top += height
  })

  return { bands, height: top + ROADMAP_LAYOUT.bottomPad }
}

export function roadmapYAfterUpdate(previous: RoadmapGeometry, next: RoadmapGeometry, y: number): number {
  const band = previous.bands.find((entry) => y >= entry.top && y < entry.top + entry.height)
  if (!band || band.stageId === undefined) return y
  const sameStage = next.bands.find((entry) => entry.stageId === band.stageId)
  if (!sameStage) return y
  return sameStage.top + Math.min(y - band.top, sameStage.height - 1)
}

export function stageBand(geometry: RoadmapGeometry, stageIndex: number): StageBand {
  return geometry.bands[stageIndex] ?? {
    index: stageIndex,
    top: 0,
    height: ROADMAP_LAYOUT.minStageHeight,
    lessonCount: 0,
  }
}

export function stageTop(geometry: RoadmapGeometry, stageIndex: number): number {
  return stageBand(geometry, stageIndex).top
}

export function lessonY(
  geometry: RoadmapGeometry,
  stageIndex: number,
  lessonIndex: number,
): number {
  return stageTop(geometry, stageIndex)
    + ROADMAP_LAYOUT.stageTopPad
    + lessonIndex * ROADMAP_LAYOUT.lessonGap
}

export function roadCenterX(globalLessonIndex: number): number {
  return 560 + (globalLessonIndex % 2 === 0 ? -26 : 26)
}

export function markerSide(globalLessonIndex: number): -1 | 1 {
  return globalLessonIndex % 2 === 0 ? -1 : 1
}

export interface MapNode {
  lesson: RoadmapLesson
  stage: RoadmapStage
  stageIndex: number
  lessonIndex: number
  x: number
  y: number
  side: -1 | 1
  globalIndex: number
}

export function buildMapNodes(
  stages: RoadmapStage[],
  geometry: RoadmapGeometry = buildRoadmapGeometry(stages),
): MapNode[] {
  const nodes: MapNode[] = []
  let globalIndex = 0

  stages.forEach((stage, stageIndex) => {
    stage.lessons.forEach((lesson, lessonIndex) => {
      nodes.push({
        lesson,
        stage,
        stageIndex,
        lessonIndex,
        x: roadCenterX(globalIndex),
        y: lessonY(geometry, stageIndex, lessonIndex),
        side: markerSide(globalIndex),
        globalIndex,
      })
      globalIndex += 1
    })
  })

  return nodes
}

interface Point {
  x: number
  y: number
}

function cubicPoint(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const mt = 1 - t
  const a = mt * mt * mt
  const b = 3 * mt * mt * t
  const c = 3 * mt * t * t
  const d = t * t * t
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  }
}

function cubicLength(p0: Point, p1: Point, p2: Point, p3: Point): number {
  let length = 0
  let previous = p0
  const steps = 28

  for (let step = 1; step <= steps; step += 1) {
    const point = cubicPoint(p0, p1, p2, p3, step / steps)
    length += Math.hypot(point.x - previous.x, point.y - previous.y)
    previous = point
  }

  return length
}

export interface RoadPath {
  d: string
  nodeLengths: Record<number, number>
  totalLength: number
}

export function buildRoadPath(nodes: MapNode[], geometry: RoadmapGeometry): RoadPath {
  if (nodes.length === 0) return { d: '', nodeLengths: {}, totalLength: 0 }

  const start = { x: nodes[0].x, y: ROADMAP_LAYOUT.topPad + 8 }
  const nodeLengths: Record<number, number> = {}
  let path = `M${start.x} ${start.y}`
  let previous = start
  let totalLength = 0

  for (const node of nodes) {
    const middleY = (previous.y + node.y) / 2
    const controlOne = { x: previous.x, y: middleY }
    const controlTwo = { x: node.x, y: middleY }
    path += ` C${controlOne.x} ${controlOne.y} ${controlTwo.x} ${controlTwo.y} ${node.x} ${node.y}`
    totalLength += cubicLength(previous, controlOne, controlTwo, node)
    nodeLengths[node.lesson.id] = totalLength
    previous = node
  }

  const end = {
    x: nodes[nodes.length - 1].x,
    y: geometry.height - 20,
  }
  const middleY = (previous.y + end.y) / 2
  path += ` C${previous.x} ${middleY} ${end.x} ${middleY} ${end.x} ${end.y}`
  totalLength += cubicLength(previous, { x: previous.x, y: middleY }, { x: end.x, y: middleY }, end)

  return { d: path, nodeLengths, totalLength }
}
