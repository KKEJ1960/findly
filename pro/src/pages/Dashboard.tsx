import { useEffect, useMemo, useState } from 'react'
import { createEvent, errorText, listEvents, listPlans, listStats } from '../lib/api'
import { dateShort, time } from '../lib/format'
import { navigate } from '../lib/router'
import { STATUS_LABEL, type Business, type BusinessEvent, type DailyStat, type Plan } from '../lib/types'
import ui from '../styles/ui.module.css'
import styles from './Dashboard.module.css'

const KPIS = [
  { key: 'views', label: 'Vues', hint: 'personnes qui ont vu ton annonce' },
  { key: 'clicks', label: 'Ouvertures', hint: 'ont ouvert la fiche' },
  { key: 'goes', label: 'Y vont', hint: 'ont lancé l’itinéraire' },
  { key: 'invites', label: 'Invitations', hint: 'ont invité un ami' },
] as const

/** Accueil de Findly Pro : résultats des 30 derniers jours, formule, événements en cours. */
export default function Dashboard({ business }: { business: Business }) {
  const [events, setEvents] = useState<BusinessEvent[] | null>(null)
  const [stats, setStats] = useState<DailyStat[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listEvents()
      .then(setEvents)
      .catch(() => setEvents([]))
    listStats(30)
      .then(setStats)
      .catch(() => setStats([]))
    listPlans()
      .then(setPlans)
      .catch(() => setPlans([]))
  }, [])

  const totals = useMemo(() => {
    const t = { views: 0, clicks: 0, goes: 0, invites: 0 }
    for (const s of stats) {
      t.views += s.views
      t.clicks += s.clicks
      t.goes += s.goes
      t.invites += s.invites
    }
    return t
  }, [stats])

  // Vues par jour (30 jours) pour le petit graphique.
  const days = useMemo(() => {
    const byDay = new Map<string, number>()
    for (const s of stats) byDay.set(s.day, (byDay.get(s.day) ?? 0) + s.views)
    return Array.from({ length: 30 }, (_, i) => {
      const d = new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10)
      return { day: d, views: byDay.get(d) ?? 0 }
    })
  }, [stats])
  const max = Math.max(1, ...days.map((d) => d.views))

  const plan = plans.find((p) => p.id === business.plan_id)
  const live = (events ?? []).filter((e) => e.status === 'approved')
  const pending = (events ?? []).filter((e) => e.status === 'pending')
  const drafts = (events ?? []).filter((e) => e.status === 'draft' || e.status === 'rejected')

  const create = async () => {
    try {
      const e = await createEvent(business.id)
      navigate(`/evenements/${e.id}`)
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <>
      <div className={ui.pageHead}>
        <div>
          <p className={ui.kicker}>Findly Pro</p>
          <h1 className={ui.title}>Bonjour, {business.name}</h1>
          <p className={ui.lead}>
            {live.length > 0
              ? `${live.length} événement${live.length > 1 ? 's' : ''} en ligne en ce moment.`
              : 'Crée un événement : il apparaîtra chez les gens qui aiment déjà ton quartier.'}
          </p>
        </div>
        <button type="button" className={ui.primary} onClick={() => void create()} disabled={business.status !== 'active'}>
          + Nouvel événement
        </button>
      </div>
      {error && <p className={ui.error}>{error}</p>}

      <section className={styles.kpis} aria-label="Résultats des 30 derniers jours">
        {KPIS.map((k) => (
          <div key={k.key} className={styles.kpi}>
            <span className={styles.kpiValue}>{totals[k.key].toLocaleString('fr-FR')}</span>
            <span className={styles.kpiLabel}>{k.label}</span>
            <span className={styles.kpiHint}>{k.hint}</span>
          </div>
        ))}
      </section>

      <div className={styles.columns}>
        <section className={`${ui.card} ${styles.chart}`}>
          <div className={ui.row} style={{ justifyContent: 'space-between' }}>
            <h2 className={ui.cardTitle}>Vues sur 30 jours</h2>
            <span className={`${ui.muted} ${ui.small}`}>{totals.clicks > 0 && totals.views > 0 ? `${Math.round((totals.clicks / totals.views) * 100)} % ouvrent la fiche` : ''}</span>
          </div>
          <div className={styles.bars} role="img" aria-label={`${totals.views} vues sur 30 jours`}>
            {days.map((d) => (
              <span key={d.day} className={styles.bar} style={{ height: `${Math.max(4, (d.views / max) * 100)}%` }} data-empty={d.views === 0 || undefined} title={`${dateShort(d.day)} : ${d.views} vue${d.views > 1 ? 's' : ''}`} />
            ))}
          </div>
          {totals.views === 0 && <p className={`${ui.muted} ${ui.small}`}>Les résultats apparaîtront dès qu’une annonce sera en ligne.</p>}
        </section>

        <section className={`${ui.card} ${styles.plan}`}>
          <p className={ui.kicker}>Ta formule</p>
          <h2 className={styles.planName}>{plan && business.subscription_status === 'active' ? plan.label : 'À l’événement'}</h2>
          <p className={ui.muted}>
            {plan && business.subscription_status === 'active'
              ? `${plan.promos_per_month ? `${plan.promos_per_month} promotions par mois` : 'Promotions illimitées'}${business.current_period_end ? ` · renouvelée le ${dateShort(business.current_period_end)}` : ''}`
              : 'Tu paies seulement quand tu promeus un événement.'}
          </p>
          <button type="button" className={ui.secondary} onClick={() => navigate('/abonnement')}>
            {plan ? 'Gérer ma formule' : 'Voir les formules'}
          </button>
        </section>
      </div>

      {[
        { title: 'En ligne', list: live },
        { title: 'En validation', list: pending },
        { title: 'À terminer', list: drafts },
      ].map(
        (group) =>
          group.list.length > 0 && (
            <section key={group.title} className={styles.group}>
              <h2 className={styles.groupTitle}>{group.title}</h2>
              <ul className={styles.mini}>
                {group.list.slice(0, 6).map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => navigate(`/evenements/${e.id}`)}>
                      <span className={styles.miniPoster}>{e.poster_url && <img src={e.poster_url} alt="" loading="lazy" />}</span>
                      <span className={styles.miniText}>
                        <strong>{e.title || 'Sans titre'}</strong>
                        <span className={ui.muted}>{e.starts_at ? `${dateShort(e.starts_at)} · ${time(e.starts_at)}` : 'Date à choisir'}</span>
                        <span className={ui.status} data-status={e.status}>
                          {STATUS_LABEL[e.status]}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
    </>
  )
}
