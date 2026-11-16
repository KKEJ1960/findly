import { useCallback, useEffect, useState } from 'react'
import { call, errorText } from '../lib/api'
import ui from '../styles/ui.module.css'
import styles from './Pro.module.css'

/** Verdict de l'annuaire officiel des entreprises (API Recherche d'entreprises). */
type SiretCheck = {
  status: 'verified' | 'name_mismatch' | 'closed' | 'not_found' | 'unavailable'
  official_name: string | null
  enseignes: string[]
  official_address: string | null
  distance_m: number | null
  checked_at: string
}

type Pending = {
  id: string
  title: string
  summary: string
  category: string
  starts_at: string
  ends_at: string
  venue: string
  address: string
  city: string
  lat: number
  lng: number
  price_text: string | null
  is_free: boolean | null
  link: string | null
  poster_url: string | null
  plan: string | null
  submitted_at: string
  business: { id: string; name: string; email: string; siret: string | null; website: string | null; siret_check: SiretCheck | null }
}

type Reported = { event_id: string; title: string; business: string | null; source: string; count: number; reasons: string[]; last: string }

type BusinessRow = {
  id: string
  name: string
  email: string
  city: string
  siret: string | null
  website: string | null
  siret_check: SiretCheck | null
  status: 'active' | 'suspended'
  suspended_reason: string | null
  plan: string | null
  subscription_status: string | null
  period_end: string | null
  created_at: string
  events: number
  live: number
  paid_cents: number
}

const REASONS: Record<string, string> = { fake: 'Fausse annonce', misleading: 'Trompeuse', offensive: 'Choquante', cancelled: 'Annulé', other: 'Autre' }
const PLAN: Record<string, string> = { decouverte: 'Découverte', pro: 'Pro', premium: 'Premium' }
const euros = (c: number) => (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })
const when = (iso: string) => new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

type Tab = 'queue' | 'reports' | 'businesses'

const SIRET_LABEL: Record<SiretCheck['status'], { tone: 'ok' | 'warn' | 'bad'; text: (c: SiretCheck) => string }> = {
  verified: { tone: 'ok', text: (c) => `✓ SIRET vérifié : ${c.official_name ?? ''}` },
  name_mismatch: { tone: 'warn', text: (c) => `⚠ Nom différent : l’annuaire dit « ${c.official_name ?? '?'} »${c.enseignes.length ? ` (enseigne ${c.enseignes.join(', ')})` : ''}` },
  closed: { tone: 'bad', text: () => '✕ Établissement fermé selon l’annuaire' },
  not_found: { tone: 'bad', text: () => '✕ SIRET introuvable dans l’annuaire officiel' },
  unavailable: { tone: 'warn', text: () => '… Annuaire injoignable lors de la vérification' },
}

/** Verdict automatique sur le SIRET, avec le lien vers l'annuaire et « Revérifier ». */
function SiretBadge({ siret, check, busy, onRecheck }: { siret: string | null; check: SiretCheck | null; busy: boolean; onRecheck: () => void }) {
  if (!siret) return <span className={styles.siretNone}>Pas de SIRET : vérifie l’annonce de plus près</span>
  const label = check ? SIRET_LABEL[check.status] : null
  return (
    <span className={styles.siret}>
      <span className={label ? styles[`siret_${label.tone}`] : styles.siretNone}>{label ? label.text(check!) : `SIRET ${siret} pas encore vérifié`}</span>
      {check?.official_address && <span className={ui.muted}>{check.official_address}</span>}
      {check?.distance_m != null && check.distance_m > 3000 && (
        <span className={styles.siret_warn}>⚠ Adresse déclarée à {Math.round(check.distance_m / 1000)} km de l’établissement officiel</span>
      )}
      <span>
        <a className={styles.link} href={`https://annuaire-entreprises.data.gouv.fr/etablissement/${siret}`} target="_blank" rel="noreferrer">
          SIRET {siret} dans l’annuaire
        </a>
        {' · '}
        <button type="button" className={styles.linkButton} disabled={busy} onClick={onRecheck}>
          {check ? 'Revérifier' : 'Vérifier'}
        </button>
      </span>
    </span>
  )
}

