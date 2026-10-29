import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { Avatar } from '../components/Avatar'
import { ChevronLeftIcon } from '../components/icons'
import { LocationHelp } from '../components/LocationHelp'
import { PageSkeleton } from '../components/PageSkeleton'
import { Sheet } from '../components/Sheet'
import { useLiveSearch } from '../hooks/useLiveSearch'
import { useNow } from '../hooks/useNow'
import { useRoute } from '../hooks/useRoute'
import { isLive, useSearchDetails } from '../hooks/useSearchDetails'
import { ApiError, endSearch, type SearchDetails } from '../lib/api'
import {
  distanceMeters,
  flightEstimateSeconds,
  formatCountdown,
  formatDistance,
  formatDuration,
  greatCircle,
  isInIleDeFrance,
  PLANE_DISTANCE_M,
  PRECISION_LABEL,
  type LatLng,
} from '../lib/geo'
import { firstName } from '../lib/people'
import {
  fetchCity,
  flightSearchLink,
  MODE_LABEL,
  navigationLinks,
  ROUTE_ERROR_TEXT,
  type TravelMode,
} from '../lib/route'
import { useSession } from '../session/useSession'
import styles from './search.module.css'
import ui from './ui.module.css'

// MapLibre est lourd : chargé seulement quand la carte s'affiche.
const SearchMap = lazy(() => import('../components/SearchMap'))

/** Mode proposé d'office selon la distance (l'utilisateur peut en changer). */
function defaultMode(distance: number, bothInIdf: boolean): TravelMode {
  if (distance < 2_000) return 'walk'
  if (distance >= PLANE_DISTANCE_M) return 'plane'
  return bothInIdf ? 'transit' : 'car'
}

/** /recherche/:id — attente (chercheur), puis carte en direct pour les deux. */
export default function Search() {
  const { sessionId } = useParams()
  const session = useSession()
  const userId = session.user?.id ?? null
  const now = useNow()
  const { details } = useSearchDetails(sessionId, userId)

  if (details === undefined) return <PageSkeleton />
  if (!details || !isLive(details, now)) return <Ended details={details} />
  if (details.session.status === 'pending') {
    return details.role === 'target' ? <Navigate to={`/demande/${details.session.id}`} replace /> : <Waiting details={details} now={now} />
  }
  return <Live details={details} now={now} />
}

// =============================================================================
function useStop(sessionId: string) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stop = async (before?: () => void) => {
    setBusy(true)
    setError(null)
    try {
      await endSearch(sessionId)
      before?.()
      navigate('/', { replace: true })
    } catch (err) {
      // Déjà terminée : rien à arrêter, on quitte quand même.
      if (err instanceof ApiError && err.code === 'search_already_closed') {
        before?.()
        navigate('/', { replace: true })
      } else {
        setError('Impossible d’arrêter pour le moment. Réessaie.')
      }
    } finally {
      setBusy(false)
    }
  }
  return { stop, busy, error }
}

function Ended({ details }: { details: SearchDetails | null }) {
  const s = details?.session
  const name = details ? firstName(details.peer.display_name) : 'Ton pote'
  const title =
    s?.found_at ? 'Vous vous êtes retrouvés !' : s?.status === 'refused' ? `${name} n’a pas accepté` : s?.status === 'cancelled' ? 'Recherche annulée' : 'Recherche terminée'
  return (
    <main className={styles.screen}>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.text}>Plus aucune position n’est partagée.</p>
      <div className={styles.actions}>
        <Link to="/" className={`${ui.primary} ${ui.full}`}>
          Retour à l’accueil
        </Link>
      </div>
    </main>
  )
}

function Waiting({ details, now }: { details: SearchDetails; now: number }) {
  const { stop, busy, error } = useStop(details.session.id)
  const name = firstName(details.peer.display_name)
  return (
    <main className={styles.screen}>
      <div className={styles.radar} aria-hidden="true">
        <span className={styles.pulse} />
        <span className={styles.pulse} />
        <span className={styles.pulse} />
        <span className={styles.ring}>
          <Avatar
            name={details.peer.display_name}
            color={details.peer.avatar_color}
            config={details.peer.avatar_config}
            onboarded={details.peer.onboarded}
            size="xl"
          />
        </span>
      </div>
      <h1 className={styles.title}>On attend {name}…</h1>
      <p className={styles.text}>Dès que {name} accepte, la carte s’ouvre ici.</p>
      <span className={styles.pill}>La demande expire dans {formatCountdown(new Date(details.session.expires_at).getTime() - now)}</span>
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" className={`${ui.secondary} ${ui.full}`} disabled={busy} onClick={() => void stop()}>
          {busy ? 'Annulation…' : 'Annuler'}
        </button>
      </div>
    </main>
  )
}

