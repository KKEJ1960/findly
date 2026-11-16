import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { Avatar } from '../components/Avatar'
import { ChevronLeftIcon } from '../components/icons'
import { DebugPanel } from '../components/DebugPanel'
import { LastMeter } from '../components/LastMeter'
import { NavigationHud } from '../components/NavigationHud'
import { TransitPlanView } from '../components/TransitPlanView'
import { QrCode } from '../components/QrCode'
import { SignalOverlay } from '../components/SignalOverlay'
import { DESKTOP_QUERY, useMediaQuery } from '../hooks/useMediaQuery'
import { useGuidedDistance } from '../hooks/useGuidedDistance'
import { useNavigation } from '../hooks/useNavigation'
import { useWakeLock } from '../hooks/useWakeLock'
import { useMySettings } from '../hooks/useMySettings'
import { AccuracyWarning, GpsGate } from '../components/GpsStatus'
import { PageSkeleton } from '../components/PageSkeleton'
import { Sheet } from '../components/Sheet'
import { useLiveSearch } from '../hooks/useLiveSearch'
import { useNow } from '../hooks/useNow'
import { useRoute } from '../hooks/useRoute'
import { useTransitPlan } from '../hooks/useTransitPlan'
import { segmentStyles, transitStops } from '../lib/transit'
import { isLive, useSearchDetails } from '../hooks/useSearchDetails'
import { ApiError, endSearch, extendSession, markFound, respondExtension, type SearchDetails } from '../lib/api'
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
  PRECISION_RADIUS,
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
import { visibleRoute } from '../lib/navigation'
import { unlockAudio } from '../lib/sound'
import { speak, stopSpeaking, voiceSupported } from '../lib/voice'
import { useSession } from '../session/useSession'
import styles from './search.module.css'
import ui from './ui.module.css'

/** Au-delà, la position de l'ami n'est plus considérée comme actuelle. */
const PEER_FRESH_MS = 60_000
/** Dernier mètre : ouvert sous 50 m (niveau Précis), refermé au-delà de 70 m. */
const LAST_METER_IN_M = 50
const LAST_METER_OUT_M = 70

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
  // « On s'est trouvés » (par moi ou par l'autre) : écran de retrouvailles.
  if (s?.found_at) return <Navigate to={`/retrouve/${s.id}`} replace />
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
            breathing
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
/** Prolonger : dans les 5 dernières minutes (ou depuis la notification), ou réponse à l'autre. */
function ExtensionCard({ details, userId, name, remaining, fromNotification }: {
  details: SearchDetails
  userId: string | null
  name: string
  remaining: number
  fromNotification: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const requestedBy = details.session.extension_requested_by ?? null // absent avant la migration 13
  const otherAsked = requestedBy !== null && requestedBy !== userId
  const iAsked = requestedBy !== null && requestedBy === userId
  const visible = otherAsked || iAsked || remaining <= 5 * 60_000 || (fromNotification && remaining <= 10 * 60_000)
  if (!visible) return null

  const run = async (action: () => Promise<string>) => {
    setBusy(true)
    setMessage(null)
    try {
      setMessage(await action())
    } catch (err) {
      setMessage(err instanceof ApiError && err.details ? err.details : 'Impossible pour le moment. Réessaie.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.extension} role="status">
      {otherAsked ? (
        <>
          <strong>{name} veut prolonger la recherche</strong>
          <div className={styles.extensionActions}>
            <button
              type="button"
              className={ui.small}
              disabled={busy}
              onClick={() => void run(async () => (await respondExtension(details.session.id, true), 'Recherche prolongée.'))}
            >
              Accepter
            </button>
            <button
              type="button"
              className={ui.secondary}
              disabled={busy}
              onClick={() => void run(async () => (await respondExtension(details.session.id, false), 'Prolongation refusée.'))}
            >
              Refuser
            </button>
          </div>
        </>
      ) : iAsked ? (
        <strong>Demande de prolongation envoyée à {name}…</strong>
      ) : (
        <>
          <strong>Plus que {formatCountdown(remaining)}</strong>
          <button
            type="button"
            className={ui.small}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const r = await extendSession(details.session.id)
                return r.status === 'extended' ? `Prolongée de ${r.minutes} min.` : `Demande envoyée à ${name}.`
              })
            }
          >
            {busy ? '…' : 'Prolonger'}
          </button>
        </>
      )}
      {message && <span className={styles.muted}>{message}</span>}
    </div>
  )
}

