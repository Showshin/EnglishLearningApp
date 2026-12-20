import {
  ChartBar,
  Exam,
  Flag,
  GridFour,
  Robot,
  SignOut,
  Storefront,
  Sword,
  UsersThree,
  VideoCamera,
} from '@phosphor-icons/react'
import { useAuth } from '../context/AuthContext'
import { Avatar } from '../components/Avatar'
import { useI18n } from '../i18n'
import { AdminLessonsPanel } from '../components/admin/AdminLessonsPanel'
import { AdminStageTestsPanel } from '../components/admin/AdminStageTestsPanel'
import { AdminPlacementPanel } from '../components/admin/AdminPlacementPanel'
import { AdminVideoPanel } from '../components/admin/AdminVideoPanel'
import { AdminShopPanel } from '../components/admin/AdminShopPanel'
import { AdminArenaPanel } from '../components/admin/AdminArenaPanel'
import { AdminUsersPanel } from '../components/admin/AdminUsersPanel'
import logoUrl from '../assets/logo.png'
import { AdminOverview } from './AdminOverview'
import { AdminStats } from './AdminStats'

import { adminPath, type AdminViewId } from './adminRoute'
import { interceptLink, navigate } from '../utils/browserNavigation'

export type { AdminViewId } from './adminRoute'

export function AdminLayout({ view, onLogoutDone }: { view: AdminViewId; onLogoutDone: () => void }) {
  const { t, lang } = useI18n()
  const vi = lang === 'vi'
  const { user, logout } = useAuth()
  const setView = (next: AdminViewId) => navigate(adminPath(next))

  const items: Array<{ id: AdminViewId; label: string; short: string; icon: typeof GridFour }> = [
    { id: 'overview', label: t.consoleNavOverview, short: t.consoleNavOverview, icon: GridFour },
    { id: 'content', label: t.consoleNavContent, short: vi ? 'Nội dung' : 'Content', icon: Flag },
    { id: 'stage-tests', label: vi ? 'Kiểm tra chặng' : 'Stage Tests', short: vi ? 'Kiểm tra' : 'Tests', icon: Exam },
    { id: 'placement', label: vi ? 'Đầu vào & AI' : 'Placement & AI', short: vi ? 'Đầu vào' : 'Placement', icon: Robot },
    { id: 'videos', label: t.consoleNavVideos, short: 'Video', icon: VideoCamera },
    { id: 'shop', label: vi ? 'Cửa hàng' : 'Shop', short: 'Shop', icon: Storefront },
    { id: 'arena', label: vi ? 'Đấu trường' : 'Arena', short: 'Arena', icon: Sword },
    { id: 'users', label: vi ? 'Người dùng' : 'Users', short: vi ? 'Người dùng' : 'Users', icon: UsersThree },
    { id: 'stats', label: t.consoleNavStats, short: t.consoleNavStats, icon: ChartBar },
  ]

  const today = new Date().toLocaleDateString(vi ? 'vi-VN' : 'en-GB', { weekday: 'long', day: '2-digit', month: '2-digit' })
  const todayLabel = today.charAt(0).toUpperCase() + today.slice(1)

  function handleLogout() {
    logout()
    onLogoutDone()
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sider" aria-label={t.consoleTitle}>
        <div className="admin-sider-brand">
          <img src={logoUrl} alt="Engorace" />
          <div className="admin-sider-brand-text">
            <strong>Engorace</strong>
            <span>{t.consoleTitle}</span>
          </div>
        </div>

        <nav className="admin-sider-nav" aria-label={t.consoleTitle}>
          {items.map((item) => {
            const Icon = item.icon
            const active = view === item.id
            return (
              <a
                key={item.id}
                href={adminPath(item.id)}
                className={`admin-sider-link${active ? ' is-active' : ''}`}
                onClick={(event) => interceptLink(event, () => setView(item.id))}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </a>
            )
          })}
        </nav>

        <div className="admin-sider-foot">
          <div className="admin-sider-user">
            <Avatar src={user?.avatar_url} size={36} className="admin-sider-avatar" />
            <span className="admin-sider-user-copy">
              <strong>{user?.name}</strong>
              <small>{user?.email}</small>
            </span>
            <button
              type="button"
              className="admin-icon-btn"
              onClick={handleLogout}
              title={t.consoleLogout}
              aria-label={t.consoleLogout}
            >
              <SignOut size={17} />
            </button>
          </div>

          {/* Admins only manage — no link back to the learner UI. */}
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-topbar-copy">
            <h1>{items.find((i) => i.id === view)?.label}</h1>
            {view === 'overview' && <p>{t.consoleOverviewDesc}</p>}
          </div>
          <div className="admin-topbar-actions">
            <span className="admin-topbar-date">{todayLabel}</span>
            <span className="admin-role">{vi ? 'Quản trị viên' : 'Administrator'}</span>
            <button type="button" className="admin-btn" onClick={handleLogout}>
              <SignOut size={15} /> {t.consoleLogout}
            </button>
          </div>
        </header>

        <main className="admin-content">
          {view === 'overview' && <AdminOverview onNavigate={setView} />}
          {view === 'content' && <AdminLessonsPanel />}
          {view === 'stage-tests' && <AdminStageTestsPanel />}
          {view === 'placement' && <AdminPlacementPanel />}
          {view === 'videos' && (
            <div className="admin-card admin-panel-card">
              <AdminVideoPanel />
            </div>
          )}
          {view === 'shop' && (
            <div className="admin-card admin-panel-card">
              <AdminShopPanel />
            </div>
          )}
          {view === 'arena' && (
            <div className="admin-card admin-panel-card">
              <AdminArenaPanel />
            </div>
          )}
          {view === 'users' && (
            <div className="admin-card admin-panel-card">
              <AdminUsersPanel />
            </div>
          )}
          {view === 'stats' && <AdminStats />}
        </main>

        <nav className="admin-mobile-nav" aria-label={t.consoleTitle}>
          {items.map((item) => {
            const Icon = item.icon
            const active = view === item.id
            return (
              <a
                key={item.id}
                href={adminPath(item.id)}
                className={active ? 'is-active' : ''}
                onClick={(event) => interceptLink(event, () => setView(item.id))}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={20} />
                <span>{item.short}</span>
              </a>
            )
          })}
        </nav>
      </div>

      {/* The admin dialogs render fixed; keep the panels' card frame */}
    </div>
  )
}

export function AdminNoAccess({ onLogout }: { onLogout: () => void }) {
  const { t } = useI18n()
  return (
    <div className="admin-login">
      <div className="admin-login-card" role="alert">
        <div className="admin-login-head">
          <img src={logoUrl} alt="Engorace" />
          <h1>{t.consoleNoAccessTitle}</h1>
          <p>{t.consoleNoAccessDesc}</p>
        </div>
        <div className="admin-login-body">
          <button type="button" className="admin-btn is-primary" onClick={onLogout} style={{ justifyContent: 'center' }}>
            <SignOut size={15} /> {t.consoleLogout}
          </button>
        </div>
      </div>
    </div>
  )
}
