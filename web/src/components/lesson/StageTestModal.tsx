import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowClockwise,
  BookOpen,
  CaretLeft,
  CaretRight,
  Check,
  Clock,
  Flag,
  Info,
  Lock,
  LockOpen,
  Trophy,
  X,
} from '@phosphor-icons/react'
import { useTheme } from '../../theme'
import {
  getStageTestApi,
  saveStageTestDraftApi,
  startStageTestAttemptApi,
  submitStageTestAttemptApi,
} from '../../services/learningService'
import type {
  StageTestAttemptResult,
  StageTestSummary,
  StartedStageTestAttempt,
  SubmittedAnswer,
} from '../../types/learning'
import type { RoadmapStage } from '../../roadmap'
import { formatTopicTierShort } from '../../utils/topicLabels'
import { speakText } from '../../utils/speech'
import './stage-test.css'

const SKILL_META: Record<string, { label: string; color: string }> = {
  vocabulary: { label: 'Từ vựng', color: '#19b6f0' },
  grammar: { label: 'Ngữ pháp', color: '#a78bfa' },
  reading: { label: 'Đọc', color: '#38c98a' },
  listening: { label: 'Nghe', color: '#f59e0b' },
  speaking: { label: 'Nói', color: '#ec4899' },
  writing: { label: 'Viết', color: '#14b8a6' },
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
}

