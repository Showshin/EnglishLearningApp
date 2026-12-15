import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowClockwise,
  ChartBar,
  CheckCircle,
  Copy,
  DownloadSimple,
  PencilSimple,
  Plus,
  Trash,
  UploadSimple,
  WarningCircle,
} from '@phosphor-icons/react'
import {
  createAdminBankQuestionApi,
  createAdminStageTestApi,
  deleteAdminBankQuestionApi,
  deleteAdminStageTestApi,
  duplicateAdminStageTestApi,
  getAdminContentApi,
  getAdminStageTestAnalyticsApi,
  importAdminBankQuestionsApi,
  listAdminStageQuestionBankApi,
  listAdminStageTestsApi,
  publishAdminStageTestApi,
  unpublishAdminStageTestApi,
  updateAdminBankQuestionApi,
  updateAdminStageTestApi,
} from '../../services/adminService'
import { authStorage } from '../../services/authStorage'
import { ApiError } from '../../services/apiClient'
import {
  CEFR_LEVELS,
  COGNITIVE_LEVELS,
  QUESTION_SKILLS,
  type AdminBankQuestion,
  type AdminBankQuestionPayload,
  type CefrLevel,
  type AdminStage,
  type AdminStageTest,
  type AdminStageTestAnalytics,
  type AdminStageTestPayload,
  type CognitiveLevel,
  type QuestionSkill,
} from '../../types/admin'
import { AdminDialog } from './AdminDialog'
import { useAdminConfirm } from './useAdminConfirm'

const FLAG_LABELS: Record<string, { label: string; color: string }> = {
  too_easy: { label: 'Quá dễ (>92%)', color: '#0284c7' },
  too_hard: { label: 'Quá khó (<25%)', color: '#dc2626' },
  difficulty_mismatch: { label: 'Lệch độ khó khai báo', color: '#d97706' },
  low_discrimination: { label: 'Độ phân biệt thấp', color: '#7c3aed' },
}

const DEFAULT_TEST_FORM: AdminStageTestPayload = {
  stage_id: 1,
  title: '',
  description: '',
  pass_score: 75,
  min_lesson_completion_pct: 80,
  time_limit_minutes: 15,
  question_count: 10,
  shuffle_questions: true,
  shuffle_options: true,
  retake_cooldown_minutes: 5,
  blueprint: {
    skills: { vocabulary: 4, grammar: 4, reading: 2 },
    difficulties: { easy: 3, medium: 5, hard: 2 },
  },
}

function emptyQuestionForm(cefr: CefrLevel = 'A1'): AdminBankQuestionPayload {
  return {
    question_text: '',
    question_type: 'multiple_choice',
    explanation: '',
    cefr_level: cefr,
    skill: 'vocabulary',
    topic: '',
    grammar_point: '',
    difficulty_level: 2,
    cognitive_level: 'understand',
    source_reference: `Oxford 3000 – ${cefr}`,
    is_for_final_test: true,
    answers: [
      { answer_text: '', is_correct: true },
      { answer_text: '', is_correct: false },
      { answer_text: '', is_correct: false },
      { answer_text: '', is_correct: false },
    ],
  }
}

