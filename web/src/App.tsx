import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  ArrowRight,
  BookOpenText,
  Gear,
  Lightning,
  SignOut,
  Storefront,
  Translate,
  Trophy,
  UserCircle,
  YoutubeLogo,
} from '@phosphor-icons/react'
import { useAuth } from './context/AuthContext'
import type { AuthUser } from './types/auth'
import { useI18n } from './i18n'
import { SettingsPanel } from './components/SettingsPanel'
import { LoadingDots } from './components/LoadingDots'
import { RouteMapCard } from './components/roadmap/RouteMapCard'
import { nameplateSurface } from './components/cosmetics/nameplateSurface'
import { AvatarFrame } from './components/cosmetics/AvatarFrame'
import { StreakSummary } from './components/profile/StreakSummary'
import { formatCompact } from './utils/format'
import { useWallet } from './context/WalletContext'
import { adminPath, adminViewForLocation } from './admin/adminRoute'
import { interceptLink, keepCurrentLandingEntry, navigate, useBrowserUrl } from './utils/browserNavigation'
import {
  DASHBOARD_TABS,
  LEARNER_PATHS,
  learnerTabForPath,
  stageTestIdForPath,
  stageTestPath,
  type DashboardTab,
} from './utils/learnerRoutes'

import { StageGateCard, StageTestModal } from './components/lesson/StageTestModal'

const StageGateCardModal = StageGateCard
const PlacementTestModal = lazy(() => import('./components/placement/PlacementTestModal').then((module) => ({ default: module.PlacementTestModal })))
const LessonPlayer = lazy(() => import('./components/lesson/LessonPlayer').then((module) => ({ default: module.LessonPlayer })))
const VideoLearningView = lazy(() => import('./components/video/VideoLearningView').then((module) => ({ default: module.VideoLearningView })))
const TranslateView = lazy(() => import('./components/translate/TranslateView').then((module) => ({ default: module.TranslateView })))
const ArenaView = lazy(() => import('./components/arena/ArenaView').then((module) => ({ default: module.ArenaView })))
const RankingsView = lazy(() => import('./components/rankings/RankingsView').then((module) => ({ default: module.RankingsView })))
const ProfileView = lazy(() => import('./components/profile/ProfileView').then((module) => ({ default: module.ProfileView })))
const GaraShop = lazy(() => import('./components/shop/GaraShop').then((module) => ({ default: module.GaraShop })))
const ReviewLauncher = lazy(() => import('./components/review/ReviewLauncher').then((module) => ({ default: module.ReviewLauncher })))
const AdminApp = lazy(() => import('./admin/AdminApp').then((module) => ({ default: module.AdminApp })))
const LandingPage = lazy(() => import('./components/landing/LandingPage').then((module) => ({ default: module.LandingPage })))
const VoiceOrb = lazy(() => import('./components/ai/VoiceOrb').then((module) => ({ default: module.VoiceOrb })))
const BuddySpotlight = lazy(() => import('./components/ai/BuddySpotlight').then((module) => ({ default: module.BuddySpotlight })))
import { useLearning } from './context/LearningContext'
import type { BuddyView } from './components/ai/VoiceOrb'
import { useBuddySpotlight } from './components/ai/useBuddySpotlight'
import type { SpotlightRequest } from './components/ai/useBuddySpotlight'
import type { BuddyTarget } from './types/buddy'
import { buddyLessonToOpen } from './components/ai/buddyLessonNavigation'
import { BUDDY_DOCK_STORAGE_KEY, readBuddyDockSettings, type BuddyDockPosition } from './components/ai/buddyDockSettings'
import { confirmArenaLeave } from './utils/arenaGuard'
import { getPlacementConfigApi } from './services/adaptiveService'
import {
  STAGE_VISUALS,
  buildRoadmapGeometry,
  findCurrentLesson,
  findCurrentStageIndex,
  flattenLessons,
  lessonY,
  roadmapYAfterUpdate,
  stageBand,
} from './roadmap'
import type { RoadmapLesson } from './roadmap'

export type { DashboardTab } from './utils/learnerRoutes'

const TAB_STORAGE_KEY = 'engorace_active_tab'

function readStoredTab(): DashboardTab {
  try {
    const stored = sessionStorage.getItem(TAB_STORAGE_KEY)
    if (stored && DASHBOARD_TABS.includes(stored as DashboardTab)) return stored as DashboardTab
  } catch {
    /* storage can be unavailable in private mode */
  }
  return 'study'
}

interface SidebarProps {
  user: AuthUser | null
  activeTab: DashboardTab
  onSelectTab: (tab: DashboardTab) => void
  onLogout: () => void
  onViewLanding: () => void
  settingsOpen: boolean
  onOpenSettings: (anchor: HTMLElement) => void
}

