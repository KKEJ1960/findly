import { useEffect, useMemo, useRef, useState } from 'react'
import { FindlyPreview } from '../components/FindlyPreview'
import { PlacePicker } from '../components/PlacePicker'
import { checkout, deleteEvent, errorText, getEvent, listEvents, listPlans, promoteWithSubscription, saveEvent, uploadImage, type EventPatch } from '../lib/api'
import { capitalize, dateShort, euros, fromLocalInput, time, toLocalInput } from '../lib/format'
import { navigate, parsePath, usePath } from '../lib/router'
import { CATEGORIES, STATUS_LABEL, type Business, type BusinessEvent, type Plan } from '../lib/types'
import { fillDesign, isDesign, TEMPLATES, type Design, type EventFacts } from '../studio/model'
import { exportPoster } from '../studio/render'
import { Studio } from '../studio/Studio'
import ui from '../styles/ui.module.css'
import styles from './EventEditor.module.css'

const STEPS = ['Infos', 'Lieu', 'Affiche', 'Promouvoir'] as const

const EDITABLE: (keyof EventPatch)[] = ['title', 'summary', 'category', 'starts_at', 'ends_at', 'lat', 'lng', 'venue', 'address', 'city', 'is_free', 'price_text', 'link']

function factsOf(e: BusinessEvent): EventFacts {
  const start = e.starts_at ? new Date(e.starts_at) : null
  return {
    title: e.title,
    date: start ? capitalize(start.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })) : '',
    time: start ? time(start.toISOString()).replace(':', 'h') : '',
    venue: e.venue,
    city: e.city,
    price: e.is_free ? 'Entrée libre' : (e.price_text ?? ''),
    day: start ? String(start.getDate()) : '',
    month: start ? start.toLocaleDateString('fr-FR', { month: 'long' }).toUpperCase() : '',
    weekday: start ? start.toLocaleDateString('fr-FR', { weekday: 'long' }).toUpperCase() : '',
  }
}

/** /evenements/:id : créer, mettre en page et promouvoir un événement. */
export default function EventEditor({ id, business, onBusinessChange }: { id: string; business: Business; onBusinessChange: () => void }) {
  const path = usePath()
  const payment = parsePath(path).query.get('paiement')
  const [event, setEvent] = useState<BusinessEvent | null | undefined>(undefined)
  const [plans, setPlans] = useState<Plan[]>([])
  const [used, setUsed] = useState(0)

  useEffect(() => {
    getEvent(id)
      .then(setEvent)
      .catch(() => setEvent(null))
    listPlans()
      .then(setPlans)
      .catch(() => setPlans([]))
  }, [id])

  // Retour de Stripe : le paiement arrive par le webhook, on rafraîchit quelques secondes.
  useEffect(() => {
    if (payment !== 'ok') return
    onBusinessChange()
    let n = 0
    const timer = setInterval(() => {
      n++
      getEvent(id)
        .then((e) => {
          if (e) setEvent(e)
          if ((e && e.status !== 'draft' && e.status !== 'rejected') || n > 10) clearInterval(timer)
        })
        .catch(() => {})
    }, 1500)
    return () => clearInterval(timer)
  }, [payment, id, onBusinessChange])

  // Promotions déjà utilisées avec l'abonnement ce mois-ci.
  useEffect(() => {
    if (!business.plan_id || business.plan_id === 'decouverte') return
    const since = business.current_period_start ?? new Date(Date.now() - 30 * 86_400_000).toISOString()
    listEvents()
      .then((list) => setUsed(list.filter((e) => e.promotion_plan === business.plan_id && e.submitted_at && e.submitted_at >= since && e.status !== 'draft' && e.status !== 'rejected').length))
      .catch(() => {})
  }, [business])

  if (event === undefined) return <p className={ui.muted}>Chargement…</p>
  if (event === null) {
    return (
      <div className={ui.stack}>
        <p className={ui.error}>Cet événement n’existe plus.</p>
        <button type="button" className={ui.secondary} onClick={() => navigate('/evenements')}>
          Retour aux événements
        </button>
      </div>
    )
  }
  return <Editor key={event.id} initial={event} business={business} plans={plans} used={used} payment={payment} onReplace={setEvent} />
}

