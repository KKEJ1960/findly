import { useEffect, useMemo, useRef, useState } from 'react'
import type { LatLng } from '../lib/geo'
import {
  announceThresholds,
  buildTrack,
  maneuverText,
  nextManeuver,
  offRouteLimit,
  snapToTrack,
  spokenDistance,
  zoomForSpeed,
  type Snap,
  type Upcoming,
} from '../lib/navigation'
import type { RouteResult, RoutedMode } from '../lib/route'
import { speak } from '../lib/voice'
import type { Fix } from './usePosition'

type Options = {
  active: boolean
  route: RouteResult | null
  fix: Fix | null
  mode: RoutedMode
  /** « au banc du Louvre », pour « Tu arrives au banc du Louvre ». */
  destination: string
  voice: boolean
  /** Cap de la boussole (0 = nord), si disponible. */
  compassHeading: number | null
  /** Hors itinéraire : demander un nouveau calcul. */
  onReroute: () => void
}

export type NavigationState = {
  /** Ma position affichée : calée sur la rue quand je suis sur l'itinéraire. */
  position: LatLng | null
  heading: number
  zoom: number
  snap: Snap | null
  upcoming: Upcoming | null
  /** Distance (m) et durée (s) restantes. */
  remaining: { distance: number; duration: number } | null
  offRoute: boolean
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/**
 * Guidage pas à pas sur un itinéraire déjà calculé : position calée sur la rue,
 * prochaine manœuvre, annonces vocales, recalcul quand on s'écarte.
 * Aucune position n'est envoyée ni enregistrée ici.
 */
export function useNavigation({ active, route, fix, mode, destination, voice, compassHeading, onReroute }: Options): NavigationState {
  const line = route?.geometry[0] ?? null
  const track = useMemo(() => (line && line.length > 1 ? buildTrack(line) : null), [line])
  // Dernier tronçon connu (on avance le long de l'itinéraire) et dernier cap connu.
  const [hint, setHint] = useState(0)
  const [lastHeading, setLastHeading] = useState(0)
  const offCount = useRef(0)
  const announced = useRef(new Set<string>())

  const snap = track && fix ? snapToTrack(track, fix, hint) : null
  const limit = fix ? offRouteLimit(mode, fix.accuracy) : 0
  const onRoute = !!snap && snap.offset <= limit
  const position: LatLng | null = fix ? (onRoute && snap ? snap.point : fix) : null
  const upcoming = route?.steps && track && snap && onRoute ? nextManeuver(route.steps, track, snap) : null
  const remaining =
    track && snap && route
      ? {
          distance: Math.max(0, track.total - snap.along),
          duration: track.total > 0 ? (route.duration * Math.max(0, track.total - snap.along)) / track.total : 0,
        }
      : null

  // Cap : direction du GPS en mouvement, sinon boussole, sinon sens de l'itinéraire.
  const heading = fix?.heading ?? compassHeading ?? (onRoute && snap ? snap.bearing : lastHeading)
  const roundedHeading = Math.round(heading)
  useEffect(() => {
    setLastHeading(roundedHeading)
  }, [roundedHeading])

  const segment = snap?.segment
  useEffect(() => {
    if (segment !== undefined) setHint(segment)
  }, [segment])

  // Nouvel itinéraire : on repart du début et on réannonce tout.
  useEffect(() => {
    setHint(0)
    announced.current.clear()
    offCount.current = 0
  }, [route])

  // Hors itinéraire sur 2 mesures de suite : on demande un recalcul.
  const fixAt = fix?.at
  useEffect(() => {
    if (!active || !snap || fixAt === undefined) return
    if (onRoute) {
      offCount.current = 0
      return
    }
    offCount.current++
    if (offCount.current === 2) {
      onReroute()
      if (voice) speak('Recalcul de l’itinéraire')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par nouvelle mesure
  }, [active, fixAt])

  // Annonces vocales : loin, près, maintenant (une seule fois chacune par manœuvre).
  const stepIndex = upcoming?.index
  const distance = upcoming?.distance
  useEffect(() => {
    if (!active || !voice || !upcoming || distance === undefined) return
    const [far, near, now] = announceThresholds(mode)
    const text = maneuverText(upcoming.step, destination)
    const key = (level: string) => `${stepIndex}:${level}`
    const done = announced.current
    if (distance <= now) {
      if (done.has(key('now'))) return
      ;['far', 'near', 'now'].forEach((l) => done.add(key(l)))
      speak(upcoming.step.type === 10 ? text : `${text}${upcoming.then ? `, puis ${lower(maneuverText(upcoming.then, destination))}` : ''}`)
    } else if (distance <= near) {
      if (done.has(key('near'))) return
      done.add(key('far'))
      done.add(key('near'))
      speak(`${spokenDistance(distance)}, ${lower(text)}`)
    } else if (distance <= far && distance > near + 15) {
      if (done.has(key('far'))) return
      done.add(key('far'))
      speak(`${spokenDistance(distance)}, ${lower(text)}`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- annonce selon la distance à la manœuvre
  }, [active, voice, stepIndex, distance === undefined ? undefined : Math.round(distance / 5)])

  return {
    position,
    heading,
    zoom: zoomForSpeed(fix?.speed ?? null, mode),
    snap,
    upcoming,
    remaining,
    offRoute: !!snap && !onRoute,
  }
}
