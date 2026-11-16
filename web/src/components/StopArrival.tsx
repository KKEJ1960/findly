import { useNow } from '../hooks/useNow'
import type { TransitState } from '../hooks/useTransitPlan'
import type { RideLeg } from '../lib/route'
import { kindOf, lineCode, NOUN } from '../lib/transit'
import styles from './StopArrival.module.css'
import { LineBadge, Picto } from './TransitPlanView'

/** L'arrêt où je vais monter : position exacte (poteau / quai), et la montée prévue. */
export type StopTarget = { lat: number; lng: number; name: string; ride: RideLeg; entrance: string | null }

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

/**
 * « Tu es à l'arrêt » : quoi chercher des yeux, quel véhicule prendre, quand il passe et où
 * descendre. Pensé pour quelqu'un qui n'a jamais pris ce réseau.
 */
export function StopArrival({ stop, state, onBack }: { stop: StopTarget; state: TransitState; onBack: () => void }) {
  const now = useNow(5_000)
  const ride = stop.ride
  const kind = kindOf(ride.line)
  const noun = NOUN[kind]
  const code = lineCode(ride.line)
  const rail = kind === 'metro' || kind === 'rer' || kind === 'train'
  // Prochains passages en direct pour cette ligne, sinon l'heure prévue du trajet.
  const upcoming = (state.departures ?? []).filter((d) => Date.parse(d.time) > now - 30_000).slice(0, 3)
  const next = upcoming[0]?.time ?? ride.departure
  const minutes = Math.round((Date.parse(next) - now) / 60_000)

  return (
    <div className={styles.card} style={{ ['--line' as string]: ride.line.color ?? 'var(--accent)', ['--line-text' as string]: ride.line.textColor ?? 'var(--on-accent)' }}>
      <div className={styles.head}>
        <span className={styles.check} aria-hidden="true">
          ✓
        </span>
        <span>
          <span className={styles.kicker}>Tu es à l’arrêt</span>
          <strong className={styles.stopName}>{stop.name}</strong>
        </span>
      </div>

      <ol className={styles.steps}>
        <li>
          <span className={styles.num}>1</span>
          <span>
            {rail ? (
              <>
                Va sur le <strong>quai direction « {ride.direction} »</strong>. Le nom est écrit sur les panneaux au-dessus des voies.
              </>
            ) : (
              <>
                Cherche le <strong>poteau marqué « {stop.name} »</strong> avec le numéro <LineBadge line={ride.line} />. C’est le point sur la
                carte : suis la flèche si tu ne le vois pas.
              </>
            )}
          </span>
        </li>
        <li>
          <span className={styles.num}>2</span>
          <span>
            Monte dans le {noun} <LineBadge line={ride.line} /> qui affiche <strong>« {ride.direction} »</strong>
            {rail ? ' sur les écrans du quai.' : ' à l’avant.'}
          </span>
        </li>
        <li>
          <span className={styles.num}>3</span>
          <span>
            Descends à <strong>« {ride.to.name} »</strong>, dans {ride.stops} arrêt{ride.stops > 1 ? 's' : ''}. Findly te prévient juste avant.
          </span>
        </li>
      </ol>

      <div className={styles.next}>
        <Picto kind={kind} size={26} />
        <span>
          <span className={styles.nextLabel}>Prochain {noun} {code}</span>
          <strong>{minutes <= 0 ? 'il arrive' : `dans ${minutes} min`}</strong>
          <span className={styles.nextTimes}>
            {(upcoming.length ? upcoming.map((d) => d.time) : [ride.departure]).map((t) => hhmm(t)).join(' · ')}
          </span>
        </span>
      </div>

      <button type="button" className={styles.back} onClick={onBack}>
        Revoir tout le trajet
      </button>
    </div>
  )
}