function Sidebar({ user, activeTab, onSelectTab, onLogout, onViewLanding, settingsOpen, onOpenSettings }: SidebarProps) {
  const { t } = useI18n()
  const { wallet } = useWallet()
  const displayName = user?.name || 'An Nguyễn'
  // The equipped plate is a block background here, not a band around the
  // name, so the sidebar strip shows the cosmetic the learner paid for.
  const plate = nameplateSurface(wallet?.equipment.nameplate?.visual_key, wallet?.equipment.nameplate?.style)
  const totalXp = wallet?.xp ?? 0
  const level = wallet?.level ?? 1
  const xpRatio = wallet?.level_progress.progress_ratio ?? 0
  const xpToNext = wallet?.level_progress.xp_to_next_level ?? null
  const xpPercent = Math.min(100, Math.max(0, Math.round(xpRatio * 100)))

  const tabs: { id: DashboardTab; label: string; icon: typeof BookOpenText; activeIcon?: typeof BookOpenText }[] = [
    { id: 'study', label: t.navStudy, icon: BookOpenText },
    { id: 'videos', label: t.navVideos, icon: YoutubeLogo },
    { id: 'translate', label: t.navTranslate, icon: Translate },
    { id: 'compete', label: t.navCompete, icon: Lightning },
    { id: 'rankings', label: t.navRankings, icon: Trophy },
    { id: 'shop', label: t.navShop, icon: Storefront },
    { id: 'profile', label: t.navProfile, icon: UserCircle },
  ]

  // The admin console is a fully separate shell at /admin — never a learner tab,
  // and the learner shell never links to it. Admins only manage; learners only learn.

  return (
    <aside className="sidebar">
      <div className="brand-block">
        <button className="brand-logo-btn" type="button" onClick={onViewLanding} aria-label={t.brandHome}>
          <img src="/logo.png" alt="Engorace Logo" className="brand-logo-img" />
        </button>
        <span className="brand-name"><span className="brand-eng">Eng</span><span className="brand-o">o</span><span className="brand-race">race</span></span>
        {/* The streak mascot lives beside the wordmark now; the old strip at
            the foot of the sidebar was taking a whole line from the card. */}
        <StreakSummary compact />
      </div>

      {/* The full wallet card still lives on Profile; the strip at the foot of
          the sidebar carries a compact balance + XP readout next to the user. */}
      <nav className="sidebar-nav" aria-label={t.navAria}>
        {tabs.map((tab) => {
          const active = activeTab === tab.id
          const Icon = active && tab.activeIcon ? tab.activeIcon : tab.icon
          return (
            <a
              key={tab.id}
              href={LEARNER_PATHS[tab.id]}
              className={`nav-item ${active ? 'nav-item-active' : ''}`}
              onClick={(event) => interceptLink(event, () => onSelectTab(tab.id))}
              aria-current={active ? 'page' : undefined}
            >
              <Icon size={24} weight={tab.id === 'translate' ? 'regular' : active ? 'fill' : 'regular'} />
              <span>{tab.label}</span>
            </a>
          )
        })}
        {/* No admin entry here: the console lives only at /admin (direct URL). */}
      </nav>

      <div className="sidebar-spacer" />

      <div className="profile-container">
        <div
          className={`profile-row${plate.className}`}
          style={plate.style}
          onClick={() => onSelectTab('profile')}
          role="button"
          tabIndex={0}
        >
          <div className="profile-banner" aria-hidden="true">
            <svg viewBox="0 0 300 64" preserveAspectRatio="xMidYMid slice">
              <rect className="banner-sky" width="300" height="64" />
              <circle className="banner-sun" cx="250" cy="22" r="11" />
              <g fill="#fff">
                <circle cx="30" cy="14" r="1.8" />
                <circle cx="78" cy="30" r="1.4" />
                <circle cx="130" cy="12" r="1.8" />
                <circle cx="190" cy="24" r="1.4" />
              </g>
              <ellipse className="banner-hill" cx="60" cy="74" rx="120" ry="24" />
              <path className="banner-castle" d="M200 64V40h8v-6h4v6h6v-12l4-7 4 7v12h6v-6h4v6h8v24z" />
            </svg>
          </div>
          <div className="profile-main-row">
            <div className="profile-avatar-wrap">
              <AvatarFrame
                avatarUrl={user?.avatar_url}
                visualKey={wallet?.equipment.frame?.visual_key ?? null}
                size={74}
              />
              {/* The level lives here only: the copy line used to repeat it. */}
              <b className="profile-level-badge" aria-label={`${t.walletLevel} ${level}`}>{level}</b>
            </div>
            <span className="profile-copy">
              <strong title={displayName}>{displayName}</strong>
            </span>
            <span className="profile-actions">
              <button
                type="button"
                className="profile-icon-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenSettings(e.currentTarget)
                }}
                aria-haspopup="dialog"
                aria-expanded={settingsOpen}
                title={t.settings}
                aria-label={t.settings}
              >
                <Gear size={18} />
              </button>
              <button
                type="button"
                className="logout-icon-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  onLogout()
                }}
                title={t.signOut}
                aria-label={t.signOutAria}
              >
                <SignOut size={18} />
              </button>
            </span>
          </div>

          {/* One wide meter carries the totals: the XP number rides inside the
              track, so the card drops the extra line that repeated balance. */}
          <span
            className="profile-xp"
            title={xpToNext !== null
              ? `${formatCompact(xpToNext)} XP ${t.walletLevelNext}`
              : t.walletLevelMax}
          >
            <span
              className="profile-xp-meter"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={xpPercent}
              aria-label={`${formatCompact(totalXp)} XP · ${t.walletLevel} ${level}`}
            >
              <span className="profile-xp-fill" style={{ width: `${xpPercent}%` }} />
              <b className="profile-xp-value">{formatCompact(totalXp)} XP</b>
            </span>
          </span>
        </div>
      </div>
    </aside>
  )
}

