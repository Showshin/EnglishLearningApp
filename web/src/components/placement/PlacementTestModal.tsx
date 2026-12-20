import { useEffect, useRef, useState } from 'react'
import { CaretLeft, Check, LockOpen, SpeakerHigh, Trophy } from '@phosphor-icons/react'
import { useTheme } from '../../theme'
import { speakText, stopSpeaking } from '../../utils/speech'
import { formatTopicTierFull, formatTopicTierShort } from '../../utils/topicLabels'
import {
  finishPlacementTestApi,
  startPlacementTestApi,
  submitPlacementAnswerApi,
} from '../../services/adaptiveService'
import type {
  FinishPlacementResponse,
  PlacementPartMeta,
  PlacementQuestionView,
  QuestionSkill,
} from '../../types/adaptive'
import '../lesson/stage-test.css'

interface PlacementTestModalProps {
  onClose: () => void
  onCompleted: (targetStageId?: number | null) => void
}

const SKILL_META: Record<QuestionSkill, { label: string; color: string }> = {
  vocabulary: { label: 'Từ vựng', color: '#19b6f0' },
  grammar: { label: 'Ngữ pháp', color: '#a78bfa' },
  reading: { label: 'Đọc hiểu', color: '#38c98a' },
  listening: { label: 'Nghe hiểu', color: '#f59e0b' },
  writing: { label: 'Viết câu', color: '#14b8a6' },
  speaking: { label: 'Nói', color: '#ec4899' },
}

const FORMAT_VI: Record<string, string> = {
  multiple_choice: 'Trắc nghiệm',
  fill_choice: 'Điền từ',
  word_order: 'Sắp xếp câu',
  listen_choice: 'Nghe & chọn',
  listening: 'Nghe & ghép câu',
  translate: 'Dịch câu',
  fill_blank: 'Điền đáp án',
}

const PART_STEPS = [
  { part: 1, label: '1. Từ vựng' },
  { part: 2, label: '2. Ngữ pháp' },
  { part: 3, label: '3. Nghe hiểu' },
  { part: 4, label: '4. Đọc & Viết' },
]

