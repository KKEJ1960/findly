import { useEffect, useMemo, useRef, useState } from 'react'
import { bearingDegrees, distanceMeters, type LatLng } from '../lib/geo'
import {
  angleBetween,
  announceThresholds,
  buildTrack,
  maneuverText,
  nextManeuver,
  offRouteLimit,
  snapAhead,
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

/** Distance à parcourir avant de considérer qu'on s'est vraiment déplacé (le GPS bouge tout seul). */
const movedEnough = (accuracy: number) => Math.max(15, Math.min(accuracy, 40))

/**
 * Guidage pas à pas sur un itinéraire déjà calculé : position calée sur la rue,
 * prochaine manœuvre, annonces vocales, recalcul quand on s'écarte.
 *
 * Le cap vient de mes déplacements (sens de l'itinéraire quand je suis dessus,
 * sinon direction de marche), jamais de l'orientation du téléphone. Tant que je
 * n'ai pas bougé, rien n'est recalculé et la voix ne répète rien.
 * Aucune position n'est envoyée ni enregistrée ici.
 */
export function useNavigation({ active, route, fix, mode, destination, voice, onReroute }: Options): NavigationState {
  const line = route?.geometry[0] ?? null
  const track = useMemo(() => (line && line.length > 1 ? buildTrack(line) : null), [line])
  // Dernier tronçon connu (on avance le long de l'itinéraire) et dernier cap connu.
  const [hint, setHint] = useState(0)
  const [lastHeading, setLastHeading] = useState<number | null>(null)
  // Direction de marche calculée entre deux mesures assez éloignées.
  const [course, setCourse] = useState<{ value: number; at: number } | null>(null)
  // Où j'étais quand cet itinéraire a commencé : tant que je n'ai pas bougé, pas de « hors itinéraire ».
  const [origin, setOrigin] = useState<LatLng | null>(null)
  const anchor = useRef<LatLng | null>(null)
  const offCount = useRef(0)
  const wrongWay = useRef(0)
  const announced = useRef(new Set<string>())
  const started = useRef(false)

  const snap = track && fix ? snapToTrack(track, fix, hint, snapAhead(mode, fix.accuracy)) : null
  const limit = fix ? offRouteLimit(mode, fix.accuracy) : 0
  const moved = !!fix && !!origin && distanceMeters(origin, fix) > movedEnough(fix.accuracy)
  const onRoute = !!snap && snap.offset <= limit
  // Pas encore parti (ex. dans une cour, à 40 m de la rue) : je dois rejoindre la ligne, je ne suis pas perdu.
  const offRoute = !!snap && !onRoute && moved
  const position: LatLng | null = fix ? (onRoute && snap ? snap.point : fix) : null
  const upcoming = route?.steps && track && snap && !offRoute ? nextManeuver(route.steps, track, snap) : null
  const remaining =
    track && snap && route
      ? {
          distance: Math.max(0, track.total - snap.along),
          duration: track.total > 0 ? (route.duration * Math.max(0, track.total - snap.along)) / track.total : 0,
        }
      : null

  // Direction de marche récente (moins de 10 s) : GPS si le téléphone la donne, sinon calculée.
  const walking = fix?.heading ?? (course && fix && fix.at - course.at < 10_000 ? course.value : null)
  // Cap : sur l'itinéraire (ou pas encore parti), son sens — stable, comme les GPS ; sinon ma direction de marche.
  const heading = snap && (onRoute || !moved) ? snap.bearing : (walking ?? lastHeading ?? snap?.bearing ?? 0)
  const roundedHeading = Math.round(heading)
  useEffect(() => {
    setLastHeading(roundedHeading)
  }, [roundedHeading])

  const segment = snap?.segment
  useEffect(() => {
    if (segment !== undefined) setHint(segment)
  }, [segment])

  // Nouvel itinéraire : on repart du début et on réannonce tout, depuis ma position actuelle.
  useEffect(() => {
    setHint(0)
    setOrigin(null)
    announced.current.clear()
    offCount.current = 0
    wrongWay.current = 0
  }, [route])

  useEffect(() => {
    if (!active) {
      started.current = false
      setOrigin(null)
    }
  }, [active])

  const fixAt = fix?.at
  useEffect(() => {
    if (!fix) return
    if (active && !origin) setOrigin({ lat: fix.lat, lng: fix.lng })
    // Direction de marche : entre deux points distants d'au moins quelques mètres (sinon c'est du bruit GPS).
    const from = anchor.current
    if (!from) anchor.current = { lat: fix.lat, lng: fix.lng }
    else if (distanceMeters(from, fix) >= Math.max(6, Math.min(fix.accuracy, 30) * 0.6)) {
      setCourse({ value: bearingDegrees(from, fix), at: fix.at })
      anchor.current = { lat: fix.lat, lng: fix.lng }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par nouvelle mesure
  }, [fixAt, active])

  // Hors itinéraire sur 2 mesures de suite (après avoir bougé) : on demande un recalcul.
  useEffect(() => {
    if (!active || !snap || fixAt === undefined) return
    if (!offRoute) {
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

  // Je marche dans le mauvais sens sur l'itinéraire : « Fais demi-tour » (une fois, puis on attend que je me retourne).
  const courseAt = course?.at
  useEffect(() => {
    if (!active || !onRoute || !snap || walking === null || !moved) return
    const diff = angleBetween(walking, snap.bearing)
    if (diff < 60) wrongWay.current = 0
    else if (diff > 140 && wrongWay.current >= 0) {
      wrongWay.current++
      if (wrongWay.current === 2) {
        if (voice) speak('Tu vas dans le mauvais sens. Fais demi-tour.')
        wrongWay.current = -1
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- à chaque nouvelle direction de marche
  }, [active, courseAt])

  // Départ : une seule phrase, mise à la suite de « C'est parti ! » (dit pendant le toucher).
  useEffect(() => {
    if (!active || started.current || !route || !snap) return
    started.current = true
    if (!voice) return
    const depart = route.steps?.find((s) => s.type === 11)
    const parts = [depart?.name ? `Suis la ligne orange sur ${depart.name}.` : 'Suis la ligne orange.']
    if (upcoming) {
      const [far, near] = announceThresholds(mode)
      const key = (level: string) => `${upcoming.index}:${level}`
      if (upcoming.distance <= near) ['far', 'near'].forEach((l) => announced.current.add(key(l)))
      else if (upcoming.distance <= far) announced.current.add(key('far'))
      parts.push(`${spokenDistance(upcoming.distance)}, ${lower(maneuverText(upcoming.step, destination))}.`)
    }
    speak(parts.join(' '), { queue: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- au démarrage du guidage
  }, [active, route, snap === null])

  // Annonces vocales : loin, près, maintenant (une seule fois chacune par manœuvre).
  const stepIndex = upcoming?.index
  const distance = upcoming?.distance
  useEffect(() => {
    if (!active || !voice || !started.current || !upcoming || distance === undefined) return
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
    offRoute,
  }
}
