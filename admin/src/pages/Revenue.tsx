import { useCallback, useEffect, useState } from 'react'
import { BarChart } from '../components/charts'
import { call, errorText } from '../lib/api'
import ui from '../styles/ui.module.css'
import styles from './Revenue.module.css'

type Plan = {
  id: 'decouverte' | 'pro' | 'premium'
  label: string
  price_cents: number
  billing: 'once' | 'month'
  promos_per_month: number | null
  duration_days: number
  radius_m: number
  notify: boolean
  active: boolean
}

type RevenueData = {
  total_cents: number
  month_cents: number
  mrr_cents: number
  subscribers: Record<string, number> | null
  businesses: number
  live_events: number
  by_month: { month: string; cents: number }[]
  recent: { id: string; business: string; amount_cents: number; kind: 'once' | 'subscription' | 'refund'; plan: string | null; status: string; livemode: boolean; created_at: string }[]
  plans: Plan[]
}

const euros = (c: number) => (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: c % 100 ? 2 : 0 })
const KIND = { once: 'Événement', subscription: 'Abonnement', refund: 'Remboursement' }

/** L'argent de Findly Pro : encaissé, abonnements, derniers paiements, prix des formules. */
export default function Revenue() {
  const [data, setData] = useState<RevenueData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [edit, setEdit] = useState<Plan | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(() => {
    call<RevenueData>('revenue')
      .then((d) => {
        setData(d)
        setError(null)
      })
      .catch((err) => setError(errorText(err)))
  }, [])
  useEffect(load, [load])

  // 12 derniers mois, même vides (calculés une fois à l'ouverture de la page).
  const [months] = useState(() =>
    Array.from({ length: 12 }, (_, i) => {
      const d = new Date()
      d.setDate(1)
      d.setMonth(d.getMonth() - (11 - i))
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    }),
  )
  const byMonth = new Map((data?.by_month ?? []).map((m) => [m.month, m.cents]))
  const subs = data?.subscribers ?? {}
  const test = (data?.recent ?? []).some((p) => !p.livemode)

  const savePlan = async () => {
    if (!edit) return
    setBusy(true)
    try {
      await call('update_plan', {
        id: edit.id,
        priceCents: edit.price_cents,
        promosPerMonth: edit.billing === 'once' ? null : edit.promos_per_month,
        durationDays: edit.duration_days,
        radiusM: edit.radius_m,
        notify: edit.notify,
        active: edit.active,
      })
      setNotice(`Formule ${edit.label} mise à jour : s’applique aux prochains paiements.`)
      setEdit(null)
      load()
    } catch (err) {
      setNotice(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className={ui.pageHead}>
        <div>
          <h1 className={ui.pageTitle}>Revenus</h1>
          <p className={ui.pageSub}>Ce que Findly Pro rapporte. Les paiements passent par Stripe ; ici, tu suis tout.</p>
        </div>
        {test && <span className={ui.chip}>Paiements de test inclus</span>}
      </div>
      {error && <p className={ui.error}>{error}</p>}
      {notice && <p className={ui.ok}>{notice}</p>}

      <div className={ui.grid}>
        <div className={`${ui.sticker} ${styles.kpi}`} style={{ ['--c' as string]: 'var(--success)' }}>
          <span>Ce mois-ci</span>
          <strong>{data ? euros(data.month_cents) : '…'}</strong>
        </div>
        <div className={`${ui.sticker} ${styles.kpi}`} style={{ ['--c' as string]: 'var(--accent)' }}>
          <span>Abonnements / mois</span>
          <strong>{data ? euros(data.mrr_cents) : '…'}</strong>
          <small>revenu récurrent</small>
        </div>
        <div className={`${ui.sticker} ${styles.kpi}`}>
          <span>Total encaissé</span>
          <strong>{data ? euros(data.total_cents) : '…'}</strong>
          <small>remboursements déduits</small>
        </div>
        <div className={`${ui.sticker} ${styles.kpi}`}>
          <span>Entreprises</span>
          <strong>{data?.businesses ?? '…'}</strong>
          <small>
            {data ? `${data.live_events} annonce${data.live_events > 1 ? 's' : ''} en ligne` : ''} · Pro {subs.pro ?? 0} · Premium {subs.premium ?? 0}
          </small>
        </div>
      </div>

      <section className={ui.section}>
        <h2 className={ui.sectionTitle}>Encaissé par mois</h2>
        <div className={ui.sticker}>
          <BarChart
            values={months.map((m) => Math.round((byMonth.get(m) ?? 0) / 100))}
            labels={months.map((m) => new Date(`${m}-01`).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }))}
            color="var(--success)"
          />
        </div>
      </section>

      <section className={ui.section}>
        <h2 className={ui.sectionTitle}>Formules</h2>
        <div className={ui.grid}>
          {(data?.plans ?? []).map((p) =>
            edit?.id === p.id ? (
              <div key={p.id} className={`${ui.sticker} ${styles.planEdit}`} style={{ ['--c' as string]: 'var(--accent)' }}>
                <strong>{p.label}</strong>
                <label className={ui.label}>
                  Prix (€)
                  <input className={ui.input} type="number" min={1} step={0.5} value={edit.price_cents / 100} onChange={(e) => setEdit({ ...edit, price_cents: Math.round(Number(e.target.value) * 100) })} />
                </label>
                {p.billing === 'month' && (
                  <label className={ui.label}>
                    Promotions par mois (vide = illimité)
                    <input
                      className={ui.input}
                      type="number"
                      min={1}
                      value={edit.promos_per_month ?? ''}
                      onChange={(e) => setEdit({ ...edit, promos_per_month: e.target.value ? Number(e.target.value) : null })}
                    />
                  </label>
                )}
                <label className={ui.label}>
                  Durée de mise en avant (jours)
                  <input className={ui.input} type="number" min={1} max={90} value={edit.duration_days} onChange={(e) => setEdit({ ...edit, duration_days: Number(e.target.value) })} />
                </label>
                <label className={ui.label}>
                  Portée autour des fanions (m)
                  <input className={ui.input} type="number" min={250} step={250} value={edit.radius_m} onChange={(e) => setEdit({ ...edit, radius_m: Number(e.target.value) })} />
                </label>
                <label className={styles.check}>
                  <input type="checkbox" checked={edit.notify} onChange={(e) => setEdit({ ...edit, notify: e.target.checked })} /> Notification aux fanions proches
                </label>
                <label className={styles.check}>
                  <input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> En vente
                </label>
                <div className={ui.row}>
                  <button type="button" className={ui.primary} disabled={busy} onClick={() => void savePlan()}>
                    Enregistrer
                  </button>
                  <button type="button" className={ui.button} onClick={() => setEdit(null)}>
                    Annuler
                  </button>
                </div>
              </div>
            ) : (
              <div key={p.id} className={`${ui.sticker} ${styles.plan}`} style={{ ['--c' as string]: p.active ? 'var(--success)' : 'var(--border)' }}>
                <strong>{p.label}</strong>
                <span className={styles.price}>
                  {euros(p.price_cents)}
                  <small>{p.billing === 'once' ? ' / événement' : ' / mois'}</small>
                </span>
                <span className={ui.muted}>
                  {p.billing === 'month' ? (p.promos_per_month ? `${p.promos_per_month} promos/mois` : 'Illimité') : '1 événement'} · {p.duration_days} j · {p.radius_m / 1000} km
                  {p.notify ? ' · notification' : ''}
                  {!p.active ? ' · retirée de la vente' : ''}
                </span>
                {p.billing === 'month' && <span className={ui.muted}>{subs[p.id] ?? 0} abonné{(subs[p.id] ?? 0) > 1 ? 's' : ''}</span>}
                <button type="button" className={ui.button} onClick={() => setEdit(p)}>
                  Modifier
                </button>
              </div>
            ),
          )}
        </div>
      </section>

      <section className={ui.section}>
        <h2 className={ui.sectionTitle}>Derniers paiements</h2>
        {data && data.recent.length === 0 ? (
          <p className={ui.muted}>Aucun paiement pour l’instant.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Entreprise</th>
                  <th>Type</th>
                  <th className={ui.num}>Montant</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recent ?? []).map((p) => (
                  <tr key={p.id}>
                    <td>{new Date(p.created_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    <td>{p.business || '—'}</td>
                    <td>
                      {KIND[p.kind]}
                      {p.plan ? ` · ${p.plan}` : ''}
                      {!p.livemode ? ' · test' : ''}
                      {p.status === 'refunded' ? ' · remboursé' : ''}
                    </td>
                    <td className={ui.num} style={{ color: p.kind === 'refund' ? 'var(--danger)' : undefined }}>
                      {p.kind === 'refund' ? '−' : ''}
                      {euros(p.amount_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
