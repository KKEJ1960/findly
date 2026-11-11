import { useNow } from '../hooks/useNow'
import type { TransitState } from '../hooks/useTransitPlan'
import type { RideLeg, TransitLine, TransitPlan } from '../lib/route'
import styles from './TransitPlanView.module.css'

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** « dans 6 min », « dans 1 h 05 », « maintenant », « parti ». */
function countdown(iso: string, now: number): string {
  const s = Math.round((Date.parse(iso) - now) / 1000)
  if (s < -45) return 'parti'
  if (s < 45) return 'maintenant'
  const m = Math.round(s / 60)
  if (m < 60) return `dans ${m} min`
  return `dans ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

/** Retard (+3 min) ou avance par rapport à l'horaire prévu. */
function delayMinutes(leg: RideLeg): number {
  if (!leg.baseDeparture) return 0
  return Math.round((Date.parse(leg.departure) - Date.parse(leg.baseDeparture)) / 60_000)
}

function LinePill({ line }: { line: TransitLine }) {
  return (
    <span className={styles.pill} style={{ background: line.color ?? 'var(--surface-2)', color: line.textColor ?? 'var(--text)' }}>
      {line.label}
    </span>
  )
}

const minutes = (s: number) => Math.max(1, Math.round(s / 60))

/** Texte de perturbation propre : entités HTML décodées, sans pictogrammes en tête, coupé proprement. */
function cleanDisruption(raw: string): string {
  const decoded = raw
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&(#39|apos);/g, '’')
    .replace(/&quot;/g, '"')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/\s+/g, ' ')
    .trim()
  return decoded.length > 180 ? `${decoded.slice(0, 177).replace(/\s+\S*$/, '')}…` : decoded
}

const ICONS = {
  walk: '<circle cx="13" cy="4" r="2"/><path d="M10 21l2-6 3 3v4M8 12l2-4 4 1 2 4 3 1M10 8l-2 7"/>',
  wait: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
  flag: '<path d="M6 21V4"/><path d="M6 4h11l-2.5 4 2.5 4H6"/>',
}

function StepIcon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg
      className={styles.icon}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  )
}

type Props = {
  state: TransitState
  plan: TransitPlan
  /** « au fanion », « à Bianca » */
  destination: string
  /** Passer en mode « À pied » (quand c'est plus utile). */
  onWalk?: () => void
}

/**
 * Feuille de route en transports, façon IDFM mais à la sauce Findly : prochaine
 * montée en grand (compte à rebours), étapes détaillées, retards, prochains passages.
 */
export function TransitPlanView({ state, plan, destination, onWalk }: Props) {
  const now = useNow(5_000)
  const { riding, nextRide, departures } = state
  // Passage réel correspondant au trajet : le premier que je peux attraper (pas avant l'horaire
  // prévu du trajet, qui tient compte de la marche jusqu'à l'arrêt), à 20 min près.
  const planned = nextRide ? Date.parse(nextRide.departure) : 0
  const live = nextRide ? (departures?.find((d) => Date.parse(d.time) >= planned - 120_000 && Date.parse(d.time) - planned < 20 * 60_000) ?? null) : null
  const nextTime = nextRide ? (live?.time ?? nextRide.departure) : null
  const nextIsLive = live ? live.realtime : !!nextRide?.realtime

  const rides = plan.legs.filter((l) => l.kind === 'ride')
  // Aucun bus ni train (souvent la nuit) : on le dit clairement et on propose la marche.
  if (rides.length === 0 || plan.walkOnly) {
    const walk = plan.walkDuration ?? Math.max(0, (Date.parse(plan.arrival) - Date.parse(plan.departure)) / 1000)
    return (
      <div className={styles.plan}>
        <div className={`${styles.now} ${styles.nowEmpty}`}>
          <span className={styles.nowKicker}>Transports</span>
          <strong className={styles.nowMain}>Pas de bus ni de train utile pour l’instant</strong>
          <span className={styles.nowMeta}>
            À pied : environ {minutes(walk)} min{walk > 0 && ` · arrivée vers ${hhmm(new Date(now + walk * 1000).toISOString())}`}
          </span>
        </div>
        {onWalk && (
          <button type="button" className={styles.switch} onClick={onWalk}>
            Passer en mode « À pied »
          </button>
        )}
        <p className={styles.footnote}>Le trajet se recalcule tout seul : dès qu’un bus ou un train devient utile, il s’affiche ici.</p>
      </div>
    )
  }
  // Marcher irait nettement plus vite que les transports.
  const tripSeconds = (Date.parse(plan.arrival) - now) / 1000
  const walkFaster = plan.walkDuration != null && plan.walkDuration < tripSeconds - 5 * 60

  return (
    <div className={styles.plan}>
      {walkFaster && (
        <p className={styles.hintWalk}>
          À pied c’est plus rapide ({minutes(plan.walkDuration!)} min).
          {onWalk && (
            <button type="button" className={styles.switchInline} onClick={onWalk}>
              Y aller à pied
            </button>
          )}
        </p>
      )}
      {/* En haut : ce qu'il faut faire maintenant. */}
      {riding ? (
        <div className={`${styles.now} ${styles.nowRiding}`}>
          <span className={styles.nowKicker}>
            Tu es dans le <LinePill line={riding.line} />
          </span>
          <strong className={styles.nowMain}>Descends à {riding.to.name}</strong>
          <span className={styles.nowMeta}>
            {hhmm(riding.arrival)} · {countdown(riding.arrival, now)}
          </span>
        </div>
      ) : nextRide && nextTime ? (
        <div className={styles.now}>
          <span className={styles.nowKicker}>
            Prochain départ <LinePill line={nextRide.line} /> {nextIsLive && <span className={styles.live}>temps réel</span>}
          </span>
          <strong className={styles.nowMain}>
            {hhmm(nextTime)} · {countdown(nextTime, now)}
          </strong>
          <span className={styles.nowMeta}>
            direction {nextRide.direction} · à {nextRide.from.name}
          </span>
        </div>
      ) : null}

      <ol className={styles.legs}>
        {plan.legs.map((leg, i) => {
          if (leg.kind === 'walk') {
            return (
              <li key={i} className={styles.walk}>
                <StepIcon name="walk" />
                Marche {minutes(leg.duration)} min{i === plan.legs.length - 1 || !leg.to ? ` jusqu’${destination}` : ` jusqu’à ${leg.to}`}
              </li>
            )
          }
          if (leg.kind === 'wait') {
            return (
              <li key={i} className={styles.walk}>
                <StepIcon name="wait" />
                Attente {minutes(leg.duration)} min
              </li>
            )
          }
          const delay = delayMinutes(leg)
          const isNext = leg === nextRide
          const isRiding = leg === riding
          const gone = !isRiding && Date.parse(leg.arrival) < now
          return (
            <li key={i} className={`${styles.ride} ${isNext || isRiding ? styles.rideActive : ''} ${gone ? styles.rideGone : ''}`} style={{ ['--line' as string]: leg.line.color ?? 'var(--accent)' }}>
              <div className={styles.rideHead}>
                <LinePill line={leg.line} />
                <span className={styles.direction}>direction {leg.direction}</span>
                {leg.realtime && <span className={styles.live}>temps réel</span>}
              </div>
              <div className={styles.stops}>
                <span>
                  <strong>{hhmm(leg.departure)}</strong> {leg.from.name}
                  {delay > 0 && <span className={styles.late}> +{delay} min</span>}
                  {delay < 0 && <span className={styles.early}> {delay} min</span>}
                </span>
                <span className={styles.between}>
                  {leg.stops} arrêt{leg.stops > 1 ? 's' : ''}
                </span>
                <span>
                  <strong>{hhmm(leg.arrival)}</strong> {leg.to.name}
                </span>
              </div>
              {isNext && departures && departures.length > 1 && (
                <div className={styles.nexts}>
                  Prochains passages :{' '}
                  {departures.slice(0, 4).map((d) => (
                    <span key={d.time} className={d.realtime ? styles.nextLive : undefined}>
                      {hhmm(d.time)}
                    </span>
                  ))}
                </div>
              )}
              {leg.disruption && <p className={styles.disruption}>⚠ {cleanDisruption(leg.disruption)}</p>}
            </li>
          )
        })}
        <li className={styles.arrival}>
          <StepIcon name="flag" />
          Arrivée prévue <strong>{hhmm(plan.arrival)}</strong>
        </li>
      </ol>

      {plan.alternatives.length > 0 && !riding && (
        <div className={styles.alternatives}>
          <span>Autres départs :</span>
          {plan.alternatives.map((a) => (
            <span key={a.departure} className={styles.alt}>
              {hhmm(a.departure)}
              {a.firstLine ? ` · ${a.firstLine}` : ''} → {hhmm(a.arrival)}
            </span>
          ))}
        </div>
      )}
      <p className={styles.footnote}>
        {plan.realtime ? 'Horaires en temps réel du réseau Île-de-France Mobilités.' : 'Horaires prévus du réseau (pas de temps réel publié pour ce trajet).'} Mis à jour en
        avançant.
      </p>
    </div>
  )
}
