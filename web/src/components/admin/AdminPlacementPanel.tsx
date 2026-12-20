import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowClockwise,
  CheckCircle,
  Cpu,
  FloppyDisk,
  Play,
  WarningCircle,
} from '@phosphor-icons/react'
import {
  getAdminMlStatusApi,
  getAdminPlacementOverviewApi,
  listAdminPlacementQuestionsApi,
  retrainAdminMlApi,
  toggleAdminPlacementQuestionApi,
  updateAdminMlPolicyApi,
  updateAdminPlacementConfigApi,
  type AdaptivePolicyConfig,
  type AdminMlStatus,
  type AdminPlacementOverview,
  type AdminPlacementQuestionItem,
  type MlRetrainReport,
} from '../../services/adminPlacementService'
import { ApiError } from '../../services/apiClient'
import type { CefrLevel, PlacementConfig } from '../../types/adaptive'

const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

const SKILL_LABEL: Record<string, string> = {
  vocabulary: 'Từ vựng',
  grammar: 'Ngữ pháp',
  listening: 'Nghe hiểu',
  reading: 'Đọc hiểu',
  writing: 'Viết',
  reading_writing: 'Đọc & Viết',
}

const QUESTION_TYPE_LABEL: Record<string, string> = {
  multiple_choice: 'Trắc nghiệm',
  fill_choice: 'Điền từ chọn',
  fill_blank: 'Điền khuyết',
  word_order: 'Sắp xếp câu',
  translate: 'Dịch câu',
  listen_choice: 'Nghe chọn đáp án',
  listening: 'Nghe viết',
}

function formatError(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error) return err.message
  return 'Có lỗi xảy ra. Vui lòng thử lại.'
}

function coverageTone(placementCount: number): { bg: string; color: string } {
  if (placementCount >= 5) return { bg: 'rgba(22, 163, 74, 0.14)', color: '#15803d' }
  if (placementCount >= 2) return { bg: 'rgba(217, 119, 6, 0.15)', color: '#92400e' }
  return { bg: 'rgba(220, 38, 38, 0.13)', color: '#b91c1c' }
}

