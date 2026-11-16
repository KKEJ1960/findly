import { useEffect, useState } from 'react'
import { Icon } from './components/icons'
import { call, getToken, logout, onSessionChange, type Overview } from './lib/api'
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'
import Plans from './pages/Plans'
import Pro from './pages/Pro'
import Reports from './pages/Reports'
import Revenue from './pages/Revenue'
import Tools from './pages/Tools'
import Users from './pages/Users'
import ui from './styles/ui.module.css'

export type Tab = 'dashboard' | 'plans' | 'users' | 'reports' | 'pro' | 'revenue' | 'tools'

const TABS: { id: Tab; label: string; icon: 'dashboard' | 'plans' | 'users' | 'reports' | 'tools' | 'pro' | 'money' }[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: 'dashboard' },
  { id: 'plans', label: 'Offres gratuites', icon: 'plans' },
  { id: 'users', label: 'Comptes', icon: 'users' },
  { id: 'reports', label: 'Signalements', icon: 'reports' },
  { id: 'pro', label: 'Annonces Pro', icon: 'pro' },
  { id: 'revenue', label: 'Revenus', icon: 'money' },
  { id: 'tools', label: 'Dépannage', icon: 'tools' },
]

const SHORT: Record<Tab, string> = { dashboard: 'Accueil', plans: 'Offres', users: 'Comptes', reports: 'Signal.', pro: 'Annonces', revenue: 'Revenus', tools: 'Outils' }

const tabFromHash = (): Tab => {
  const h = window.location.hash.slice(1) as Tab
  return TABS.some((t) => t.id === h) ? h : 'dashboard'
}

export default function App() {
  const [signedIn, setSignedIn] = useState(() => getToken() !== null)
  const [tab, setTab] = useState<Tab>(tabFromHash)
  const [pending, setPending] = useState(0)

  useEffect(() => onSessionChange(() => setSignedIn(getToken() !== null)), [])
  useEffect(() => {
    const onHash = () => setTab(tabFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Pastille : signalements en attente.
  useEffect(() => {
    if (!signedIn) return
    const load = () =>
      call<{ overview: Overview }>('overview')
        .then((r) => setPending(r.overview.reports_pending))
        .catch(() => {})
    void load()
    const timer = setInterval(() => void load(), 60_000)
    // Une page a traité quelque chose (signalement…) : pastille mise à jour tout de suite.
    window.addEventListener('admin:changed', load)
    return () => {
      clearInterval(timer)
      window.removeEventListener('admin:changed', load)
    }
  }, [signedIn, tab])

  if (!signedIn) return <Login />

  const go = (t: Tab) => {
    window.location.hash = t
    setTab(t)
    window.scrollTo({ top: 0 })
  }

  return (
    <div className={ui.shell}>
      <nav className={ui.nav} aria-label="Administration">
        <span className={ui.brand}>
          <img src="/mascotte.webp" alt="" />
          Findly <span className={ui.brandTag}>admin</span>
        </span>
        {TABS.map((t) => (
          <button key={t.id} type="button" className={ui.navItem} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
            <Icon name={t.icon} />
            <span className={ui.labelLong}>{t.label}</span>
            <span className={ui.labelShort}>{SHORT[t.id]}</span>
            {t.id === 'reports' && pending > 0 && <span className={ui.navBadge}>{pending}</span>}
          </button>
        ))}
        <button type="button" className={`${ui.navItem} ${ui.navFooter}`} onClick={logout}>
          <Icon name="logout" />
          Se déconnecter
        </button>
      </nav>
      <main className={ui.main}>
        {tab === 'dashboard' && <Dashboard onGo={go} />}
        {tab === 'plans' && <Plans onGo={go} />}
        {tab === 'users' && <Users />}
        {tab === 'reports' && <Reports />}
        {tab === 'pro' && <Pro />}
        {tab === 'revenue' && <Revenue />}
        {tab === 'tools' && <Tools />}
      </main>
    </div>
  )
}
