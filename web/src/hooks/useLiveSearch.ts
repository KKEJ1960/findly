import { useCallback, useEffect, useRef, useState } from 'react'
import {
  coarsen,
  distanceMeters,
  LONG_DISTANCE_M,
  precisionFor,
  type LatLng,
  type Precision,
} from '../lib/geo'
import { joinSessionChannel, type SessionChannel, type SharedPosition } from '../lib/sessionChannel'

export type GpsState = 'starting' | 'ok' | 'denied' | 'unavailable' | 'off'

export type PeerPosition = SharedPosition & { receivedAt: number }

export type LiveSearch = {
  /** Ma position exacte : reste sur l'appareil, seule sa version arrondie est envoyée. */
  me: LatLng | null
  /** Dernière position reçue de l'autre (déjà arrondie par lui). */
  peer: PeerPosition | null
  /** Niveau de précision que JE partage en ce moment. */
  sharedPrecision: Precision | null
  /** Plus de 150 km à l'acceptation : une seule position « Ville », plus de suivi. */
  longDistance: boolean
  gps: GpsState
  /** Canal fermé (fin, expiration, arrêt) : plus rien n'est envoyé ni affiché. */
  stopped: boolean
}

/** Au plus un envoi toutes les 3 s… */
const MIN_SEND_INTERVAL_MS = 3000
/** …et en mode Précis, seulement après un déplacement de 10 m. */
const MIN_MOVE_M = 10

const INITIAL: LiveSearch = { me: null, peer: null, sharedPrecision: null, longDistance: false, gps: 'off', stopped: false }

type LastSent = { raw: LatLng; payload: SharedPosition; at: number }

/**
 * Partage de position d'une session ACTIVE, dans les deux sens.
 * - L'EXPÉDITEUR arrondit sa position avant l'envoi, selon la distance entre les deux :
 *   > 20 km « Ville » (≈ 5 km), 2 à 20 km « Quartier » (≈ 200 m), < 2 km « Précis ».
 *   Tant que la position de l'autre est inconnue : « Ville ».
 * - Longue distance (> 150 km entre les deux) : UNE position « Ville », puis le GPS s'arrête.
 * - Rien n'est stocké ; tout s'arrête (GPS, canal, Wake Lock) à la fin, à l'expiration ou au démontage.
 */
export function useLiveSearch(sessionId: string | undefined, expiresAt: string | undefined, active: boolean) {
  const [state, setState] = useState<LiveSearch>(INITIAL)
  const [gpsAttempt, setGpsAttempt] = useState(0)

  // Toute la logique d'envoi lit ces références (les callbacks du GPS et du canal vivent longtemps).
  const channelRef = useRef<SessionChannel | null>(null)
  const meRef = useRef<LatLng | null>(null)
  const peerRef = useRef<PeerPosition | null>(null)
  const lastSentRef = useRef<LastSent | null>(null)
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const longDistanceRef = useRef(false)

  useEffect(() => {
    if (!sessionId || !expiresAt || !active) return

    let watchId: number | null = null
    let wakeLock: WakeLockSentinel | null = null
    let disposed = false
    meRef.current = null
    peerRef.current = null
    lastSentRef.current = null
    longDistanceRef.current = false
    setState({ ...INITIAL, gps: 'starting' })

    const stopGps = () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
      watchId = null
    }

    const send = (payload: SharedPosition, raw: LatLng) => {
      channelRef.current?.sendPosition(payload)
      lastSentRef.current = { raw, payload, at: Date.now() }
      setState((s) => ({ ...s, sharedPrecision: payload.precision }))
    }

    const maybeSend = () => {
      const channel = channelRef.current
      const me = meRef.current
      if (!channel || channel.stopped || !me) return
      if (longDistanceRef.current === true) return // position unique déjà envoyée

      const peer = peerRef.current
      const distance = peer ? distanceMeters(me, peer) : null

      // Longue distance : dès que plus de 150 km séparent les deux (le premier point GPS
      // peut être approximatif), et sans retour en arrière : une position « Ville », puis plus rien.
      if (distance !== null && distance > LONG_DISTANCE_M) {
        longDistanceRef.current = true
        send({ ...coarsen(me, 'ville'), precision: 'ville', once: true }, me)
        stopGps()
        setState((s) => ({ ...s, longDistance: true, gps: 'off' }))
        return
      }

      const precision = precisionFor(distance)
      const payload: SharedPosition = { ...coarsen(me, precision), precision }
      const last = lastSentRef.current
      const needed =
        !last ||
        last.payload.precision !== precision ||
        (precision === 'precis'
          ? distanceMeters(me, last.raw) >= MIN_MOVE_M
          : last.payload.lat !== payload.lat || last.payload.lng !== payload.lng)
      if (!needed) return

      const wait = last ? MIN_SEND_INTERVAL_MS - (Date.now() - last.at) : 0
      if (wait > 0) {
        // Trop tôt : un seul envoi différé, avec la position la plus récente à ce moment-là.
        if (sendTimerRef.current === undefined) {
          sendTimerRef.current = setTimeout(() => {
            sendTimerRef.current = undefined
            maybeSend()
          }, wait)
        }
        return
      }
      send(payload, me)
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
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      void requestWakeLock()
      maybeSend()
    }
    document.addEventListener('visibilitychange', onVisible)
    void requestWakeLock()

    // ---------------------------------------------------------------- Canal
    const channel = joinSessionChannel(sessionId, {
      expiresAt,
      onJoined: () => {
        channel.sendHello() // l'autre renvoie sa dernière position
        const last = lastSentRef.current
        if (last) channel.sendPosition(last.payload) // reconnexion : on se signale à nouveau
        else maybeSend()
      },
      onHello: () => {
        const last = lastSentRef.current
        if (last) channel.sendPosition(last.payload)
      },
      onPosition: (position) => {
        const peer = { ...position, receivedAt: Date.now() }
        peerRef.current = peer
        setState((s) => ({ ...s, peer, longDistance: s.longDistance || position.once === true }))
        maybeSend() // la distance a pu changer de palier
      },
      onStatus: () => {},
      onStop: () => {
        stopGps()
        clearTimeout(sendTimerRef.current)
        sendTimerRef.current = undefined
        void wakeLock?.release().catch(() => {})
        wakeLock = null
        if (!disposed) setState((s) => ({ ...s, stopped: true, gps: 'off' }))
      },
    })
    channelRef.current = channel

    // ---------------------------------------------------------------- GPS
    if (!('geolocation' in navigator)) {
      setState((s) => ({ ...s, gps: 'unavailable' }))
    } else {
      watchId = navigator.geolocation.watchPosition(
        ({ coords }) => {
          if (channel.stopped) return
          meRef.current = { lat: coords.latitude, lng: coords.longitude }
          setState((s) => ({ ...s, me: meRef.current, gps: 'ok' }))
          maybeSend()
        },
        (error) => {
          if (error.code === error.PERMISSION_DENIED) {
            stopGps()
            setState((s) => ({ ...s, gps: 'denied' }))
          } else if (!meRef.current) {
            setState((s) => ({ ...s, gps: 'unavailable' }))
          }
        },
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 20_000 },
      )
    }

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisible)
      channel.stop()
      channelRef.current = null
    }
  }, [sessionId, expiresAt, active, gpsAttempt])

  /** Après avoir autorisé la position dans les réglages. */
  const retry = useCallback(() => setGpsAttempt((n) => n + 1), [])
  const stop = useCallback(() => channelRef.current?.stop(), [])

  return { ...state, retry, stop }
}
