// Carte MapLibre (chargée en différé : ce module n'est importé que par l'écran de recherche).
// Fond OpenFreeMap (gratuit, sans clé), style sombre recoloré aux couleurs de Findly.
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { AttributionControl, LngLatBounds, Map as MapLibre, Marker, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import { useEffect, useRef, useState } from 'react'
import { avatarBackground, renderAvatar, sanitizeAvatarConfig } from '../lib/avatar'
import { circlePolygon, type LatLng } from '../lib/geo'
import { initials } from '../lib/people'
import { addBuildings, fitPadding, resetNavCamera, followCamera, NavPuck, setNavStyle, type NavView } from './mapNavigation'
import styles from './SearchMap.module.css'
import { declutterStops, stopMarkerElement } from './transitMarkers'
import type { TransitStop } from '../lib/transit'

setWorkerUrl(workerUrl)

export const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark'
export const MAP_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> · ' +
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · ' +
  '<a href="https://openrouteservice.org" target="_blank" rel="noopener">openrouteservice</a> · ' +
  '<a href="https://prim.iledefrance-mobilites.fr" target="_blank" rel="noopener">Île-de-France Mobilités</a>'

// Couleurs de tokens.css (la carte est dessinée en WebGL : pas de variables CSS).
const ACCENT = '#ff5a1f'
const PALETTE: Record<string, string> = { background: '#121110', water: '#17202a' }

/** Fond et eau aux couleurs de Findly (à appeler au chargement du style). */
export function recolorBase(map: MapLibre) {
  for (const layer of map.getStyle().layers ?? []) {
    const color = PALETTE[layer.id]
    if (!color) continue
    map.setPaintProperty(layer.id, layer.type === 'background' ? 'background-color' : 'fill-color', color)
  }
}

export type MapPerson = {
  name: string
  color: string
  config: unknown
  position: LatLng | null
  /** Rayon d'incertitude à dessiner autour du marqueur (m) : niveau partagé et précision du GPS. */
  radius?: number
  /** Position en pause ou trop ancienne : marqueur grisé. */
  dimmed?: boolean
}

type Props = {
  me: MapPerson
  peer: MapPerson
  /** Itinéraire ([lng, lat]…) ou arc d'avion, tracé en orange. */
  line: [number, number][][] | null
  /** Pointillés (avion : estimation, pas un vrai trajet). */
  dashed?: boolean
  /** Change quand il faut recadrer (nouvel itinéraire, première position…). */
  fitKey: string
  /** Hauteur (px) cachée en bas par le panneau : le cadrage en tient compte. */
  bottomInset: number
  /** Largeur (px) cachée à droite par le panneau latéral (ordinateur). */
  rightInset?: number
  /** Guidage pas à pas : caméra qui suit, flèche à la place de mon avatar. */
  nav?: NavView | null
  /** Transports : couleur de chaque tronçon (ligne de bus, RER…) ou marche en pointillés. */
  segments?: { color: string | null; walk: boolean }[] | null
  /** Transports : où monter, où changer, où descendre. */
  stops?: TransitStop[] | null
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

export function markerElement(person: MapPerson, isMe: boolean): HTMLElement {
  const el = document.createElement('div')
  el.className = `${styles.marker} ${isMe ? styles.me : ''}`
  el.style.background = avatarBackground(person.config, person.color)
  const config = sanitizeAvatarConfig(person.config)
  if (config) {
    const img = document.createElement('img')
    img.src = renderAvatar(config)
    img.alt = ''
    el.append(img)
  } else {
    el.textContent = initials(person.name)
  }
  el.setAttribute('aria-label', isMe ? 'Moi' : person.name)
  return el
}

export default function SearchMap({ me, peer, line, dashed = false, fitKey, bottomInset, rightInset = 0, nav = null, segments = null, stops = null }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibre | null>(null)
  const markersRef = useRef<{ me: Marker | null; peer: Marker | null }>({ me: null, peer: null })
  const [ready, setReady] = useState(false)
  const [followed, setFollowed] = useState(true) // recadrage auto tant que l'utilisateur ne déplace pas la carte
  const [failed, setFailed] = useState(false)
  const puck = useRef<NavPuck | null>(null)
  const stopMarkers = useRef<Marker[]>([])

  // ------------------------------------------------------------------ Création de la carte
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let map: MapLibre
    try {
      map = new MapLibre({
        container,
        style: STYLE_URL,
        center: [2.3488, 48.8534], // Paris, avant la première position
        zoom: 10,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
      })
    } catch {
      setFailed(true) // WebGL indisponible
      return
    }
    map.touchZoomRotate.disableRotation()
    map.addControl(new AttributionControl({ compact: true, customAttribution: MAP_ATTRIBUTION }), 'bottom-left')
    map.on('dragstart', () => setFollowed(false))

    map.on('load', () => {
      recolorBase(map)
      addBuildings(map)
      // Cercles de précision : orange pour l'ami, clair pour moi.
      map.addSource('zone', { type: 'geojson', data: EMPTY })
      map.addLayer({
        id: 'zone-fill',
        type: 'fill',
        source: 'zone',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'me'], 0.08, 0.12] },
      })
      map.addLayer({
        id: 'zone-line',
        type: 'line',
        source: 'zone',
        paint: { 'line-color': ['get', 'color'], 'line-width': 1.5, 'line-opacity': 0.6 },
      })
      map.addSource('route', { type: 'geojson', data: EMPTY })
      map.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#121110', 'line-width': 9 },
      })
      map.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        filter: ['!=', ['get', 'walk'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        // Transports : chaque tronçon à la couleur de sa ligne (RER A rouge, M14 violet…).
        paint: { 'line-color': ['coalesce', ['get', 'color'], ACCENT], 'line-width': 5 },
      })
      // Marche vers / entre les arrêts : pointillés clairs, bien distincts des lignes.
      map.addLayer({
        id: 'route-walk',
        type: 'line',
        source: 'route',
        filter: ['==', ['get', 'walk'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#F7F2EA', 'line-width': 4, 'line-dasharray': [0.1, 1.8] },
      })
      setReady(true)
    })
    mapRef.current = map

    return () => {
      puck.current?.remove()
      puck.current = null
      markersRef.current.me?.remove()
      markersRef.current.peer?.remove()
      markersRef.current = { me: null, peer: null }
      map.remove()
      mapRef.current = null
      setReady(false)
    }
  }, [])

  // ------------------------------------------------------------------ Marqueurs avatar
  const meKey = `${me.name}|${me.color}|${JSON.stringify(me.config)}`
  const peerKey = `${peer.name}|${peer.color}|${JSON.stringify(peer.config)}`
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    for (const [key, person] of [['me', me], ['peer', peer]] as const) {
      const existing = markersRef.current[key]
      if (!person.position) {
        existing?.remove()
        markersRef.current[key] = null
        continue
      }
      const lngLat: [number, number] = [person.position.lng, person.position.lat]
      const marker = existing ?? new Marker({ element: markerElement(person, key === 'me') }).setLngLat(lngLat).addTo(map)
      marker.setLngLat(lngLat)
      marker.getElement().classList.toggle(styles.dimmed ?? 'dimmed', !!person.dimmed)
      markersRef.current[key] = marker
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recréés seulement si l'apparence change (meKey, peerKey)
  }, [me.position?.lat, me.position?.lng, peer.position?.lat, peer.position?.lng, meKey, peerKey, ready, peer.dimmed])

  // ------------------------------------------------------------------ Cercles de précision
  const zoneKey = [me, peer].map((p) => (p.position ? `${p.position.lat},${p.position.lng},${p.radius ?? 0}` : '-')).join('|')
  useEffect(() => {
    const source = mapRef.current?.getSource<GeoJSONSource>('zone')
    if (!ready || !source) return
    const features = (
      [
        [me, true],
        [peer, false],
      ] as const
    )
      .filter(([p]) => p.position && (p.radius ?? 0) >= 15)
      .map(([p, isMe]) => ({
        type: 'Feature' as const,
        properties: { me: isMe, color: isMe ? '#f7f2ea' : ACCENT },
        geometry: { type: 'Polygon' as const, coordinates: [circlePolygon(p.position!, p.radius!)] },
      }))
    source.setData({ type: 'FeatureCollection', features })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- zoneKey résume positions et rayons
  }, [ready, zoneKey])

  // ------------------------------------------------------------------ Tracé
  const segmentsKey = (segments ?? []).map((g) => `${g.color}:${g.walk}`).join('|')
  useEffect(() => {
    const map = mapRef.current
    const source = map?.getSource<GeoJSONSource>('route')
    if (!ready || !map || !source) return
    source.setData(
      line
        ? {
            type: 'FeatureCollection',
            features: line.map((coordinates, i) => ({
              type: 'Feature',
              properties: { color: segments?.[i]?.color ?? null, walk: segments?.[i]?.walk ?? false },
              geometry: { type: 'LineString', coordinates },
            })),
          }
        : EMPTY,
    )
    map.setPaintProperty('route', 'line-dasharray', dashed ? [1.5, 1.5] : [1, 0])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- segmentsKey résume les couleurs (tableau recréé à chaque rendu)
  }, [ready, line, dashed, segmentsKey])

  // ------------------------------------------------------------------ Arrêts (transports)
  const stopsKey = (stops ?? []).map((s) => `${s.role}:${s.lat.toFixed(5)},${s.lng.toFixed(5)}:${s.line.label}`).join('|')
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    for (const m of stopMarkers.current) m.remove()
    stopMarkers.current = (stops ?? []).map((stop) =>
      new Marker({ element: stopMarkerElement(stop), anchor: 'bottom' }).setLngLat([stop.lng, stop.lat]).addTo(map),
    )
    const stopDeclutter = declutterStops(map, stopMarkers.current)
    return () => {
      stopDeclutter()
      for (const m of stopMarkers.current) m.remove()
      stopMarkers.current = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recréés seulement quand les arrêts changent
  }, [ready, stopsKey])

  // ------------------------------------------------------------------ Guidage
  const navOn = nav !== null
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    setNavStyle(map, navOn)
    markersRef.current.me?.getElement().style.setProperty('visibility', navOn ? 'hidden' : 'visible')
    if (!navOn) {
      puck.current?.remove()
      puck.current = null
    }
    setFollowed(true)
  }, [ready, navOn])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map || !nav) return
    puck.current ??= new NavPuck(map, nav.position)
    puck.current.moveTo(nav.position, nav.heading)
    if (followed) followCamera(map, nav, rightInset)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé à chaque nouvelle position ou cap
  }, [ready, nav?.position.lat, nav?.position.lng, nav?.heading, nav?.zoom, followed, rightInset])

  // ------------------------------------------------------------------ Cadrage
  useEffect(() => {
    const map = mapRef.current
    if (!map || !followed || navOn) return
    const points: [number, number][] = []
    if (me.position) points.push([me.position.lng, me.position.lat])
    if (peer.position) points.push([peer.position.lng, peer.position.lat])
    for (const part of line ?? []) points.push(...part)
    for (const stop of stops ?? []) points.push([stop.lng, stop.lat])
    // Fin du guidage : la caméra est encore inclinée en 3D et garde ses marges de suivi
    // (haut et bas de l'écran) ; on la remet à plat et sans marge avant de cadrer, sinon le
    // trajet se retrouve caché sous la fiche ou la carte vise l'horizon.
    resetNavCamera(map)
    if (points.length === 0) return
    if (points.length === 1) {
      map.easeTo({ center: points[0], zoom: Math.max(map.getZoom(), 14) })
      return
    }
    const bounds = points.reduce((b, p) => b.extend(p), new LngLatBounds(points[0], points[0]))
    // Repères d'arrêts : étiquettes au-dessus et de part et d'autre du point, à garder dans l'écran.
    const side = stops?.length ? 110 : 50
    map.fitBounds(bounds, { padding: fitPadding(map, { top: stops?.length ? 170 : 110, bottom: bottomInset + (stops?.length ? 24 : 70), left: side, right: rightInset + side }), maxZoom: 16, duration: 600 })
    // Recadre sur un nouvel élément (fitKey), pas à chaque petit déplacement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, followed, ready, bottomInset > 0, rightInset, navOn])

  return (
    <div className={styles.wrap}>
      <div ref={containerRef} className={styles.map} />
      {failed && <p className={styles.failed}>La carte ne peut pas s’afficher sur cet appareil.</p>}
      {!followed && (
        <button type="button" className={`${styles.recenter} ${navOn ? styles.recenterNav : ''}`} onClick={() => setFollowed(true)}>
          Recentrer
        </button>
      )}
    </div>
  )
}
