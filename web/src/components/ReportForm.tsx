import { useId, useState } from 'react'
import { ApiError, blockUser, reportUser, type ReportReason } from '../lib/api'
import ui from '../pages/ui.module.css'
import styles from './ReportForm.module.css'

export const REPORT_REASONS: { value: ReportReason; label: string; hint: string }[] = [
  { value: 'harcelement', label: 'Harcèlement', hint: 'Messages, recherches ou demandes insistantes' },
  { value: 'danger', label: 'Je ne me sens pas en sécurité', hint: 'Comportement inquiétant, suivi' },
  { value: 'contenu_inapproprie', label: 'Contenu inapproprié', hint: 'Photo, nom, pseudo ou bio choquants' },
  { value: 'faux_profil', label: 'Faux profil', hint: 'Se fait passer pour quelqu’un d’autre' },
  { value: 'spam', label: 'Spam', hint: 'Demandes en masse, publicité' },
  { value: 'autre', label: 'Autre chose', hint: 'Explique en quelques mots' },
]

type Props = {
  userId: string
  name: string
  /** Lieu concerné (photo ou nom d'un lieu partagé). */
  placeId?: string | null
  /** Propose « Bloquer aussi » (déjà bloqué : non). */
  canBlock?: boolean
  onDone: (blocked: boolean) => void
  onCancel: () => void
}

/** Signaler un compte : motif, détails facultatifs, et blocage dans la foulée si on veut. */
export function ReportForm({ userId, name, placeId = null, canBlock = true, onDone, onCancel }: Props) {
  const id = useId()
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [details, setDetails] = useState('')
  const [alsoBlock, setAlsoBlock] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  const submit = async () => {
    if (!reason) return
    setBusy(true)
    setError(null)
    try {
      await reportUser(userId, reason, details, placeId)
      if (alsoBlock && canBlock) await blockUser(userId)
      setSent(true)
      setTimeout(() => onDone(alsoBlock && canBlock), 1800)
    } catch (err) {
      setError(err instanceof ApiError && err.details ? err.details : 'Signalement impossible pour le moment. Réessaie.')
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <div className={styles.sent} role="status">
        <strong>Merci, c’est noté.</strong>
        <span>On regarde ça. {name} ne saura pas que tu l’as signalé.</span>
      </div>
    )
  }

  return (
    <div className={styles.form}>
      <p className={styles.intro}>
        Pourquoi signales-tu {placeId ? 'ce lieu' : name} ? {name} ne saura pas que c’est toi.
      </p>
      <div role="radiogroup" aria-label="Motif du signalement" className={styles.reasons}>
        {REPORT_REASONS.map((r) => (
          <button key={r.value} type="button" role="radio" aria-checked={reason === r.value} className={styles.reason} onClick={() => setReason(r.value)}>
            <span className={styles.dot} aria-hidden="true" />
            <span>
              <span className={styles.reasonLabel}>{r.label}</span>
              <span className={styles.reasonHint}>{r.hint}</span>
            </span>
          </button>
        ))}
      </div>
      <label className={ui.field} htmlFor={`${id}-details`}>
        <span className={ui.label}>Détails (facultatif)</span>
        <textarea
          id={`${id}-details`}
          className={`${ui.input} ${styles.details}`}
          maxLength={500}
          rows={3}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Ce qui s’est passé, en quelques mots"
        />
      </label>
      {canBlock && (
        <label className={ui.checkbox}>
          <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} />
          Bloquer aussi {name}
        </label>
      )}
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      <div className={ui.actions}>
        <button type="button" className={ui.danger} disabled={!reason || busy} onClick={() => void submit()}>
          {busy ? 'Envoi…' : 'Signaler'}
        </button>
        <button type="button" className={ui.secondary} disabled={busy} onClick={onCancel}>
          Annuler
        </button>
      </div>
    </div>
  )
}
