import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { Fanion } from '../../components/Fanion'
import { FanionCelebration } from '../../components/FanionCelebration'
import { AccuracyWarning } from '../../components/GpsStatus'
import { ChevronLeftIcon } from '../../components/icons'
import { LocationHelp } from '../../components/LocationHelp'
import { NavigationHud } from '../../components/NavigationHud'
import { PageSkeleton } from '../../components/PageSkeleton'
import { PlaceLastMeter } from '../../components/PlaceLastMeter'
import { TransitPlanView } from '../../components/TransitPlanView'
import { Sheet } from '../../components/Sheet'
import { DESKTOP_QUERY, useMediaQuery } from '../../hooks/useMediaQuery'
import { useMySettings } from '../../hooks/useMySettings'
import { usePosition } from '../../hooks/usePosition'
import { useGuidedDistance } from '../../hooks/useGuidedDistance'
import { useNavigation } from '../../hooks/useNavigation'
import { useRoute } from '../../hooks/useRoute'
import { useTransitPlan } from '../../hooks/useTransitPlan'
import { useWakeLock } from '../../hooks/useWakeLock'
import { visibleRoute } from '../../lib/navigation'
import { distanceMeters, formatDistance, formatDuration, isInIleDeFrance } from '../../lib/geo'
import { getPlace, recordVisit, type Place } from '../../lib/places'
import { MODE_LABEL, navigationLinks, ROUTE_ERROR_TEXT, type RideLeg, type RouteAccess, type RoutedMode, type TransitLeg } from '../../lib/route'
import { kindOf, lineCode, NOUN, segmentStyles, transitStops, type TransitStop } from '../../lib/transit'
import { StopArrival, StopFinder, type StopTarget } from '../../components/StopArrival'
import { levelHint, levelTopper, placeLevel } from '../../lib/fun'
import { arrivedSound, audioReady, buzz, fanfare, stampSound, unlockAudio } from '../../lib/sound'
import { speak, stopSpeaking, voiceSupported } from '../../lib/voice'
import { useSession } from '../../session/useSession'
import search from '../search.module.css'
import ui from '../ui.module.css'
import styles from './places.module.css'

const PlacesMap = lazy(() => import('../../components/PlacesMap'))

/** Dernier mètre : ouvert sous 50 m, refermé au-delà de 70 m. */
const LAST_METER_IN_M = 50
const LAST_METER_OUT_M = 70
/** « Tu y es ! » sous 15 m. */
const ARRIVED_M = 15

const MODES: RoutedMode[] = ['walk', 'bike', 'car', 'transit']

function defaultMode(distance: number, bothInIdf: boolean): RoutedMode {
  if (distance < 2_000) return 'walk'
  return bothInIdf ? 'transit' : 'car'
}

/** /lieux/:placeId/y-aller : guidage vers un lieu. Ma position n'est jamais enregistrée. */
export default function PlaceGuide() {
  const { placeId } = useParams()
  const [place, setPlace] = useState<Place | null | undefined>(undefined)

  useEffect(() => {
    if (!placeId) return
    getPlace(placeId)
      .then(setPlace)
      .catch(() => setPlace(null))
  }, [placeId])

  if (place === undefined) return <PageSkeleton />
  if (place === null) return <Navigate to="/lieux" replace />
  return <Guide place={place} />
}

type GuideProps = {
  /** La destination (un fanion, ou une sortie présentée comme un fanion). */
  place: Place
  /** Autorisation d'itinéraire : le fanion par défaut. */
  access?: RouteAccess
  /** Page de retour (fiche du fanion par défaut). */
  backTo?: string
  /** Une sortie de « Sortir » : pas de visite tamponnée, textes adaptés. */
  event?: boolean
}

