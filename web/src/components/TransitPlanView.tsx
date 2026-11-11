import { useState } from 'react'
import { useNow } from '../hooks/useNow'
import type { TransitState } from '../hooks/useTransitPlan'
import type { RideLeg, TransitLine, TransitPlan } from '../lib/route'
import styles from './TransitPlanView.module.css'

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const minutes = (s: number) => Math.max(1, Math.round(s / 60))

/** « 8 min », « 1 h 05 », null si c'est maintenant ou passé. */
function untilText(iso: string, now: number): string | null {
  const s = Math.round((Date.parse(iso) - now) / 1000)
  if (s < 45) return null
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

function delayMinutes(leg: RideLeg): number {
  if (!leg.baseDeparture) return 0
  return Math.round((Date.parse(leg.departure) - Date.parse(leg.baseDeparture)) / 60_000)
}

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
  return decoded.length > 220 ? `${decoded.slice(0, 217).replace(/\s+\S*$/, '')}…` : decoded
}

// ------------------------------------------------------------------ Pictogrammes
type Kind = 'bus' | 'metro' | 'rer' | 'train' | 'tram' | 'walk' | 'wait' | 'flag'

function kindOf(line: TransitLine): Kind {
  const m = `${line.mode} ${line.label}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  if (/\bmetro\b/.test(m)) return 'metro'
  if (/\brer\b/.test(m)) return 'rer'
  if (/\btram/.test(m)) return 'tram'
  if (/\b(train|transilien|ter)\b/.test(m)) return 'train'
  return 'bus'
}

const NOUN: Record<Kind, string> = { bus: 'bus', metro: 'métro', rer: 'RER', train: 'train', tram: 'tram', walk: '', wait: '', flag: '' }

/** Petits véhicules dessinés (face avant), lisibles même sans lire le texte. */
const PICTO: Record<Kind, string> = {
  bus: '<rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 11h14M8 6h8"/><circle cx="8.5" cy="14.5" r="1"/><circle cx="15.5" cy="14.5" r="1"/><path d="M7 18v2M17 18v2"/>',
  metro: '<rect x="5" y="3" width="14" height="15" rx="5"/><path d="M8 9h8"/><circle cx="9" cy="13.5" r="1"/><circle cx="15" cy="13.5" r="1"/><path d="M8 18l-2 3M16 18l2 3"/>',
  rer: '<rect x="4" y="3" width="16" height="15" rx="4"/><path d="M4 10h16M9 3v7M15 3v7"/><circle cx="8" cy="14" r="1"/><circle cx="16" cy="14" r="1"/><path d="M7 18l-2 3M17 18l2 3"/>',
  train: '<path d="M6 18V8a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v10z"/><path d="M6 11h12"/><circle cx="9" cy="14.5" r="1"/><circle cx="15" cy="14.5" r="1"/><path d="M8 18l-2 3M16 18l2 3"/>',
  tram: '<rect x="6" y="5" width="12" height="13" rx="3"/><path d="M9 2h6M12 2v3M6 11h12"/><circle cx="9" cy="14.5" r="1"/><circle cx="15" cy="14.5" r="1"/><path d="M8 18l-2 3M16 18l2 3"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="M10 21l2-6 3 3v4M8 12l2-4 4 1 2 4 3 1M10 8l-2 7"/>',
  wait: '<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/>',
  flag: '<path d="M6 21V4"/><path d="M6 4h11l-2.5 4 2.5 4H6"/>',
}

function Picto({ kind, size = 22 }: { kind: Kind; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: PICTO[kind] }}
    />
  )
}

/** Pastille de ligne : pictogramme + numéro, aux couleurs officielles. */
function LineBadge({ line, big = false }: { line: TransitLine; big?: boolean }) {
  const code = line.label.replace(/^(Bus|Train|RER|Métro|Metro|Tram)\s+/i, '')
  return (
    <span
      className={`${styles.badge} ${big ? styles.badgeBig : ''}`}
      style={{ background: line.color ?? 'var(--accent)', color: line.textColor ?? 'var(--on-accent)' }}
    >
      <Picto kind={kindOf(line)} size={big ? 22 : 16} />
      <span>{code}</span>
    </span>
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
 * Feuille de route en transports, comprise d'un coup d'œil (même sans parler français) :
 * pictogrammes des véhicules aux couleurs des lignes, trajet dessiné comme un plan de
 * métro, badges « MONTE » / « DESCENDS », arrêts en points, prochain départ en grand.
 */
export function TransitPlanView({ state, plan, destination, onWalk }: Props) {
  const now = useNow(5_000)
  const [openInfo, setOpenInfo] = useState<number | null>(null)
  const { riding, nextRide, departures } = state

  const planned = nextRide ? Date.parse(nextRide.departure) : 0
  const live = nextRide
    ? (departures?.find((d) => Date.parse(d.time) >= planned - 120_000 && Date.parse(d.time) - planned < 20 * 60_000) ?? null)
    : null
  const nextTime = nextRide ? (live?.time ?? nextRide.departure) : null
  const nextIsLive = live ? live.realtime : !!nextRide?.realtime
  const later =
    nextRide && departures && nextTime ? departures.filter((d) => Date.parse(d.time) > Date.parse(nextTime) + 30_000).slice(0, 2) : []

  const rides = plan.legs.filter((l) => l.kind === 'ride')

  // Aucun bus ni train (souvent la nuit) : on le dit clairement et on propose la marche.
  if (rides.length === 0 || plan.walkOnly) {
    const walk = plan.walkDuration ?? Math.max(0, (Date.parse(plan.arrival) - Date.parse(plan.departure)) / 1000)
    return (
      <div className={styles.plan}>
        <div className={`${styles.hero} ${styles.heroEmpty}`}>
          <span className={styles.heroIcon}>
            <Picto kind="walk" size={30} />
          </span>
          <span className={styles.heroText}>
            <strong>Pas de bus ni de train utile pour l’instant</strong>
            <span>
              À pied : environ {minutes(walk)} min{walk > 0 && ` · arrivée vers ${hhmm(new Date(now + walk * 1000).toISOString())}`}
            </span>
          </span>
        </div>
        {onWalk && (
          <button type="button" className={styles.switch} onClick={onWalk}>
            <Picto kind="walk" size={18} /> Y aller à pied
          </button>
        )}
        <p className={styles.footnote}>Dès qu’un bus ou un train devient utile, il s’affiche ici tout seul.</p>
      </div>
    )
  }

  const tripSeconds = (Date.parse(plan.arrival) - now) / 1000
  const walkFaster = plan.walkDuration != null && plan.walkDuration < tripSeconds - 5 * 60
  const until = nextTime ? untilText(nextTime, now) : null
  const hurry = nextTime ? Date.parse(nextTime) - now < 2 * 60_000 : false
  const ridingLeft = riding ? untilText(riding.arrival, now) : null

  return (
    <div className={styles.plan}>
      {/* ---------------------------------------------------------------- Maintenant, en grand */}
      {riding ? (
        <div className={`${styles.hero} ${styles.heroRiding}`} style={{ ['--line' as string]: riding.line.color ?? 'var(--accent)' }}>
          <span className={styles.heroIcon}>
            <Picto kind={kindOf(riding.line)} size={30} />
          </span>
          <span className={styles.heroText}>
            <span className={styles.heroKicker}>
              Tu es dans le {NOUN[kindOf(riding.line)]} <LineBadge line={riding.line} />
            </span>
            <strong>
              Descends à <em>{riding.to.name}</em>
            </strong>
            <span>
              {hhmm(riding.arrival)}
              {ridingLeft ? ` · dans ${ridingLeft}` : ' · maintenant'}
            </span>
          </span>
        </div>
      ) : nextRide && nextTime ? (
        <div className={`${styles.hero} ${hurry ? styles.heroHurry : ''}`} style={{ ['--line' as string]: nextRide.line.color ?? 'var(--accent)' }}>
          <span className={styles.heroIcon}>
            <Picto kind={kindOf(nextRide.line)} size={30} />
          </span>
          <span className={styles.heroText}>
            <span className={styles.heroKicker}>
              Ton {NOUN[kindOf(nextRide.line)]} <LineBadge line={nextRide.line} /> {nextIsLive && <span className={styles.live}>en direct</span>}
            </span>
            <strong>{until ? `part dans ${until}` : 'part maintenant, cours !'}</strong>
            <span>
              {hhmm(nextTime)} · arrêt <em>{nextRide.from.name}</em>
            </span>
          </span>
        </div>
      ) : null}

      {walkFaster && (
        <p className={styles.hintWalk}>
          <Picto kind="walk" size={16} /> À pied c’est plus rapide ({minutes(plan.walkDuration!)} min).
          {onWalk && (
            <button type="button" className={styles.switchInline} onClick={onWalk}>
              Y aller à pied
            </button>
          )}
        </p>
      )}

      {/* ---------------------------------------------------------------- Le trajet, dessiné */}
      <ol className={styles.journey}>
        {plan.legs.map((leg, i) => {
          const last = i === plan.legs.length - 1
          if (leg.kind === 'walk') {
            return (
              <li key={i} className={`${styles.step} ${styles.stepWalk}`}>
                <span className={styles.rail} aria-hidden="true">
                  <span className={styles.dotSmall} />
                </span>
                <span className={styles.stepIcon}>
                  <Picto kind="walk" size={18} />
                </span>
                <span className={styles.stepText}>
                  <strong>Marche {minutes(leg.duration)} min</strong>
                  <span>{last || !leg.to ? `jusqu’${destination}` : `jusqu’à ${leg.to}`}</span>
                </span>
              </li>
            )
          }
          if (leg.kind === 'wait') {
            return (
              <li key={i} className={`${styles.step} ${styles.stepWalk}`}>
                <span className={styles.rail} aria-hidden="true">
                  <span className={styles.dotSmall} />
                </span>
                <span className={styles.stepIcon}>
                  <Picto kind="wait" size={18} />
                </span>
                <span className={styles.stepText}>
                  <strong>Attends {minutes(leg.duration)} min</strong>
                  <span>à l’arrêt</span>
                </span>
              </li>
            )
          }
          const kind = kindOf(leg.line)
          const delay = delayMinutes(leg)
          const isNext = leg === nextRide
          const isRiding = leg === riding
          const gone = !isRiding && Date.parse(leg.arrival) < now
          const dots = Math.min(leg.stops, 12)
          return (
            <li
              key={i}
              className={`${styles.step} ${styles.stepRide} ${isNext || isRiding ? styles.stepActive : ''} ${gone ? styles.stepGone : ''}`}
              style={{ ['--line' as string]: leg.line.color ?? 'var(--accent)' }}
            >
              <span className={styles.rail} aria-hidden="true">
                <span className={styles.dotBig} />
                <span className={styles.railFill} />
                <span className={styles.dotBig} />
              </span>
              <div className={styles.ride}>
                <div className={styles.station}>
                  <span className={`${styles.tag} ${styles.tagOn}`}>Monte</span>
                  <span className={styles.stationName}>{leg.from.name}</span>
                  <span className={styles.time}>
                    {hhmm(leg.departure)}
                    {delay > 0 && <span className={styles.late}> +{delay}</span>}
                  </span>
                </div>
                <div className={styles.vehicle}>
                  <LineBadge line={leg.line} big />
                  <span className={styles.direction}>
                    <span>
                      <span className={styles.arrow} aria-hidden="true">
                        →
                      </span>{' '}
                      {leg.direction}
                    </span>
                    <small>le nom écrit à l’avant du {NOUN[kind]}</small>
                  </span>
                </div>
                <div className={styles.stopsRow} aria-label={`${leg.stops} arrêts`}>
                  {Array.from({ length: dots }, (_, d) => (
                    <span key={d} className={styles.stopDot} />
                  ))}
                  <span>
                    {leg.stops} arrêt{leg.stops > 1 ? 's' : ''}
                    {leg.realtime && <span className={styles.live}> en direct</span>}
                  </span>
                </div>
                <div className={styles.station}>
                  <span className={`${styles.tag} ${styles.tagOff}`}>Descends</span>
                  <span className={styles.stationName}>{leg.to.name}</span>
                  <span className={styles.time}>{hhmm(leg.arrival)}</span>
                </div>
                {isNext && later.length > 0 && (
                  <p className={styles.missed}>
                    Si tu le rates :{' '}
                    {later.map((d) => (
                      <span key={d.time} className={d.realtime ? styles.chipLive : styles.chip}>
                        {hhmm(d.time)}
                      </span>
                    ))}
                  </p>
                )}
                {leg.disruption && (
                  <div className={styles.info}>
                    <button
                      type="button"
                      className={styles.infoToggle}
                      aria-expanded={openInfo === i}
                      onClick={() => setOpenInfo(openInfo === i ? null : i)}
                    >
                      ⚠ Info trafic {openInfo === i ? '▲' : '▼'}
                    </button>
                    {openInfo === i && <p>{cleanDisruption(leg.disruption)}</p>}
                  </div>
                )}
              </div>
            </li>
          )
        })}
        <li className={`${styles.step} ${styles.stepEnd}`}>
          <span className={styles.rail} aria-hidden="true">
            <span className={styles.dotEnd} />
          </span>
          <span className={styles.stepIcon}>
            <Picto kind="flag" size={18} />
          </span>
          <span className={styles.stepText}>
            <strong>Arrivée {hhmm(plan.arrival)}</strong>
            <span>tu y es !</span>
          </span>
        </li>
      </ol>

      {plan.alternatives.length > 0 && !riding && (
        <div className={styles.alternatives}>
          <span>Autres départs</span>
          {plan.alternatives.map((a) => (
            <span key={`${a.departure}${a.firstLine}`} className={styles.chip}>
              {hhmm(a.departure)}
              {a.firstLine ? ` · ${a.firstLine}` : ''}
            </span>
          ))}
        </div>
      )}
      <p className={styles.footnote}>
        {plan.realtime ? 'Horaires en direct du réseau Île-de-France Mobilités.' : 'Horaires prévus par le réseau.'} Mis à jour pendant que
        tu avances.
      </p>
    </div>
  )
}
