import type { LiveSearch } from '../hooks/useLiveSearch'
import styles from './DebugPanel.module.css'

const ERROR_NAMES: Record<number, string> = { 1: 'PERMISSION_DENIED', 2: 'POSITION_UNAVAILABLE', 3: 'TIMEOUT' }

const age = (at: number | undefined, now: number) => (at === undefined ? '—' : `${Math.max(0, Math.round((now - at) / 1000))} s`)

/**
 * Diagnostic de la géolocalisation (activé par ?debug=1). Affiché uniquement sur cet
 * appareil : rien n'est envoyé au serveur ni à l'ami.
 */
export function DebugPanel({ sharing, now, peerFresh }: { sharing: LiveSearch; now: number; peerFresh: boolean }) {
  const rows: [string, string][] = [
    ['GPS', sharing.gps],
    ['Permission', sharing.permission],
    ['Erreur', sharing.gpsError ? `${sharing.gpsError.code} ${ERROR_NAMES[sharing.gpsError.code] ?? ''}`.trim() : '—'],
    ['Message', sharing.gpsError?.message || '—'],
    ['Haute précision', sharing.highAccuracy ? 'oui' : 'non (repli)'],
    ['Ma précision', sharing.me ? `± ${Math.round(sharing.me.accuracy)} m` : '—'],
    ['Âge de ma position', age(sharing.me?.at, now)],
    ['Niveau envoyé', sharing.sharedPrecision ?? '—'],
    ['Niveau reçu', sharing.peer?.precision ?? '—'],
    ['Précision reçue', sharing.peer?.accuracy !== undefined ? `± ${sharing.peer.accuracy} m` : '—'],
    ['Âge position reçue', age(sharing.peer?.receivedAt, now)],
    ['Position ami valide', peerFresh ? 'oui' : 'non'],
    ['Ami en pause', sharing.peerPausedAt !== null ? `depuis ${age(sharing.peerPausedAt, now)}` : 'non'],
    ['Longue distance', sharing.longDistance ? 'oui' : 'non'],
  ]
  return (
    <aside className={styles.panel} aria-label="Diagnostic de localisation">
      <strong>Diagnostic (local)</strong>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  )
}