// =============================================================================
function Live({ details, now }: { details: SearchDetails; now: number }) {
  const session = useSession()
  const { id, expires_at } = details.session
  const sharing = useLiveSearch(id, expires_at, true)
  const { stop, busy, error: stopError } = useStop(id)
  const name = firstName(details.peer.display_name)

  const peerPos: LatLng | null = sharing.peer ? { lat: sharing.peer.lat, lng: sharing.peer.lng } : null
  const distance = sharing.me && peerPos ? distanceMeters(sharing.me, peerPos) : null
  const bothInIdf = !!sharing.me && !!peerPos && isInIleDeFrance(sharing.me) && isInIleDeFrance(peerPos)

  // Mode proposé d'office à la première distance connue, puis libre.
  const [mode, setMode] = useState<TravelMode | null>(null)
  const effectiveMode: TravelMode = mode ?? (distance !== null ? defaultMode(distance, bothInIdf) : 'walk')
  const modes: TravelMode[] = ['walk', 'bike', 'car', 'transit', ...(distance !== null && distance >= PLANE_DISTANCE_M ? (['plane'] as const) : [])]

  const route = useRoute(id, sharing.me, peerPos, effectiveMode, !!peerPos && !sharing.stopped)
  const plane = effectiveMode === 'plane' && sharing.me && peerPos && distance !== null

  // Longue distance : nom de la ville de l'ami (géocodage inverse côté serveur, une fois).
  const [city, setCity] = useState<string | null>(null)
  const cityAsked = useRef(false)
  const peerShared = sharing.peer
  useEffect(() => {
    if (!sharing.longDistance || !peerShared || cityAsked.current) return
    cityAsked.current = true
    fetchCity(id, { lat: peerShared.lat, lng: peerShared.lng })
      .then((r) => setCity(r.city))
      .catch(() => {})
  }, [sharing.longDistance, peerShared, id])

  const [goOpen, setGoOpen] = useState(false)

  // Hauteur du panneau → l'attribution de la carte reste visible juste au-dessus.
  const panelRef = useRef<HTMLElement>(null)
  const [panelHeight, setPanelHeight] = useState(0)
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const observer = new ResizeObserver(() => setPanelHeight(panel.offsetHeight))
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])

  if (sharing.stopped) return <Ended details={details} />

  const me = session.status === 'ready' ? session.profile : null
  const line = plane ? [greatCircle(sharing.me!, peerPos!)] : (route.result?.geometry ?? null)
  const remaining = new Date(expires_at).getTime() - now
  const links = peerPos ? navigationLinks(peerPos, effectiveMode) : null

  let summary: ReactNode = null
  if (!peerPos) summary = <span className={styles.muted}>En attente de la position de {name}…</span>
  else if (plane) {
    summary = (
      <>
        <span className={styles.summary}>
          ≈ {formatDuration(flightEstimateSeconds(distance!))} · {formatDistance(distance!)}
        </span>
        <span className={styles.muted}>Estimation : 2 h 30 d’aéroport + vol à 800 km/h</span>
      </>
    )
  } else if (route.outsideIdf) {
    summary = <span className={styles.muted}>Les transports sont calculés par ton appli GPS.</span>
  } else if (route.result) {
    summary = (
      <>
        <span className={styles.summary}>
          {formatDuration(route.result.duration)} · {formatDistance(route.result.distance)}
        </span>
        {route.result.transit && (
          <span className={styles.lines}>
            <span className={styles.muted}>
              {route.result.transit.transfers === 0
                ? 'Direct'
                : `${route.result.transit.transfers} correspondance${route.result.transit.transfers > 1 ? 's' : ''}`}
            </span>
            {route.result.transit.lines.map((l, i) => (
              <span
                key={`${l.label}-${i}`}
                className={styles.line}
                style={{ background: l.color ?? 'var(--surface-2)', color: l.textColor ?? 'var(--text)' }}
              >
                {l.label}
              </span>
            ))}
          </span>
        )}
        {route.error && <span className={styles.muted}>{ROUTE_ERROR_TEXT[route.error]}</span>}
      </>
    )
  } else if (route.loading) summary = <span className={styles.muted}>Calcul de l’itinéraire…</span>
  else if (route.error) summary = <span className={styles.muted}>{ROUTE_ERROR_TEXT[route.error]}</span>

  return (
    <div className={styles.mapScreen} style={{ ['--map-panel-height' as string]: `${panelHeight}px` }}>
      <Suspense fallback={null}>
        <SearchMap
          me={{
            name: me?.display_name ?? 'Moi',
            color: me?.avatar_color ?? '#FF5A1F',
            config: me?.avatar_config ?? null,
            position: sharing.me,
          }}
          peer={{
            name: details.peer.display_name,
            color: details.peer.avatar_color,
            config: details.peer.avatar_config,
            position: peerPos,
            precision: sharing.peer?.precision ?? null,
          }}
          line={line}
          dashed={!!plane}
          bottomInset={panelHeight}
          fitKey={`${!!sharing.me}|${!!peerPos}|${sharing.peer?.precision}|${effectiveMode}|${line ? line.length : 0}|${route.result?.duration ?? ''}`}
        />
      </Suspense>

      <header className={styles.topBar}>
        <Link to="/" className={styles.roundButton} aria-label="Retour à l’accueil">
          <ChevronLeftIcon />
        </Link>
        <span className={styles.topTitle}>
          <span className={styles.topName}>{name}</span>
          <span className={styles.topMeta}>
            {sharing.sharedPrecision ? `Tu partages : ${PRECISION_LABEL[sharing.sharedPrecision]}` : 'Recherche de ta position…'}
          </span>
        </span>
      </header>

      <section ref={panelRef} className={styles.panel} aria-label="Recherche en cours">
        {sharing.longDistance ? (
          <p className={styles.headline}>
            {name} est {city ? `à ${city}` : 'loin'}
            {distance !== null && <>, à {formatDistance(distance)}</>}
          </p>
        ) : (
          <div className={styles.metrics}>
            <span>
              <span className={styles.bigValue}>{distance !== null ? formatDistance(distance) : '—'}</span>
              <span className={styles.muted}>entre vous</span>
            </span>
            <span className={styles.right}>
              <span className={styles.bigValue}>{formatCountdown(remaining)}</span>
              <span className={styles.muted}>restantes</span>
            </span>
          </div>
        )}

        {sharing.peer && !sharing.longDistance && (
          <span className={styles.pillRow}>
            <span className={styles.pill}>
              <span className={styles.dot} aria-hidden="true" />
              {name} partage : {PRECISION_LABEL[sharing.peer.precision]}
            </span>
          </span>
        )}

        <div className={styles.chips} role="radiogroup" aria-label="Moyen de transport">
          {modes.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={effectiveMode === m} className={styles.chip} onClick={() => setMode(m)}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>

        <div className={styles.summaryBlock} aria-live="polite">
          {summary}
        </div>

        {sharing.longDistance && (
          <p className={styles.muted}>Quand tu seras dans sa ville, relance une recherche pour le trouver précisément.</p>
        )}
        {stopError && (
          <p className={ui.error} role="alert">
            {stopError}
          </p>
        )}

        <div className={styles.panelActions}>
          {plane && city ? (
            <a className={`${ui.primary} ${styles.grow}`} href={flightSearchLink(city)} target="_blank" rel="noopener">
              Chercher un vol
            </a>
          ) : route.outsideIdf && links ? (
            <a className={`${ui.primary} ${styles.grow}`} href={links.google} target="_blank" rel="noopener">
              Ouvrir Google Maps
            </a>
          ) : (
            <button type="button" className={`${ui.primary} ${styles.grow}`} disabled={!links} onClick={() => setGoOpen(true)}>
              Y aller avec…
            </button>
          )}
          <button type="button" className={ui.secondary} disabled={busy} onClick={() => void stop(sharing.stop)}>
            {busy ? 'Arrêt…' : 'Arrêter'}
          </button>
        </div>
        {sharing.longDistance && <span className={styles.muted}>Fin du partage dans {formatCountdown(remaining)}</span>}
      </section>

      {links && (
        <Sheet open={goOpen} title="Y aller avec…" onClose={() => setGoOpen(false)}>
          <div className={styles.goList}>
            <a className={`${ui.secondary} ${ui.full}`} href={links.waze} target="_blank" rel="noopener">
              Waze
            </a>
            <a className={`${ui.secondary} ${ui.full}`} href={links.google} target="_blank" rel="noopener">
              Google Maps
            </a>
            <a className={`${ui.secondary} ${ui.full}`} href={links.apple} target="_blank" rel="noopener">
              Plans
            </a>
            <p className={styles.muted}>
              Destination : la position que {name} partage ({sharing.peer ? PRECISION_LABEL[sharing.peer.precision] : '—'}).
            </p>
          </div>
        </Sheet>
      )}

      {sharing.gps === 'denied' && <LocationHelp onRetry={sharing.retry} onStop={() => void stop(sharing.stop)} />}
    </div>
  )
}