function StudyView({ user, routeStageTestId, jumpStageRequest, onOpenLesson, onOpenReview }: {
  user: AuthUser | null
  routeStageTestId?: number
  jumpStageRequest?: { stageId: number; nonce: number } | null
  onOpenLesson: (lessonId: number, lessonTitle: string) => void
  onOpenReview: () => void
}) {
  const { t, lang } = useI18n()
  const { stages, loading, error, refresh } = useLearning()
  const { wallet } = useWallet()
  const firstName = user?.name ? user.name.trim().split(/\s+/)[0] : 'An'
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [selectedGateStageId, setSelectedGateStageId] = useState<number | null>(null)
  const [cardAbove, setCardAbove] = useState(false)
  const activeTestStageId = routeStageTestId ?? null
  const lessons = useMemo(() => flattenLessons(stages), [stages])
  const currentLesson = useMemo(() => findCurrentLesson(stages), [stages])
  const selectedLesson = lessons.find((lesson) => lesson.id === selectedId) ?? currentLesson ?? lessons[0]
  const activeStageIndex = useMemo(() => findCurrentStageIndex(stages), [stages])
  // Lazy-mount only unlocked/completed stages plus 1 compact fogged horizon preview stage
  // so 18+ locked future stages are never mounted into the SVG DOM until unlocked.
  const mountedStages = useMemo(() => {
    if (stages.length === 0) return stages
    let highestUnlocked = activeStageIndex
    for (let i = 0; i < stages.length; i += 1) {
      if (stages[i].stageStatus !== 'locked') highestUnlocked = i
    }
    const maxIndex = Math.min(stages.length - 1, highestUnlocked + 1)
    return stages.slice(0, maxIndex + 1).map((stage, idx) => {
      if (idx === highestUnlocked + 1 && stage.stageStatus === 'locked') {
        const previewLessons = stage.lessons.slice(0, 2)
        return { ...stage, lessons: previewLessons, totalCount: previewLessons.length }
      }
      return stage
    })
  }, [stages, activeStageIndex])
  const geometry = useMemo(() => buildRoadmapGeometry(mountedStages), [mountedStages])
  const [visibleStageIndex, setVisibleStageIndex] = useState(0)
  const mapScrollRef = useRef<HTMLDivElement | null>(null)
  const cardRef = useRef<HTMLElement | null>(null)
  const cardAboveRef = useRef(false)
  const mapView = useRef<{ geometry: typeof geometry; centerY: number; currentLesson?: RoadmapLesson } | null>(null)

  useLayoutEffect(() => {
    const scrollContainer = mapScrollRef.current
    if (!scrollContainer || stages.length === 0) return
    const container = scrollContainer
    const map = container.querySelector<SVGElement>('.roadmap-map')
    if (!map) return
    const svg = map
    let frame = 0

    function measure() {
      const rect = svg.getBoundingClientRect()
      const scale = rect.height / geometry.height
      const internal = getComputedStyle(container).overflowY === 'auto'
      const center = internal
        ? container.getBoundingClientRect().top + container.clientTop + container.clientHeight / 2
        : window.innerHeight / 2
      return { scale, internal, centerY: (center - rect.top) / scale }
    }

    function syncVisibleStage() {
      const view = measure()
      if (!view.scale) return
      mapView.current = { geometry, centerY: view.centerY, currentLesson }
      const hit = geometry.bands.findIndex((band) => view.centerY < band.top + band.height)
      const next = hit === -1 ? mountedStages.length - 1 : hit
      setVisibleStageIndex((previous) => (previous === next ? previous : next))
    }

    const before = mapView.current
    const view = measure()
    const oldLesson = before?.currentLesson
    const advanced = oldLesson?.status === 'current' && currentLesson && currentLesson.id !== oldLesson.id
      && lessons.some((lesson) => lesson.id === oldLesson.id && lesson.status === 'done')
    if (view.scale && (view.internal || before)) {
      if (!before) {
        container.scrollTop = stageBand(geometry, activeStageIndex).top * view.scale
      } else if (view.internal && advanced) {
        const nextY = lessonY(geometry, currentLesson.stageIndex, currentLesson.lessonIndex)
        container.scrollTo({ top: container.scrollTop + (nextY - view.centerY) * view.scale, behavior: 'smooth' })
      } else if (before.geometry !== geometry && before.centerY >= 0 && before.centerY < before.geometry.height
        && (before.geometry.bands.length !== geometry.bands.length || geometry.bands.some((band, index) => {
          const oldBand = before.geometry.bands[index]
          return oldBand.stageId !== band.stageId || oldBand.height !== band.height
        }))) {
        // Anchor the stage by ID so both reordering and resizing preserve the visible scene.
        const targetY = roadmapYAfterUpdate(before.geometry, geometry, before.centerY)
        const delta = (targetY - view.centerY) * view.scale
        if (view.internal) container.scrollTop += delta
        else window.scrollBy(0, delta)
      }
    }

    function scheduleSync() {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        syncVisibleStage()
      })
    }

    syncVisibleStage()
    container.addEventListener('scroll', scheduleSync, { passive: true })
    window.addEventListener('scroll', scheduleSync, { passive: true })
    window.addEventListener('resize', scheduleSync)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      container.removeEventListener('scroll', scheduleSync)
      window.removeEventListener('scroll', scheduleSync)
      window.removeEventListener('resize', scheduleSync)
    }
  }, [stages.length, geometry, activeStageIndex, currentLesson, lessons])

  useEffect(() => {
    if (!jumpStageRequest) return
    const targetIdx = stages.findIndex((s) => s.id === jumpStageRequest.stageId)
    if (targetIdx < 0) return
    const firstLesson = stages[targetIdx]?.lessons[0]
    if (firstLesson) setSelectedId(firstLesson.id)
    const container = mapScrollRef.current
    const svg = container?.querySelector<SVGElement>('.roadmap-map')
    const scale = svg ? svg.getBoundingClientRect().height / geometry.height : 0
    if (container && scale > 0) {
      container.scrollTo({ top: stageBand(geometry, targetIdx).top * scale, behavior: 'smooth' })
    }
  }, [jumpStageRequest, stages, geometry])

  /**
   * The lesson card floats over the map and must follow its marker while the trail
   * scrolls. Writing CSS variables onto the node keeps the SVG out of React's render
   * path; re-rendering the whole map on every scroll cost over half the frame budget.
   */
  useLayoutEffect(() => {
    if (selectedId === null && selectedGateStageId === null) return
    const container = mapScrollRef.current
    const map = container?.closest<HTMLElement>('.study-map')
    if (!container || !map) return

    const marker = selectedGateStageId !== null
      ? container.querySelector<SVGGElement>(`.roadmap-gate-marker[data-gate-stage-id="${selectedGateStageId}"]`)
      : container.querySelector<SVGGElement>(`.roadmap-marker[data-lesson-id="${selectedId}"]`)
    // The marker group's box also contains the animated pulse ring and the
    // lesson caption, so its edge moves with the animation. The hit circle/rect is
    // the stable geometry that actually represents the pin.
    const markerAnchor = marker?.querySelector<SVGElement>('.roadmap-gate-hit, .roadmap-marker-hit') ?? marker
    const mapEl = map
    const desktopMap = window.matchMedia('(min-width: 961px)')
    let frame = 0

    function positionCard() {
      // Below the desktop breakpoint the card sits inline in the page flow.
      if (!desktopMap.matches) return
      const card = cardRef.current
      if (!markerAnchor || !card) return
      const markerRect = markerAnchor.getBoundingClientRect()
      const mapRect = mapEl.getBoundingClientRect()
      const cardWidth = Math.min(320, Math.max(220, mapRect.width - 48))
      const markerCenter = markerRect.left + markerRect.width / 2 - mapRect.left
      const x = Math.min(
        mapRect.width - cardWidth / 2 - 12,
        Math.max(cardWidth / 2 + 12, markerCenter),
      )
      const markerTop = markerRect.top - mapRect.top
      const markerBottom = markerRect.bottom - mapRect.top
      const cardHeight = card.offsetHeight || 180
      const above = markerTop > cardHeight + 28 && markerTop < mapRect.height
      const rawY = above ? markerTop - 12 : markerBottom + 12
      const minY = above ? cardHeight + 16 : 16
      const maxY = above ? mapRect.height - 16 : Math.max(16, mapRect.height - cardHeight - 16)
      const y = Math.min(maxY, Math.max(minY, rawY))
      const notchX = Math.min(
        cardWidth - 24,
        Math.max(24, markerCenter - (x - cardWidth / 2)),
      )

      card.style.setProperty('--card-x', `${x}px`)
      card.style.setProperty('--card-y', `${y}px`)
      card.style.setProperty('--notch-x', `${notchX}px`)
      if (above !== cardAboveRef.current) {
        cardAboveRef.current = above
        setCardAbove(above)
      }
    }

    function schedulePosition() {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        positionCard()
      })
    }

    positionCard()
    container.addEventListener('scroll', schedulePosition, { passive: true })
    window.addEventListener('resize', schedulePosition)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      container.removeEventListener('scroll', schedulePosition)
      window.removeEventListener('resize', schedulePosition)
    }
  }, [selectedId, selectedGateStageId, geometry, selectedLesson?.id])

  const handleSelectLesson = useCallback((lesson: RoadmapLesson) => {
    setSelectedGateStageId(null)
    setSelectedId(lesson.id)
  }, [])

  const handleSelectStageGate = useCallback((stage: { id: number }) => {
    setSelectedId(null)
    setSelectedGateStageId((cur) => (cur === stage.id ? null : stage.id))
  }, [])

  const markerLabel = useCallback((lesson: RoadmapLesson) => {
    const stageNumber = String(lesson.stageIndex + 1).padStart(2, '0')
    const stageLessonCount = stages[lesson.stageIndex]?.totalCount ?? 0
    const prefix = `${t.stage(stageNumber)} · ${lang === 'en' ? 'lesson' : 'bài'} ${lesson.lessonIndex + 1}/${stageLessonCount}`
    const suffix = lesson.status === 'locked'
      ? ` (${t.statusLocked})`
      : lesson.status === 'new'
        ? ` (${t.statusNew})`
        : ''
    return `${prefix}: ${lesson.title}${suffix}`
  }, [stages, t, lang])

  const visibleStage = stages[visibleStageIndex] ?? stages[activeStageIndex] ?? stages[0]
  const visibleVisual = visibleStage ? STAGE_VISUALS[visibleStage.theme] : undefined
  const cardStyle = visibleVisual && visibleStage
    ? ({
        '--stage-card-bg': visibleVisual.bg,
        '--stage-card-ink': visibleVisual.ink,
        '--stage-soft': visibleVisual.soft,
        '--stage-accent': visibleStage.accent,
      } as CSSProperties)
    : undefined

  const ctaLabel =
    selectedLesson?.status === 'locked'
      ? t.stopLocked
      : selectedLesson?.status === 'done'
        ? t.stopReview
        : selectedLesson?.status === 'new'
          ? t.stopNew
          : t.stopContinue

  const statusLabel =
    selectedLesson?.status === 'done'
      ? t.statusDone
      : selectedLesson?.status === 'locked'
        ? t.statusLocked
        : selectedLesson?.status === 'new'
          ? t.statusNew
          : t.statusCurrent

  return (
    <div className="tab-view-container trail-page study-screen">
      <section className="study-map" aria-label={t.mapAria} style={cardStyle}>
        <header className="trail-intro study-map-greeting">
          <span className="trail-eyebrow">{t.studyEyebrow}</span>
          <h1>{t.studyHi(firstName)}<br /><em>{t.studyTail}</em></h1>
          <p className="trail-meta">
            <span>
              <strong>{loading ? '…' : (visibleStage?.title ?? '')}</strong>
            </span>
          </p>
        </header>

        {mountedStages.length > 0 && selectedLesson && (
          <div className="roadmap-scroll" ref={mapScrollRef}>
            <RouteMapCard
              stages={mountedStages}
              selectedLessonId={selectedLesson.id}
              selectedGateStageId={selectedGateStageId}
              onSelect={handleSelectLesson}
              onSelectStageGate={handleSelectStageGate}
              lang={lang}
              fullBleed
              markerLabel={markerLabel}
              carKey={wallet?.equipment.car?.visual_key ?? null}
              carStyle={wallet?.equipment.car?.style ?? null}
              visibleStageIndex={visibleStageIndex}
            />
          </div>
        )}

        {loading && stages.length === 0 && (
          <div className="roadmap-scroll" ref={mapScrollRef}>
            <div className="roadmap-state">
              <LoadingDots label={t.roadmapLoading} />
            </div>
          </div>
        )}

        {!loading && stages.length === 0 && (
          <div className="roadmap-scroll">
            <div className="roadmap-state">
              <p>{error ?? t.roadmapEmpty}</p>
              <button type="button" className="roadmap-retry" onClick={refresh}>{t.retry}</button>
            </div>
          </div>
        )}

        {selectedLesson && selectedId !== null && (
          <article
            ref={cardRef}
            className={`roadmap-stop-card roadmap-stop-card-${selectedLesson.status}${cardAbove ? ' is-above' : ''}`}
            aria-live="polite"
          >
            <div className="roadmap-stop-top">
              <span className="roadmap-stop-index">
                {t.stage(String(selectedLesson.stageIndex + 1).padStart(2, '0'))}
                <span className="roadmap-stop-sep" aria-hidden="true" />
                {`${t.stopLessonLabel} ${String(selectedLesson.lessonIndex + 1).padStart(2, '0')}`}
              </span>
              <span className={`roadmap-stop-status is-${selectedLesson.status}`}>
                <span className="roadmap-stop-status-dot" aria-hidden="true" />
                {statusLabel}
              </span>
            </div>
            <div className="roadmap-stop-copy">
              <h2>{selectedLesson.title}</h2>
            </div>
            <div className="roadmap-stop-footer">
              <p className="roadmap-stop-stat">
                <strong>{selectedLesson.totalQuestions}</strong>
                <span>{t.stopQuestionLabel}</span>
              </p>
              <button
                type="button"
                className="roadmap-stop-action"
                disabled={selectedLesson.status === 'locked'}
                onClick={() => onOpenLesson(selectedLesson.id, selectedLesson.title)}
              >
                {ctaLabel}
                {selectedLesson.status !== 'locked' && (
                  <ArrowRight size={14} weight="bold" aria-hidden="true" />
                )}
              </button>
            </div>
          </article>
        )}
        {selectedGateStageId !== null && (() => {
          const gateIdx = stages.findIndex((s) => s.id === selectedGateStageId)
          const gateStage = gateIdx >= 0 ? stages[gateIdx] : null
          if (!gateStage) return null
          return (
            <article
              ref={cardRef}
              className={`roadmap-gate-popover${cardAbove ? ' is-above' : ''}`}
              aria-live="polite"
            >
              <StageGateCardModal
                stage={gateStage}
                stageNumber={gateIdx + 1}
                onStartTest={() => {
                  setSelectedGateStageId(null)
                  navigate(stageTestPath(gateStage.id))
                }}
              />
            </article>
          )
        })()}
      </section>

      {activeTestStageId !== null && (() => {
        const targetIdx = stages.findIndex((s) => s.id === activeTestStageId)
        const targetStage = targetIdx >= 0 ? stages[targetIdx] : null
        if (!targetStage) return null
        return (
          <StageTestModal
            stage={targetStage}
            stageNumber={targetIdx + 1}
            onClose={() => {
              refresh()
              navigate(LEARNER_PATHS.study)
            }}
            onPassed={refresh}
            onOpenLesson={(lessonId, lessonTitle) => {
              navigate(LEARNER_PATHS.study)
              onOpenLesson(lessonId, lessonTitle)
            }}
            onOpenSmartReview={() => {
              navigate(LEARNER_PATHS.study)
              onOpenReview()
            }}
            onJumpToStage={(nextStageId) => {
              navigate(LEARNER_PATHS.study)
              const nextStage = stages.find((s) => s.id === nextStageId)
              const firstLesson = nextStage?.lessons[0]
              if (firstLesson) setSelectedId(firstLesson.id)
            }}
          />
        )
      })()}
    </div>
  )
}

