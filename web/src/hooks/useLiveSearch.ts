import { useCallback, useEffect, useRef, useState } from 'react'
import { coarsen, distanceMeters, LONG_DISTANCE_M, precisionFor, type LatLng, type Precision } from '../lib/geo'
import { joinSessionChannel, type SessionChannel, type SharedPosition, type SignalKind } from '../lib/sessionChannel'

/**
 * idle : en attente du toucher « Partager ma position » ;
 * locating : recherche du premier point ; ok : position reçue ;
 * denied : PERMISSION_DENIED ; unavailable : POSITION_UNAVAILABLE ou TIMEOUT (nouvel essai automatique) ;
 * off : GPS volontairement coupé (longue distance, écran masqué, fin).
 */
export type GpsState = 'idle' | 'locating' | 'ok' | 'denied' | 'unavailable' | 'off'
export type PermissionState = 'granted' | 'prompt' | 'denied' | 'unknown'

/** heading / speed : sens et vitesse de déplacement donnés par le GPS (guidage). */
export type MyFix = LatLng & { accuracy: number; at: number; heading?: number | null; speed?: number | null }
export type PeerPosition = SharedPosition & { receivedAt: number }

export type LiveSearch = {
  /** Ma position exacte : reste sur l'appareil, seule sa version arrondie est envoyée. */
  me: MyFix | null
  /** Dernière position reçue de l'autre (déjà arrondie par lui). */
  peer: PeerPosition | null
  /** L'autre a quitté l'écran depuis ce moment (null : actif). */
  peerPausedAt: number | null
  /** Niveau de précision que JE partage en ce moment. */
  sharedPrecision: Precision | null
  /** Plus de 150 km entre les deux : une seule position « Ville », plus de suivi. */
  longDistance: boolean
  gps: GpsState
  /** Dernière erreur de géolocalisation (code W3C : 1 refus, 2 indisponible, 3 délai). */
  gpsError: { code: number; message: string } | null
  permission: PermissionState
  /** Haute précision (GPS) obtenue ; false = repli sur la précision normale (Wi-Fi, antennes). */
  highAccuracy: boolean
  /** Dernier signal reçu du dernier mètre (flash, sonnerie). */
  signal: { kind: SignalKind; at: number } | null
  /** Canal fermé (fin, expiration, arrêt) : plus rien n'est envoyé ni affiché. */
  stopped: boolean
}

/** Au plus un envoi toutes les 3 s… */
const MIN_SEND_INTERVAL_MS = 3000
/** …et en mode Précis, seulement après un déplacement de 10 m. */
const MIN_MOVE_M = 10
/** Renvoi périodique (même immobile) : chez l'autre, une position a moins de 60 s. */
const HEARTBEAT_MS = 20_000
/** Après une erreur « indisponible » ou « délai dépassé » : nouvel essai automatique. */
const RETRY_MS = 15_000
const FIRST_FIX = { timeout: 20_000, maximumAge: 30_000 }

const INITIAL: LiveSearch = {
  me: null,
  peer: null,
  peerPausedAt: null,
  sharedPrecision: null,
  longDistance: false,
  gps: 'idle',
  gpsError: null,
  permission: 'unknown',
  highAccuracy: true,
  signal: null,
  stopped: false,
}

type LastSent = { raw: LatLng; payload: SharedPosition; at: number }

const getPosition = (options: PositionOptions) =>
  new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options))

/**
 * Partage de position d'une session ACTIVE, dans les deux sens.
 * - Premier essai GPS au toucher (« Partager ma position »), sauf si la permission est déjà accordée :
 *   haute précision, puis repli en précision normale, puis suivi continu (watchPosition).
 * - L'EXPÉDITEUR arrondit sa position avant l'envoi selon la distance entre les deux
 *   (> 20 km « Ville », 2 à 20 km « Quartier », < 2 km « Précis » ; « Ville » tant que l'autre est inconnu).
 * - Longue distance (> 150 km) : UNE position « Ville », puis le GPS s'arrête.
 * - Écran masqué (veille, autre appli) : GPS coupé et « paused » envoyé ; reprise automatique au retour.
 *   La session, elle, continue : elle ne se termine que par « Arrêter », par l'autre ou à l'expiration.
 * - Rien n'est stocké.
 */
