import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useState } from 'react'
import { myBusiness } from './lib/api'
import { navigate, parsePath, usePath } from './lib/router'
import { supabase } from './lib/supabase'
import type { Business } from './lib/types'
import Auth from './pages/Auth'
import Billing from './pages/Billing'
import BusinessPage from './pages/Business'
import Dashboard from './pages/Dashboard'
import EventEditor from './pages/EventEditor'
import Events from './pages/Events'
import Onboarding from './pages/Onboarding'
import ui from './styles/ui.module.css'

const NAV = [
  { path: '/', label: 'Accueil', icon: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { path: '/evenements', label: 'Événements', icon: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4' },
  { path: '/abonnement', label: 'Formule', icon: 'M3 7h18v10H3zM3 11h18M7 15h3' },
  { path: '/entreprise', label: 'Entreprise', icon: 'M4 21V7l8-4 8 4v14M9 21v-6h6v6M8 10h.01M12 10h.01M16 10h.01' },
]

function NavIcon({ d }: { d: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

export default function App() {
  const path = usePath()
  const { parts } = parsePath(path)
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [business, setBusiness] = useState<Business | null | undefined>(undefined)

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const reload = useCallback(async () => {
    try {
      setBusiness(await myBusiness())
    } catch {
      setBusiness(null)
    }
  }, [])

  const userId = session?.user.id ?? null
  useEffect(() => {
    if (userId) void reload()
  }, [userId, reload])

  if (session === undefined) return <div className={ui.center}>Chargement…</div>
  if (!session || session.user.is_anonymous) return <Auth />
  if (business === undefined) return <div className={ui.center}>Chargement…</div>
  if (business === null) return <Onboarding email={session.user.email ?? ''} onDone={(b) => setBusiness(b)} />

  const section = parts[0] ?? ''
  let page
  if (section === 'evenements' && parts[1]) page = <EventEditor key={parts[1]} id={parts[1]} business={business} onBusinessChange={reload} />
  else if (section === 'evenements') page = <Events business={business} />
  else if (section === 'abonnement') page = <Billing business={business} onChange={reload} />
  else if (section === 'entreprise') page = <BusinessPage business={business} onChange={setBusiness} />
  else page = <Dashboard business={business} />

  // Le studio et l'éditeur prennent toute la place : pas de menu.
  const current = '/' + section

  return (
    <div className={ui.shell}>
      <nav className={ui.nav} aria-label="Findly Pro">
        <span className={ui.brand}>
          <img src="/mark.svg" alt="" width={24} height={30} className={ui.brandMark} />
          Findly <span className={ui.brandTag}>Pro</span>
        </span>
        {NAV.map((n) => (
          <button
            key={n.path}
            type="button"
            className={ui.navItem}
            aria-current={(n.path === '/' ? current === '/' : current.startsWith(n.path)) ? 'page' : undefined}
            onClick={() => navigate(n.path)}
          >
            <NavIcon d={n.icon} />
            {n.label}
          </button>
        ))}
      </nav>
      <main className={ui.main}>
        {business.status === 'suspended' && (
          <p className={ui.error} role="alert" style={{ marginBottom: 18 }}>
            Ton compte est suspendu{business.suspended_reason ? ` : ${business.suspended_reason}` : ''}. Contacte Findly.
          </p>
        )}
        {page}
      </main>
    </div>
  )
}