/** Guidage vers une destination fixe : un de mes fanions, ou le lieu exact d'une sortie. */
export function Guide({ place, access, backTo, event = false }: GuideProps) {
  const session = useSession()
  const navigate = useNavigate()
  const me = session.status === 'ready' ? session.profile : null
  const mine = !event && place.user_id === session.user?.id
  const routeAccess: RouteAccess = access ?? { placeId: place.id }
  const back = backTo ?? `/lieux/${place.id}`
  const text = event
    ? { destination: 'à la sortie', to: 'jusqu’à la sortie', meta: 'Y aller', au: 'à la sortie', reason: 'Sans elle, impossible de te guider jusqu’à la sortie. Elle n’est jamais enregistrée.', backLabel: 'Retour à la sortie' }
    : { destination: 'à ton fanion', to: 'jusqu’au fanion', meta: 'Y retourner', au: 'au fanion', reason: 'Sans elle, impossible de te guider jusqu’au fanion. Elle n’est jamais enregistrée.', backLabel: 'Retour à la fiche' }
  const { settings } = useMySettings(session.user?.id ?? null)
  const isDesktop = useMediaQuery(DESKTOP_QUERY)
  /** visits : visites après celle-ci (null : lieu partagé, pas compté) ; levelUp : nouveau niveau atteint. */
  const [arrived, setArrived] = useState<{ visits: number | null; counted: boolean; levelUp: boolean; at: number } | null>(null)
  const { fix, status, retry } = usePosition(arrived === null)

  const distance = fix ? distanceMeters(fix, place) : null
  const bothInIdf = !!fix && isInIleDeFrance(fix) && isInIleDeFrance(place)
  const [mode, setMode] = useState<RoutedMode | null>(null)
  const effectiveMode: RoutedMode = mode ?? (distance !== null ? defaultMode(distance, bothInIdf) : 'walk')
  // ---------------------------------------------------------------- Navigation pas à pas
  const [navigating, setNavigating] = useState(false)
  const [voiceOn, setVoiceOn] = useState(true)
  const [reroute, setReroute] = useState(0)
  // Transports en commun : trajet vivant (temps réel, recalculé en avançant) ; autres modes : itinéraire classique.
  const transitMode = effectiveMode === 'transit'
  // Transports : « Où prendre mon bus ? » — une carte claire jusqu'au poteau / à l'entrée de la
  // station (stopGuide), puis la carte « tu y es » en arrivant (atStop).
  const [stopGuide, setStopGuide] = useState<StopTarget | null>(null)
  const [atStop, setAtStop] = useState<StopTarget | null>(null)
  const walkingToStop = transitMode && stopGuide !== null
  const goal = walkingToStop ? stopGuide : place
  const goalDistance = fix ? distanceMeters(fix, goal) : null
  const routeEnabled = !!fix && arrived === null && (distance ?? 0) >= LAST_METER_IN_M
  const roadRoute = useRoute(routeAccess, fix, place, effectiveMode, routeEnabled && !transitMode, { auto: !navigating, reroute, target: '' })
  const transit = useTransitPlan(routeAccess, fix, place, routeEnabled && transitMode)
  const route = transitMode ? transit : roadRoute
  const plan = transitMode ? (transit.result?.transit?.plan ?? null) : null
  const stops = plan ? transitStops(plan) : null
  const nav = useNavigation({
    active: navigating,
    route: route.result,
    fix,
    mode: effectiveMode,
    destination: text.destination,
    voice: navigating && voiceOn && (settings?.sound_enabled ?? true),
    onReroute: () => setReroute((r) => r + 1),
  })
  const screenOn = useWakeLock(navigating)
  // Distance parcourue (total seulement) : comptée jusqu'à l'arrivée ou « Quitter ».
  useGuidedDistance(navigating && arrived === null, fix)
  const canNavigate = !!route.result?.steps?.length && effectiveMode !== 'transit'

  const start = () => {
    // Pendant le toucher : son, voix et boussole (iPhone) sont débloqués ici.
    unlockAudio()
    // La suite (« Suis la ligne orange… dans 200 mètres, tourne à gauche ») est dite à la suite par le guidage.
    if (route.result && (settings?.sound_enabled ?? true)) speak('C’est parti !')
    setNavigating(true)
  }
  const quit = () => {
    stopSpeaking()
    setNavigating(false)
    setStopGuide(null)
  }

  /** « Guide-moi jusqu'à l'arrêt » : la carte claire de l'arrêt (et de l'entrée de la station). */
  const guideToStop = (ride: RideLeg, walk: Extract<TransitLeg, { kind: 'walk' }> | null) => {
    if (!ride.from.coord) return
    unlockAudio()
    if (settings?.sound_enabled ?? true) speak(`Ton arrêt : ${ride.from.name}.${walk?.entrance ? ` Entre par ${walk.entrance}.` : ''}`)
    setAtStop(null)
    setStopGuide({
      ...ride.from.coord,
      name: ride.from.name,
      ride,
      entrance: walk?.entrance ?? null,
      entranceCoord: walk?.entranceCoord ?? null,
      walkGeometry: walk?.geometry ?? null,
    })
  }

  // Arrivé au poteau : la carte « tu y es », ce qu'il faut chercher, et le prochain passage.
  useEffect(() => {
    if (!stopGuide || goalDistance === null || goalDistance > 25) return
    const target = stopGuide
    // eslint-disable-next-line react/set-state-in-effect -- réagit à la position GPS (système externe)
    setStopGuide(null)
    setNavigating(false)
    setAtStop(target)
    buzz([60, 40, 120])
    if ((settings?.sound_enabled ?? true) && voiceOn) {
      const ride = target.ride
      speak(`Tu es à l’arrêt ${target.name}. Monte dans le ${NOUN[kindOf(ride.line)]} ${lineCode(ride.line)}, direction ${ride.direction}.`)
    }
  }, [stopGuide, goalDistance, settings?.sound_enabled, voiceOn])

  // Une fois dans le bus / le train, la carte de l'arrêt s'efface.
  const ridingNow = transit.riding
  const showStop = atStop !== null && !ridingNow

  // Dans le bus / le train : « Prochain arrêt : le tien » quand on approche de la descente.
  const warned = useRef(new Set<string>())
  const ridingTo = ridingNow?.to.coord ?? null
  const toStopDistance = ridingTo && fix ? distanceMeters(fix, ridingTo) : null
  useEffect(() => {
    if (!ridingNow || toStopDistance === null || toStopDistance > 700) return
    const key = `${ridingNow.line.label}|${ridingNow.arrival}`
    if (warned.current.has(key)) return
    warned.current.add(key)
    buzz([120, 60, 120])
    if (settings?.sound_enabled ?? true) speak(`Prochain arrêt : ${ridingNow.to.name}. Prépare-toi à descendre.`)
  }, [ridingNow, toStopDistance, settings?.sound_enabled])
  const links = navigationLinks(place, effectiveMode)
  const [goOpen, setGoOpen] = useState(false)

  // ---------------------------------------------------------------- Dernier mètre
  const [inLastMeter, setInLastMeter] = useState(false)
  const [lastMeterDismissed, setLastMeterDismissed] = useState(false)
  useEffect(() => {
    if (goalDistance === null || goalDistance > LAST_METER_OUT_M) {
      setInLastMeter(false)
      setLastMeterDismissed(false)
    } else if (goalDistance < LAST_METER_IN_M) {
      setInLastMeter(true)
    }
  }, [goalDistance])

  // ---------------------------------------------------------------- « Tu y es ! »
  const arriving = useRef(false)
  useEffect(() => {
    if (distance === null || distance >= ARRIVED_M || arriving.current) return
    arriving.current = true
    const soundOn = (settings?.sound_enabled ?? true) && audioReady()
    if (soundOn) arrivedSound()
    buzz([60, 40, 120])
    if (!mine) {
      setArrived({ visits: null, counted: false, levelUp: false, at: Date.now() })
      return
    }
    const before = place.visits_count
    recordVisit(place.id)
      .then((r) => {
        const levelUp = r.counted && placeLevel(r.visits_count).key !== placeLevel(before).key
        setArrived({ visits: r.visits_count, counted: r.counted, levelUp, at: Date.now() })
        // Le tampon s'écrase (CLAC !) au moment où il touche l'écran ; fanfare si nouveau niveau.
        setTimeout(() => {
          if (soundOn) stampSound()
          buzz(90)
        }, 1370)
        if (levelUp && soundOn) setTimeout(fanfare, 1800)
      })
      .catch(() => setArrived({ visits: null, counted: false, levelUp: false, at: Date.now() }))
  }, [distance, mine, place.id, place.visits_count, settings?.sound_enabled])

  // Retour automatique à la fiche.
  useEffect(() => {
    if (!arrived) return
    const timer = setTimeout(() => navigate(back, { replace: true }), 6000)
    return () => clearTimeout(timer)
  }, [arrived, navigate, back])

  // Hauteur du panneau → cadrage.
  const panelRef = useRef<HTMLElement>(null)
  const [panelHeight, setPanelHeight] = useState(0)
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const observer = new ResizeObserver(() => setPanelHeight(panel.offsetHeight))
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])

  if (arrived) {
    return (
      <FanionCelebration
        icon={place.icon}
        color={place.color}
        topper={arrived.visits !== null ? levelTopper(arrived.visits) : null}
        stamp={
          arrived.visits !== null
            ? {
                top: place.name.length > 16 ? `${place.name.toUpperCase().slice(0, 15)}…` : place.name.toUpperCase(),
                bottom: new Date(arrived.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase(),
              }
            : null
        }
        title={arrived.levelUp && arrived.visits !== null ? `${placeLevel(arrived.visits).label} !` : 'Tu y es !'}
        subtitle={
          <>
            <span>{place.name}</span>
            {arrived.visits !== null && (
              <span>
                {!arrived.counted
                  ? 'Visite déjà comptée il y a moins d’une heure'
                  : arrived.visits === 1
                    ? 'Première visite tamponnée !'
                    : `${arrived.visits}e visite tamponnée`}
              </span>
            )}
            {arrived.visits !== null && <span>{levelHint(arrived.visits)}</span>}
          </>
        }
      >
        <button type="button" className={`${ui.primary} ${ui.full}`} onClick={() => navigate(back, { replace: true })}>
          {text.backLabel}
        </button>
      </FanionCelebration>
    )
  }

  let summary: ReactNode = null
  if (!fix) summary = <span className={search.muted}>Recherche de ta position…</span>
  else if (distance !== null && distance < LAST_METER_IN_M) summary = <span className={search.muted}>Tu es tout près : suis la flèche.</span>
  else if (route.outsideIdf) summary = <span className={search.muted}>Les transports sont calculés par ton appli GPS.</span>
  else if (walkingToStop) summary = <StopFinder stop={stopGuide} state={transit} me={fix} onBack={() => setStopGuide(null)} />
  else if (transitMode && showStop) summary = <StopArrival stop={atStop} state={transit} onBack={() => setAtStop(null)} />
  else if (transitMode && transit.result?.transit?.plan)
    summary = (
      <TransitPlanView
        state={transit}
        plan={transit.result.transit.plan}
        destination={text.au}
        onWalk={() => setMode('walk')}
        me={fix}
        onGuideToStop={guideToStop}
      />
    )
  else if (route.result) {
    summary = (
      <>
        <span className={search.summary}>
          {formatDuration(route.result.duration)} · {formatDistance(route.result.distance)}
        </span>
        {route.result.transit && (
          <span className={search.lines}>
            {route.result.transit.lines.map((l, i) => (
              <span key={`${l.label}-${i}`} className={search.line} style={{ background: l.color ?? 'var(--surface-2)', color: l.textColor ?? 'var(--text)' }}>
                {l.label}
              </span>
            ))}
          </span>
        )}
        {route.error && <span className={search.muted}>{ROUTE_ERROR_TEXT[route.error]}</span>}
      </>
    )
  } else if (route.loading) summary = <span className={search.muted}>Calcul de l’itinéraire…</span>
  else if (route.error && !navigator.onLine)
    summary = <span className={search.muted}>Hors connexion : direction à vol d’oiseau. La flèche te guide au dernier mètre.</span>
  else if (route.error) summary = <span className={search.muted}>{ROUTE_ERROR_TEXT[route.error]}</span>

  // Sans réseau (ou sans itinéraire) : ligne droite vers le fanion, en pointillés.
  const birdLine = !route.result && fix && (route.error || !navigator.onLine) ? [[[fix.lng, fix.lat], [place.lng, place.lat]] as [number, number][]] : null
  // En guidage : la partie déjà parcourue s'efface derrière moi.
  const line = route.result ? (navigating ? visibleRoute(route.result.geometry, nav.snap, !nav.offRoute) : route.result.geometry) : birdLine

  // « Où prendre mon bus ? » : seulement moi, le chemin à pied, l'entrée de la station et l'arrêt.
  let stopMap: { line: [number, number][][]; stops: TransitStop[] } | null = null
  if (walkingToStop) {
    const s = stopGuide
    const rail = ['metro', 'rer', 'train'].includes(kindOf(s.ride.line))
    const door = rail && s.entrance && s.entranceCoord ? s.entranceCoord : null
    const walk = s.walkGeometry !== null ? route.result?.geometry[s.walkGeometry] : undefined
    const straight: [number, number][] = [...(fix ? [[fix.lng, fix.lat] as [number, number]] : []), ...(door ? [[door.lng, door.lat] as [number, number]] : []), [s.lng, s.lat]]
    const base = { line: s.ride.line, direction: s.ride.direction }
    stopMap = {
      line: [walk && walk.length > 1 ? walk : straight],
      stops: [
        { ...base, lat: s.lat, lng: s.lng, role: 'board', name: s.name },
        ...(door && s.entrance ? [{ ...base, lat: door.lat, lng: door.lng, role: 'entrance' as const, name: s.entrance }] : []),
      ],
    }
  }

  return (
    <div className={search.mapScreen} style={{ ['--map-panel-height' as string]: `${isDesktop ? 0 : panelHeight}px` }}>
      <Suspense fallback={null}>
        <PlacesMap
          me={fix}
          meAvatar={me ? { name: me.display_name, color: me.avatar_color, config: me.avatar_config } : null}
          places={stopMap ? [] : [place]}
          line={stopMap ? stopMap.line : line}
          dashed={!stopMap && !!birdLine}
          segments={stopMap ? [{ color: null, walk: true }] : plan && route.result ? segmentStyles(plan, route.result.geometry.length) : null}
          stops={stopMap ? stopMap.stops : stops}
          nav={navigating && nav.position ? { position: nav.position, heading: nav.heading, zoom: nav.zoom, top: 200, bottom: 130 } : null}
          fitKey={stopMap ? `stop|${stopGuide?.name}|${!!fix}` : `${!!fix}|${effectiveMode}|${line ? line.length : 0}|${route.result?.duration ?? ''}`}
          fitMaxZoom={stopMap ? 18 : 16}
          bottomInset={isDesktop ? 0 : panelHeight}
          rightInset={isDesktop ? 380 : 0}
        />
      </Suspense>

      {navigating && (
        <NavigationHud
          upcoming={nav.upcoming}
          remaining={nav.remaining}
          offRoute={nav.offRoute}
          destination={text.destination}
          voice={voiceOn}
          voiceAvailable={voiceSupported()}
          onToggleVoice={() => {
            if (voiceOn) stopSpeaking()
            setVoiceOn((v) => !v)
          }}
          onQuit={quit}
          screenLocked={screenOn}
        />
      )}

      <header className={search.topBar} hidden={navigating}>
        <button type="button" className={search.roundButton} onClick={() => navigate(back, { replace: true })} aria-label={text.backLabel}>
          <ChevronLeftIcon />
        </button>
        <span className={search.topTitle}>
          <span className={search.topName}>{place.name}</span>
          <span className={search.topMeta}>{text.meta}</span>
        </span>
      </header>

      <section ref={panelRef} className={search.panel} aria-label="Guidage" hidden={navigating}>
        <div className={styles.guideFanion} hidden={walkingToStop}>
          <Fanion icon={place.icon} color={place.color} size={40} />
          <span>
            <span className={search.bigValue}>{distance !== null ? formatDistance(distance) : '—'}</span>
            <span className={search.muted}> {text.to}</span>
          </span>
        </div>
        {fix && <AccuracyWarning accuracy={fix.accuracy} />}

        <div className={search.chips} role="radiogroup" aria-label="Moyen de transport" hidden={walkingToStop}>
          {MODES.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={effectiveMode === m} className={search.chip} onClick={() => setMode(m)}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>

        <div className={search.summaryBlock} aria-live="polite">
          {summary}
        </div>

        <div className={search.panelActions} hidden={walkingToStop}>
          {canNavigate ? (
            <>
              <button type="button" className={`${ui.primary} ${search.grow}`} onClick={start}>
                Démarrer
              </button>
              <button type="button" className={ui.secondary} onClick={() => setGoOpen(true)}>
                Autre appli
              </button>
            </>
          ) : route.outsideIdf ? (
            <a className={`${ui.primary} ${search.grow}`} href={links.google} target="_blank" rel="noopener">
              Ouvrir Google Maps
            </a>
          ) : (
            <button type="button" className={`${ui.primary} ${search.grow}`} onClick={() => setGoOpen(true)}>
              Y aller avec…
            </button>
          )}
          <button type="button" className={ui.secondary} onClick={() => navigate(back, { replace: true })}>
            Arrêter
          </button>
        </div>
      </section>

      <Sheet open={goOpen} title="Y aller avec…" onClose={() => setGoOpen(false)}>
        <div className={search.goList}>
          <a className={`${ui.secondary} ${ui.full}`} href={links.waze} target="_blank" rel="noopener">
            Waze
          </a>
          <a className={`${ui.secondary} ${ui.full}`} href={links.google} target="_blank" rel="noopener">
            Google Maps
          </a>
          <a className={`${ui.secondary} ${ui.full}`} href={links.apple} target="_blank" rel="noopener">
            Plans
          </a>
        </div>
      </Sheet>

      {inLastMeter && !lastMeterDismissed && fix && goalDistance !== null && (
        <PlaceLastMeter
          name={walkingToStop ? `Arrêt ${stopGuide.name}` : place.name}
          icon={walkingToStop ? 'flag' : place.icon}
          color={walkingToStop ? (stopGuide.ride.line.color ?? place.color) : place.color}
          me={fix}
          target={goal}
          distance={goalDistance}
          accuracy={fix.accuracy}
          beepsEnabled={settings?.beeps_enabled ?? true}
          onClose={() => setLastMeterDismissed(true)}
        />
      )}
      {inLastMeter && lastMeterDismissed && (
        <button type="button" className={search.lastMeterChip} onClick={() => setLastMeterDismissed(false)}>
          Dernier mètre
        </button>
      )}

      {status === 'denied' && (
        <LocationHelp
          reason={text.reason}
          stopLabel={text.backLabel}
          onRetry={retry}
          onStop={() => navigate(back, { replace: true })}
        />
      )}
    </div>
  )
}