export function AdminStageTestsPanel() {
  const { confirm, confirmation } = useAdminConfirm()
  const [tab, setTab] = useState<'tests' | 'bank'>('tests')
  const [stages, setStages] = useState<AdminStage[]>([])
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  // Stage Tests tab state
  const [tests, setTests] = useState<AdminStageTest[]>([])
  const [testsTotal, setTestsTotal] = useState(0)
  const [testsLoading, setTestsLoading] = useState(true)
  const [filterStageId, setFilterStageId] = useState<number | ''>('')
  const [filterStatus, setFilterStatus] = useState<'all' | 'published' | 'draft' | 'archived'>('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const [testModal, setTestModal] = useState<{ mode: 'create' | 'edit'; id?: number; form: AdminStageTestPayload } | null>(null)
  const [analyticsModal, setAnalyticsModal] = useState<AdminStageTestAnalytics | null>(null)

  // Question Bank tab state
  const [bankStageId, setBankStageId] = useState<number>(1)
  const [bankSkill, setBankSkill] = useState<string>('')
  const [bankDiff, setBankDiff] = useState<string>('')
  const [bankFinalOnly, setBankFinalOnly] = useState<boolean>(true)
  const [bankSearch, setBankSearch] = useState('')
  const [bankQuestions, setBankQuestions] = useState<AdminBankQuestion[]>([])
  const [bankLoading, setBankLoading] = useState(false)
  const [questionModal, setQuestionModal] = useState<{ mode: 'create' | 'edit'; id?: number; form: AdminBankQuestionPayload } | null>(null)
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [importJsonText, setImportJsonText] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getAdminContentApi()
      .then((loaded) => {
        setStages(loaded)
        if (loaded[0]) setBankStageId((cur) => loaded.some((s) => s.id === cur) ? cur : loaded[0].id)
      })
      .catch(() => { /* handled via empty state */ })
  }, [])

  const loadTests = useCallback(() => {
    setTestsLoading(true)
    listAdminStageTestsApi({
      stageId: filterStageId === '' ? undefined : filterStageId,
      status: filterStatus,
      search: search.trim() || undefined,
      page,
      pageSize: 12,
    })
      .then((res) => {
        setTests(res.items)
        setTestsTotal(res.total)
        setTestsLoading(false)
      })
      .catch((err: unknown) => {
        setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Không tải được danh sách bài kiểm tra.' })
        setTestsLoading(false)
      })
  }, [filterStageId, filterStatus, search, page])

  useEffect(() => { loadTests() }, [loadTests])

  const loadBank = useCallback(() => {
    if (!bankStageId) return
    setBankLoading(true)
    listAdminStageQuestionBankApi(bankStageId, {
      skill: bankSkill || undefined,
      difficultyLevel: bankDiff ? Number(bankDiff) : undefined,
      isForFinalTest: bankFinalOnly ? true : undefined,
      search: bankSearch.trim() || undefined,
    })
      .then((loaded) => {
        setBankQuestions(loaded)
        setBankLoading(false)
      })
      .catch((err: unknown) => {
        setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Không tải được ngân hàng câu hỏi.' })
        setBankLoading(false)
      })
  }, [bankStageId, bankSkill, bankDiff, bankFinalOnly, bankSearch])

  useEffect(() => {
    if (tab === 'bank') loadBank()
  }, [tab, loadBank])

  function formatError(err: unknown): string {
    if (err instanceof ApiError && err.errors?.length) {
      return `${err.message}: ${err.errors.join(' | ')}`
    }
    return err instanceof Error ? err.message : 'Đã xảy ra lỗi.'
  }

  async function handleSaveTest(e: FormEvent) {
    e.preventDefault()
    if (!testModal) return
    setBusy(true)
    try {
      if (testModal.mode === 'create') {
        await createAdminStageTestApi(testModal.form)
        setNotice({ tone: 'ok', text: 'Đã tạo bài kiểm tra mới (bản nháp).' })
      } else if (testModal.id) {
        await updateAdminStageTestApi(testModal.id, testModal.form)
        setNotice({ tone: 'ok', text: 'Đã cập nhật bài kiểm tra.' })
      }
      setTestModal(null)
      loadTests()
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function handlePublishToggle(test: AdminStageTest) {
    setBusy(true)
    try {
      if (test.is_published) {
        await unpublishAdminStageTestApi(test.id)
        setNotice({ tone: 'ok', text: `Đã chuyển "${test.title}" về bản nháp.` })
      } else {
        await publishAdminStageTestApi(test.id)
        setNotice({ tone: 'ok', text: `Đã xuất bản "${test.title}".` })
      }
      loadTests()
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function handleDuplicate(test: AdminStageTest) {
    setBusy(true)
    try {
      await duplicateAdminStageTestApi(test.id)
      setNotice({ tone: 'ok', text: `Đã nhân bản "${test.title}".` })
      loadTests()
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteTest(test: AdminStageTest) {
    const ok = await confirm(
      test.attempt_count > 0
        ? `Bài "${test.title}" đã có ${test.attempt_count} lượt thi nên sẽ được lưu trữ (soft delete) để bảo toàn lịch sử.`
        : `Xóa vĩnh viễn bài kiểm tra "${test.title}"?`,
      test.attempt_count > 0 ? 'Lưu trữ' : 'Xóa',
    )
    if (!ok) return
    setBusy(true)
    try {
      const res = await deleteAdminStageTestApi(test.id)
      setNotice({ tone: 'ok', text: res.archived ? 'Đã lưu trữ bài kiểm tra (giữ lịch sử thi).' : 'Đã xóa bài kiểm tra.' })
      loadTests()
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function handleOpenAnalytics(test: AdminStageTest) {
    setBusy(true)
    try {
      const data = await getAdminStageTestAnalyticsApi(test.id)
      setAnalyticsModal(data)
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveQuestion(e: FormEvent) {
    e.preventDefault()
    if (!questionModal) return
    setBusy(true)
    try {
      if (questionModal.mode === 'create') {
        await createAdminBankQuestionApi(bankStageId, questionModal.form)
        setNotice({ tone: 'ok', text: 'Đã thêm câu hỏi vào ngân hàng chặng.' })
      } else if (questionModal.id) {
        await updateAdminBankQuestionApi(questionModal.id, questionModal.form)
        setNotice({ tone: 'ok', text: 'Đã cập nhật câu hỏi.' })
      }
      setQuestionModal(null)
      loadBank()
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteQuestion(q: AdminBankQuestion) {
    const ok = await confirm(
      `Nếu câu hỏi #${q.id} đã xuất hiện trong lượt thi của người học, hệ thống sẽ lưu trữ thay vì xóa cứng.`,
      'Xác nhận',
    )
    if (!ok) return
    setBusy(true)
    try {
      const res = await deleteAdminBankQuestionApi(q.id)
      setNotice({ tone: 'ok', text: res.archived ? 'Đã lưu trữ câu hỏi.' : 'Đã xóa câu hỏi.' })
      loadBank()
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function handleImportJson() {
    setBusy(true)
    try {
      const parsed = JSON.parse(importJsonText) as unknown
      const list = Array.isArray(parsed) ? parsed : (parsed as { questions?: unknown[] })?.questions
      if (!Array.isArray(list)) throw new Error('JSON phải là mảng câu hỏi hoặc object chứa mảng "questions".')
      const res = await importAdminBankQuestionsApi(bankStageId, list)
      setNotice({
        tone: res.errors.length > 0 ? 'error' : 'ok',
        text: `Đã nhập ${res.imported} câu hỏi. Lỗi: ${res.errors.length}.`,
      })
      setImportModalOpen(false)
      setImportJsonText('')
      loadBank()
    } catch (err) {
      setNotice({ tone: 'error', text: formatError(err) })
    } finally {
      setBusy(false)
    }
  }

  async function handleExport(format: 'csv' | 'json') {
    const token = authStorage.getToken()
    const res = await fetch(`/api/admin/stages/${bankStageId}/question-bank/export?format=${format}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) {
      setNotice({ tone: 'error', text: 'Không thể xuất file ngân hàng câu hỏi.' })
      return
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `stage-${bankStageId}-questions.${format}`
    a.click()
    URL.revokeObjectURL(url)
  }

  const totalPages = Math.max(1, Math.ceil(testsTotal / 12))

  return (
    <div className="admin-card admin-panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`admin-btn${tab === 'tests' ? ' admin-btn-primary' : ''}`}
            onClick={() => setTab('tests')}
          >
            Bài kiểm tra cuối chặng ({testsTotal})
          </button>
          <button
            type="button"
            className={`admin-btn${tab === 'bank' ? ' admin-btn-primary' : ''}`}
            onClick={() => setTab('bank')}
          >
            Ngân hàng câu hỏi CEFR
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          {tab === 'tests' ? (
            <>
              <button type="button" className="admin-btn" onClick={loadTests} disabled={busy}>
                <ArrowClockwise size={15} /> Làm mới
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={() => setTestModal({
                  mode: 'create',
                  form: { ...DEFAULT_TEST_FORM, stage_id: stages[0]?.id ?? 1 },
                })}
              >
                <Plus size={15} /> Tạo bài kiểm tra
              </button>
            </>
          ) : (
            <>
              <button type="button" className="admin-btn" onClick={() => setImportModalOpen(true)}>
                <UploadSimple size={15} /> Import JSON
              </button>
              <button type="button" className="admin-btn" onClick={() => void handleExport('csv')}>
                <DownloadSimple size={15} /> Export CSV
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={() => {
                  const stageIdx = Math.max(0, stages.findIndex((s) => s.id === bankStageId))
                  const cefr = CEFR_LEVELS[Math.min(CEFR_LEVELS.length - 1, stageIdx)] ?? 'A1'
                  setQuestionModal({ mode: 'create', form: emptyQuestionForm(cefr) })
                }}
              >
                <Plus size={15} /> Thêm câu hỏi
              </button>
            </>
          )}
        </div>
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

      {tab === 'tests' && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <select
              className="admin-input"
              style={{ maxWidth: 220 }}
              value={filterStageId}
              onChange={(e) => { setFilterStageId(e.target.value ? Number(e.target.value) : ''); setPage(1) }}
            >
              <option value="">Tất cả chặng</option>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>

            <select
              className="admin-input"
              style={{ maxWidth: 160 }}
              value={filterStatus}
              onChange={(e) => { setFilterStatus(e.target.value as typeof filterStatus); setPage(1) }}
            >
              <option value="all">Đang hoạt động</option>
              <option value="published">Đã xuất bản</option>
              <option value="draft">Bản nháp</option>
              <option value="archived">Đã lưu trữ</option>
            </select>

            <input
              type="search"
              className="admin-input"
              style={{ flex: 1, minWidth: 200 }}
              placeholder="Tìm theo tên bài kiểm tra…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            />
          </div>

          {testsLoading ? (
            <p>Đang tải danh sách bài kiểm tra…</p>
          ) : tests.length === 0 ? (
            <p>Chưa có bài kiểm tra nào khớp bộ lọc.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: 10 }}>Bài kiểm tra</th>
                    <th style={{ textAlign: 'left', padding: 10 }}>Chặng / CEFR</th>
                    <th style={{ textAlign: 'left', padding: 10 }}>Cấu hình</th>
                    <th style={{ textAlign: 'left', padding: 10 }}>Ngân hàng</th>
                    <th style={{ textAlign: 'left', padding: 10 }}>Trạng thái</th>
                    <th style={{ textAlign: 'right', padding: 10 }}>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {tests.map((test) => (
                    <tr key={test.id} style={{ borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                      <td style={{ padding: 10 }}>
                        <strong>{test.title}</strong>
                        <div style={{ fontSize: '0.8rem', opacity: 0.7 }}>{test.description}</div>
                      </td>
                      <td style={{ padding: 10 }}>
                        <span className="admin-badge">{test.stage_cefr_level}</span>{' '}
                        <span>{test.stage_title}</span>
                      </td>
                      <td style={{ padding: 10, fontSize: '0.85rem' }}>
                        {test.question_count} câu · {test.time_limit_minutes} phút · Đạt &ge;{test.pass_score}%<br />
                        <small>Mở khi học &ge;{test.min_lesson_completion_pct}% · Chờ {test.retake_cooldown_minutes}p</small>
                      </td>
                      <td style={{ padding: 10, fontSize: '0.85rem' }}>
                        <strong>{test.pool_count}</strong> câu<br />
                        <small>{test.attempt_count} lượt thi</small>
                      </td>
                      <td style={{ padding: 10 }}>
                        <span
                          style={{
                            padding: '3px 9px',
                            borderRadius: 999,
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            background: test.archived_at
                              ? 'rgba(100,116,139,0.16)'
                              : test.is_published
                                ? 'rgba(62,155,95,0.16)'
                                : 'rgba(217,119,6,0.16)',
                            color: test.archived_at ? '#475569' : test.is_published ? '#1b6b3a' : '#92400e',
                          }}
                        >
                          {test.archived_at ? 'Lưu trữ' : test.is_published ? 'Đã xuất bản' : 'Bản nháp'}
                        </span>
                      </td>
                      <td style={{ padding: 10, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button type="button" className="admin-icon-btn" title="Phân tích câu hỏi (Item Analysis)" onClick={() => void handleOpenAnalytics(test)}>
                          <ChartBar size={16} />
                        </button>
                        <button
                          type="button"
                          className="admin-icon-btn"
                          title="Chỉnh sửa"
                          onClick={() => setTestModal({
                            mode: 'edit',
                            id: test.id,
                            form: {
                              stage_id: test.stage_id,
                              title: test.title,
                              description: test.description ?? '',
                              pass_score: test.pass_score,
                              min_lesson_completion_pct: test.min_lesson_completion_pct,
                              time_limit_minutes: test.time_limit_minutes,
                              question_count: test.question_count,
                              shuffle_questions: test.shuffle_questions,
                              shuffle_options: test.shuffle_options,
                              retake_cooldown_minutes: test.retake_cooldown_minutes,
                              blueprint: test.blueprint,
                            },
                          })}
                        >
                          <PencilSimple size={16} />
                        </button>
                        <button type="button" className="admin-icon-btn" title="Nhân bản" onClick={() => void handleDuplicate(test)}>
                          <Copy size={16} />
                        </button>
                        <button type="button" className="admin-btn" style={{ marginLeft: 4, padding: '4px 10px', fontSize: '0.78rem' }} onClick={() => void handlePublishToggle(test)}>
                          {test.is_published ? 'Gỡ xuất bản' : 'Xuất bản'}
                        </button>
                        <button type="button" className="admin-icon-btn" title="Xóa / Lưu trữ" onClick={() => void handleDeleteTest(test)}>
                          <Trash size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, alignItems: 'center' }}>
              <button type="button" className="admin-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Trước</button>
              <span>Trang {page}/{totalPages}</span>
              <button type="button" className="admin-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Sau</button>
            </div>
          )}
        </>
      )}

      {tab === 'bank' && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <select
              className="admin-input"
              style={{ maxWidth: 240 }}
              value={bankStageId}
              onChange={(e) => setBankStageId(Number(e.target.value))}
            >
              {stages.map((s) => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>
            <select className="admin-input" style={{ maxWidth: 150 }} value={bankSkill} onChange={(e) => setBankSkill(e.target.value)}>
              <option value="">Mọi kỹ năng</option>
              {QUESTION_SKILLS.map((sk) => <option key={sk} value={sk}>{sk}</option>)}
            </select>
            <select className="admin-input" style={{ maxWidth: 140 }} value={bankDiff} onChange={(e) => setBankDiff(e.target.value)}>
              <option value="">Mọi độ khó</option>
              {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>Độ khó {d}/5</option>)}
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem' }}>
              <input type="checkbox" checked={bankFinalOnly} onChange={(e) => setBankFinalOnly(e.target.checked)} />
              Chỉ câu Final Test
            </label>
            <input
              type="search"
              className="admin-input"
              style={{ flex: 1, minWidth: 180 }}
              placeholder="Tìm nội dung, chủ đề, ngữ pháp…"
              value={bankSearch}
              onChange={(e) => setBankSearch(e.target.value)}
            />
          </div>

          {bankLoading ? (
            <p>Đang tải ngân hàng câu hỏi…</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <small>Hiển thị {bankQuestions.length} câu hỏi thuộc chặng đã chọn.</small>
              {bankQuestions.map((q) => (
                <div key={q.id} style={{ padding: 12, borderRadius: 12, border: '1px solid rgba(0,0,0,0.08)', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6, fontSize: '0.76rem' }}>
                      <span className="admin-badge">{q.cefr_level}</span>
                      <span className="admin-badge">{q.skill}</span>
                      <span className="admin-badge">Độ khó {q.difficulty_level}/5</span>
                      <span className="admin-badge">Bloom: {q.cognitive_level}</span>
                      {q.is_for_final_test && <span className="admin-badge" style={{ background: '#dcfce7', color: '#166534' }}>Final Test</span>}
                      {q.topic && <span style={{ opacity: 0.7 }}>· {q.topic}</span>}
                    </div>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>#{q.id}. {q.question_text}</div>
                    <div style={{ fontSize: '0.82rem', opacity: 0.85 }}>
                      Đáp án đúng: <strong>{q.answers.find((a) => a.is_correct)?.answer_text ?? '—'}</strong>
                      {q.source_reference && <> · Nguồn: <em>{q.source_reference}</em></>}
                    </div>
                    {q.explanation && <div style={{ fontSize: '0.8rem', opacity: 0.75, marginTop: 4 }}>{q.explanation}</div>}
                  </div>
                  <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }}>
                    <button
                      type="button"
                      className="admin-icon-btn"
                      title="Sửa câu hỏi"
                      onClick={() => setQuestionModal({
                        mode: 'edit',
                        id: q.id,
                        form: {
                          lesson_id: q.lesson_id,
                          question_text: q.question_text,
                          question_type: q.question_type as AdminBankQuestionPayload['question_type'],
                          explanation: q.explanation ?? '',
                          cefr_level: q.cefr_level,
                          skill: q.skill,
                          topic: q.topic ?? '',
                          grammar_point: q.grammar_point ?? '',
                          difficulty_level: q.difficulty_level,
                          cognitive_level: q.cognitive_level,
                          source_reference: q.source_reference ?? '',
                          is_for_final_test: q.is_for_final_test,
                          answers: q.answers.map((a) => ({ answer_text: a.answer_text, is_correct: a.is_correct })),
                        },
                      })}
                    >
                      <PencilSimple size={16} />
                    </button>
                    <button type="button" className="admin-icon-btn" title="Xóa / Lưu trữ" onClick={() => void handleDeleteQuestion(q)}>
                      <Trash size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {testModal && (
        <AdminDialog
          open
          title={testModal.mode === 'create' ? 'Tạo bài kiểm tra cuối chặng' : 'Chỉnh sửa bài kiểm tra'}
          onClose={() => setTestModal(null)}
        >
          <form onSubmit={(e) => void handleSaveTest(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {testModal.mode === 'create' && (
              <label className="admin-field">
                <span>Chặng</span>
                <select
                  className="admin-input"
                  value={testModal.form.stage_id ?? 1}
                  onChange={(e) => setTestModal({ ...testModal, form: { ...testModal.form, stage_id: Number(e.target.value) } })}
                >
                  {stages.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                </select>
              </label>
            )}
            <label className="admin-field">
              <span>Tiêu đề</span>
              <input
                className="admin-input"
                required
                value={testModal.form.title}
                onChange={(e) => setTestModal({ ...testModal, form: { ...testModal.form, title: e.target.value } })}
              />
            </label>
            <label className="admin-field">
              <span>Mô tả</span>
              <textarea
                className="admin-input"
                rows={2}
                value={testModal.form.description ?? ''}
                onChange={(e) => setTestModal({ ...testModal, form: { ...testModal.form, description: e.target.value } })}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              <label className="admin-field">
                <span>Điểm đạt (%)</span>
                <input
                  type="number" min={50} max={100} className="admin-input"
                  value={testModal.form.pass_score}
                  onChange={(e) => setTestModal({ ...testModal, form: { ...testModal.form, pass_score: Number(e.target.value) } })}
                />
              </label>
              <label className="admin-field">
                <span>Tối thiểu % bài học</span>
                <input
                  type="number" min={0} max={100} className="admin-input"
                  value={testModal.form.min_lesson_completion_pct}
                  onChange={(e) => setTestModal({ ...testModal, form: { ...testModal.form, min_lesson_completion_pct: Number(e.target.value) } })}
                />
              </label>
              <label className="admin-field">
                <span>Số câu mỗi lượt</span>
                <input
                  type="number" min={1} max={100} className="admin-input"
                  value={testModal.form.question_count}
                  onChange={(e) => setTestModal({ ...testModal, form: { ...testModal.form, question_count: Number(e.target.value) } })}
                />
              </label>
              <label className="admin-field">
                <span>Thời gian (phút)</span>
                <input
                  type="number" min={1} max={180} className="admin-input"
                  value={testModal.form.time_limit_minutes}
                  onChange={(e) => setTestModal({ ...testModal, form: { ...testModal.form, time_limit_minutes: Number(e.target.value) } })}
                />
              </label>
              <label className="admin-field">
                <span>Cooldown thi lại (phút)</span>
                <input
                  type="number" min={0} max={1440} className="admin-input"
                  value={testModal.form.retake_cooldown_minutes}
                  onChange={(e) => setTestModal({ ...testModal, form: { ...testModal.form, retake_cooldown_minutes: Number(e.target.value) } })}
                />
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <label className="admin-field">
                <span>Blueprint: Từ vựng</span>
                <input
                  type="number" min={0} className="admin-input"
                  value={testModal.form.blueprint.skills.vocabulary ?? 0}
                  onChange={(e) => setTestModal({
                    ...testModal,
                    form: { ...testModal.form, blueprint: { ...testModal.form.blueprint, skills: { ...testModal.form.blueprint.skills, vocabulary: Number(e.target.value) } } },
                  })}
                />
              </label>
              <label className="admin-field">
                <span>Blueprint: Ngữ pháp</span>
                <input
                  type="number" min={0} className="admin-input"
                  value={testModal.form.blueprint.skills.grammar ?? 0}
                  onChange={(e) => setTestModal({
                    ...testModal,
                    form: { ...testModal.form, blueprint: { ...testModal.form.blueprint, skills: { ...testModal.form.blueprint.skills, grammar: Number(e.target.value) } } },
                  })}
                />
              </label>
              <label className="admin-field">
                <span>Blueprint: Đọc hiểu</span>
                <input
                  type="number" min={0} className="admin-input"
                  value={testModal.form.blueprint.skills.reading ?? 0}
                  onChange={(e) => setTestModal({
                    ...testModal,
                    form: { ...testModal.form, blueprint: { ...testModal.form.blueprint, skills: { ...testModal.form.blueprint.skills, reading: Number(e.target.value) } } },
                  })}
                />
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button type="button" className="admin-btn" onClick={() => setTestModal(null)}>Hủy</button>
              <button type="submit" className="admin-btn admin-btn-primary" disabled={busy}>Lưu</button>
            </div>
          </form>
        </AdminDialog>
      )}

      {questionModal && (
        <AdminDialog
          open
          title={questionModal.mode === 'create' ? 'Thêm câu hỏi chuẩn CEFR' : `Chỉnh sửa câu hỏi #${questionModal.id}`}
          onClose={() => setQuestionModal(null)}
        >
          <form onSubmit={(e) => void handleSaveQuestion(e)} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label className="admin-field">
              <span>Nội dung câu hỏi</span>
              <textarea
                className="admin-input" rows={2} required
                value={questionModal.form.question_text}
                onChange={(e) => setQuestionModal({ ...questionModal, form: { ...questionModal.form, question_text: e.target.value } })}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <label className="admin-field">
                <span>CEFR</span>
                <select
                  className="admin-input"
                  value={questionModal.form.cefr_level}
                  onChange={(e) => setQuestionModal({ ...questionModal, form: { ...questionModal.form, cefr_level: e.target.value as CefrLevel } })}
                >
                  {CEFR_LEVELS.map((lv) => <option key={lv} value={lv}>{lv}</option>)}
                </select>
              </label>
              <label className="admin-field">
                <span>Kỹ năng</span>
                <select
                  className="admin-input"
                  value={questionModal.form.skill}
                  onChange={(e) => setQuestionModal({ ...questionModal, form: { ...questionModal.form, skill: e.target.value as QuestionSkill } })}
                >
                  {QUESTION_SKILLS.map((sk) => <option key={sk} value={sk}>{sk}</option>)}
                </select>
              </label>
              <label className="admin-field">
                <span>Độ khó (1–5)</span>
                <input
                  type="number" min={1} max={5} className="admin-input"
                  value={questionModal.form.difficulty_level}
                  onChange={(e) => setQuestionModal({ ...questionModal, form: { ...questionModal.form, difficulty_level: Number(e.target.value) } })}
                />
              </label>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
              <label className="admin-field">
                <span>Bloom Cognitive Level</span>
                <select
                  className="admin-input"
                  value={questionModal.form.cognitive_level}
                  onChange={(e) => setQuestionModal({ ...questionModal, form: { ...questionModal.form, cognitive_level: e.target.value as CognitiveLevel } })}
                >
                  {COGNITIVE_LEVELS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="admin-field">
                <span>Chủ đề (Topic)</span>
                <input
                  className="admin-input"
                  value={questionModal.form.topic ?? ''}
                  onChange={(e) => setQuestionModal({ ...questionModal, form: { ...questionModal.form, topic: e.target.value } })}
                />
              </label>
            </div>
            <label className="admin-field">
              <span>Nguồn tham chiếu (Oxford 3000 / EGP / CEFR...)</span>
              <input
                className="admin-input"
                value={questionModal.form.source_reference ?? ''}
                onChange={(e) => setQuestionModal({ ...questionModal, form: { ...questionModal.form, source_reference: e.target.value } })}
              />
            </label>
            <label className="admin-field">
              <span>Giải thích (bắt buộc)</span>
              <textarea
                className="admin-input" rows={2} required
                value={questionModal.form.explanation}
                onChange={(e) => setQuestionModal({ ...questionModal, form: { ...questionModal.form, explanation: e.target.value } })}
              />
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontWeight: 600, fontSize: '0.85rem' }}>Đáp án (chọn 1 đáp án đúng)</span>
              {questionModal.form.answers.map((ans, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="radio"
                    name="correct_answer"
                    checked={ans.is_correct}
                    onChange={() => setQuestionModal({
                      ...questionModal,
                      form: {
                        ...questionModal.form,
                        answers: questionModal.form.answers.map((a, i) => ({ ...a, is_correct: i === idx })),
                      },
                    })}
                  />
                  <input
                    className="admin-input"
                    required
                    placeholder={`Lựa chọn ${idx + 1}`}
                    value={ans.answer_text}
                    onChange={(e) => setQuestionModal({
                      ...questionModal,
                      form: {
                        ...questionModal.form,
                        answers: questionModal.form.answers.map((a, i) => (i === idx ? { ...a, answer_text: e.target.value } : a)),
                      },
                    })}
                  />
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button type="button" className="admin-btn" onClick={() => setQuestionModal(null)}>Hủy</button>
              <button type="submit" className="admin-btn admin-btn-primary" disabled={busy}>Lưu câu hỏi</button>
            </div>
          </form>
        </AdminDialog>
      )}

      {analyticsModal && (
        <AdminDialog
          open
          title={`Phân tích câu hỏi (Item Analysis) — ${analyticsModal.title}`}
          onClose={() => setAnalyticsModal(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(0,0,0,0.04)' }}>
                <small>Tổng lượt thi</small>
                <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>{analyticsModal.total_attempts}</div>
              </div>
              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(0,0,0,0.04)' }}>
                <small>Tỉ lệ đạt</small>
                <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>{analyticsModal.pass_rate_pct}%</div>
              </div>
              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(0,0,0,0.04)' }}>
                <small>Điểm trung bình</small>
                <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>{analyticsModal.avg_score ?? '—'}%</div>
              </div>
              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(220,38,38,0.06)' }}>
                <small>Tổng lượt trả lời sai</small>
                <div style={{ fontSize: '1.2rem', fontWeight: 700, color: '#dc2626' }}>
                  {analyticsModal.total_wrong_answers}
                </div>
              </div>
              <div style={{ padding: 10, borderRadius: 10, background: 'rgba(0,0,0,0.04)' }}>
                <small>Câu bị gắn cờ</small>
                <div style={{ fontSize: '1.2rem', fontWeight: 700, color: analyticsModal.flagged_count > 0 ? '#dc2626' : '#166534' }}>
                  {analyticsModal.flagged_count}
                </div>
              </div>
            </div>

            {analyticsModal.daily_wrong_stats.length > 0 && (
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: 6 }}>
                  Thống kê số câu sai theo ngày &amp; câu hỏi bị sai
                </div>
                <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid rgba(0,0,0,0.08)', borderRadius: 8 }}>
                  <table className="admin-table" style={{ width: '100%', fontSize: '0.82rem' }}>
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left', padding: 6 }}>Ngày</th>
                        <th style={{ textAlign: 'center', padding: 6 }}>Lượt thi</th>
                        <th style={{ textAlign: 'center', padding: 6 }}>Câu sai / Tổng</th>
                        <th style={{ textAlign: 'center', padding: 6 }}>% sai</th>
                        <th style={{ textAlign: 'left', padding: 6 }}>Các câu hỏi bị sai trong ngày</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analyticsModal.daily_wrong_stats.map((day) => (
                        <tr key={day.date} style={{ borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                          <td style={{ padding: 6, whiteSpace: 'nowrap', fontWeight: 600 }}>{day.date}</td>
                          <td style={{ textAlign: 'center', padding: 6 }}>{day.attempts}</td>
                          <td style={{ textAlign: 'center', padding: 6, color: day.wrong_answers > 0 ? '#dc2626' : '#166534', fontWeight: 700 }}>
                            {day.wrong_answers} / {day.total_answers}
                          </td>
                          <td style={{ textAlign: 'center', padding: 6 }}>{day.wrong_rate_pct}%</td>
                          <td style={{ padding: 6 }}>
                            {day.wrong_questions.length === 0 ? (
                              <span style={{ color: '#166534' }}>Không có câu sai</span>
                            ) : (
                              day.wrong_questions.map((wq) => (
                                <span
                                  key={wq.question_id}
                                  title={wq.question_text}
                                  style={{
                                    display: 'inline-block',
                                    marginRight: 4,
                                    marginBottom: 3,
                                    padding: '2px 7px',
                                    borderRadius: 6,
                                    fontSize: '0.74rem',
                                    background: 'rgba(220,38,38,0.1)',
                                    color: '#991b1b',
                                    fontWeight: 600,
                                  }}
                                >
                                  #{wq.question_id} ({wq.wrong_count} lần sai)
                                </span>
                              ))
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div style={{ maxHeight: 300, overflowY: 'auto' }}>
              <table className="admin-table" style={{ width: '100%', fontSize: '0.84rem' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: 6 }}>Câu hỏi</th>
                    <th style={{ textAlign: 'center', padding: 6 }}>Độ khó</th>
                    <th style={{ textAlign: 'center', padding: 6 }}>Lượt</th>
                    <th style={{ textAlign: 'center', padding: 6 }}>Số lần sai</th>
                    <th style={{ textAlign: 'center', padding: 6 }}>Tỉ lệ đúng</th>
                    <th style={{ textAlign: 'center', padding: 6 }}>Sai gần nhất</th>
                    <th style={{ textAlign: 'left', padding: 6 }}>Cảnh báo</th>
                  </tr>
                </thead>
                <tbody>
                  {analyticsModal.items.map((item) => (
                    <tr key={item.question_id} style={{ borderTop: '1px solid rgba(0,0,0,0.06)' }}>
                      <td style={{ padding: 6 }}>#{item.question_id}. {item.question_text.slice(0, 72)}…</td>
                      <td style={{ textAlign: 'center', padding: 6 }}>{item.declared_difficulty}/5</td>
                      <td style={{ textAlign: 'center', padding: 6 }}>{item.attempts}</td>
                      <td style={{ textAlign: 'center', padding: 6, color: item.wrong_count > 0 ? '#dc2626' : '#166534', fontWeight: 700 }}>
                        {item.wrong_count} ({item.wrong_rate_pct}%)
                      </td>
                      <td style={{ textAlign: 'center', padding: 6 }}><strong>{item.correct_rate_pct}%</strong></td>
                      <td style={{ textAlign: 'center', padding: 6, whiteSpace: 'nowrap', fontSize: '0.78rem' }}>
                        {item.last_wrong_at ? new Date(item.last_wrong_at).toLocaleDateString('vi-VN') : '—'}
                      </td>
                      <td style={{ padding: 6 }}>
                        {item.flags.length === 0 ? 'Ổn định' : item.flags.map((f) => (
                          <span
                            key={f}
                            style={{
                              display: 'inline-block',
                              marginRight: 4,
                              padding: '2px 7px',
                              borderRadius: 6,
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              color: '#fff',
                              background: FLAG_LABELS[f]?.color ?? '#64748b',
                            }}
                          >
                            {FLAG_LABELS[f]?.label ?? f}
                          </span>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </AdminDialog>
      )}

      {importModalOpen && (
        <AdminDialog open title="Import câu hỏi JSON vào ngân hàng chặng" onClose={() => setImportModalOpen(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <small>Dán mảng JSON câu hỏi (gồm question_text, skill, cefr_level, difficulty_level, cognitive_level, explanation, answers).</small>
            <textarea
              className="admin-input"
              rows={8}
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              placeholder='[{"question_text": "...", "skill": "vocabulary", "cefr_level": "A1", "difficulty_level": 2, "cognitive_level": "understand", "explanation": "...", "answers": [{"answer_text": "A", "is_correct": true}, {"answer_text": "B", "is_correct": false}]}]'
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="admin-btn" onClick={() => setImportModalOpen(false)}>Hủy</button>
              <button type="button" className="admin-btn admin-btn-primary" disabled={busy || !importJsonText.trim()} onClick={() => void handleImportJson()}>
                Import
              </button>
            </div>
          </div>
        </AdminDialog>
      )}

      {confirmation}
    </div>
  )
}