// =============================================================================
function Live({ details, now }: { details: SearchDetails; now: number }) {
  const session = useSession()
  const { id, expires_at } = details.session
  const sharing = useLiveSearch(id, expires_at, true, session.user?.id ?? null, details.peer.id)
  const { stop, busy, error: stopError } = useStop(id)
  const name = firstName(details.peer.display_name)

  // Position de l'ami utilisable seulement si elle est valide et récente (< 60 s, pas en pause).
  // La position unique de la longue distance reste valable (pas de suivi, par conception).
  const peerAge = sharing.peer ? now - sharing.peer.receivedAt : Infinity
  const peerFresh = !!sharing.peer && sharing.peerPausedAt === null && (sharing.peer.once === true || peerAge < PEER_FRESH_MS)
  const peerShown: LatLng | null = sharing.peer ? { lat: sharing.peer.lat, lng: sharing.peer.lng } : null
  const peerPos: LatLng | null = peerFresh ? peerShown : null
  const distance = sharing.me && peerPos ? distanceMeters(sharing.me, peerPos) : null
  const bothInIdf = !!sharing.me && !!peerPos && isInIleDeFrance(sharing.me) && isInIleDeFrance(peerPos)

  // Mode proposé d'office à la première distance connue, puis libre.
  const [mode, setMode] = useState<TravelMode | null>(null)
  const effectiveMode: TravelMode = mode ?? (distance !== null ? defaultMode(distance, bothInIdf) : 'walk')
  const modes: TravelMode[] = ['walk', 'bike', 'car', 'transit', ...(distance !== null && distance >= PLANE_DISTANCE_M ? (['plane'] as const) : [])]

  const [reroute, setReroute] = useState(0)
  // Transports en commun : trajet vivant (temps réel, recalculé en avançant) ; autres modes : itinéraire classique.
  const transitMode = effectiveMode === 'transit'
  const roadRoute = useRoute({ sessionId: id }, sharing.me, peerPos, effectiveMode, !!peerPos && !sharing.stopped && !transitMode, { reroute })
  const transit = useTransitPlan({ sessionId: id }, sharing.me, peerPos, !!peerPos && !sharing.stopped && transitMode)
  const route = transitMode ? transit : roadRoute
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
  // Ordinateur : panneau latéral à droite ; le dernier mètre se fait sur le téléphone.
  const isDesktop = useMediaQuery(DESKTOP_QUERY)
  const { settings } = useMySettings(session.user?.id ?? null)
  const navigate = useNavigate()

  // ---------------------------------------------------------------- Guidage pas à pas
  const [navigating, setNavigating] = useState(false)
  const [voiceOn, setVoiceOn] = useState(true)
  const navMode = effectiveMode === 'plane' || effectiveMode === 'transit' ? 'walk' : effectiveMode
  const myFix = sharing.me ? { ...sharing.me, heading: sharing.me.heading ?? null, speed: sharing.me.speed ?? null } : null
  const destination = `près de ${name}`
  const nav = useNavigation({
    active: navigating,
    route: route.result,
    fix: myFix,
    mode: navMode,
    destination,
    voice: navigating && voiceOn && (settings?.sound_enabled ?? true),
    onReroute: () => setReroute((r) => r + 1),
  })
  const screenOn = useWakeLock(navigating)
  useGuidedDistance(navigating, sharing.me)
  const canNavigate =
    !!route.result?.steps?.length && effectiveMode !== 'transit' && effectiveMode !== 'plane' && !sharing.longDistance && !!peerPos
  const startNav = () => {
    unlockAudio() // pendant le toucher : son, voix et boussole débloqués (iPhone)
    // La suite (« Suis la ligne orange… dans 200 mètres, tourne à gauche ») est dite à la suite par le guidage.
    if (route.result && (settings?.sound_enabled ?? true)) speak(`C’est parti, direction ${name} !`)
    setNavigating(true)
  }
  const quitNav = () => {
    stopSpeaking()
    setNavigating(false)
  }

  // ---------------------------------------------------------------- Dernier mètre
  const closeEnough = peerFresh && sharing.peer?.precision === 'precis' && !sharing.longDistance && distance !== null
  const [lastMeterDismissed, setLastMeterDismissed] = useState(false)
  const [inLastMeter, setInLastMeter] = useState(false)
  useEffect(() => {
    if (!closeEnough || distance === null || distance > LAST_METER_OUT_M) {
      setInLastMeter(false)
      setLastMeterDismissed(false) // on s'éloigne : la prochaine approche rouvrira l'écran
    } else if (distance < LAST_METER_IN_M) {
      setInLastMeter(true)
    }
  }, [closeEnough, distance])
  const [foundBusy, setFoundBusy] = useState(false)
  const found = async () => {
    setFoundBusy(true)
    try {
      await markFound(id)
      sharing.stop()
      navigate(`/retrouve/${id}`, { replace: true })
    } catch {
      setFoundBusy(false)
    }
  }
  const [searchParams] = useSearchParams()
  const debug = searchParams.get('debug') === '1'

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
  // En guidage : la partie déjà parcourue s'efface derrière moi.
  const line = plane
    ? [greatCircle(sharing.me!, peerPos!)]
    : route.result
      ? navigating
        ? visibleRoute(route.result.geometry, nav.snap, !nav.offRoute)
        : route.result.geometry
      : null
  // Transports : tronçons aux couleurs des lignes et repères « Monte ici / Change ici / Descends ici ».
  const transitPlan = transitMode ? (transit.result?.transit?.plan ?? null) : null
  const remaining = new Date(expires_at).getTime() - now
  const links = peerPos ? navigationLinks(peerPos, effectiveMode) : null

  const pausedMinutes = sharing.peerPausedAt !== null ? Math.max(1, Math.round((now - sharing.peerPausedAt) / 60_000)) : 0
  let summary: ReactNode = null
  if (sharing.peerPausedAt !== null) {
    summary = (
      <span className={styles.muted}>
        Position de {name} en pause depuis {pausedMinutes} min (écran verrouillé ou autre appli).
      </span>
    )
  } else if (!peerPos) summary = <span className={styles.muted}>En attente de la position de {name}…</span>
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
  } else if (transitMode && transit.result?.transit?.plan) {
    summary = <TransitPlanView state={transit} plan={transit.result.transit.plan} destination={`à ${name}`} onWalk={() => setMode('walk')} />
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
    <div className={styles.mapScreen} style={{ ['--map-panel-height' as string]: `${isDesktop ? 0 : panelHeight}px` }}>
      <Suspense fallback={null}>
        <SearchMap
          me={{
            name: me?.display_name ?? 'Moi',
            color: me?.avatar_color ?? '#FF5A1F',
            config: me?.avatar_config ?? null,
            position: sharing.me,
            radius: sharing.me?.accuracy ?? 0,
          }}
          peer={{
            name: details.peer.display_name,
            color: details.peer.avatar_color,
            config: details.peer.avatar_config,
            position: peerShown,
            radius: sharing.peer ? Math.max(PRECISION_RADIUS[sharing.peer.precision], sharing.peer.accuracy ?? 0) : 0,
            dimmed: !peerFresh,
          }}
          line={line}
          dashed={!!plane}
          segments={transitPlan && route.result ? segmentStyles(transitPlan, route.result.geometry.length) : null}
          stops={transitPlan ? transitStops(transitPlan) : null}
          bottomInset={isDesktop ? 0 : panelHeight}
          rightInset={isDesktop ? 380 : 0}
          nav={navigating && nav.position ? { position: nav.position, heading: nav.heading, zoom: nav.zoom, top: 200, bottom: 130 } : null}
          fitKey={`${!!sharing.me}|${!!peerPos}|${sharing.peer?.precision}|${effectiveMode}|${line ? line.length : 0}|${route.result?.duration ?? ''}`}
        />
      </Suspense>

      {navigating && (
        <NavigationHud
          upcoming={nav.upcoming}
          remaining={nav.remaining}
          offRoute={nav.offRoute}
          destination={destination}
          voice={voiceOn}
          voiceAvailable={voiceSupported()}
          onToggleVoice={() => {
            if (voiceOn) stopSpeaking()
            setVoiceOn((v) => !v)
          }}
          onQuit={quitNav}
          screenLocked={screenOn}
        />
      )}

      <header className={styles.topBar} hidden={navigating}>
        <Link to="/" className={styles.roundButton} aria-label="Retour à l’accueil">
          <ChevronLeftIcon />
        </Link>
        <span className={styles.topTitle}>
          <span className={styles.topName}>{name}</span>
          <span className={styles.topMeta}>
            {sharing.gps === 'off' && !sharing.longDistance
              ? 'Partage en pause'
              : sharing.sharedPrecision
                ? `Tu partages : ${PRECISION_LABEL[sharing.sharedPrecision]}`
                : 'Recherche de ta position…'}
          </span>
        </span>
      </header>

      <section ref={panelRef} className={styles.panel} aria-label="Recherche en cours" hidden={navigating}>
        <div className={`${styles.desktopOnly} ${styles.panelPeer}`}>
          <Avatar
            name={details.peer.display_name}
            color={details.peer.avatar_color}
            config={details.peer.avatar_config}
            onboarded={details.peer.onboarded}
            size="lg"
          />
          <span className={styles.panelPeerName}>{name}</span>
        </div>
        {isDesktop && inLastMeter && (
          <div className={styles.phoneOnly} role="status">
            <strong>{name} est tout près !</strong>
            <span className={styles.muted}>Le dernier mètre se fait sur téléphone : boussole, bips, flash.</span>
            <QrCode url={`${window.location.origin}/recherche/${id}`} size={140} label="QR code pour ouvrir cette recherche sur ton téléphone" />
            <button type="button" className={`${ui.primary} ${ui.full}`} onClick={() => void found()} disabled={foundBusy}>
              On s’est trouvés !
            </button>
          </div>
        )}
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

        {sharing.peer && !sharing.longDistance && peerFresh && (
          <span className={styles.pillRow}>
            <span className={styles.pill}>
              <span className={styles.dot} aria-hidden="true" />
              {name} partage : {PRECISION_LABEL[sharing.peer.precision]}
            </span>
          </span>
        )}
        {peerFresh && sharing.peer?.precision === 'ville' && !sharing.longDistance && (
          <p className={styles.muted}>Position approximative (niveau Ville) : temps estimé indicatif.</p>
        )}
        {sharing.me && <AccuracyWarning accuracy={sharing.me.accuracy} />}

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
        <ExtensionCard
          details={details}
          userId={session.user?.id ?? null}
          name={name}
          remaining={remaining}
          fromNotification={searchParams.get('prolonger') === '1'}
        />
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
          ) : canNavigate ? (
            <>
              <button type="button" className={`${ui.primary} ${styles.grow}`} onClick={startNav}>
                Démarrer
              </button>
              <button type="button" className={ui.secondary} disabled={!links} onClick={() => setGoOpen(true)}>
                Autre appli
              </button>
            </>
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

      {!isDesktop && inLastMeter && !lastMeterDismissed && sharing.me && peerPos && distance !== null && (
        <LastMeter
          name={name}
          me={sharing.me}
          peer={peerPos}
          distance={distance}
          uncertainty={sharing.me.accuracy + (sharing.peer?.accuracy ?? 0)}
          beepsEnabled={settings?.beeps_enabled ?? true}
          onSignal={sharing.sendSignal}
          onFound={() => void found()}
          foundBusy={foundBusy}
          onClose={() => setLastMeterDismissed(true)}
        />
      )}
      {!isDesktop && inLastMeter && lastMeterDismissed && (
        <button type="button" className={styles.lastMeterChip} onClick={() => setLastMeterDismissed(false)}>
          Dernier mètre
        </button>
      )}
      <SignalOverlay
        signal={sharing.signal}
        name={name}
        flashEnabled={settings?.flash_enabled ?? true}
        soundEnabled={settings?.sound_enabled ?? true}
      />
      <GpsGate sharing={sharing} name={name} onStop={() => void stop(sharing.stop)} />
      {debug && <DebugPanel sharing={sharing} now={now} peerFresh={peerFresh} />}
    </div>
  )
}