export function AdminPlacementPanel() {
  const [tab, setTab] = useState<'overview' | 'questions' | 'ml'>('overview')
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  // Tab 1: Overview & Config
  const [overview, setOverview] = useState<AdminPlacementOverview | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(true)
  const [form, setForm] = useState<PlacementConfig | null>(null)
  const [savingConfig, setSavingConfig] = useState(false)

  // Tab 2: Question Bank Flagging
  const [qCefr, setQCefr] = useState<CefrLevel | ''>('')
  const [qSkill, setQSkill] = useState<string>('')
  const [qPlacementOnly, setQPlacementOnly] = useState<'all' | 'true' | 'false'>('all')
  const [qSearch, setQSearch] = useState('')
  const [qPage, setQPage] = useState(1)
  const [questions, setQuestions] = useState<AdminPlacementQuestionItem[]>([])
  const [questionsTotal, setQuestionsTotal] = useState(0)
  const [questionsLoading, setQuestionsLoading] = useState(false)
  const [togglingId, setTogglingId] = useState<number | null>(null)

  // Tab 3: Self-hosted ML Models (BKT & HLR)
  const [mlStatus, setMlStatus] = useState<AdminMlStatus | null>(null)
  const [mlLoading, setMlLoading] = useState(false)
  const [retraining, setRetraining] = useState(false)
  const [lastReport, setLastReport] = useState<MlRetrainReport | null>(null)
  const [policyForm, setPolicyForm] = useState<AdaptivePolicyConfig | null>(null)
  const [savingPolicy, setSavingPolicy] = useState(false)

  const loadOverview = useCallback(() => {
    setOverviewLoading(true)
    getAdminPlacementOverviewApi()
      .then((data) => {
        setOverview(data)
        setForm(data.config)
        setOverviewLoading(false)
      })
      .catch((err) => {
        setNotice({ tone: 'error', text: formatError(err) })
        setOverviewLoading(false)
      })
  }, [])

  useEffect(() => {
    loadOverview()
  }, [loadOverview])

  const loadQuestions = useCallback(() => {
    setQuestionsLoading(true)
    listAdminPlacementQuestionsApi({
      cefr: qCefr,
      skill: qSkill || undefined,
      placementOnly: qPlacementOnly,
      q: qSearch,
      page: qPage,
      pageSize: 20,
    })
      .then((res) => {
        setQuestions(res.items)
        setQuestionsTotal(res.total)
        setQuestionsLoading(false)
      })
      .catch((err) => {
        setNotice({ tone: 'error', text: formatError(err) })
        setQuestionsLoading(false)
      })
  }, [qCefr, qSkill, qPlacementOnly, qSearch, qPage])

  const loadMlStatus = useCallback(() => {
    setMlLoading(true)
    getAdminMlStatusApi()
      .then((data) => {
        setMlStatus(data)
        setPolicyForm(data.weights.policy)
        if (data.last_retrain) setLastReport(data.last_retrain)
        setMlLoading(false)
      })
      .catch((err) => {
        setNotice({ tone: 'error', text: formatError(err) })
        setMlLoading(false)
      })
  }, [])

  async function handleSavePolicy(event: FormEvent) {
    event.preventDefault()
    if (!policyForm) return
    setSavingPolicy(true)
    setNotice(null)
    try {
      const updated = await updateAdminMlPolicyApi(policyForm)
      setMlStatus((prev) => (prev ? { ...prev, weights: updated } : prev))
      setPolicyForm(updated.policy)
      setNotice({
        tone: 'ok',
        text: 'Đã lưu ngưỡng rơi rớt kiến thức (HLR) & 3 mức yếu và nạp nóng vào RAM ngay lập tức.',
      })
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setSavingPolicy(false)
    }
  }

  useEffect(() => {
    if (tab === 'questions') loadQuestions()
    if (tab === 'ml') loadMlStatus()
  }, [tab, loadQuestions, loadMlStatus])

  async function handleRetrainMl() {
    setRetraining(true)
    setNotice(null)
    try {
      const report = await retrainAdminMlApi()
      setLastReport(report)
      setMlStatus((prev) => (prev ? { ...prev, weights: report.weights, last_retrain: report } : prev))
      setNotice({
        tone: 'ok',
        text: `Đã huấn luyện lại mô hình BKT & HLR và nạp nóng vào RAM (${report.duration_ms}ms · ${report.dataset_size} mẫu · ${report.engine === 'python_script' ? 'Python' : 'Node.js'}).`,
      })
      loadMlStatus()
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setRetraining(false)
    }
  }

  async function handleSaveConfig(event: FormEvent) {
    event.preventDefault()
    if (!form) return
    setSavingConfig(true)
    setNotice(null)
    try {
      const updated = await updateAdminPlacementConfigApi({
        enabled: form.enabled,
        auto_prompt_on_register: form.auto_prompt_on_register,
        standard_name: form.standard_name,
        vocab_count: form.vocab_count,
        grammar_count: form.grammar_count,
        listening_count: form.listening_count,
        reading_writing_count: form.reading_writing_count,
        pass_threshold_pct: form.pass_threshold_pct,
        min_skills_passed: form.min_skills_passed,
      })
      setForm(updated)
      setOverview((prev) => (prev ? { ...prev, config: updated } : prev))
      setNotice({ tone: 'ok', text: 'Đã lưu cấu hình đánh giá đầu vào CEFR.' })
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setSavingConfig(false)
    }
  }

  async function handleToggleQuestion(item: AdminPlacementQuestionItem) {
    setTogglingId(item.id)
    setNotice(null)
    try {
      const updated = await toggleAdminPlacementQuestionApi(item.id, !item.is_for_placement)
      setQuestions((prev) =>
        prev.map((q) => (q.id === updated.id ? { ...q, is_for_placement: updated.is_for_placement } : q)),
      )
      loadOverview()
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setTogglingId(null)
    }
  }

  function jumpToBankFilter(cefr: CefrLevel, skillGroup: string) {
    setQCefr(cefr)
    setQSkill(skillGroup)
    setQPlacementOnly('all')
    setQPage(1)
    setTab('questions')
  }

  const totalPlacementQuestions = form
    ? form.vocab_count + form.grammar_count + form.listening_count + form.reading_writing_count
    : 20

  const totalQuestionPages = Math.max(1, Math.ceil(questionsTotal / 20))
  const maxDist = overview ? Math.max(1, ...CEFR_LEVELS.map((l) => overview.distribution[l] || 0)) : 1

  return (
    <div className="admin-card admin-panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className={`admin-btn${tab === 'overview' ? ' admin-btn-primary' : ''}`}
            onClick={() => setTab('overview')}
          >
            Cấu hình &amp; Ma trận chuẩn CEFR
          </button>
          <button
            type="button"
            className={`admin-btn${tab === 'questions' ? ' admin-btn-primary' : ''}`}
            onClick={() => setTab('questions')}
          >
            Ngân hàng câu hỏi đầu vào
          </button>
          <button
            type="button"
            className={`admin-btn${tab === 'ml' ? ' admin-btn-primary' : ''}`}
            onClick={() => setTab('ml')}
          >
            <Cpu size={15} /> Mô hình AI (BKT &amp; HLR)
          </button>
        </div>

        <button
          type="button"
          className="admin-btn"
          onClick={() => {
            loadOverview()
            if (tab === 'questions') loadQuestions()
            if (tab === 'ml') loadMlStatus()
          }}
        >
          <ArrowClockwise size={15} /> Làm mới
        </button>
      </div>

      {notice && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 10,
            background: notice.tone === 'ok' ? 'rgba(62,155,95,0.12)' : 'rgba(229,72,77,0.12)',
            color: notice.tone === 'ok' ? '#1b6b3a' : '#b71c1c',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: '0.9rem',
          }}
        >
          {notice.tone === 'ok' ? <CheckCircle size={18} /> : <WarningCircle size={18} />}
          <span>{notice.text}</span>
        </div>
      )}

      {tab === 'overview' && (
        overviewLoading || !overview || !form ? (
          <p>Đang tải dữ liệu đánh giá đầu vào…</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* KPI Strip */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
              <div style={{ padding: 14, borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', background: 'rgba(15,23,42,0.02)' }}>
                <div style={{ fontSize: '0.78rem', opacity: 0.72, fontWeight: 600 }}>Lượt hoàn thành đầu vào</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800, marginTop: 4 }}>{overview.stats.total_completed}</div>
                <div style={{ fontSize: '0.76rem', opacity: 0.65 }}>Tổng {overview.stats.total_attempts} lượt bắt đầu</div>
              </div>
              <div style={{ padding: 14, borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', background: 'rgba(15,23,42,0.02)' }}>
                <div style={{ fontSize: '0.78rem', opacity: 0.72, fontWeight: 600 }}>Độ chính xác TB bài đầu vào</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800, marginTop: 4 }}>{overview.stats.avg_accuracy_pct}%</div>
                <div style={{ fontSize: '0.76rem', opacity: 0.65 }}>Tính trên 200 lượt gần nhất</div>
              </div>
              <div style={{ padding: 14, borderRadius: 12, border: '1px solid rgba(15,23,42,0.1)', background: 'rgba(15,23,42,0.02)' }}>
                <div style={{ fontSize: '0.78rem', opacity: 0.72, fontWeight: 600 }}>Tỷ lệ đậu Kiểm tra chặng sau xếp lớp</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <span style={{ fontSize: '1.5rem', fontWeight: 800 }}>
                    {overview.stats.post_placement_stage_pass_rate_pct !== null
                      ? `${overview.stats.post_placement_stage_pass_rate_pct}%`
                      : '—'}
                  </span>
                  {(() => {
                    const rate = overview.stats.post_placement_stage_pass_rate_pct
                    const tone = rate === null
                      ? { bg: 'rgba(100,116,139,0.14)', color: '#475569', label: 'Chờ dữ liệu' }
                      : rate >= 70 && rate <= 92
                        ? { bg: 'rgba(22,163,74,0.14)', color: '#15803d', label: 'Chuẩn khớp CEFR' }
                        : rate < 70
                          ? { bg: 'rgba(220,38,38,0.13)', color: '#b91c1c', label: 'Xếp hơi cao' }
                          : { bg: 'rgba(217,119,6,0.15)', color: '#92400e', label: 'Xếp hơi thấp' }
                    return (
                      <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, background: tone.bg, color: tone.color }}>
                        {tone.label}
                      </span>
                    )
                  })()}
                </div>
                <div style={{ fontSize: '0.76rem', opacity: 0.65 }}>
                  {overview.stats.post_placement_stage_tests} lượt thi cuối chặng (mục tiêu hiệu chuẩn 70–90%)
                </div>
              </div>
            </div>

            {/* Config Form */}
            <form
              onSubmit={handleSaveConfig}
              style={{
                padding: 16,
                borderRadius: 12,
                border: '1px solid rgba(15,23,42,0.1)',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1rem' }}>Chuẩn đánh giá đầu vào &amp; Luật xếp chặng</h3>
                  <p style={{ margin: '4px 0 0', fontSize: '0.84rem', opacity: 0.72 }}>
                    Bài đầu vào thi ẩn điểm từng câu ({totalPlacementQuestions} câu, 4 kỹ năng), áp dụng ngưỡng cân bằng kỹ năng (Cross-Skill Floor).
                  </p>
                </div>
                <button type="submit" className="admin-btn admin-btn-primary" disabled={savingConfig}>
                  <FloppyDisk size={15} /> {savingConfig ? 'Đang lưu…' : 'Lưu cấu hình'}
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.85rem', gridColumn: 'span 2' }}>
                  <strong>Tên chuẩn tham chiếu học thuật</strong>
                  <input
                    className="admin-input"
                    value={form.standard_name}
                    onChange={(e) => setForm({ ...form, standard_name: e.target.value })}
                    maxLength={120}
                    required
                  />
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', paddingTop: 18 }}>
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                  />
                  <span>Bật bài kiểm tra đầu vào</span>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', paddingTop: 18 }}>
                  <input
                    type="checkbox"
                    checked={form.auto_prompt_on_register}
                    onChange={(e) => setForm({ ...form, auto_prompt_on_register: e.target.checked })}
                  />
                  <span>Tự mở ngay sau khi đăng ký mới</span>
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                  <span>Phần 1: Từ vựng (câu)</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    className="admin-input"
                    value={form.vocab_count}
                    onChange={(e) => setForm({ ...form, vocab_count: Number(e.target.value) })}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                  <span>Phần 2: Ngữ pháp (câu)</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    className="admin-input"
                    value={form.grammar_count}
                    onChange={(e) => setForm({ ...form, grammar_count: Number(e.target.value) })}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                  <span>Phần 3: Nghe hiểu (câu)</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    className="admin-input"
                    value={form.listening_count}
                    onChange={(e) => setForm({ ...form, listening_count: Number(e.target.value) })}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                  <span>Phần 4: Đọc &amp; Viết (câu)</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    className="admin-input"
                    value={form.reading_writing_count}
                    onChange={(e) => setForm({ ...form, reading_writing_count: Number(e.target.value) })}
                  />
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                  <span>Ngưỡng đạt mỗi kỹ năng (%)</span>
                  <input
                    type="number"
                    min={40}
                    max={95}
                    className="admin-input"
                    value={form.pass_threshold_pct}
                    onChange={(e) => setForm({ ...form, pass_threshold_pct: Number(e.target.value) })}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                  <span>Số kỹ năng tối thiểu đạt chuẩn (1–4)</span>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    className="admin-input"
                    value={form.min_skills_passed}
                    onChange={(e) => setForm({ ...form, min_skills_passed: Number(e.target.value) })}
                  />
                </label>
              </div>
            </form>

            {/* Coverage Matrix 6 CEFR x 4 Skills */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: '1rem' }}>Ma trận phủ câu hỏi đầu vào (6 bậc CEFR × 4 kỹ năng)</h3>
                <span style={{ fontSize: '0.8rem', opacity: 0.7 }}>
                  Hiển thị: <strong>Câu đầu vào / Tổng ngân hàng</strong> · Nhấn vào ô để lọc ngân hàng câu hỏi
                </span>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', padding: 10 }}>Bậc CEFR</th>
                      <th style={{ textAlign: 'center', padding: 10 }}>Từ vựng</th>
                      <th style={{ textAlign: 'center', padding: 10 }}>Ngữ pháp</th>
                      <th style={{ textAlign: 'center', padding: 10 }}>Nghe hiểu</th>
                      <th style={{ textAlign: 'center', padding: 10 }}>Đọc &amp; Viết</th>
                      <th style={{ textAlign: 'right', padding: 10 }}>Tổng cộng</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.coverage_matrix.map((row) => {
                      const cells: Array<{ key: string; data: { placement_count: number; total_count: number } }> = [
                        { key: 'vocabulary', data: row.vocabulary },
                        { key: 'grammar', data: row.grammar },
                        { key: 'listening', data: row.listening },
                        { key: 'reading_writing', data: row.reading_writing },
                      ]
                      return (
                        <tr key={row.cefr} style={{ borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                          <td style={{ padding: 10 }}>
                            <span className="admin-badge">{row.cefr}</span>
                          </td>
                          {cells.map((cell) => {
                            const tone = coverageTone(cell.data.placement_count)
                            return (
                              <td key={cell.key} style={{ textAlign: 'center', padding: 8 }}>
                                <button
                                  type="button"
                                  onClick={() => jumpToBankFilter(row.cefr, cell.key)}
                                  style={{
                                    border: 'none',
                                    borderRadius: 8,
                                    padding: '5px 10px',
                                    background: tone.bg,
                                    color: tone.color,
                                    fontWeight: 700,
                                    fontSize: '0.84rem',
                                    cursor: 'pointer',
                                  }}
                                  title="Nhấn để quản lý câu hỏi đầu vào cho ô này"
                                >
                                  {cell.data.placement_count} / {cell.data.total_count}
                                </button>
                              </td>
                            )
                          })}
                          <td style={{ textAlign: 'right', padding: 10, fontSize: '0.86rem' }}>
                            <strong>{row.total_placement}</strong> / {row.total_bank}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* CEFR Placement Distribution */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>Phân bố kết quả xếp chặng của học viên</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 10 }}>
                {CEFR_LEVELS.map((lvl) => {
                  const count = overview.distribution[lvl] || 0
                  const pct = Math.round((count / maxDist) * 100)
                  return (
                    <div
                      key={lvl}
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        border: '1px solid rgba(15,23,42,0.1)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="admin-badge">{lvl}</span>
                        <strong>{count}</strong>
                      </div>
                      <div style={{ height: 6, borderRadius: 999, background: 'rgba(15,23,42,0.08)', overflow: 'hidden' }}>
                        <div style={{ width: `${count > 0 ? Math.max(10, pct) : 0}%`, height: '100%', background: '#0ea5e9' }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )
      )}

      {tab === 'questions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <select
              className="admin-input"
              style={{ maxWidth: 130 }}
              value={qCefr}
              onChange={(e) => { setQCefr(e.target.value as CefrLevel | ''); setQPage(1) }}
            >
              <option value="">Tất cả CEFR</option>
              {CEFR_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>{lvl}</option>
              ))}
            </select>

            <select
              className="admin-input"
              style={{ maxWidth: 170 }}
              value={qSkill}
              onChange={(e) => { setQSkill(e.target.value); setQPage(1) }}
            >
              <option value="">Tất cả kỹ năng</option>
              <option value="vocabulary">Từ vựng</option>
              <option value="grammar">Ngữ pháp</option>
              <option value="listening">Nghe hiểu</option>
              <option value="reading_writing">Đọc &amp; Viết</option>
            </select>

            <select
              className="admin-input"
              style={{ maxWidth: 190 }}
              value={qPlacementOnly}
              onChange={(e) => { setQPlacementOnly(e.target.value as 'all' | 'true' | 'false'); setQPage(1) }}
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="true">Chỉ câu dùng cho đầu vào</option>
              <option value="false">Chưa gắn đầu vào</option>
            </select>

            <input
              type="search"
              className="admin-input"
              style={{ flex: 1, minWidth: 200 }}
              placeholder="Tìm nội dung câu hỏi hoặc bài học…"
              value={qSearch}
              onChange={(e) => { setQSearch(e.target.value); setQPage(1) }}
            />
          </div>

          {questionsLoading ? (
            <p>Đang tải ngân hàng câu hỏi…</p>
          ) : questions.length === 0 ? (
            <p>Không tìm thấy câu hỏi phù hợp bộ lọc.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: 10 }}>Câu hỏi</th>
                    <th style={{ textAlign: 'left', padding: 10 }}>CEFR / Kỹ năng</th>
                    <th style={{ textAlign: 'left', padding: 10 }}>Chặng / Bài học</th>
                    <th style={{ textAlign: 'right', padding: 10 }}>Dùng cho đầu vào</th>
                  </tr>
                </thead>
                <tbody>
                  {questions.map((item) => (
                    <tr key={item.id} style={{ borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                      <td style={{ padding: 10, maxWidth: 420 }}>
                        <div style={{ fontWeight: 600 }}>{item.question_text}</div>
                        <small style={{ opacity: 0.7 }}>
                          #{item.id} · {QUESTION_TYPE_LABEL[item.question_type] ?? item.question_type} · Độ khó {item.difficulty_level}/5
                        </small>
                      </td>
                      <td style={{ padding: 10, whiteSpace: 'nowrap' }}>
                        <span className="admin-badge">{item.cefr_level}</span>{' '}
                        <span style={{ fontSize: '0.84rem' }}>{SKILL_LABEL[item.skill] ?? item.skill}</span>
                      </td>
                      <td style={{ padding: 10, fontSize: '0.84rem' }}>
                        <div>{item.stage_title}</div>
                        <small style={{ opacity: 0.7 }}>{item.lesson_title}</small>
                      </td>
                      <td style={{ padding: 10, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className={`admin-btn${item.is_for_placement ? ' admin-btn-primary' : ''}`}
                          disabled={togglingId === item.id}
                          onClick={() => void handleToggleQuestion(item)}
                        >
                          {item.is_for_placement ? 'Đã gắn đầu vào' : 'Chưa gắn'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
            <span>Tổng {questionsTotal} câu hỏi · Trang {qPage}/{totalQuestionPages}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="admin-btn" disabled={qPage <= 1} onClick={() => setQPage((p) => Math.max(1, p - 1))}>
                Trang trước
              </button>
              <button type="button" className="admin-btn" disabled={qPage >= totalQuestionPages} onClick={() => setQPage((p) => p + 1)}>
                Trang sau
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'ml' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem' }}>Quản trị &amp; Huấn luyện mô hình học máy (BKT &amp; HLR)</h3>
              <p style={{ margin: '4px 0 0', fontSize: '0.86rem', opacity: 0.78 }}>
                Bấm nút bên dưới để huấn luyện lại trọng số từ lịch sử học tập và nạp nóng trực tiếp vào RAM (không cần khởi động lại server).
              </p>
            </div>
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              disabled={retraining || mlLoading}
              onClick={() => void handleRetrainMl()}
            >
              <Play size={15} weight="fill" />{' '}
              {retraining ? 'Đang huấn luyện & nạp nóng…' : 'Huấn luyện lại & Nạp nóng RAM'}
            </button>
          </div>

          {mlLoading && !mlStatus ? (
            <p style={{ opacity: 0.7 }}>Đang tải trạng thái mô hình…</p>
          ) : mlStatus && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <div className="admin-card" style={{ padding: 14 }}>
                  <small style={{ opacity: 0.7 }}>Phiên bản trọng số (RAM)</small>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, marginTop: 4 }}>{mlStatus.weights.version}</div>
                  <small style={{ opacity: 0.65 }}>{new Date(mlStatus.weights.trained_at).toLocaleString('vi-VN')}</small>
                </div>
                <div className="admin-card" style={{ padding: 14 }}>
                  <small style={{ opacity: 0.7 }}>Lượt trả lời trong DB</small>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: 4 }}>
                    {mlStatus.db_stats.total_attempts.toLocaleString('vi-VN')}
                  </div>
                  <small style={{ opacity: 0.65 }}>
                    {mlStatus.db_stats.distinct_users} học viên (cần ≥ {mlStatus.db_stats.min_attempts_for_real_db} lượt)
                  </small>
                </div>
                <div className="admin-card" style={{ padding: 14 }}>
                  <small style={{ opacity: 0.7 }}>Quyết định thích nghi đã lưu</small>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: 4 }}>
                    {mlStatus.db_stats.total_decisions.toLocaleString('vi-VN')}
                  </div>
                  <small style={{ opacity: 0.65 }}>Bảng user_adaptive_decisions</small>
                </div>
              </div>

              {policyForm && (
                <form onSubmit={handleSavePolicy} className="admin-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '0.96rem' }}>Cấu hình ngưỡng % rơi rớt kiến thức (HLR) &amp; 3 mức yếu (9 slot / 3 bài)</h4>
                      <small style={{ opacity: 0.72 }}>
                        Chỉnh trực tiếp ngưỡng phát hiện quên (gắn nhãn Ôn lại) và 3 bậc phân bổ slot bù cho Top 3 kỹ năng yếu.
                      </small>
                    </div>
                    <button type="submit" className="admin-btn admin-btn-primary" disabled={savingPolicy}>
                      <FloppyDisk size={15} /> {savingPolicy ? 'Đang lưu…' : 'Lưu ngưỡng áp dụng ngay'}
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                      <strong>Rơi rớt kiến thức HLR (%)</strong>
                      <input
                        type="number"
                        min={10}
                        max={85}
                        className="admin-input"
                        value={policyForm.hlrReviewThresholdPct}
                        onChange={(e) => setPolicyForm({ ...policyForm, hlrReviewThresholdPct: Number(e.target.value) })}
                      />
                      <small style={{ opacity: 0.68 }}>Độ nhớ p tụt dưới mức này → kéo lên gắn tag ↺ ÔN LẠI</small>
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                      <strong>Bậc 1 · Hơi yếu (% sai tối thiểu)</strong>
                      <input
                        type="number"
                        min={5}
                        max={80}
                        className="admin-input"
                        value={policyForm.mildErrorPct}
                        onChange={(e) => setPolicyForm({ ...policyForm, mildErrorPct: Number(e.target.value) })}
                      />
                      <small style={{ opacity: 0.68 }}>Cấp +1 slot trong cả chu kỳ 3 bài (thêm vào 1 bài)</small>
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                      <strong>Bậc 2 · Yếu vừa (% sai từ)</strong>
                      <input
                        type="number"
                        min={10}
                        max={90}
                        className="admin-input"
                        value={policyForm.moderateErrorPct}
                        onChange={(e) => setPolicyForm({ ...policyForm, moderateErrorPct: Number(e.target.value) })}
                      />
                      <small style={{ opacity: 0.68 }}>Hoặc thiếu ≥ {policyForm.moderateGapPts}đ so với chỉ tiêu → +2 slot / 3 bài</small>
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                      <strong>Bậc 3 · Yếu nặng (% sai từ)</strong>
                      <input
                        type="number"
                        min={20}
                        max={95}
                        className="admin-input"
                        value={policyForm.severeErrorPct}
                        onChange={(e) => setPolicyForm({ ...policyForm, severeErrorPct: Number(e.target.value) })}
                      />
                      <small style={{ opacity: 0.68 }}>Hoặc thiếu &gt; {policyForm.severeGapPts}đ so với chỉ tiêu → +3 slot / 3 bài</small>
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                      <strong>Thiếu hụt Yếu vừa (điểm)</strong>
                      <input
                        type="number"
                        min={5}
                        max={50}
                        className="admin-input"
                        value={policyForm.moderateGapPts}
                        onChange={(e) => setPolicyForm({ ...policyForm, moderateGapPts: Number(e.target.value) })}
                      />
                      <small style={{ opacity: 0.68 }}>Điểm tụt dưới chỉ tiêu (VD 70% − điểm hiện tại)</small>
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.84rem' }}>
                      <strong>Thiếu hụt Yếu nặng (điểm)</strong>
                      <input
                        type="number"
                        min={10}
                        max={60}
                        className="admin-input"
                        value={policyForm.severeGapPts}
                        onChange={(e) => setPolicyForm({ ...policyForm, severeGapPts: Number(e.target.value) })}
                      />
                      <small style={{ opacity: 0.68 }}>Tụt sâu quá mức này → cấp tối đa 3 slot / 3 bài</small>
                    </label>
                  </div>
                </form>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
                <div className="admin-card" style={{ padding: 14 }}>
                  <h4 style={{ margin: '0 0 10px', fontSize: '0.95rem' }}>Trọng số BKT đang chạy trên RAM</h4>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--admin-border, #e2e8f0)' }}>
                        <th style={{ padding: '6px 4px' }}>Nhóm dạng bài</th>
                        <th style={{ padding: '6px 4px' }}>P(L0)</th>
                        <th style={{ padding: '6px 4px' }}>P(T)</th>
                        <th style={{ padding: '6px 4px' }}>P(G)</th>
                        <th style={{ padding: '6px 4px' }}>P(S)</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr style={{ borderBottom: '1px solid var(--admin-border, #f1f5f9)' }}>
                        <td style={{ padding: '7px 4px', fontWeight: 600 }}>Nhận biết (Trắc nghiệm)</td>
                        <td style={{ padding: '7px 4px' }}>{mlStatus.weights.bkt.recognition.pInit}</td>
                        <td style={{ padding: '7px 4px' }}>{mlStatus.weights.bkt.recognition.pLearn}</td>
                        <td style={{ padding: '7px 4px' }}>{mlStatus.weights.bkt.recognition.pGuess}</td>
                        <td style={{ padding: '7px 4px' }}>{mlStatus.weights.bkt.recognition.pSlip}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '7px 4px', fontWeight: 600 }}>Tự tạo (Dịch / Nói / Ghép)</td>
                        <td style={{ padding: '7px 4px' }}>{mlStatus.weights.bkt.production.pInit}</td>
                        <td style={{ padding: '7px 4px' }}>{mlStatus.weights.bkt.production.pLearn}</td>
                        <td style={{ padding: '7px 4px' }}>{mlStatus.weights.bkt.production.pGuess}</td>
                        <td style={{ padding: '7px 4px' }}>{mlStatus.weights.bkt.production.pSlip}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="admin-card" style={{ padding: 14 }}>
                  <h4 style={{ margin: '0 0 10px', fontSize: '0.95rem' }}>Trọng số HLR (Chống quên · p = 2^(-Δ/h))</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, fontSize: '0.84rem' }}>
                    <div><small style={{ opacity: 0.65 }}>Bias</small><div style={{ fontWeight: 700 }}>{mlStatus.weights.hlr.bias}</div></div>
                    <div><small style={{ opacity: 0.65 }}>Đúng (+)</small><div style={{ fontWeight: 700, color: '#15803d' }}>+{mlStatus.weights.hlr.right}</div></div>
                    <div><small style={{ opacity: 0.65 }}>Sai (-)</small><div style={{ fontWeight: 700, color: '#b91c1c' }}>{mlStatus.weights.hlr.wrong}</div></div>
                    <div><small style={{ opacity: 0.65 }}>Chậm</small><div style={{ fontWeight: 700 }}>{mlStatus.weights.hlr.slowRatio}</div></div>
                    <div><small style={{ opacity: 0.65 }}>Độ khó</small><div style={{ fontWeight: 700 }}>{mlStatus.weights.hlr.difficulty}</div></div>
                    <div><small style={{ opacity: 0.65 }}>Ngưỡng ôn</small><div style={{ fontWeight: 700 }}>{Math.round(mlStatus.weights.hlr.reviewThreshold * 100)}%</div></div>
                  </div>
                </div>
              </div>

              {lastReport && (
                <div className="admin-card" style={{ padding: 14 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <h4 style={{ margin: 0, fontSize: '0.95rem' }}>Kết quả đánh giá lần huấn luyện gần nhất (80/20)</h4>
                    <span className="admin-badge">
                      {lastReport.data_source === 'real_db' ? 'Dữ liệu DB thật' : 'Bộ dữ liệu chuẩn hóa'} · {lastReport.dataset_size.toLocaleString('vi-VN')} mẫu · {lastReport.duration_ms}ms
                    </span>
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--admin-border, #e2e8f0)' }}>
                        <th style={{ padding: '7px 6px' }}>Mô hình</th>
                        <th style={{ padding: '7px 6px' }}>ROC-AUC (cao hơn tốt)</th>
                        <th style={{ padding: '7px 6px' }}>Brier Score (thấp hơn tốt)</th>
                        <th style={{ padding: '7px 6px' }}>MAE (thấp hơn tốt)</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr style={{ borderBottom: '1px solid var(--admin-border, #f1f5f9)' }}>
                        <td style={{ padding: '7px 6px' }}>Baseline (% đúng thông thường)</td>
                        <td style={{ padding: '7px 6px' }}>{lastReport.metrics.baseline.roc_auc.toFixed(4)}</td>
                        <td style={{ padding: '7px 6px' }}>{lastReport.metrics.baseline.brier.toFixed(4)}</td>
                        <td style={{ padding: '7px 6px' }}>{lastReport.metrics.baseline.mae.toFixed(4)}</td>
                      </tr>
                      <tr style={{ borderBottom: '1px solid var(--admin-border, #f1f5f9)', fontWeight: 600 }}>
                        <td style={{ padding: '7px 6px' }}>BKT (Guess / Slip / Thời gian)</td>
                        <td style={{ padding: '7px 6px', color: '#15803d' }}>{lastReport.metrics.bkt.roc_auc.toFixed(4)}</td>
                        <td style={{ padding: '7px 6px', color: '#15803d' }}>{lastReport.metrics.bkt.brier.toFixed(4)}</td>
                        <td style={{ padding: '7px 6px', color: '#15803d' }}>{lastReport.metrics.bkt.mae.toFixed(4)}</td>
                      </tr>
                      {lastReport.metrics.hlr && (
                        <tr style={{ fontWeight: 600 }}>
                          <td style={{ padding: '7px 6px' }}>HLR (Duolingo Decay)</td>
                          <td style={{ padding: '7px 6px', color: '#0369a1' }}>{lastReport.metrics.hlr.roc_auc.toFixed(4)}</td>
                          <td style={{ padding: '7px 6px', color: '#0369a1' }}>{lastReport.metrics.hlr.brier.toFixed(4)}</td>
                          <td style={{ padding: '7px 6px', color: '#0369a1' }}>{lastReport.metrics.hlr.mae.toFixed(4)}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