/** Findly Pro : valider les annonces, traiter les signalements, gérer les entreprises. */
export default function Pro() {
  const [tab, setTab] = useState<Tab>('queue')
  const [queue, setQueue] = useState<{ pending: Pending[]; reports: Reported[] } | null>(null)
  const [businesses, setBusinesses] = useState<BusinessRow[] | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(() => {
    call<{ pending: Pending[]; reports: Reported[] }>('pro_queue')
      .then(setQueue)
      .catch((err) => setNotice({ ok: false, text: errorText(err) }))
    call<BusinessRow[]>('pro_businesses')
      .then(setBusinesses)
      .catch(() => setBusinesses([]))
  }, [])

  useEffect(load, [load])

  const run = async (key: string, action: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    setNotice(null)
    try {
      const r = await action()
      const refund = r as { refunded?: boolean; refundPending?: boolean } | null
      setNotice({
        ok: true,
        text: refund?.refunded ? `${ok} Le paiement a été remboursé.` : refund?.refundPending ? `${ok} Remboursement à faire à la main dans Stripe.` : ok,
      })
      load()
      window.dispatchEvent(new Event('admin:changed'))
    } catch (err) {
      setNotice({ ok: false, text: errorText(err) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className={ui.pageHead}>
        <div>
          <h1 className={ui.pageTitle}>Annonces Findly Pro</h1>
          <p className={ui.pageSub}>Rien n’est publié sans ton accord. Un refus d’annonce payée à l’unité est remboursé automatiquement.</p>
        </div>
      </div>

      <div className={ui.tabs} role="tablist">
        {(
          [
            ['queue', `À valider${queue ? ` (${queue.pending.length})` : ''}`],
            ['reports', `Signalées${queue ? ` (${queue.reports.length})` : ''}`],
            ['businesses', `Entreprises${businesses ? ` (${businesses.length})` : ''}`],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" className={ui.tab} aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {notice && <p className={notice.ok ? ui.ok : ui.error}>{notice.text}</p>}

      {tab === 'queue' &&
        (queue === null ? (
          <p className={ui.muted}>Chargement…</p>
        ) : queue.pending.length === 0 ? (
          <div className={ui.empty}>
            <p>Aucune annonce en attente.</p>
          </div>
        ) : (
          <div className={styles.queue}>
            {queue.pending.map((e) => (
              <article key={e.id} className={`${ui.sticker} ${styles.ad}`} style={{ ['--c' as string]: '#F2C94C' }}>
                <div className={styles.poster}>{e.poster_url ? <img src={e.poster_url} alt={`Affiche : ${e.title}`} /> : <span>Sans affiche</span>}</div>
                <div className={styles.details}>
                  <span className={ui.chip}>{PLAN[e.plan ?? ''] ?? 'Formule ?'} · envoyée {when(e.submitted_at)}</span>
                  <h2 className={styles.adTitle}>{e.title}</h2>
                  <p className={ui.muted}>
                    {when(e.starts_at)} → {when(e.ends_at)}
                  </p>
                  <p>
                    <strong>{e.venue || 'Lieu'}</strong> · {[e.address, e.city].filter(Boolean).join(', ')}{' '}
                    <a className={styles.link} href={`https://www.openstreetmap.org/?mlat=${e.lat}&mlon=${e.lng}#map=18/${e.lat}/${e.lng}`} target="_blank" rel="noreferrer">
                      voir sur la carte
                    </a>
                  </p>
                  <p className={styles.summary}>{e.summary || <em className={ui.muted}>Pas de description.</em>}</p>
                  <p className={ui.muted}>
                    {e.is_free ? 'Gratuit' : (e.price_text ?? 'Prix non précisé')}
                    {e.link && (
                      <>
                        {' · '}
                        <a className={styles.link} href={e.link} target="_blank" rel="noreferrer">
                          lien de l’organisateur
                        </a>
                      </>
                    )}
                  </p>
                  <div className={styles.business}>
                    <strong>{e.business.name}</strong>
                    <span className={ui.muted}>{e.business.email}</span>
                    <SiretBadge
                      siret={e.business.siret}
                      check={e.business.siret_check}
                      busy={busy !== null}
                      onRecheck={() => void run(`siret-${e.business.id}`, () => call('pro_check_siret', { id: e.business.id }), 'SIRET vérifié auprès de l’annuaire officiel.')}
                    />
                    {e.business.website && (
                      <a className={styles.link} href={e.business.website} target="_blank" rel="noreferrer">
                        {e.business.website}
                      </a>
                    )}
                  </div>
                  <input
                    className={ui.input}
                    placeholder="Motif du refus (visible par l’entreprise)"
                    value={reasons[e.id] ?? ''}
                    onChange={(ev) => setReasons((r) => ({ ...r, [e.id]: ev.target.value }))}
                  />
                  <div className={ui.row}>
                    <button type="button" className={ui.success} disabled={busy !== null} onClick={() => void run(e.id, () => call('pro_review', { id: e.id, approve: true }), 'Annonce publiée dans Findly.')}>
                      Publier
                    </button>
                    <button
                      type="button"
                      className={ui.danger}
                      disabled={busy !== null || !(reasons[e.id] ?? '').trim()}
                      onClick={() => void run(e.id, () => call('pro_review', { id: e.id, approve: false, reason: reasons[e.id] }), 'Annonce refusée.')}
                    >
                      Refuser
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ))}

      {tab === 'reports' &&
        (queue === null ? (
          <p className={ui.muted}>Chargement…</p>
        ) : queue.reports.length === 0 ? (
          <div className={ui.empty}>
            <p>Aucune annonce signalée.</p>
          </div>
        ) : (
          <div className={styles.list}>
            {queue.reports.map((r) => (
              <article key={r.event_id} className={ui.sticker} style={{ ['--c' as string]: r.count >= 3 ? 'var(--danger)' : '#F2C94C' }}>
                <h2 className={styles.adTitle}>{r.title}</h2>
                <p className={ui.muted}>
                  {r.source === 'pro' ? `Annonce de ${r.business ?? '?'}` : `Agenda public${r.business ? ` · ${r.business}` : ''}`} · {r.count} signalement{r.count > 1 ? 's' : ''} ·{' '}
                  {r.reasons.map((x) => REASONS[x] ?? x).join(', ')}
                </p>
                <div className={ui.row} style={{ marginTop: 10 }}>
                  <button type="button" className={ui.danger} disabled={busy !== null} onClick={() => void run(r.event_id, () => call('pro_reports', { eventId: r.event_id, remove: true }), 'Retirée de Findly.')}>
                    Retirer de Findly
                  </button>
                  <button type="button" className={ui.button} disabled={busy !== null} onClick={() => void run(r.event_id, () => call('pro_reports', { eventId: r.event_id, remove: false }), 'Signalements classés.')}>
                    Rien à reprocher
                  </button>
                </div>
              </article>
            ))}
          </div>
        ))}

      {tab === 'businesses' &&
        (businesses === null ? (
          <p className={ui.muted}>Chargement…</p>
        ) : businesses.length === 0 ? (
          <div className={ui.empty}>
            <p>Aucune entreprise inscrite pour l’instant.</p>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Entreprise</th>
                  <th>Formule</th>
                  <th className={ui.num}>Annonces</th>
                  <th className={ui.num}>Payé</th>
                  <th>Compte</th>
                </tr>
              </thead>
              <tbody>
                {businesses.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <strong>{b.name}</strong>
                      <br />
                      <span className={ui.muted}>
                        {b.email}
                        {b.city ? ` · ${b.city}` : ''}
                      </span>
                      <br />
                      <SiretBadge
                        siret={b.siret}
                        check={b.siret_check}
                        busy={busy !== null}
                        onRecheck={() => void run(`siret-${b.id}`, () => call('pro_check_siret', { id: b.id }), 'SIRET vérifié auprès de l’annuaire officiel.')}
                      />
                    </td>
                    <td>{b.plan && (b.subscription_status === 'active' || b.subscription_status === 'trialing') ? PLAN[b.plan] : '—'}</td>
                    <td className={ui.num}>
                      {b.live} en ligne / {b.events}
                    </td>
                    <td className={ui.num}>{euros(b.paid_cents)}</td>
                    <td>
                      {b.status === 'active' ? (
                        <button
                          type="button"
                          className={ui.danger}
                          disabled={busy !== null}
                          onClick={() => {
                            const reason = window.prompt(`Suspendre ${b.name} ? Ses annonces disparaissent de Findly.\nMotif (visible par l’entreprise) :`)
                            if (reason) void run(b.id, () => call('pro_business_status', { id: b.id, suspend: true, reason }), `${b.name} suspendue.`)
                          }}
                        >
                          Suspendre
                        </button>
                      ) : (
                        <button type="button" className={ui.button} disabled={busy !== null} onClick={() => void run(b.id, () => call('pro_business_status', { id: b.id, suspend: false }), `${b.name} réactivée.`)}>
                          Réactiver
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </>
  )
}