/** 5-state Stage Gate Status Card shown at the end of a stage on the roadmap. */
export function StageGateCard({
  stage,
  stageNumber,
  onStartTest,
  onReviewStage,
}: {
  stage: RoadmapStage
  stageNumber: number
  onStartTest: () => void
  onReviewStage?: () => void
}) {
  const { isDark } = useTheme()
  const test = stage.stageTest
  const [cooldownLeft, setCooldownLeft] = useState(test?.cooldown_remaining_seconds ?? 0)

  useEffect(() => {
    setCooldownLeft(test?.cooldown_remaining_seconds ?? 0)
  }, [test?.cooldown_remaining_seconds])

  useEffect(() => {
    if (cooldownLeft <= 0) return
    const timer = window.setInterval(() => setCooldownLeft((s) => Math.max(0, s - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [cooldownLeft])

  if (!test) return null

  const isLocked = stage.stageStatus === 'locked'
  const isPassed = test.passed || stage.stageStatus === 'completed'
  const isCooldown = !isLocked && !isPassed && cooldownLeft > 0
  const isReady = !isLocked && !isPassed && !isCooldown && test.eligible
  const mastery = stage.stageMastery
  const progressPct = mastery
    ? Math.round((mastery.met_count / Math.max(1, mastery.total_skills)) * 100)
    : test.completed_lesson_pct
  const lessonsNeeded = Math.max(
    0,
    Math.ceil((test.min_lesson_completion_pct / 100) * test.total_lessons) - test.completed_lessons,
  )

  const stateClass = isLocked ? 'is-lk' : isPassed ? 'is-ok' : isCooldown ? 'is-cd' : ''
  const stateLabel = isLocked
    ? 'Khoá'
    : isPassed
      ? 'Hoàn thành'
      : isCooldown
        ? 'Chờ thi lại'
        : isReady
          ? 'Sẵn sàng thi'
          : 'Đang học'

  return (
    <div className={`st-scope ${isDark ? 'st-theme-dark' : 'st-theme-light'}`}>
      <div className={`st-sg ${stateClass}`}>
        <div className="st-sgh">
          <span className="st-sgi">
            {isLocked ? (
              <Lock size={19} weight="bold" />
            ) : isPassed ? (
              <Check size={19} weight="bold" />
            ) : isCooldown ? (
              <Clock size={18} weight="bold" />
            ) : isReady ? (
              <LockOpen size={19} weight="bold" />
            ) : (
              <BookOpen size={18} weight="bold" />
            )}
          </span>
          <div>
            <b>Chủ đề {stageNumber} · {formatTopicTierShort(stage.cefrLevel)}</b>
            <span>{stateLabel}</span>
          </div>
        </div>

        <div className="st-sgb">
          {isLocked && (
            <p>Đạt bài kiểm tra Chủ đề {Math.max(1, stageNumber - 1)} để mở khoá chủ đề này.</p>
          )}
          {!isLocked && !isPassed && !isCooldown && (
            <>
              <div className="st-pb">
                <i
                  className={progressPct >= 100 ? 'is-full' : undefined}
                  style={{ width: `${Math.min(100, progressPct)}%` }}
                />
              </div>
              {mastery ? (
                <p>
                  Đạt <b>{mastery.met_count}/{mastery.total_skills}</b> kỹ năng của chủ đề (≥ {mastery.threshold}%) ·{' '}
                  {isReady
                    ? 'đủ điều kiện mở cổng sang chủ đề mới!'
                    : mastery.adaptive_focus_note_vi}
                </p>
              ) : (
                <p>
                  {test.completed_lessons}/{test.total_lessons} bài học ·{' '}
                  {isReady
                    ? 'đủ điều kiện làm bài kiểm tra'
                    : `cần hoàn thành ${test.min_lesson_completion_pct}% để thi`}
                </p>
              )}
            </>
          )}
          {isCooldown && (
            <>
              <p>
                Lần {test.attempts_count}: {test.best_score ?? 0}% · chưa đạt (cần {test.pass_score}%)
              </p>
              <p className="st-warn">
                Thi lại sau <b>{formatClock(cooldownLeft)}</b>
              </p>
            </>
          )}
          {isPassed && (
            <p>
              Điểm tốt nhất <b>{test.best_score ?? 100}%</b>
              {' · Đã mở khóa chủ đề tiếp theo'}
            </p>
          )}
        </div>

        {isLocked && (
          <button type="button" className="st-bt off" disabled>Chưa mở</button>
        )}
        {!isLocked && !isPassed && !isCooldown && !isReady && (
          test.jump_ahead_eligible ? (
            <button type="button" className="st-bt gh" onClick={onStartTest}>
              Thi học vượt chủ đề
            </button>
          ) : (
            <button type="button" className="st-bt off" disabled>
              {mastery
                ? `Đạt ${mastery.met_count}/${mastery.total_skills} kỹ năng của chủ đề`
                : `Làm bài kiểm tra · còn ${lessonsNeeded} bài`}
            </button>
          )
        )}
        {isReady && (
          <button type="button" className="st-bt go" onClick={onStartTest}>
            Làm bài kiểm tra stage
          </button>
        )}
        {isCooldown && (
          <button type="button" className="st-bt off" disabled>
            Thi lại sau {formatClock(cooldownLeft)}
          </button>
        )}
        {isPassed && (
          <button type="button" className="st-bt gh" onClick={onReviewStage ?? onStartTest}>
            Ôn lại / Thi lại stage
          </button>
        )}
      </div>
    </div>
  )
}

interface StageTestModalProps {
  stage: RoadmapStage
  stageNumber: number
  onClose: () => void
  onPassed: () => void
  onOpenLesson: (lessonId: number, lessonTitle: string) => void
  onOpenSmartReview?: () => void
  onJumpToStage?: (stageId: number) => void
}

export function StageTestModal({
  stage,
  stageNumber,
  onClose,
  onPassed,
  onOpenLesson,
  onOpenSmartReview,
  onJumpToStage,
}: StageTestModalProps) {
  const { isDark } = useTheme()
  const [phase, setPhase] = useState<'loading' | 'briefing' | 'taking' | 'submitting' | 'result' | 'review'>('loading')
  const [summary, setSummary] = useState<StageTestSummary | null>(stage.stageTest ?? null)
  const [attempt, setAttempt] = useState<StartedStageTestAttempt | null>(null)
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [flaggedIds, setFlaggedIds] = useState<Set<number>>(new Set())
  const [currentIndex, setCurrentIndex] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [result, setResult] = useState<StageTestAttemptResult | null>(null)
  const [cooldownLeft, setCooldownLeft] = useState(0)
  const [reviewTab, setReviewTab] = useState<'all' | 'wrong' | 'flagged'>('wrong')
  const [reviewIndex, setReviewIndex] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const autoSubmittedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    getStageTestApi(stage.id)
      .then(async (data) => {
        if (cancelled) return
        setSummary(data.test)
        setCooldownLeft(data.test.cooldown_remaining_seconds)
        setError(null)
        // Auto-resume an active in-progress attempt (e.g. after accidental F5 refresh)
        if (data.test.active_attempt_id) {
          try {
            const resumed = await startStageTestAttemptApi(stage.id)
            if (cancelled) return
            const restoredAnswers: Record<number, string> = {}
            for (const [k, v] of Object.entries(resumed.saved_answers ?? {})) {
              const qid = Number(k)
              if (Number.isInteger(qid)) restoredAnswers[qid] = v
            }
            setAttempt(resumed)
            setAnswers(restoredAnswers)
            setFlaggedIds(new Set(resumed.flagged_question_ids ?? []))
            setRemainingSeconds(resumed.remaining_seconds)
            setPhase('taking')
            return
          } catch {
            // Fall back to briefing if resume fails
          }
        }
        setPhase('briefing')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Không tải được thông tin bài kiểm tra.')
        setPhase('briefing')
      })
    return () => { cancelled = true }
  }, [stage.id])

  // Auto-save draft answers & flags to server so F5 never loses progress
  useEffect(() => {
    if (phase !== 'taking' || !attempt) return
    const timer = window.setTimeout(() => {
      void saveStageTestDraftApi(attempt.attempt_id, answers, Array.from(flaggedIds)).catch(() => {
        /* non-blocking draft autosave */
      })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [phase, attempt, answers, flaggedIds])

  const handleSubmit = useCallback(async () => {
    if (!attempt || phase === 'submitting') return
    setConfirmOpen(false)
    setPhase('submitting')
    setError(null)
    try {
      const payload: SubmittedAnswer[] = attempt.questions.map((q) => ({
        questionId: q.id,
        answer: answers[q.id] ?? '',
      }))
      const graded = await submitStageTestAttemptApi(attempt.attempt_id, payload)
      setResult(graded)
      setCooldownLeft(graded.cooldown_remaining_seconds)
      setPhase('result')
      if (graded.passed) onPassed()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể nộp bài. Vui lòng thử lại.')
      setPhase('taking')
    }
  }, [attempt, answers, onPassed, phase])

  // Server-synced countdown while taking the test
  useEffect(() => {
    if (phase !== 'taking' || !attempt) return
    const expiresMs = new Date(attempt.expires_at).getTime()
    const tick = () => {
      const left = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000))
      setRemainingSeconds(left)
      if (left <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true
        void handleSubmit()
      }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [phase, attempt, handleSubmit])

  // Live cooldown countdown on result / briefing
  useEffect(() => {
    if (cooldownLeft <= 0) return
    const timer = window.setInterval(() => setCooldownLeft((s) => Math.max(0, s - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [cooldownLeft])

  async function handleStart(mode: 'standard' | 'jump_ahead' = 'standard') {
    setError(null)
    autoSubmittedRef.current = false
    try {
      const started = await startStageTestAttemptApi(stage.id, mode)
      const restoredAnswers: Record<number, string> = {}
      for (const [k, v] of Object.entries(started.saved_answers ?? {})) {
        const qid = Number(k)
        if (Number.isInteger(qid)) restoredAnswers[qid] = v
      }
      setAttempt(started)
      setAnswers(restoredAnswers)
      setFlaggedIds(new Set(started.flagged_question_ids ?? []))
      setCurrentIndex(0)
      setConfirmOpen(false)
      setRemainingSeconds(started.remaining_seconds)
      setPhase('taking')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể bắt đầu bài kiểm tra.')
    }
  }

  function toggleFlag(questionId: number) {
    setFlaggedIds((prev) => {
      const next = new Set(prev)
      if (next.has(questionId)) next.delete(questionId)
      else next.add(questionId)
      return next
    })
  }

  const currentQuestion = attempt?.questions[currentIndex] ?? null
  const unansweredNumbers = useMemo(() => {
    if (!attempt) return []
    return attempt.questions
      .map((q, idx) => ((answers[q.id] ?? '').trim().length === 0 ? idx + 1 : null))
      .filter((n): n is number => n !== null)
  }, [attempt, answers])

  const blueprintEntries = useMemo(() => {
    if (!summary) return []
    const entries = Object.entries(summary.blueprint.skills).filter(([, v]) => v > 0)
    const total = entries.reduce((sum, [, v]) => sum + v, 0) || 1
    return entries.map(([key, v]) => ({
      key,
      label: SKILL_META[key]?.label ?? key,
      color: SKILL_META[key]?.color ?? '#19b6f0',
      pct: Math.round((v / total) * 100),
    }))
  }, [summary])

  const diffPcts = useMemo(() => {
    if (!summary) return { easy: 30, medium: 50, hard: 20 }
    const d = summary.blueprint.difficulties
    const total = d.easy + d.medium + d.hard || 1
    return {
      easy: Math.round((d.easy / total) * 100),
      medium: Math.round((d.medium / total) * 100),
      hard: Math.round((d.hard / total) * 100),
    }
  }, [summary])

  const reviewFiltered = useMemo(() => {
    if (!result) return []
    const indexed = result.items.map((item, idx) => ({ item, number: idx + 1 }))
    if (reviewTab === 'wrong') return indexed.filter((x) => !x.item.is_correct)
    if (reviewTab === 'flagged') return indexed.filter((x) => flaggedIds.has(x.item.question_id))
    return indexed
  }, [result, reviewTab, flaggedIds])

  const currentReview = reviewFiltered[reviewIndex] ?? reviewFiltered[0] ?? null
  const matchedReviewLesson = useMemo(() => {
    if (!currentReview) return null
    const q = currentReview.item
    if (q.lesson_id) {
      const found = stage.lessons.find((l) => l.id === q.lesson_id)
      if (found) return found
    }
    if (q.topic) {
      const t = q.topic.toLowerCase()
      return stage.lessons.find((l) => l.topic.toLowerCase().includes(t) || t.includes(l.topic.toLowerCase())) ?? null
    }
    return null
  }, [currentReview, stage.lessons])

  const openReviewScreen = (tab: 'all' | 'wrong' | 'flagged') => {
    setReviewTab(tab)
    setReviewIndex(0)
    setPhase('review')
  }

  return (
    <div
      className={`st-backdrop st-scope ${isDark ? 'st-theme-dark' : 'st-theme-light'}`}
      role="dialog"
      aria-modal="true"
      aria-label={summary?.title ?? stage.title}
    >
      <div className="st-scr">
        {/* TOP BAR */}
        <div className="st-tb">
          <button
            type="button"
            className="st-bk"
            onClick={() => {
              if (phase === 'review') setPhase('result')
              else onClose()
            }}
            aria-label="Quay lại"
          >
            <CaretLeft size={18} weight="bold" />
          </button>
          <b>
            {phase === 'briefing' && `Kiểm tra Chủ đề ${stageNumber}`}
            {(phase === 'taking' || phase === 'submitting') && `Chủ đề ${stageNumber} · Kiểm tra`}
            {phase === 'result' && `Kết quả · Chủ đề ${stageNumber}`}
            {phase === 'review' && 'Xem lại bài làm'}
            {phase === 'loading' && `Chủ đề ${stageNumber}`}
          </b>

          {(phase === 'taking' || phase === 'submitting') && (
            <span className={`st-tm${remainingSeconds < 300 ? ' w' : ''}`}>
              <Clock size={16} weight="bold" />
              {formatClock(remainingSeconds)}
            </span>
          )}
          {phase === 'review' && reviewFiltered.length > 0 && (
            <span className="st-rv">
              {reviewTab === 'wrong' ? 'Câu sai' : reviewTab === 'flagged' ? 'Đánh dấu' : 'Câu'}{' '}
              {Math.min(reviewIndex + 1, reviewFiltered.length)}/{reviewFiltered.length}
            </span>
          )}
        </div>

        {error && <div className="st-alert" role="alert">{error}</div>}

        {/* LOADING */}
        {phase === 'loading' && (
          <div className="st-ct" style={{ alignItems: 'center', justifyContent: 'center', minHeight: 260 }}>
            <span className="st-mu st-s">Đang tải thông tin bài kiểm tra…</span>
          </div>
        )}

        {/* SCREEN 1: BRIEFING (Trước khi thi) */}
        {phase === 'briefing' && summary && (
          <>
            <div className="st-ct">
              <div className="st-mr">
                <span className="st-chp" style={{ background: '#ffd23f', color: '#14203a' }}>
                  {formatTopicTierShort(stage.cefrLevel)}
                </span>
                <span className="st-chp" style={{ background: 'var(--st-p2)', color: 'var(--st-tx)' }}>
                  Chủ đề {stageNumber} · {stage.title}
                </span>
              </div>

              {stage.canDoVi && <div className="st-cd">Mục tiêu: {stage.canDoVi}</div>}

              <div className="st-g4">
                <div className="st-stt"><span>Số câu</span><b>{summary.question_count}</b></div>
                <div className="st-stt"><span>Thời gian</span><b>{summary.time_limit_minutes} phút</b></div>
                <div className="st-stt"><span>Điểm đạt</span><b>&ge; {summary.pass_score}%</b></div>
                <div className="st-stt"><span>Lần thi</span><b>Lần {summary.attempts_count + 1}</b></div>
              </div>

              <div className="st-bx">
                <div className="st-bxt">Nội dung đề (chỉ lấy từ Chủ đề {stageNumber})</div>
                <div className="st-mix">
                  {blueprintEntries.map((entry) => (
                    <i key={entry.key} style={{ width: `${entry.pct}%`, background: entry.color }}>
                      {entry.label} {entry.pct}%
                    </i>
                  ))}
                </div>
                <div className="st-mu st-s">
                  Độ khó: {diffPcts.easy}% dễ · {diffPcts.medium}% vừa · {diffPcts.hard}% khó
                </div>
              </div>

              <div className="st-bx">
                <div className="st-rl">
                  <Check size={16} weight="bold" />
                  <span>
                    Đã hoàn thành {summary.completed_lessons}/{summary.total_lessons} bài học (cần &ge; {summary.min_lesson_completion_pct}%)
                  </span>
                </div>
                <div className="st-rl">
                  <Info size={16} weight="bold" />
                  <span>Đáp án chỉ hiện sau khi nộp. Đồng hồ chạy theo máy chủ.</span>
                </div>
                <div className="st-rl">
                  <ArrowClockwise size={15} weight="bold" />
                  <span>
                    {summary.attempts_count > 0
                      ? `Điểm tốt nhất trước đó: ${summary.best_score ?? 0}% · lần này bạn nhận bộ câu hỏi khác.`
                      : 'Nếu chưa đạt, lần thi lại sẽ bốc bộ câu hỏi mới từ ngân hàng đề.'}
                  </span>
                </div>
              </div>

              {!summary.eligible && summary.eligibility_reason && (
                <div className="st-cdn st-warn">
                  <Clock size={16} weight="bold" />
                  <span>
                    {cooldownLeft > 0
                      ? `Thi lại sau ${formatClock(cooldownLeft)} · bạn sẽ nhận bộ câu hỏi khác`
                      : summary.eligibility_reason}
                  </span>
                </div>
              )}

              <div className="st-mu st-s st-i">
                {formatTopicTierShort(stage.cefrLevel)} · Nếu bạn đã nắm vững chủ đề này, có thể chọn Thi học vượt để mở ngay chủ đề kế tiếp.
              </div>
            </div>

            <div className="st-bar2">
              <button type="button" className="st-bt gh" onClick={onClose}>
                Ôn lại bài học
              </button>
              {summary.eligible && cooldownLeft === 0 ? (
                <button
                  type="button"
                  className="st-bt go"
                  onClick={() => { void handleStart('standard') }}
                >
                  {summary.active_attempt_id ? 'Tiếp tục làm bài' : 'Bắt đầu làm bài'}
                </button>
              ) : summary.jump_ahead_eligible ? (
                <button
                  type="button"
                  className="st-bt go"
                  onClick={() => { void handleStart('jump_ahead') }}
                >
                  Thi học vượt chủ đề
                </button>
              ) : (
                <button type="button" className="st-bt off" disabled>
                  {summary.active_attempt_id ? 'Tiếp tục làm bài' : 'Chưa mở khóa'}
                </button>
              )}
            </div>
          </>
        )}

        {/* SCREEN 2 & 3: TAKING + CONFIRM SUBMIT MODAL */}
        {(phase === 'taking' || phase === 'submitting') && attempt && currentQuestion && (
          <>
            <div className="st-pgw">
              <div className="st-pb">
                <i
                  className={currentIndex + 1 >= attempt.questions.length ? 'is-full' : undefined}
                  style={{ width: `${Math.round(((currentIndex + 1) / attempt.questions.length) * 100)}%` }}
                />
              </div>
              <b>Câu {currentIndex + 1}/{attempt.questions.length}</b>
            </div>

            <div className="st-two" style={confirmOpen ? { opacity: 0.45, pointerEvents: 'none' } : undefined}>
              <div className="st-ct st-q">
                <div className="st-mr">
                  <span
                    className="st-chp"
                    style={{
                      background: SKILL_META[currentQuestion.skill]?.color ?? '#a78bfa',
                      color: '#14203a',
                    }}
                  >
                    {(SKILL_META[currentQuestion.skill]?.label ?? currentQuestion.skill).toUpperCase()}
                  </span>
                  <span className="st-chp" style={{ background: '#ffd23f', color: '#14203a' }}>
                    {formatTopicTierShort(currentQuestion.cefr_level)}
                  </span>
                </div>

                <div className="st-qt">{currentQuestion.question_text}</div>

                {currentQuestion.audio_url && (
                  <div style={{ marginBottom: 12 }}>
                    {currentQuestion.audio_url.startsWith('tts:') ? (
                      <button
                        type="button"
                        className="st-bt gh"
                        onClick={() => speakText(currentQuestion.audio_url!.slice(4), 'en')}
                      >
                        Nghe giọng đọc câu hỏi
                      </button>
                    ) : (
                      <audio controls src={currentQuestion.audio_url} style={{ width: '100%' }} />
                    )}
                  </div>
                )}

                {currentQuestion.answers.length > 0 ? (
                  currentQuestion.answers.map((opt, idx) => {
                    const selected = answers[currentQuestion.id] === String(opt.id)
                    const letter = String.fromCharCode(65 + idx)
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`st-op${selected ? ' on' : ''}`}
                        onClick={() => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: String(opt.id) }))}
                      >
                        <span className="st-ol">{letter}</span>
                        <span>{opt.answer_text}</span>
                      </button>
                    )
                  })
                ) : (
                  <input
                    type="text"
                    className="st-text-input"
                    value={answers[currentQuestion.id] ?? ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))}
                    placeholder="Nhập đáp án của bạn…"
                  />
                )}

                <div className="st-qa">
                  <button
                    type="button"
                    className={`st-fl${flaggedIds.has(currentQuestion.id) ? ' is-on' : ''}`}
                    onClick={() => toggleFlag(currentQuestion.id)}
                  >
                    <Flag size={15} weight={flaggedIds.has(currentQuestion.id) ? 'fill' : 'bold'} />
                    {flaggedIds.has(currentQuestion.id) ? 'Đã đánh dấu xem lại' : 'Đánh dấu xem lại'}
                  </button>
                </div>
              </div>

              <div className="st-nv">
                <div className="st-nvt">Bảng câu hỏi</div>
                <div className="st-ng">
                  {attempt.questions.map((q, idx) => {
                    const isAnswered = (answers[q.id] ?? '').trim().length > 0
                    const isCurrent = idx === currentIndex
                    const isFlagged = flaggedIds.has(q.id)
                    const cls = `st-nq${isCurrent ? ' c' : isAnswered ? ' a' : ''}${isFlagged ? ' f' : ''}`
                    return (
                      <button
                        key={q.id}
                        type="button"
                        className={cls}
                        onClick={() => setCurrentIndex(idx)}
                      >
                        {idx + 1}
                      </button>
                    )
                  })}
                </div>
                <div className="st-lg">
                  <span><i className="st-nq a" />Đã làm</span>
                  <span><i className="st-nq f" />Đánh dấu</span>
                  <span><i className="st-nq" />Chưa làm</span>
                </div>
              </div>
            </div>

            <div className="st-bar2">
              <button
                type="button"
                className="st-bt gh"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              >
                <CaretLeft size={16} weight="bold" /> Câu trước
              </button>
              {currentIndex < attempt.questions.length - 1 ? (
                <button
                  type="button"
                  className="st-bt go"
                  onClick={() => setCurrentIndex((i) => Math.min(attempt.questions.length - 1, i + 1))}
                >
                  Câu sau <CaretRight size={16} weight="bold" />
                </button>
              ) : (
                <button
                  type="button"
                  className="st-bt go"
                  disabled={phase === 'submitting'}
                  onClick={() => setConfirmOpen(true)}
                >
                  {phase === 'submitting' ? 'Đang chấm…' : 'Nộp bài'}
                </button>
              )}
            </div>

            {/* SCREEN 3: CONFIRM SUBMIT MODAL */}
            {confirmOpen && (
              <>
                <div className="st-scrim" onClick={() => setConfirmOpen(false)} />
                <div className="st-mod" role="alertdialog" aria-modal="true" aria-label="Xác nhận nộp bài">
                  <b>Nộp bài?</b>
                  <div className="st-ml">
                    {unansweredNumbers.length > 0 ? (
                      <div>
                        <X size={15} weight="bold" />
                        <span>
                          Còn <b>{unansweredNumbers.length} câu</b> chưa trả lời ({unansweredNumbers.slice(0, 6).join(', ')}
                          {unansweredNumbers.length > 6 ? '…' : ''})
                        </span>
                      </div>
                    ) : (
                      <div>
                        <Check size={15} weight="bold" />
                        <span>Bạn đã trả lời đầy đủ tất cả <b>{attempt.questions.length} câu</b>.</span>
                      </div>
                    )}
                    {flaggedIds.size > 0 && (
                      <div>
                        <Flag size={15} weight="bold" />
                        <span><b>{flaggedIds.size} câu</b> đang đánh dấu xem lại</span>
                      </div>
                    )}
                  </div>
                  <div className="st-mu st-s">
                    Nộp xong không thể sửa. Còn {formatClock(remainingSeconds)}.
                  </div>
                  <div className="st-mb">
                    <button type="button" className="st-bt gh" onClick={() => setConfirmOpen(false)}>
                      Quay lại làm bài
                    </button>
                    <button type="button" className="st-bt go" onClick={() => void handleSubmit()}>
                      Nộp bài
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {/* SCREEN 5 & 6: RESULT (Đạt / Chưa đạt) */}
        {phase === 'result' && result && (
          <>
            <div className="st-ct c">
              <div className={`st-hero ${result.passed ? 'ok' : 'no'}`}>
                <span className={`st-tr${result.passed ? '' : ' no'}`}>
                  {result.passed ? <Trophy size={34} weight="bold" /> : <X size={30} weight="bold" />}
                </span>
                <div>
                  <div className="st-big">{result.passed ? 'Đạt!' : 'Chưa đạt'}</div>
                  <div className="st-mu st-s">
                    {result.passed ? `Điểm đạt ${result.pass_score}%` : `Cần ${result.pass_score}%`} · Lần {result.attempts_count} · {result.correct_count}/{result.total_questions} câu đúng
                  </div>
                </div>
                <div
                  className="st-ring"
                  style={{
                    background: `conic-gradient(${result.passed ? '#38c98a' : '#ff5a5f'} ${result.score}%, var(--st-p2) 0)`,
                  }}
                >
                  <i>
                    <b>{result.score}%</b>
                    <span>điểm</span>
                  </i>
                </div>
              </div>

              <div className="st-bx">
                <div className="st-bxt">Điểm theo kỹ năng</div>
                {result.skill_breakdown.by_skill.map((bucket) => {
                  const weak = bucket.accuracy_pct < result.pass_score
                  const fill = weak && !result.passed ? '#ff5a5f' : (SKILL_META[bucket.key]?.color ?? '#19b6f0')
                  return (
                    <div key={bucket.key} className="st-sk">
                      <div className="st-skl">
                        <span>{SKILL_META[bucket.key]?.label ?? bucket.key}</span>
                        <b className={weak ? 'wk' : ''}>{bucket.accuracy_pct}%</b>
                      </div>
                      <div className="st-sbr">
                        <i
                          className={bucket.accuracy_pct >= 100 ? 'is-full' : undefined}
                          style={{ width: `${Math.min(100, bucket.accuracy_pct)}%`, background: fill }}
                        />
                        <u className="st-pm" style={{ left: `${result.pass_score}%` }} />
                      </div>
                    </div>
                  )
                })}
                <div className="st-mu st-s st-i">Vạch đứng đánh dấu điểm đạt {result.pass_score}%</div>
              </div>

              {result.passed && result.unlocked_next_stage && (
                <div className="st-unl">
                  <span className="st-ui"><LockOpen size={20} weight="bold" /></span>
                  <div>
                    <b>{result.unlocked_next_stage.title} đã được mở khoá</b>
                    <span>Bạn có thể bắt đầu học ngay.</span>
                  </div>
                </div>
              )}

              {!result.passed && (
                <div className="st-bx">
                  <div className="st-bxt">Bạn muốn luyện lại ngay phần chưa vững không?</div>
                  <div className="st-mu st-s" style={{ marginBottom: result.recommended_lessons.length > 0 ? 10 : 0 }}>
                    Các câu vừa sai đã được tự động gom vào phiên Ôn tập thông minh. Bạn có thể bấm nút bên dưới để vào luyện ngay trước khi thi lại.
                  </div>
                  {result.recommended_lessons.length > 0 && (
                    <div className="st-chs">
                      {result.recommended_lessons.map((lesson) => (
                        <button
                          key={lesson.id}
                          type="button"
                          className="st-chp st-chp-btn"
                          onClick={() => {
                            onClose()
                            onOpenLesson(lesson.id, lesson.title)
                          }}
                        >
                          {lesson.title} · {lesson.topic}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!result.passed && (
                <div className="st-cdn">
                  <Clock size={16} weight="bold" />
                  <span>
                    {cooldownLeft > 0 ? (
                      <>Thi lại sau <b>{formatClock(cooldownLeft)}</b> · bạn sẽ nhận bộ câu hỏi khác</>
                    ) : (
                      <>Bạn có thể thi lại ngay · lượt mới sẽ dùng bộ câu hỏi khác</>
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="st-bar2">
              <button
                type="button"
                className="st-bt gh"
                onClick={() => openReviewScreen(result.passed ? 'all' : 'wrong')}
              >
                {result.passed ? 'Xem lại bài làm' : 'Xem lại câu sai'}
              </button>
              {result.passed ? (
                <button
                  type="button"
                  className="st-bt go"
                  onClick={() => {
                    onClose()
                    if (result.unlocked_next_stage && onJumpToStage) {
                      onJumpToStage(result.unlocked_next_stage.id)
                    }
                  }}
                >
                  {result.unlocked_next_stage ? `Sang Stage ${stageNumber + 1}` : 'Về lộ trình'}
                </button>
              ) : (
                <button
                  type="button"
                  className="st-bt go"
                  onClick={() => {
                    onClose()
                    if (onOpenSmartReview) {
                      onOpenSmartReview()
                    } else {
                      const firstWeak = result.recommended_lessons[0]
                      if (firstWeak) onOpenLesson(firstWeak.id, firstWeak.title)
                    }
                  }}
                >
                  Luyện lại phần chưa vững
                </button>
              )}
            </div>
          </>
        )}

        {/* SCREEN 4: REVIEW (Xem lại bài làm) */}
        {phase === 'review' && result && (
          <>
            <div className="st-tabs2">
              <button
                type="button"
                className={`st-t${reviewTab === 'all' ? ' on' : ''}`}
                onClick={() => { setReviewTab('all'); setReviewIndex(0) }}
              >
                Tất cả {result.items.length}
              </button>
              <button
                type="button"
                className={`st-t${reviewTab === 'wrong' ? ' on' : ''}`}
                onClick={() => { setReviewTab('wrong'); setReviewIndex(0) }}
              >
                Sai {result.items.filter((i) => !i.is_correct).length}
              </button>
              <button
                type="button"
                className={`st-t${reviewTab === 'flagged' ? ' on' : ''}`}
                onClick={() => { setReviewTab('flagged'); setReviewIndex(0) }}
              >
                Đánh dấu {flaggedIds.size}
              </button>
            </div>

            {currentReview ? (
              <div className="st-ct st-q">
                <div className="st-mr">
                  <span
                    className="st-chp"
                    style={{
                      background: SKILL_META[currentReview.item.skill]?.color ?? '#a78bfa',
                      color: '#14203a',
                    }}
                  >
                    {(SKILL_META[currentReview.item.skill]?.label ?? currentReview.item.skill).toUpperCase()}
                  </span>
                  <span className="st-chp" style={{ background: '#ffd23f', color: '#14203a' }}>
                    {formatTopicTierShort(currentReview.item.cefr_level)}
                  </span>
                  <span className={currentReview.item.is_correct ? 'st-good' : 'st-bad'}>
                    Câu {currentReview.number} · {currentReview.item.is_correct ? 'Đúng' : 'Sai'}
                  </span>
                </div>

                <div className="st-qt">{currentReview.item.question_text}</div>

                {currentReview.item.options && currentReview.item.options.length > 0 ? (
                  currentReview.item.options.map((opt, idx) => {
                    const isPicked = currentReview.item.submitted_answer === String(opt.id)
                      || currentReview.item.submitted_label === opt.answer_text
                    const isRight = opt.is_correct
                    const cls = `st-op${isRight ? ' yes' : isPicked ? ' no' : ''}`
                    return (
                      <div key={opt.id} className={cls}>
                        <span className="st-ol">{String.fromCharCode(65 + idx)}</span>
                        <span>{opt.answer_text}</span>
                        {isRight && <em>Đáp án đúng</em>}
                        {!isRight && isPicked && <em>Bạn chọn</em>}
                      </div>
                    )
                  })
                ) : (
                  <div className="st-bx">
                    <div>Bạn nhập: <b>{currentReview.item.submitted_label || '(Bỏ trống)'}</b></div>
                    <div>Đáp án đúng: <b>{currentReview.item.correct_answer}</b></div>
                  </div>
                )}

                <div className="st-ex">
                  <b>Giải thích</b>
                  <p>{currentReview.item.explanation ?? 'Không có giải thích chi tiết.'}</p>
                  <div className="st-chs">
                    {currentReview.item.grammar_point && (
                      <span className="st-chp" style={{ background: 'var(--st-bg2)', color: 'var(--st-tx)' }}>
                        {currentReview.item.grammar_point}
                      </span>
                    )}
                    {currentReview.item.source_reference && (
                      <span className="st-chp" style={{ background: 'var(--st-bg2)', color: 'var(--st-tx)' }}>
                        {currentReview.item.source_reference}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="st-ct" style={{ alignItems: 'center', justifyContent: 'center' }}>
                <span className="st-mu st-s">Không có câu hỏi nào trong mục này.</span>
              </div>
            )}

            <div className="st-bar2">
              <button
                type="button"
                className="st-bt gh"
                disabled={reviewIndex <= 0}
                onClick={() => setReviewIndex((i) => Math.max(0, i - 1))}
              >
                <CaretLeft size={16} weight="bold" /> Câu trước
              </button>
              {matchedReviewLesson && (
                <button
                  type="button"
                  className="st-bt gh"
                  onClick={() => {
                    onClose()
                    onOpenLesson(matchedReviewLesson.id, matchedReviewLesson.title)
                  }}
                >
                  <BookOpen size={16} weight="bold" /> Ôn {matchedReviewLesson.title.slice(0, 18)}
                </button>
              )}
              <button
                type="button"
                className="st-bt go"
                disabled={reviewIndex >= reviewFiltered.length - 1}
                onClick={() => setReviewIndex((i) => Math.min(reviewFiltered.length - 1, i + 1))}
              >
                Câu sau <CaretRight size={16} weight="bold" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