function Editor({
  initial,
  business,
  plans,
  used,
  payment,
  onReplace,
}: {
  initial: BusinessEvent
  business: Business
  plans: Plan[]
  used: number
  payment: string | null
  onReplace: (e: BusinessEvent) => void
}) {
  const [draft, setDraft] = useState<BusinessEvent>(initial)
  const [step, setStep] = useState(() => (initial.poster_url ? 3 : initial.title ? 1 : 0))
  const [studio, setStudio] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const dirty = useRef<EventPatch>({})
  const editable = draft.status === 'draft' || draft.status === 'rejected'

  // Le serveur a changé l'événement (paiement validé…) : on reprend sa version.
  useEffect(() => {
    if (initial.status !== draft.status) setDraft(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement quand le statut change côté serveur
  }, [initial.status])

  // Enregistrement automatique, un instant après la dernière modification.
  useEffect(() => {
    if (!editable || Object.keys(dirty.current).length === 0) return
    const timer = setTimeout(() => {
      const patch = dirty.current
      dirty.current = {}
      saveEvent(draft.id, patch)
        .then((saved) => {
          setSavedAt(Date.now())
          onReplace(saved)
        })
        .catch((err) => setError(errorText(err, 'Enregistrement impossible.')))
    }, 700)
    return () => clearTimeout(timer)
  }, [draft, editable, onReplace])

  const set = (patch: EventPatch) => {
    if (!editable) return
    for (const k of Object.keys(patch) as (keyof EventPatch)[]) if (EDITABLE.includes(k)) (dirty.current as Record<string, unknown>)[k] = patch[k]
    setDraft((d) => ({ ...d, ...patch }))
    setError(null)
  }

  const facts = useMemo(() => factsOf(draft), [draft])
  const design: Design = isDesign(draft.poster_design) ? draft.poster_design : fillDesign(TEMPLATES[0]!.design(), facts)

  const saveDesign = async (d: Design) => {
    const blob = await exportPoster(d)
    const url = await uploadImage(blob, 'poster', draft.id)
    const saved = await saveEvent(draft.id, { poster_url: url, poster_design: d })
    setDraft(saved)
    onReplace(saved)
    setStudio(false)
    setStep(3)
  }

  // Ce qui manque avant de pouvoir promouvoir.
  // Avant l'affiche : ce qu'elle doit afficher.
  const infoMissing = [draft.title.trim().length < 3 && 'le titre', !draft.starts_at && 'la date'].filter(Boolean) as string[]
  const missing = [
    draft.title.trim().length < 3 && 'un titre',
    (!draft.starts_at || !draft.ends_at) && 'la date et l’heure',
    (draft.lat === null || draft.lng === null) && 'le lieu',
    !draft.poster_url && 'l’affiche',
  ].filter(Boolean) as string[]

  const subscribed = business.subscription_status === 'active' && (business.plan_id === 'pro' || business.plan_id === 'premium')
  const plan = plans.find((p) => p.id === business.plan_id)
  const quotaLeft = plan?.promos_per_month == null ? Infinity : Math.max(0, plan.promos_per_month - used)
  const decouverte = plans.find((p) => p.id === 'decouverte')

  const pay = async () => {
    setBusy('pay')
    setError(null)
    try {
      await checkout('decouverte', draft.id)
    } catch (err) {
      setError(errorText(err))
      setBusy(null)
    }
  }

  const useSubscription = async () => {
    setBusy('sub')
    setError(null)
    try {
      const saved = await promoteWithSubscription(draft.id)
      setDraft(saved)
      onReplace(saved)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    if (!window.confirm('Supprimer ce brouillon ?')) return
    try {
      await deleteEvent(draft.id)
      navigate('/evenements')
    } catch (err) {
      setError(errorText(err))
    }
  }

  if (studio) return <Studio initial={design} facts={facts} onSave={saveDesign} onClose={() => setStudio(false)} />

  return (
    <div className={styles.editor}>
      <div className={ui.pageHead}>
        <div>
          <button type="button" className={ui.ghost} onClick={() => navigate('/evenements')} style={{ paddingLeft: 0 }}>
            ← Événements
          </button>
          <h1 className={ui.title}>{draft.title || 'Nouvel événement'}</h1>
          <div className={ui.row} style={{ marginTop: 8 }}>
            <span className={ui.status} data-status={draft.status}>
              {STATUS_LABEL[draft.status]}
            </span>
            {editable && savedAt && <span className={`${ui.muted} ${ui.small}`}>Enregistré automatiquement</span>}
          </div>
        </div>
        {draft.status === 'draft' && (
          <button type="button" className={ui.danger} onClick={() => void remove()}>
            Supprimer
          </button>
        )}
      </div>

      {payment === 'ok' && (draft.status === 'draft' || draft.status === 'rejected') && <p className={ui.success}>Paiement reçu ! Encore un instant…</p>}
      {payment === 'annule' && editable && <p className={ui.error}>Paiement annulé : rien n’a été débité.</p>}
      {draft.status === 'pending' && (
        <div className={`${ui.card} ${styles.banner}`}>
          <strong>C’est envoyé !</strong>
          <span className={ui.muted}>Notre équipe vérifie l’annonce (en général sous 24 h). Elle apparaîtra ensuite dans Findly, marquée « Sponsorisé ».</span>
        </div>
      )}
      {draft.status === 'approved' && (
        <div className={`${ui.card} ${styles.banner} ${styles.live}`}>
          <strong>En ligne dans Findly</strong>
          <span className={ui.muted}>{draft.promoted_until ? `Mis en avant jusqu’au ${dateShort(draft.promoted_until)}.` : 'Visible dans Findly.'} Suis tes résultats depuis l’accueil.</span>
        </div>
      )}
      {draft.status === 'rejected' && draft.reject_reason && (
        <div className={`${ui.card} ${styles.banner} ${styles.rejected}`}>
          <strong>À corriger</strong>
          <span>{draft.reject_reason}</span>
          <span className={ui.muted}>Modifie l’événement puis renvoie-le. Un paiement à l’événement a été remboursé automatiquement.</span>
        </div>
      )}

      <ol className={styles.steps}>
        {STEPS.map((label, i) => (
          <li key={label}>
            <button type="button" aria-current={step === i ? 'step' : undefined} data-done={i < step || undefined} onClick={() => setStep(i)}>
              <b>{i + 1}</b>
              {label}
            </button>
          </li>
        ))}
      </ol>

      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}

      <fieldset className={styles.fieldset} disabled={!editable}>
        {step === 0 && (
          <section className={`${ui.card} ${ui.stack}`}>
            <label className={ui.field}>
              Nom de l’événement
              <input className={ui.input} value={draft.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} placeholder="Soirée jazz au jardin" />
            </label>
            <div className={ui.field}>
              Type
              <div className={ui.chips}>
                {CATEGORIES.map((c) => (
                  <button key={c.id} type="button" className={ui.chip} aria-pressed={draft.category === c.id} onClick={() => set({ category: c.id })}>
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
            <div className={ui.grid2}>
              <label className={ui.field}>
                Début
                <input
                  className={ui.input}
                  type="datetime-local"
                  value={toLocalInput(draft.starts_at)}
                  onChange={(e) => {
                    const starts = fromLocalInput(e.target.value)
                    const ends = draft.ends_at && starts && draft.ends_at > starts ? draft.ends_at : starts ? new Date(Date.parse(starts) + 3 * 3_600_000).toISOString() : null
                    set({ starts_at: starts, ends_at: ends })
                  }}
                />
              </label>
              <label className={ui.field}>
                Fin
                <input className={ui.input} type="datetime-local" value={toLocalInput(draft.ends_at)} onChange={(e) => set({ ends_at: fromLocalInput(e.target.value) })} />
              </label>
            </div>
            <label className={ui.field}>
              Description
              <textarea className={ui.textarea} value={draft.summary} maxLength={1000} onChange={(e) => set({ summary: e.target.value })} placeholder="Ce qui rend ton événement immanquable, en quelques phrases." />
              <small>{draft.summary.length} / 1000</small>
            </label>
            <div className={ui.field}>
              Entrée
              <div className={ui.chips}>
                <button type="button" className={ui.chip} aria-pressed={draft.is_free === true} onClick={() => set({ is_free: true, price_text: null })}>
                  Gratuite
                </button>
                <button type="button" className={ui.chip} aria-pressed={draft.is_free === false} onClick={() => set({ is_free: false })}>
                  Payante
                </button>
              </div>
              {draft.is_free === false && (
                <input className={ui.input} value={draft.price_text ?? ''} maxLength={120} onChange={(e) => set({ price_text: e.target.value })} placeholder="12 € · 8 € tarif réduit" />
              )}
            </div>
            <label className={ui.field}>
              Lien (billetterie, réservation)
              <input className={ui.input} type="url" value={draft.link ?? ''} onChange={(e) => set({ link: e.target.value || null })} placeholder="https://…" />
            </label>
            <button type="button" className={ui.primary} onClick={() => setStep(1)}>
              Continuer : le lieu
            </button>
          </section>
        )}

        {step === 1 && (
          <section className={`${ui.card} ${ui.stack}`}>
            <p className={ui.muted}>Ton annonce apparaîtra chez les gens qui ont un fanion autour de ce lieu.</p>
            <PlacePicker
              lat={draft.lat ?? business.lat}
              lng={draft.lng ?? business.lng}
              onPick={(p) =>
                set({
                  lat: p.lat,
                  lng: p.lng,
                  ...(p.venue ? { venue: p.venue } : {}),
                  ...(p.address ? { address: p.address } : {}),
                  ...(p.city ? { city: p.city } : {}),
                })
              }
            />
            {draft.lat === null && business.lat !== null && (
              <button type="button" className={ui.secondary} onClick={() => set({ lat: business.lat, lng: business.lng, venue: draft.venue || business.name, address: business.address, city: business.city })}>
                C’est à l’adresse de {business.name}
              </button>
            )}
            <div className={ui.grid2}>
              <label className={ui.field}>
                Nom du lieu
                <input className={ui.input} value={draft.venue} maxLength={120} onChange={(e) => set({ venue: e.target.value })} placeholder={business.name} />
              </label>
              <label className={ui.field}>
                Ville
                <input className={ui.input} value={draft.city} maxLength={80} onChange={(e) => set({ city: e.target.value })} />
              </label>
            </div>
            <label className={ui.field}>
              Adresse
              <input className={ui.input} value={draft.address} maxLength={200} onChange={(e) => set({ address: e.target.value })} />
            </label>
            <button type="button" className={ui.primary} onClick={() => setStep(2)}>
              Continuer : l’affiche
            </button>
          </section>
        )}
      </fieldset>

      {step === 2 && (
        <section className={`${ui.card} ${styles.posterStep}`}>
          <div className={styles.posterFrame}>
            {draft.poster_url ? (
              <img src={draft.poster_url} alt="Ton affiche" />
            ) : (
              <div className={styles.posterEmpty}>
                <strong>Ton affiche</strong>
                <span>Choisis un modèle : il se remplit avec tes infos.</span>
              </div>
            )}
          </div>
          <div className={ui.stack}>
            <h2 className={ui.cardTitle}>L’affiche, c’est ce qui fait venir les gens.</h2>
            <p className={ui.muted}>Ouvre le studio : modèles prêts à l’emploi, tes photos, des polices d’affiche, des stickers. Tout se déplace du bout du doigt.</p>
            {!draft.poster_url && infoMissing.length > 0 && (
              <p className={ui.muted}>
                Ajoute d’abord {infoMissing.join(' et ')} : l’affiche se remplit avec, et ne doit jamais annoncer une fausse date.{' '}
                <button type="button" className={ui.link} onClick={() => setStep(0)}>
                  Compléter les infos
                </button>
              </p>
            )}
            <button type="button" className={ui.primary} onClick={() => setStudio(true)} disabled={!editable || (!draft.poster_url && infoMissing.length > 0)}>
              {draft.poster_url ? 'Retoucher l’affiche' : 'Ouvrir le studio'}
            </button>
            {draft.poster_url && (
              <button type="button" className={ui.secondary} onClick={() => setStep(3)}>
                Continuer : promouvoir
              </button>
            )}
          </div>
        </section>
      )}

      {step === 3 && (
        <section className={styles.promote}>
          <FindlyPreview event={draft} businessName={business.name} />
          <div className={ui.stack}>
            {editable ? (
              <>
                <h2 className={ui.cardTitle}>Prêt à faire venir du monde ?</h2>
                {missing.length > 0 ? (
                  <p className={ui.error}>Il manque {missing.join(', ')}.</p>
                ) : (
                  <p className={ui.muted}>
                    Ton annonce sera vérifiée par notre équipe, puis affichée « Sponsorisé » aux personnes qui ont un fanion autour de {draft.venue || 'ton lieu'}.
                  </p>
                )}
                {subscribed && plan && (
                  <div className={`${ui.card} ${styles.option} ${styles.optionMain}`}>
                    <div>
                      <strong>Avec ta formule {plan.label}</strong>
                      <span className={ui.muted}>{quotaLeft === Infinity ? 'Événements illimités' : `${quotaLeft} promotion${quotaLeft > 1 ? 's' : ''} restante${quotaLeft > 1 ? 's' : ''} ce mois-ci`}</span>
                    </div>
                    <button type="button" className={ui.primary} onClick={() => void useSubscription()} disabled={busy !== null || missing.length > 0 || quotaLeft === 0}>
                      {busy === 'sub' ? '…' : 'Promouvoir'}
                    </button>
                  </div>
                )}
                {decouverte && (
                  <div className={`${ui.card} ${styles.option} ${subscribed ? '' : styles.optionMain}`}>
                    <div>
                      <strong>
                        {decouverte.label} · {euros(decouverte.price_cents)}
                      </strong>
                      <span className={ui.muted}>Cet événement, mis en avant {decouverte.duration_days} jours.</span>
                    </div>
                    <button type="button" className={subscribed ? ui.secondary : ui.primary} onClick={() => void pay()} disabled={busy !== null || missing.length > 0}>
                      {busy === 'pay' ? '…' : 'Payer et envoyer'}
                    </button>
                  </div>
                )}
                {!subscribed && (
                  <button type="button" className={`${ui.card} ${styles.upsell}`} onClick={() => navigate('/abonnement')}>
                    <strong>Plusieurs événements par mois ?</strong>
                    <span className={ui.muted}>Avec Pro (29 €/mois), 5 promotions incluses. Avec Premium, illimité et une notification aux gens qui ont un fanion à côté.</span>
                  </button>
                )}
                <p className={`${ui.muted} ${ui.small}`}>Paiement sécurisé par Stripe. Annonce refusée = remboursée.</p>
              </>
            ) : (
              <>
                <h2 className={ui.cardTitle}>{draft.status === 'pending' ? 'En validation' : draft.status === 'approved' ? 'En ligne' : 'Terminé'}</h2>
                <p className={ui.muted}>Voilà comment les gens voient ton annonce dans Findly.</p>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