export function useLiveSearch(
  sessionId: string | undefined,
  expiresAt: string | undefined,
  active: boolean,
  myId: string | null,
  peerId: string | undefined,
) {
  const [state, setState] = useState<LiveSearch>(INITIAL)
  const patch = useCallback((p: Partial<LiveSearch>) => setState((s) => ({ ...s, ...p })), [])

  const channelRef = useRef<SessionChannel | null>(null)
  const meRef = useRef<MyFix | null>(null)
  const peerRef = useRef<PeerPosition | null>(null)
  const lastSentRef = useRef<LastSent | null>(null)
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const longDistanceRef = useRef(false)
  /** L'utilisateur a demandé à partager (toucher, ou permission déjà accordée). */
  const wantGpsRef = useRef(false)
  /** Retour au premier plan : la prochaine position part tout de suite (l'autre nous croit en pause). */
  const forceNextRef = useRef(false)
  /** Fonctions de l'effet en cours (le GPS dépend du canal et de la visibilité). */
  const controlsRef = useRef<{ acquire: () => void; maybeSend: (force?: boolean) => void } | null>(null)

  // L'échéance peut reculer (prolongation) : on met à jour le minuteur du canal sans le quitter.
  const expiresAtRef = useRef(expiresAt)
  // Déclaré avant l'effet principal : la référence est à jour quand celui-ci s'exécute.
  useEffect(() => {
    expiresAtRef.current = expiresAt
    if (expiresAt) channelRef.current?.setExpiry(expiresAt)
  }, [expiresAt])
  const hasExpiry = !!expiresAt

  useEffect(() => {
    const expiresAt = expiresAtRef.current
    if (!sessionId || !expiresAt || !active || !myId || !peerId) return

    let watchId: number | null = null
    let wakeLock: WakeLockSentinel | null = null
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let disposed = false
    let attempt = 0 // ignore les réponses d'un essai GPS dépassé
    meRef.current = null
    peerRef.current = null
    lastSentRef.current = null
    longDistanceRef.current = false
    setState((s) => ({ ...INITIAL, permission: s.permission }))

    // ---------------------------------------------------------------- Envois
    const send = (payload: SharedPosition, raw: LatLng) => {
      channelRef.current?.sendPosition(payload)
      lastSentRef.current = { raw, payload, at: Date.now() }
      patch({ sharedPrecision: payload.precision })
    }

    const maybeSend = (force = false) => {
      const channel = channelRef.current
      const me = meRef.current
      if (!channel || channel.stopped || !me || longDistanceRef.current) return

      const peer = peerRef.current
      const distance = peer ? distanceMeters(me, peer) : null

      // Longue distance : dès que plus de 150 km séparent les deux, sans retour en arrière.
      if (distance !== null && distance > LONG_DISTANCE_M) {
        longDistanceRef.current = true
        send({ ...coarsen(me, 'ville'), precision: 'ville', once: true }, me)
        stopGps()
        patch({ longDistance: true, gps: 'off' })
        return
      }

      const precision = precisionFor(distance)
      const payload: SharedPosition = { ...coarsen(me, precision), precision }
      // La précision du GPS n'est utile (et partagée) qu'aux niveaux Quartier et Précis.
      if (precision !== 'ville') payload.accuracy = Math.ceil(me.accuracy / 10) * 10
      const last = lastSentRef.current
      const needed =
        force ||
        !last ||
        last.payload.precision !== precision ||
        (precision === 'precis'
          ? distanceMeters(me, last.raw) >= MIN_MOVE_M
          : last.payload.lat !== payload.lat || last.payload.lng !== payload.lng)
      if (!needed) return

      const wait = last ? MIN_SEND_INTERVAL_MS - (Date.now() - last.at) : 0
      if (wait > 0) {
        if (sendTimerRef.current === undefined) {
          sendTimerRef.current = setTimeout(() => {
            sendTimerRef.current = undefined
            maybeSend(force)
          }, wait)
        }
        return
      }
      send(payload, me)
    }

    // ---------------------------------------------------------------- GPS
    const onFix = ({ coords }: GeolocationPosition) => {
      if (disposed || channelRef.current?.stopped) return
      meRef.current = {
        lat: coords.latitude,
        lng: coords.longitude,
        accuracy: coords.accuracy,
        at: Date.now(),
        heading: coords.heading !== null && Number.isFinite(coords.heading) && (coords.speed ?? 0) > 0.7 ? coords.heading : null,
        speed: coords.speed !== null && Number.isFinite(coords.speed) ? coords.speed : null,
      }
      patch({ me: meRef.current, gps: 'ok', gpsError: null, permission: 'granted' })
      const force = forceNextRef.current
      forceNextRef.current = false
      maybeSend(force)
    }

    const onError = (error: GeolocationPositionError) => {
      patch({ gpsError: { code: error.code, message: error.message } })
      if (error.code === error.PERMISSION_DENIED) {
        stopGps()
        patch({ gps: 'denied', permission: 'denied' })
        return
      }
      // Indisponible / délai dépassé : nouvel essai automatique (sans redemander la permission).
      stopGps()
      patch({ gps: 'unavailable' })
      clearTimeout(retryTimer)
      retryTimer = setTimeout(() => acquire(), RETRY_MS)
    }

    function stopGps() {
      attempt++
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
      watchId = null
    }

    const startWatch = (highAccuracy: boolean) => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
      watchId = navigator.geolocation.watchPosition(
        onFix,
        (error) => {
          // Un délai dépassé pendant le suivi n'est grave que si la dernière position est vieille.
          if (error.code !== error.PERMISSION_DENIED && meRef.current && Date.now() - meRef.current.at < 60_000) return
          onError(error)
        },
        { enableHighAccuracy: highAccuracy, maximumAge: 10_000, timeout: 30_000 },
      )
    }

    async function acquire() {
      if (disposed || longDistanceRef.current || channelRef.current?.stopped) return
      if (!('geolocation' in navigator)) {
        patch({ gps: 'unavailable', gpsError: { code: 2, message: 'Géolocalisation absente de ce navigateur' } })
        return
      }
      wantGpsRef.current = true
      clearTimeout(retryTimer)
      stopGps()
      const mine = attempt
      patch({ gps: meRef.current ? 'ok' : 'locating' })
      try {
        onFix(await getPosition({ ...FIRST_FIX, enableHighAccuracy: true }))
        if (mine === attempt) startWatch(true)
        patch({ highAccuracy: true })
      } catch (first) {
        if (mine !== attempt || disposed) return
        const error = first as GeolocationPositionError
        if (error.code === error.PERMISSION_DENIED) return onError(error)
        // Repli : précision normale (Wi-Fi, antennes), souvent plus rapide à l'intérieur.
        try {
          onFix(await getPosition({ ...FIRST_FIX, enableHighAccuracy: false }))
          if (mine === attempt) startWatch(false)
          patch({ highAccuracy: false })
        } catch (second) {
          if (mine === attempt && !disposed) onError(second as GeolocationPositionError)
        }
      }
    }

    // ---------------------------------------------------------------- Wake Lock
    const requestWakeLock = async () => {
      if (disposed || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return
      try {
        wakeLock = await navigator.wakeLock.request('screen')
      } catch {
        // Refusé (économie d'énergie…) : la session continue, l'écran pourra s'éteindre.
      }
    }

    // ---------------------------------------------------------------- Visibilité
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        // L'iPhone coupe le GPS des pages en arrière-plan : on le dit à l'autre.
        channelRef.current?.sendPaused()
        stopGps()
        if (!longDistanceRef.current && wantGpsRef.current) patch({ gps: 'off' })
        return
      }
      void requestWakeLock()
      forceNextRef.current = true
      channelRef.current?.sendHello()
      if (wantGpsRef.current && !longDistanceRef.current) void acquire()
    }
    document.addEventListener('visibilitychange', onVisibility)
    void requestWakeLock()

    // Renvoi périodique : la position reste « récente » chez l'autre même si on ne bouge pas.
    const heartbeat = setInterval(() => {
      const last = lastSentRef.current
      if (document.visibilityState === 'visible' && last && Date.now() - last.at >= HEARTBEAT_MS) maybeSend(true)
    }, 5_000)

    // ---------------------------------------------------------------- Canal
    const channel = joinSessionChannel(sessionId, { myId, peerId }, {
      expiresAt,
      onJoined: () => {
        channel.sendHello() // l'autre renvoie sa dernière position
        if (!lastSentRef.current) maybeSend() // sinon, le canal renvoie la plus récente
      },
      onHello: () => {
        const last = lastSentRef.current
        if (last) channel.sendPosition(last.payload)
      },
      onPosition: (position) => {
        const peer = { ...position, receivedAt: Date.now() }
        peerRef.current = peer
        setState((s) => ({ ...s, peer, peerPausedAt: null, longDistance: s.longDistance || position.once === true }))
        maybeSend() // la distance a pu changer de palier
      },
      onPaused: () => setState((s) => ({ ...s, peerPausedAt: s.peerPausedAt ?? Date.now() })),
      onSignal: (kind) => patch({ signal: { kind, at: Date.now() } }),
      onStatus: () => {},
      onStop: () => {
        stopGps()
        clearTimeout(retryTimer)
        clearTimeout(sendTimerRef.current)
        sendTimerRef.current = undefined
        void wakeLock?.release().catch(() => {})
        wakeLock = null
        if (!disposed) patch({ stopped: true, gps: 'off' })
      },
    })
    channelRef.current = channel
    controlsRef.current = { acquire: () => void acquire(), maybeSend }

    // Permission déjà accordée : pas besoin de toucher, on démarre tout de suite.
    let permissionStatus: PermissionStatus | null = null
    const onPermissionChange = () => {
      const value = permissionStatus?.state as PermissionState | undefined
      if (value) patch({ permission: value })
    }
    if (wantGpsRef.current) void acquire()
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((status) => {
        if (disposed) return
        permissionStatus = status
        status.addEventListener('change', onPermissionChange)
        patch({ permission: status.state as PermissionState })
        if (status.state === 'granted' && !wantGpsRef.current) void acquire()
      })
      .catch(() => {})

    return () => {
      disposed = true
      clearInterval(heartbeat)
      clearTimeout(retryTimer)
      document.removeEventListener('visibilitychange', onVisibility)
      permissionStatus?.removeEventListener('change', onPermissionChange)
      // Quitter l'écran ne termine pas la session : on se met en pause chez l'autre.
      channel.sendPaused()
      channel.stop()
      channelRef.current = null
      controlsRef.current = null
    }
  }, [sessionId, hasExpiry, active, myId, peerId, patch])

  /** Toucher « Partager ma position » ou « Réessayer ». */
  const start = useCallback(() => controlsRef.current?.acquire(), [])
  const stop = useCallback(() => channelRef.current?.stop(), [])
  const sendSignal = useCallback((kind: SignalKind) => channelRef.current?.sendSignal(kind), [])

  return { ...state, start, retry: start, stop, sendSignal }
}