function LearnerApp({ routeTab, routeStageTestId, search, hash }: {
  routeTab?: DashboardTab
  routeStageTestId?: number
  search: string
  hash: string
}) {
  const { t } = useI18n()
  const { user, isAuthenticated, logout } = useAuth()
  const { stages, refresh } = useLearning()
  const { wallet, refresh: refreshWallet } = useWallet()
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLElement | null>(null)
  const [activeLesson, setActiveLesson] = useState<{ id: number; title: string } | null>(null)
  // Review is no longer a tab: the profile button opens one short session.
  const [reviewOpen, setReviewOpen] = useState(false)
  const [placementOpen, setPlacementOpen] = useState(false)
  const [jumpStageRequest, setJumpStageRequest] = useState<{ stageId: number; nonce: number } | null>(null)
  const [buddyView, setBuddyView] = useState<BuddyView>(null)

  const [buddyDock, setBuddyDock] = useState(readBuddyDockSettings)
  // A deep-link request coming from the buddy (open one video or the notebook).
  const [videoRequest, setVideoRequest] = useState<
    { kind: 'video' | 'notebook' | 'library'; videoId?: number; nonce: number } | null
  >(null)
  const clearVideoRequest = useCallback(() => setVideoRequest(null), [])

  // The admin console is a separate shell — the learner shell has no admin tab.
  const effectiveTab = routeTab ?? readStoredTab()
  const resumeFromRoot = !routeTab && isAuthenticated && !window.history.state?.learnerLanding && !hash
  const showDashboard = isAuthenticated && (routeTab !== undefined || resumeFromRoot)

  useEffect(() => {
    if (resumeFromRoot) navigate(LEARNER_PATHS[effectiveTab] + search, { replace: true })
  }, [resumeFromRoot, effectiveTab, search])

  // Automatically open Placement Test once right after creating a new account
  // (respects admin placement_config.enabled & auto_prompt_on_register).
  useEffect(() => {
    if (!showDashboard || !user?.id) return
    let cancelled = false
    try {
      const marker = sessionStorage.getItem('engorace:just-registered')
      if (marker && marker === String(user.id)) {
        sessionStorage.removeItem('engorace:just-registered')
        getPlacementConfigApi()
          .then((cfg) => {
            if (!cancelled && cfg.enabled && cfg.auto_prompt_on_register) {
              setPlacementOpen(true)
            }
          })
          .catch(() => {
            if (!cancelled) setPlacementOpen(true)
          })
      }
    } catch {
      /* storage can be unavailable in private mode */
    }
    return () => {
      cancelled = true
    }
  }, [showDashboard, user?.id])

  const setActiveTab = (tab: DashboardTab) => {
    if (tab !== routeTab) navigate(LEARNER_PATHS[tab])
  }
  /** Element the buddy asked us to circle on the destination screen. */
  const [buddyHighlight, setBuddyHighlight] = useState<SpotlightRequest | null>(null)
  const [shopFocusRequest, setShopFocusRequest] = useState(0)
  const [rankFocusRequest, setRankFocusRequest] = useState(0)
  const spotlight = useBuddySpotlight(buddyHighlight)

  const videoRequestNonce = useRef(0)
  const nextVideoNonce = () => {
    videoRequestNonce.current += 1
    return videoRequestNonce.current
  }

  function handleBuddyNavigate(target: BuddyTarget, keepChatOpen = false): boolean {
    const tab = (target.tab ?? effectiveTab) as DashboardTab
    if (!DASHBOARD_TABS.includes(tab)) return false
    if (tab !== effectiveTab && !confirmArenaLeave()) return false

    if (tab === 'shop') setShopFocusRequest((value) => value + 1)
    if (tab === 'rankings' && target.highlight === 'rank:me') setRankFocusRequest((value) => value + 1)
    if (tab === 'study' && !target.lessonId) refresh()
    if (tab !== 'study' || !target.lessonId) setActiveLesson(null)

    if (target.videoId) {
      if (effectiveTab !== 'videos') setActiveTab('videos')
      setVideoRequest({ kind: 'video', videoId: target.videoId, nonce: nextVideoNonce() })
    } else if (
      target.highlight === 'control:notebook'
      || target.highlight === 'control:notebook-open'
      || target.highlight?.startsWith('word:')
    ) {
      if (effectiveTab !== 'videos') setActiveTab('videos')
      setVideoRequest({ kind: 'notebook', nonce: nextVideoNonce() })
    } else if (tab === 'videos') {
      setActiveTab('videos')
      setVideoRequest({ kind: 'library', nonce: nextVideoNonce() })
    } else if (target.lessonId) {
      if (effectiveTab !== 'study') setActiveTab('study')
      const lessonId = buddyLessonToOpen(target)
      setActiveLesson(lessonId ? {
        id: lessonId,
        title: target.lessonTitle ?? lessonTitleFor(lessonId) ?? 'Bài học',
      } : null)
    } else if (tab !== effectiveTab) {
      setActiveTab(tab)
    }

    if (!keepChatOpen) setBuddyView(null)
    setBuddyHighlight(target.highlight && target.mode !== 'open' ? { token: target.highlight } : null)
    return true
  }

  function lessonTitleFor(lessonId: number): string | null {
    for (const stage of stages) {
      const found = stage.lessons.find((lesson) => lesson.id === lessonId)
      if (found) return found.title
    }
    return null
  }

  useEffect(() => {
    if (!showDashboard) return
    try {
      sessionStorage.setItem(TAB_STORAGE_KEY, effectiveTab)
    } catch {
      /* storage can be unavailable in private mode */
    }
  }, [effectiveTab, showDashboard])

  useEffect(() => {
    try {
      localStorage.setItem(BUDDY_DOCK_STORAGE_KEY, JSON.stringify(buddyDock))
    } catch {
      /* Storage can be unavailable in private mode. */
    }
  }, [buddyDock])

  function setBuddyEnabled(enabled: boolean) {
    if (!enabled) {
      setBuddyView(null)
      setBuddyHighlight(null)
    }
    setBuddyDock((current) => ({ ...current, enabled }))
  }

  function setBuddyPosition(position: BuddyDockPosition) {
    setBuddyDock((current) => ({ ...current, position }))
  }

  function toggleSettings(anchor: HTMLElement) {
    setSettingsAnchor((current) => current === anchor ? null : anchor)
  }

  function selectTab(tab: DashboardTab) {
    if (tab === effectiveTab) return
    if (!confirmArenaLeave()) return
    setBuddyHighlight(null)
    setActiveTab(tab)
  }

  function viewLanding() {
    if (!confirmArenaLeave()) return
    navigate('/', { landing: true })
  }

  function handleLogout() {
    try {
      sessionStorage.removeItem(TAB_STORAGE_KEY)
    } catch {
      /* storage can be unavailable in private mode */
    }
    logout()
    navigate('/', { landing: true })
  }

  const mobileTabs: { id: DashboardTab; label: string; icon: typeof BookOpenText; activeIcon?: typeof BookOpenText }[] = [
    { id: 'study', label: t.navStudy, icon: BookOpenText },
    { id: 'videos', label: t.navVideos, icon: YoutubeLogo },
    { id: 'translate', label: t.navTranslateShort, icon: Translate },
    { id: 'compete', label: t.navCompete, icon: Lightning },
    { id: 'rankings', label: t.navRankingsShort, icon: Trophy },
    { id: 'shop', label: t.navShopShort, icon: Storefront },
    { id: 'profile', label: t.navProfile, icon: UserCircle },
  ]

  if (!showDashboard) {
    return (
      <Suspense fallback={<div className="page-loading"><LoadingDots label={t.consoleLoading} /></div>}>
        <LandingPage onEnterDashboard={() => {
          if (routeTab) return
          keepCurrentLandingEntry()
          navigate(LEARNER_PATHS[effectiveTab])
        }} />
      </Suspense>
    )
  }

  return (
    <div className="app-shell" id="home">
      <Sidebar
        user={user}
        activeTab={effectiveTab}
        onSelectTab={selectTab}
        onLogout={handleLogout}
        onViewLanding={viewLanding}
        settingsOpen={settingsAnchor !== null}
        onOpenSettings={toggleSettings}
      />
      <div className="app-main">
        <main
          className={`learning-page${effectiveTab === 'study' ? ' learning-page-map' : ''}${effectiveTab === 'translate' ? ' learning-page-translate' : ''}`}
          data-current-lesson={findCurrentLesson(stages)?.title ?? ''}
          data-total-lessons={stages.reduce((acc, s) => acc + s.totalCount, 0)}
          data-completed-lessons={stages.reduce((acc, s) => acc + s.completedCount, 0)}
          data-current-stage={stages[findCurrentStageIndex(stages)]?.title ?? ''}
        >
          <div className="mobile-brand-row">
            <div className="brand-block">
              <img src="/logo.png" alt="" className="brand-logo-img" />
              <span className="brand-name"><span className="brand-eng">Eng</span><span className="brand-o">o</span><span className="brand-race">race</span></span>
            </div>
            {/* The sidebar carries the level on desktop, but it is hidden below
                960px, so the same fact rides here on mobile. Both right-hand
                items share a group so `space-between` keeps them together. */}
            <span className="mobile-brand-actions">
              <StreakSummary compact />
              <span className="mobile-level-chip">{t.walletLevel} {wallet?.level ?? 1}</span>
              <button
                type="button"
                className="mobile-settings-btn"
                onClick={(e) => toggleSettings(e.currentTarget)}
                aria-label={t.settings}
                aria-haspopup="dialog"
                aria-expanded={settingsAnchor !== null}
                title={t.settings}
              >
                <Gear size={20} />
              </button>
            </span>
          </div>

          {effectiveTab === 'study' && (
            <StudyView
              user={user}
              routeStageTestId={routeStageTestId}
              jumpStageRequest={jumpStageRequest}
              onOpenLesson={(lessonId, lessonTitle) => setActiveLesson({ id: lessonId, title: lessonTitle })}
              onOpenReview={() => setReviewOpen(true)}
            />
          )}
          <Suspense fallback={<div className="page-loading"><LoadingDots label={t.consoleLoading} /></div>}>
            {effectiveTab === 'videos' && (
              <VideoLearningView videoRequest={videoRequest} onVideoRequestHandled={clearVideoRequest} />
            )}
            {effectiveTab === 'translate' && <TranslateView />}
            {effectiveTab === 'compete' && <ArenaView />}
            {effectiveTab === 'rankings' && (
              <RankingsView focusRequest={rankFocusRequest} onStartStudying={() => selectTab('study')} />
            )}
            {effectiveTab === 'profile' && (
              <ProfileView
                onLogout={handleLogout}
                onOpenGarage={() => selectTab('shop')}
                onOpenReview={() => setReviewOpen(true)}
                onOpenPlacement={() => setPlacementOpen(true)}
                onOpenLesson={(id, title) => setActiveLesson({ id, title })}
              />
            )}
            {activeLesson && (
              <LessonPlayer
                lessonId={activeLesson.id}
                lessonTitle={activeLesson.title}
                onClose={() => {
                  setActiveLesson(null)
                  refresh()
                }}
                onCompleted={() => {
                  setActiveLesson(null)
                  refresh()
                  // A finished lesson pays coin/XP, so the wallet chip must follow.
                  refreshWallet()
                }}
              />
            )}
            {effectiveTab === 'shop' && <GaraShop focusRequest={shopFocusRequest} />}
            <VoiceOrb
              activeTab={effectiveTab}
              view={buddyView}
              enabled={buddyDock.enabled}
              position={buddyDock.position}
              onPositionChange={setBuddyPosition}
              onViewChange={setBuddyView}
              onNavigate={handleBuddyNavigate}
              onOpenReview={() => setReviewOpen(true)}
            />
            <BuddySpotlight spot={spotlight} />
          </Suspense>
        </main>
      </div>

      <nav className="mobile-nav" aria-label={t.mobileNavAria}>
        {mobileTabs.map((tab) => {
          const active = effectiveTab === tab.id
          const Icon = active && tab.activeIcon ? tab.activeIcon : tab.icon
          return (
            <a
              key={tab.id}
              href={LEARNER_PATHS[tab.id]}
              className={active ? 'mobile-nav-active' : ''}
              onClick={(event) => interceptLink(event, () => selectTab(tab.id))}
              aria-current={active ? 'page' : undefined}
            >
              <Icon size={24} weight={tab.id === 'translate' ? 'regular' : active ? 'fill' : 'regular'} />
              <span>{tab.label}</span>
            </a>
          )
        })}
      </nav>

      <SettingsPanel
        anchor={settingsAnchor}
        buddyEnabled={buddyDock.enabled}
        onBuddyToggle={setBuddyEnabled}
        onClose={() => setSettingsAnchor(null)}
      />
      {reviewOpen && (
        <Suspense fallback={null}>
          <ReviewLauncher onClose={() => setReviewOpen(false)} />
        </Suspense>
      )}
      {placementOpen && (
        <Suspense fallback={null}>
          <PlacementTestModal
            onClose={() => setPlacementOpen(false)}
            onCompleted={(targetStageId) => {
              refresh()
              if (effectiveTab !== 'study') setActiveTab('study')
              if (targetStageId) {
                setJumpStageRequest({ stageId: targetStageId, nonce: Date.now() })
              }
            }}
          />
        </Suspense>
      )}

    </div>
  )
}

