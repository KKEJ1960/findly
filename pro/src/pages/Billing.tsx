import { useEffect, useState } from 'react'
import { checkout, errorText, listPayments, listPlans, openPortal } from '../lib/api'
import { dateShort, distance, euros } from '../lib/format'
import { parsePath, usePath } from '../lib/router'
import type { Business, Payment, Plan } from '../lib/types'
import ui from '../styles/ui.module.css'
import styles from './Billing.module.css'

const KIND: Record<Payment['kind'], string> = { once: 'Promotion d’un événement', subscription: 'Abonnement', refund: 'Remboursement' }

/** Formules, abonnement en cours, factures (via l'espace Stripe) et historique des paiements. */
export default function Billing({ business, onChange }: { business: Business; onChange: () => void }) {
  const payment = parsePath(usePath()).query.get('paiement')
  const [plans, setPlans] = useState<Plan[]>([])
  const [payments, setPayments] = useState<Payment[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listPlans()
      .then(setPlans)
      .catch(() => setPlans([]))
    listPayments()
      .then(setPayments)
      .catch(() => setPayments([]))
  }, [])

  // Retour de Stripe : l'abonnement arrive par le webhook, on rafraîchit un instant.
  useEffect(() => {
    if (payment !== 'ok') return
    const timers = [1500, 4000, 8000].map((ms) => setTimeout(onChange, ms))
    return () => timers.forEach(clearTimeout)
  }, [payment, onChange])

  const active = business.subscription_status === 'active' || business.subscription_status === 'trialing'

  const choose = async (plan: Plan) => {
    setBusy(plan.id)
    setError(null)
    try {
      if (active && business.stripe_customer_id) await openPortal()
      else await checkout(plan.id)
    } catch (err) {
      setError(errorText(err))
      setBusy(null)
    }
  }

  const portal = async () => {
    setBusy('portal')
    setError(null)
    try {
      await openPortal()
    } catch (err) {
      setError(errorText(err))
      setBusy(null)
    }
  }

  const features = (p: Plan) =>
    [
      p.billing === 'once' ? `1 événement mis en avant ${p.duration_days} jours` : p.promos_per_month ? `${p.promos_per_month} événements promus par mois` : 'Événements promus illimités',
      `Visible jusqu’à ${distance(p.radius_m)} autour de tes fanions de clients`,
      'Badge « Sponsorisé » et studio d’affiches',
      'Statistiques : vues, ouvertures, gens qui y vont',
      p.notify && 'Notification aux gens qui ont un fanion à côté',
    ].filter(Boolean) as string[]

  return (
    <>
      <div className={ui.pageHead}>
        <div>
          <p className={ui.kicker}>Formule</p>
          <h1 className={ui.title}>Choisis comment te faire connaître</h1>
          <p className={ui.lead}>Sans engagement : un abonnement s’arrête quand tu veux, depuis ton espace de paiement.</p>
        </div>
        {business.stripe_customer_id && (
          <button type="button" className={ui.secondary} onClick={() => void portal()} disabled={busy !== null}>
            Factures et carte bancaire
          </button>
        )}
      </div>

      {payment === 'ok' && <p className={ui.success}>Merci ! Ton paiement est enregistré.</p>}
      {payment === 'annule' && <p className={ui.error}>Paiement annulé : rien n’a été débité.</p>}
      {error && <p className={ui.error}>{error}</p>}

      <section className={styles.plans}>
        {plans.map((p) => {
          const current = active && business.plan_id === p.id
          return (
            <article key={p.id} className={styles.plan} data-featured={p.id === 'pro' || undefined} data-current={current || undefined}>
              {p.id === 'pro' && <span className={styles.ribbon}>Le plus choisi</span>}
              <h2 className={styles.name}>{p.label}</h2>
              <p className={styles.price}>
                {euros(p.price_cents)}
                <span>{p.billing === 'once' ? ' / événement' : ' / mois'}</span>
              </p>
              <ul className={styles.features}>
                {features(p).map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              {p.billing === 'once' ? (
                <p className={`${ui.muted} ${ui.small}`}>Se paie au moment de promouvoir un événement.</p>
              ) : current ? (
                <button type="button" className={ui.secondary} onClick={() => void portal()} disabled={busy !== null}>
                  Ta formule actuelle · gérer
                </button>
              ) : (
                <button type="button" className={p.id === 'pro' ? ui.primary : ui.secondary} onClick={() => void choose(p)} disabled={busy !== null || business.status !== 'active'}>
                  {busy === p.id ? '…' : active ? `Passer en ${p.label}` : `Choisir ${p.label}`}
                </button>
              )}
            </article>
          )
        })}
      </section>

      <section className={ui.card} style={{ marginTop: 20 }}>
        <h2 className={ui.cardTitle}>Historique</h2>
        {payments === null ? (
          <p className={ui.muted}>Chargement…</p>
        ) : payments.length === 0 ? (
          <p className={ui.muted} style={{ marginTop: 8 }}>
            Aucun paiement pour l’instant.
          </p>
        ) : (
          <ul className={styles.history}>
            {payments.map((p) => (
              <li key={p.id}>
                <span>
                  <strong>{KIND[p.kind]}</strong>
                  <span className={ui.muted}>
                    {dateShort(p.created_at)}
                    {!p.livemode && ' · test'}
                    {p.status === 'refunded' && ' · remboursé'}
                  </span>
                </span>
                <b data-refund={p.kind === 'refund' || undefined}>
                  {p.kind === 'refund' ? '−' : ''}
                  {euros(p.amount_cents)}
                </b>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
