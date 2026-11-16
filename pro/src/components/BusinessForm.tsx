import { useState, type FormEvent } from 'react'
import type { BusinessInput } from '../lib/api'
import { PlacePicker } from './PlacePicker'
import ui from '../styles/ui.module.css'

/**
 * Un SIRET : 14 chiffres dont le dernier est une clé de contrôle (formule de Luhn),
 * ce qui attrape la plupart des fautes de frappe. Exception : La Poste (SIREN 356000000).
 */
export function siretCheck(raw: string): 'empty' | 'incomplete' | 'too_long' | 'invalid' | 'ok' {
  const digits = raw.replace(/\s/g, '')
  if (!digits) return 'empty'
  if (/\D/.test(digits)) return 'invalid'
  if (digits.length < 14) return 'incomplete'
  if (digits.length > 14) return 'too_long'
  if (digits.startsWith('356000000')) return [...digits].reduce((a, d) => a + Number(d), 0) % 5 === 0 ? 'ok' : 'invalid'
  const sum = [...digits].reverse().reduce((acc, d, i) => {
    let n = Number(d)
    if (i % 2 === 1) n = n * 2 > 9 ? n * 2 - 9 : n * 2
    return acc + n
  }, 0)
  return sum % 10 === 0 ? 'ok' : 'invalid'
}

const SIRET_HINT = {
  empty: 'Recommandé : tes annonces sont validées plus vite.',
  incomplete: '',
  too_long: 'Trop de chiffres : un SIRET en compte 14.',
  invalid: 'Ce numéro n’existe pas : vérifie-le sur ton extrait Kbis ou sur annuaire-entreprises.data.gouv.fr.',
  ok: 'Numéro valide ✓',
} as const

type Props = {
  initial: BusinessInput
  submitLabel: string
  onSubmit: (input: BusinessInput) => Promise<void>
}

/** Les infos de l'entreprise (vérifiées par l'admin en cas de doute : SIRET, site). */
export function BusinessForm({ initial, submitLabel, onSubmit }: Props) {
  const [form, setForm] = useState<BusinessInput>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const set = (patch: Partial<BusinessInput>) => {
    setSaved(false)
    setForm((f) => ({ ...f, ...patch }))
  }

  const siretDigits = (form.siret ?? '').replace(/\s/g, '')
  const siretStatus = siretCheck(siretDigits)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const siret = (form.siret ?? '').replace(/\s/g, '')
      const status = siretCheck(siret)
      if (status === 'incomplete' || status === 'too_long') throw new Error('Le SIRET compte 14 chiffres.')
      if (status === 'invalid') throw new Error(SIRET_HINT.invalid)
      if (form.website && !/^https?:\/\//i.test(form.website)) throw new Error('L’adresse du site commence par https://')
      await onSubmit({ ...form, siret })
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Enregistrement impossible. Réessaie.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className={ui.stack} onSubmit={(e) => void submit(e)}>
      <label className={ui.field}>
        Nom de l’entreprise
        <input className={ui.input} value={form.name} onChange={(e) => set({ name: e.target.value })} required minLength={2} maxLength={80} placeholder="Le Petit Bistrot" />
      </label>
      <div className={ui.grid2}>
        <label className={ui.field}>
          Email de contact
          <input className={ui.input} type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} required />
        </label>
        <label className={ui.field}>
          Téléphone
          <input className={ui.input} type="tel" value={form.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} placeholder="Facultatif" />
        </label>
        <label className={ui.field}>
          Site internet
          <input className={ui.input} type="url" value={form.website ?? ''} onChange={(e) => set({ website: e.target.value })} placeholder="https://…" />
        </label>
        <label className={ui.field}>
          SIRET
          <input
            className={ui.input}
            inputMode="numeric"
            autoComplete="off"
            value={form.siret ?? ''}
            onChange={(e) => set({ siret: e.target.value.replace(/[^\d ]/g, '') })}
            placeholder="14 chiffres, ex. 732 829 320 00074"
            aria-invalid={siretStatus === 'invalid' || siretStatus === 'too_long' || undefined}
          />
          <small className={siretStatus === 'ok' ? ui.okText : siretStatus === 'invalid' || siretStatus === 'too_long' ? ui.errorText : undefined}>
            {siretStatus === 'incomplete' ? `${siretDigits.length} / 14 chiffres` : SIRET_HINT[siretStatus]}
          </small>
        </label>
      </div>
      <div className={ui.field}>
        Adresse principale
        <PlacePicker
          lat={form.lat ?? null}
          lng={form.lng ?? null}
          onPick={(p) =>
            set({
              lat: p.lat,
              lng: p.lng,
              ...(p.address !== undefined ? { address: [p.venue, p.address].filter(Boolean).join(', ') || p.address } : {}),
              ...(p.city !== undefined ? { city: p.city } : {}),
            })
          }
        />
        {(form.address || form.city) && (
          <small>
            {form.address}
            {form.address && form.city ? ', ' : ''}
            {form.city}
          </small>
        )}
      </div>
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      {saved && <p className={ui.success}>C’est enregistré.</p>}
      <button type="submit" className={`${ui.primary} ${ui.full}`} disabled={busy}>
        {busy ? '…' : submitLabel}
      </button>
    </form>
  )
}