function App() {
  const { t } = useI18n()
  const url = useBrowserUrl()
  const { pathname, search, hash } = new URL(url, window.location.origin)
  const adminView = adminViewForLocation(pathname, hash)
  const learnerTab = learnerTabForPath(pathname)
  const stageTestStageId = stageTestIdForPath(pathname)
  const canonicalUrl = adminView
    ? adminPath(adminView) + search
    : stageTestStageId
      ? stageTestPath(stageTestStageId) + search + hash
      : learnerTab ? LEARNER_PATHS[learnerTab] + search + hash : url

  useEffect(() => {
    if (canonicalUrl !== url) navigate(canonicalUrl, { replace: true })
  }, [canonicalUrl, url])

  if (adminView) {
    return (
      <Suspense fallback={<div className="page-loading"><LoadingDots label="Đang tải console…" /></div>}>
        <AdminApp view={adminView} />
      </Suspense>
    )
  }
  if (stageTestStageId) {
    return <LearnerApp routeTab="study" routeStageTestId={stageTestStageId} search={search} hash={hash} />
  }
  if (learnerTab || pathname === '/') {
    return <LearnerApp routeTab={learnerTab} search={search} hash={hash} />
  }
  return (
    <main className="page-loading">
      <h1>{t.pageNotFound}</h1>
      <a href="/" onClick={(event) => interceptLink(event, () => navigate('/', { landing: true }))}>{t.brandHome}</a>
    </main>
  )
}

export default App
