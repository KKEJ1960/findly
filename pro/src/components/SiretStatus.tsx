import type { SiretCheck } from '../lib/types'
import styles from './SiretStatus.module.css'

const TEXT: Record<SiretCheck['status'], { tone: 'ok' | 'warn' | 'bad'; title: string; body: (c: SiretCheck) => string }> = {
  verified: {
    tone: 'ok',
    title: 'SIRET vérifié',
    body: (c) => `${c.official_name ?? 'Entreprise'}${c.official_address ? `, ${c.official_address}` : ''}. Tes annonces seront validées plus vite.`,
  },
  name_mismatch: {
    tone: 'warn',
    title: 'Nom différent de l’annuaire officiel',
    body: (c) =>
      `Ce SIRET appartient à « ${c.official_name ?? '?'} ». Si c’est bien ton entreprise sous un autre nom commercial, pas d’inquiétude : notre équipe vérifie à la main.`,
  },
  closed: {
    tone: 'bad',
    title: 'Établissement fermé',
    body: () => 'L’annuaire officiel indique que cet établissement est fermé. Vérifie le numéro : c’est peut-être celui d’un ancien local.',
  },
  not_found: {
    tone: 'bad',
    title: 'SIRET introuvable',
    body: () => 'Ce numéro n’existe pas dans l’annuaire officiel des entreprises. Vérifie-le sur ton extrait Kbis.',
  },
  unavailable: {
    tone: 'warn',
    title: 'Vérification en attente',
    body: () => 'L’annuaire officiel ne répond pas pour l’instant. Enregistre à nouveau plus tard, ou laisse notre équipe vérifier.',
  },
}

/** Le verdict de l'annuaire officiel sur le SIRET de l'entreprise. */
export function SiretStatus({ check }: { check: SiretCheck }) {
  const t = TEXT[check.status]
  return (
    <div className={styles.box} data-tone={t.tone} role="status">
      <strong>
        {t.tone === 'ok' ? '✓ ' : t.tone === 'bad' ? '✕ ' : '! '}
        {t.title}
      </strong>
      <span>{t.body(check)}</span>
    </div>
  )
}