export function PlacementTestModal({ onClose, onCompleted }: PlacementTestModalProps) {
  const { isDark } = useTheme()
  const [phase, setPhase] = useState<'loading' | 'testing' | 'result'>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [attemptId, setAttemptId] = useState<number | null>(null)
  const [currentIndex, setCurrentIndex] = useState(1)
  const [maxQuestions, setMaxQuestions] = useState(20)
  const [partMeta, setPartMeta] = useState<PlacementPartMeta | null>(null)
  const [question, setQuestion] = useState<PlacementQuestionView | null>(null)
  const [selectedOptId, setSelectedOptId] = useState<number | null>(null)
  const [selectedWordIds, setSelectedWordIds] = useState<number[]>([])
  const [textInput, setTextInput] = useState('')
  const [result, setResult] = useState<FinishPlacementResponse | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    let active = true
    startPlacementTestApi()
      .then((started) => {
        if (!active) return
        setAttemptId(started.attempt_id)
        setCurrentIndex(started.current_index)
        setMaxQuestions(started.max_questions)
        setPartMeta(started.part_meta)
        setQuestion(started.question)
        setPhase('testing')
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Không khởi tạo được bài kiểm tra đầu vào.')
      })
    return () => {
      active = false
      stopSpeaking()
    }
  }, [])

  function resetQuestionInputs() {
    setSelectedOptId(null)
    setSelectedWordIds([])
    setTextInput('')
    stopSpeaking()
  }

  function getComposedAnswer(): string {
    if (!question) return ''
    if (['multiple_choice', 'fill_choice', 'listen_choice'].includes(question.question_type)) {
      return selectedOptId !== null ? String(selectedOptId) : ''
    }
    if ((question.question_type === 'word_order' || question.question_type === 'listening') && question.word_bank.length > 0) {
      return selectedWordIds.map((idx) => question.word_bank[idx]).join(' ').trim()
    }
    return textInput.trim()
  }

  async function handleSubmitAndAdvance() {
    if (!attemptId || !question) return
    const answer = getComposedAnswer()
    if (!answer) return
    setBusy(true)
    setError(null)
    try {
      const res = await submitPlacementAnswerApi(attemptId, question.id, answer)
      if (res.ready_to_finish || !res.next_question) {
        const finalRes = await finishPlacementTestApi(attemptId)
        setResult(finalRes)
        setPhase('result')
        return
      }
      setQuestion(res.next_question)
      setPartMeta(res.next_part_meta)
      setCurrentIndex(res.answered_count + 1)
      resetQuestionInputs()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được câu trả lời.')
    } finally {
      setBusy(false)
    }
  }

  function playListeningCue() {
    if (!question) return
    if (question.audio_url && audioRef.current) {
      audioRef.current.currentTime = 0
      void audioRef.current.play().catch(() => {
        void speakText(question.question_text, 'en')
      })
      return
    }
    void speakText(question.question_text, 'en')
  }

  const isOptionType = question
    ? ['multiple_choice', 'fill_choice', 'listen_choice'].includes(question.question_type)
    : false
  const isWordBankType = question
    ? (question.question_type === 'word_order' || question.question_type === 'listening') && question.word_bank.length > 0
    : false
  const isListening = question
    ? question.question_type === 'listen_choice' || question.question_type === 'listening'
    : false

  return (
    <div
      className={`st-backdrop st-scope ${isDark ? 'st-theme-dark' : 'st-theme-light'}`}
      role="dialog"
      aria-modal="true"
      aria-label="Kiểm tra xếp lớp"
    >
      <div className="st-scr" style={{ width: 'min(720px, 100%)' }}>
        <div className="st-tb">
          <button type="button" className="st-bk" onClick={onClose} aria-label="Quay lại">
            <CaretLeft size={18} weight="bold" />
          </button>
          <b>
            {phase === 'result' ? 'Kết quả xếp lớp' : 'Kiểm tra đầu vào'}
          </b>
          {phase === 'testing' && (
            <span className="st-rv">
              Câu {currentIndex}/{maxQuestions}
            </span>
          )}
        </div>

        {error && <div className="st-alert" role="alert">{error}</div>}

        {phase === 'loading' && (
          <div className="st-ct" style={{ alignItems: 'center', justifyContent: 'center', minHeight: 260 }}>
            <span className="st-mu st-s">Đang chuẩn bị bài kiểm tra…</span>
          </div>
        )}

        {phase === 'testing' && question && (
          <>
            <div className="st-pgw" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="st-chs" style={{ width: '100%' }}>
                {PART_STEPS.map((s) => {
                  const curPart = partMeta?.part ?? 1
                  const done = s.part < curPart
                  const active = s.part === curPart
                  return (
                    <span
                      key={s.part}
                      className="st-chp"
                      style={{
                        fontSize: 12,
                        background: done ? '#38c98a' : active ? '#ffd23f' : 'var(--st-p2)',
                        color: done || active ? '#14203a' : 'var(--st-mu)',
                      }}
                    >
                      {done ? '✓ ' : ''}{s.label}
                    </span>
                  )
                })}
              </div>
              <div className="st-pb">
                <i
                  className={currentIndex >= maxQuestions ? 'is-full' : undefined}
                  style={{ width: `${Math.round((currentIndex / maxQuestions) * 100)}%` }}
                />
              </div>
              <b>
                {partMeta ? `Bài ${partMeta.part}/4 · Câu ${partMeta.part_question_index}/${partMeta.part_total}` : `Câu ${currentIndex}/${maxQuestions}`}
              </b>
            </div>

            <div className="st-ct st-q">
              <div className="st-mr">
                <span
                  className="st-chp"
                  style={{
                    background: SKILL_META[question.skill]?.color ?? '#19b6f0',
                    color: '#14203a',
                  }}
                >
                  {(SKILL_META[question.skill]?.label ?? question.skill).toUpperCase()}
                </span>
                <span className="st-chp" style={{ background: 'var(--st-p2)', color: 'var(--st-tx)' }}>
                  {FORMAT_VI[question.question_type] ?? question.question_type}
                </span>
              </div>

              {isListening && (
                <div>
                  {question.audio_url && <audio ref={audioRef} src={question.audio_url} preload="auto" />}
                  <button type="button" className="st-bt gh" style={{ height: 38 }} onClick={playListeningCue}>
                    <SpeakerHigh size={16} weight="bold" />
                    Nghe đoạn audio
                  </button>
                </div>
              )}

              <div className="st-qt">{question.question_text}</div>

              {isOptionType && question.answers.map((opt, idx) => {
                const selected = selectedOptId === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={busy}
                    className={`st-op${selected ? ' on' : ''}`}
                    onClick={() => setSelectedOptId(opt.id)}
                  >
                    <span className="st-ol">{String.fromCharCode(65 + idx)}</span>
                    <span>{opt.answer_text}</span>
                  </button>
                )
              })}

              {isWordBankType && (
                <div className="st-bx">
                  <div className="st-chs" style={{ minHeight: 36, marginBottom: 8 }}>
                    {selectedWordIds.length === 0 && (
                      <span className="st-mu st-s">Chọn các từ bên dưới để ghép thành câu đúng…</span>
                    )}
                    {selectedWordIds.map((idx, pos) => (
                      <button
                        key={`${idx}-${pos}`}
                        type="button"
                        disabled={busy}
                        className="st-chp st-chp-btn"
                        style={{ background: '#ffd23f', color: '#14203a' }}
                        onClick={() => setSelectedWordIds((prev) => prev.filter((_, i) => i !== pos))}
                      >
                        {question.word_bank[idx]}
                      </button>
                    ))}
                  </div>
                  <div className="st-chs">
                    {question.word_bank.map((word, idx) => {
                      const used = selectedWordIds.includes(idx)
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={busy || used}
                          className="st-chp st-chp-btn"
                          style={used ? { opacity: 0.35 } : undefined}
                          onClick={() => setSelectedWordIds((prev) => [...prev, idx])}
                        >
                          {word}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {!isOptionType && !isWordBankType && (
                <input
                  type="text"
                  className="st-text-input"
                  disabled={busy}
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Nhập câu trả lời bằng tiếng Anh…"
                />
              )}
            </div>

            <div className="st-bar2">
              <button type="button" className="st-bt gh" disabled={busy} onClick={onClose}>
                Thoát
              </button>
              <button
                type="button"
                className={`st-bt ${getComposedAnswer() ? 'go' : 'off'}`}
                disabled={busy || !getComposedAnswer()}
                onClick={handleSubmitAndAdvance}
              >
                {busy
                  ? (currentIndex >= maxQuestions ? 'Đang xếp chặng…' : 'Đang chuyển câu…')
                  : (currentIndex >= maxQuestions ? 'Nộp bài & Xếp chặng' : 'Câu tiếp theo')}
              </button>
            </div>
          </>
        )}

        {phase === 'result' && result && (
          <>
            <div className="st-ct c">
              <div className="st-hero ok">
                <span className="st-tr">
                  <Trophy size={32} weight="bold" />
                </span>
                <div>
                  <div className="st-big">{formatTopicTierFull(result.assigned_cefr)}</div>
                  <div className="st-mu st-s">
                    {result.correct_count}/{result.total_questions} câu đúng ({result.overall_accuracy_pct}%)
                    {result.skipped_stage_ids.length > 0 && ` · Đưa xe vượt qua ${result.skipped_stage_ids.length} chủ đề nền`}
                  </div>
                </div>
                <div
                  className="st-ring"
                  style={{ background: `conic-gradient(#38c98a ${result.overall_accuracy_pct}%, var(--st-p2) 0)` }}
                >
                  <i>
                    <b>{result.overall_accuracy_pct}%</b>
                    <span>{formatTopicTierShort(result.assigned_cefr).split(' · ')[0]}</span>
                  </i>
                </div>
              </div>

              <div className="st-cd">{result.ai_summary}</div>

              {result.target_stage && (
                <div className="st-unl">
                  <span className="st-ui"><LockOpen size={20} weight="bold" /></span>
                  <div>
                    <b>Xe của bạn đã tới: {result.target_stage.title}</b>
                    <span>{result.target_stage.can_do_vi ?? 'Bạn có thể bắt đầu học ngay.'}</span>
                  </div>
                </div>
              )}

              <div className="st-bx">
                <div className="st-bxt">Điểm theo kỹ năng</div>
                {result.skill_breakdown.map((bucket) => (
                  <div key={bucket.skill} className="st-sk">
                    <div className="st-skl">
                      <span>{SKILL_META[bucket.skill]?.label ?? bucket.skill}</span>
                      <b className={bucket.accuracy_pct < 70 ? 'wk' : ''}>{bucket.accuracy_pct}%</b>
                    </div>
                    <div className="st-sbr">
                      <i
                        className={bucket.accuracy_pct >= 100 ? 'is-full' : undefined}
                        style={{
                          width: `${Math.min(100, bucket.accuracy_pct)}%`,
                          background: bucket.accuracy_pct < 70 ? '#ff5a5f' : (SKILL_META[bucket.skill]?.color ?? '#19b6f0'),
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="st-bar2">
              <button type="button" className="st-bt gh" onClick={onClose}>
                Đóng
              </button>
              <button
                type="button"
                className="st-bt go"
                onClick={() => {
                  onCompleted(result.target_stage?.id ?? null)
                  onClose()
                }}
              >
                <Check size={16} weight="bold" />
                Tới chặng của tôi
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
