// Carte des lieux (chargée en différé, comme la carte de recherche) :
//   - « planter » : ma position, son cercle de précision et le fanion à déplacer ;
//   - « carnet » : tous mes fanions, regroupés quand ils sont nombreux ;
//   - « guidage » : ma position, le fanion et l'itinéraire.
import 'maplibre-gl/dist/maplibre-gl.css'
import { AttributionControl, LngLatBounds, Map as MapLibre, Marker, type GeoJSONSource, type MapGeoJSONFeature } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import { useEffect, useRef, useState } from 'react'
import type { Fix } from '../hooks/usePosition'
import { circlePolygon, type LatLng } from '../lib/geo'
import type { PlaceIconName } from '../lib/places'
import { fanionMarkerHtml } from './Fanion'
import { levelTopper } from '../lib/fun'
import { addBuildings, fitPadding, resetNavCamera, followCamera, NavPuck, setNavStyle, type NavView } from './mapNavigation'
import { declutterStops, stopMarkerElement } from './transitMarkers'
import type { TransitStop } from '../lib/transit'
import { MAP_ATTRIBUTION, markerElement, recolorBase, STYLE_URL } from './SearchMap'
import base from './SearchMap.module.css'
import styles from './PlacesMap.module.css'

const ACCENT = '#ff5a1f'
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }
const FANION_SIZE = 40
const FANION_HEIGHT = (FANION_SIZE * 80) / 64

export type MapPlace = { id: string; name: string; icon: PlaceIconName; color: string; lat: number; lng: number; visits_count?: number }

type Props = {
  me: Fix | null
  /** Mon avatar (sinon un point). */
  meAvatar?: { name: string; color: string; config: unknown } | null
  /** Fanions affichés (regroupés quand ils se chevauchent). */
  places?: MapPlace[]
  onPick?: (id: string) => void
  /** Fanion à placer (glisser-déposer, ou toucher la carte). */
  draft?: { position: LatLng; icon: PlaceIconName; color: string; onMove: (p: LatLng) => void } | null
  /** Itinéraire ([lng, lat]…). */
  line?: [number, number][][] | null
  /** Pointillés : direction à vol d'oiseau (hors connexion). */
  dashed?: boolean
  /** Change quand il faut recadrer. */
  fitKey: string
  bottomInset?: number
  rightInset?: number
  /**
   * Guidage : la caméra suit ma position (calée sur la rue), tourne dans mon sens
   * de marche, s'incline en 3D ; une flèche remplace mon avatar.
   */
  nav?: NavView | null
  /** Brouillard d'exploration : seuls les alentours de mes fanions (et de moi) sont éclairés. */
  fog?: boolean
  /** Transports : couleur de chaque partie de `line` (couleur de la ligne, ou marche en pointillés). */
  segments?: { color: string | null; walk: boolean }[] | null
  /** Transports : les arrêts où monter, changer et descendre. */
  stops?: TransitStop[] | null
  /** Zoom maximal du cadrage (plus fort pour un petit trajet à pied jusqu'à l'arrêt). */
  fitMaxZoom?: number
}

/** Élément d'un fanion ; le pied du mât est le point d'ancrage. */
function fanionElement(place: Pick<MapPlace, 'icon' | 'color' | 'name' | 'visits_count'>, extraClass = ''): HTMLElement {
  const el = document.createElement('div')
  el.className = `${styles.fanion} ${extraClass}`
  el.innerHTML = fanionMarkerHtml(place.icon, place.color, FANION_SIZE, levelTopper(place.visits_count ?? 0))
  el.setAttribute('aria-label', place.name)
  return el
}
// Pied du mât : x = 14/64 de la largeur, en bas.
const FANION_OFFSET: [number, number] = [FANION_SIZE / 2 - (14 / 64) * FANION_SIZE, (3 / 80) * FANION_HEIGHT]

export default function PlacesMap({ me, meAvatar, places = [], onPick, draft, line = null, dashed = false, fitKey, bottomInset = 0, rightInset = 0, nav = null, fog = false, segments = null, stops = null, fitMaxZoom = 16 }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibre | null>(null)
  const meMarker = useRef<Marker | null>(null)
  const draftMarker = useRef<Marker | null>(null)
  const puck = useRef<NavPuck | null>(null)
  const placeMarkers = useRef(new Map<string, Marker>())
  const stopMarkers = useRef<Marker[]>([])
  const [ready, setReady] = useState(false)
  const [followed, setFollowed] = useState(true)
  const [failed, setFailed] = useState(false)
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const draftRef = useRef(draft)
  draftRef.current = draft
  const placesRef = useRef(places)
  placesRef.current = places

  // ------------------------------------------------------------------ Création
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let map: MapLibre
    try {
      const start = draftRef.current?.position ?? null
      map = new MapLibre({
        container,
        style: STYLE_URL,
        center: start ? [start.lng, start.lat] : [2.3488, 48.8534],
        zoom: start ? 17 : 11,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
      })
    } catch {
      setFailed(true)
      return
    }
    map.touchZoomRotate.disableRotation()
    map.addControl(new AttributionControl({ compact: true, customAttribution: MAP_ATTRIBUTION }), 'bottom-left')
    map.on('dragstart', () => setFollowed(false))
    // Planter : toucher la carte déplace le fanion.
    map.on('click', (e) => draftRef.current?.onMove({ lat: e.lngLat.lat, lng: e.lngLat.lng }))

    map.on('load', () => {
      recolorBase(map)
      // Brouillard d'exploration (sous les itinéraires et les fanions).
      map.addSource('fog', { type: 'geojson', data: EMPTY })
      map.addLayer({ id: 'fog', type: 'fill', source: 'fog', paint: { 'fill-color': '#06080b', 'fill-opacity': 0.72 } })
      map.addLayer({ id: 'fog-edge', type: 'line', source: 'fog', paint: { 'line-color': '#3EE0B0', 'line-width': 1.5, 'line-opacity': 0.5, 'line-dasharray': [2, 2] } })
      map.addSource('accuracy', { type: 'geojson', data: EMPTY })
      map.addLayer({ id: 'accuracy-fill', type: 'fill', source: 'accuracy', paint: { 'fill-color': '#8FB8FF', 'fill-opacity': 0.12 } })
      map.addLayer({ id: 'accuracy-line', type: 'line', source: 'accuracy', paint: { 'line-color': '#8FB8FF', 'line-width': 1.5, 'line-opacity': 0.7 } })

      addBuildings(map)

      map.addSource('route', { type: 'geojson', data: EMPTY })
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#121110', 'line-width': 9 } })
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

      // Fanions : regroupés (cercle orange + nombre) quand ils se chevauchent.
      map.addSource('places', { type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 48, clusterMaxZoom: 16 })
      map.addLayer({
        id: 'clusters',
        type: 'circle',
        source: 'places',
        filter: ['has', 'point_count'],
        paint: { 'circle-color': ACCENT, 'circle-radius': ['step', ['get', 'point_count'], 20, 10, 26, 50, 32], 'circle-stroke-width': 3, 'circle-stroke-color': '#121110' },
      })
      map.addLayer({
        id: 'cluster-count',
        type: 'symbol',
        source: 'places',
        filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 15 },
        paint: { 'text-color': '#121110' },
      })
      map.on('click', 'clusters', async (e) => {
        const feature = e.features?.[0] as MapGeoJSONFeature | undefined
        const source = map.getSource<GeoJSONSource>('places')
        if (!feature || !source) return
        const zoom = await source.getClusterExpansionZoom(feature.properties.cluster_id as number)
        const [lng, lat] = (feature.geometry as GeoJSON.Point).coordinates as [number, number]
        map.easeTo({ center: [lng, lat], zoom })
      })
      map.on('mouseenter', 'clusters', () => (map.getCanvas().style.cursor = 'pointer'))
      map.on('mouseleave', 'clusters', () => (map.getCanvas().style.cursor = ''))
      // Fanions isolés : marqueurs HTML (mis à jour à chaque rendu).
      map.on('render', () => syncPlaceMarkers(map))
      setReady(true)
    })
    mapRef.current = map

    const markers = placeMarkers.current
    return () => {
      puck.current?.remove()
      puck.current = null
      meMarker.current?.remove()
      draftMarker.current?.remove()
      for (const m of markers.values()) m.remove()
      markers.clear()
      meMarker.current = null
      draftMarker.current = null
      map.remove()
      mapRef.current = null
      setReady(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carte créée une seule fois
  }, [])

  function syncPlaceMarkers(map: MapLibre) {
    if (!map.getSource('places') || !map.isSourceLoaded('places')) return
    const visible = new Set<string>()
    for (const feature of map.querySourceFeatures('places')) {
      const props = feature.properties
      if (props.cluster) continue
      const id = String(props.id)
      if (visible.has(id)) continue
      visible.add(id)
      if (placeMarkers.current.has(id)) continue
      const place = placesRef.current.find((p) => p.id === id)
      if (!place) continue
      const el = fanionElement(place, onPickRef.current ? styles.clickable : '')
      el.addEventListener('click', (event) => {
        event.stopPropagation()
        onPickRef.current?.(id)
      })
      if (onPickRef.current) {
        el.setAttribute('role', 'button')
        el.tabIndex = 0
        el.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') onPickRef.current?.(id)
        })
      }
      placeMarkers.current.set(id, new Marker({ element: el, anchor: 'bottom', offset: FANION_OFFSET }).setLngLat([place.lng, place.lat]).addTo(map))
    }
    for (const [id, marker] of placeMarkers.current) {
      if (!visible.has(id)) {
        marker.remove()
        placeMarkers.current.delete(id)
      }
    }
  }

  // ------------------------------------------------------------------ Fanions
  const placesKey = places.map((p) => `${p.id}:${p.lat},${p.lng},${p.icon},${p.color},${levelTopper(p.visits_count ?? 0)}`).join('|')
  useEffect(() => {
    const map = mapRef.current
    const source = map?.getSource<GeoJSONSource>('places')
    if (!ready || !map || !source) return
    for (const m of placeMarkers.current.values()) m.remove()
    placeMarkers.current.clear()
    source.setData({
      type: 'FeatureCollection',
      features: places.map((p) => ({ type: 'Feature', properties: { id: p.id }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- placesKey résume la liste
  }, [ready, placesKey])

  // ------------------------------------------------------------------ Brouillard
  const fogKey = fog ? `${placesKey}|${me ? `${me.lat.toFixed(3)},${me.lng.toFixed(3)}` : '-'}` : '-'
  useEffect(() => {
    const source = mapRef.current?.getSource<GeoJSONSource>('fog')
    if (!ready || !source) return
    if (!fog) {
      source.setData(EMPTY)
      return
    }
    // Le monde entier, troué autour de chaque fanion (350 m) et de moi (500 m).
    const holes = [...places.map((p) => circlePolygon(p, 350, 32)), ...(me ? [circlePolygon(me, 500, 32)] : [])]
    source.setData({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], ...holes.map((h) => [...h].reverse())] },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fogKey résume les fanions et ma position
  }, [ready, fogKey])

  // ------------------------------------------------------------------ Moi + précision
  const meAvatarKey = meAvatar ? `${meAvatar.name}|${meAvatar.color}|${JSON.stringify(meAvatar.config)}` : '-'
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    if (!me) {
      meMarker.current?.remove()
      meMarker.current = null
      map.getSource<GeoJSONSource>('accuracy')?.setData(EMPTY)
      return
    }
    if (!meMarker.current) {
      const el = meAvatar
        ? markerElement({ ...meAvatar, position: me }, true)
        : Object.assign(document.createElement('div'), { className: styles.meDot })
      meMarker.current = new Marker({ element: el }).setLngLat([me.lng, me.lat]).addTo(map)
    }
    meMarker.current.setLngLat([me.lng, me.lat])
    map.getSource<GeoJSONSource>('accuracy')?.setData(
      me.accuracy >= 10
        ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circlePolygon(me, me.accuracy)] } }
        : EMPTY,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recréé seulement si l'avatar change
  }, [ready, me?.lat, me?.lng, me?.accuracy, meAvatarKey])

  // ------------------------------------------------------------------ Fanion à planter
  const draftKey = draft ? `${draft.icon}|${draft.color}` : '-'
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    draftMarker.current?.remove()
    draftMarker.current = null
    const d = draftRef.current
    if (!d) return
    const marker = new Marker({ element: fanionElement({ icon: d.icon, color: d.color, name: 'Fanion à placer' }, styles.draft), anchor: 'bottom', offset: FANION_OFFSET, draggable: true })
      .setLngLat([d.position.lng, d.position.lat])
      .addTo(map)
    marker.on('dragend', () => {
      navigator.vibrate?.(15) // le fanion est reposé
      const p = marker.getLngLat()
      draftRef.current?.onMove({ lat: p.lat, lng: p.lng })
    })
    draftMarker.current = marker
  }, [ready, draftKey])

  useEffect(() => {
    if (draft && draftMarker.current) draftMarker.current.setLngLat([draft.position.lng, draft.position.lat])
  }, [draft?.position.lat, draft?.position.lng, draft])

  // ------------------------------------------------------------------ Tracé
  useEffect(() => {
    const source = mapRef.current?.getSource<GeoJSONSource>('route')
    if (!ready || !source) return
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
    mapRef.current?.setPaintProperty('route', 'line-dasharray', dashed ? [1.5, 1.5] : [1, 0])
  }, [ready, line, dashed, segments])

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
    meMarker.current?.getElement().style.setProperty('visibility', navOn ? 'hidden' : 'visible')
    map.setPaintProperty('accuracy-fill', 'fill-opacity', navOn ? 0.06 : 0.12)
    if (!navOn) {
      puck.current?.remove()
      puck.current = null
    }
    setFollowed(true)
  }, [ready, navOn])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map || !nav) return
    // Flèche : glisse de l'ancienne position à la nouvelle, comme un GPS.
    puck.current ??= new NavPuck(map, nav.position)
    puck.current.moveTo(nav.position, nav.heading)
    if (followed) followCamera(map, nav, rightInset)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé à chaque nouvelle position ou cap, pas à chaque rendu
  }, [ready, nav?.position.lat, nav?.position.lng, nav?.heading, nav?.zoom, followed, rightInset])

  // ------------------------------------------------------------------ Cadrage
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map || !followed || navOn) return
    const points: [number, number][] = []
    if (draft) points.push([draft.position.lng, draft.position.lat])
    else {
      if (me) points.push([me.lng, me.lat])
      for (const p of places) points.push([p.lng, p.lat])
      for (const part of line ?? []) points.push(...part)
      for (const stop of stops ?? []) points.push([stop.lng, stop.lat])
    }
    if (points.length === 0) return
    // Fin du guidage : la caméra est encore inclinée en 3D et garde ses marges de suivi
    // (haut et bas de l'écran) ; on la remet à plat et sans marge avant de cadrer, sinon le
    // trajet se retrouve caché sous la fiche ou la carte vise l'horizon.
    resetNavCamera(map)
    const padding = fitPadding(map, { top: 150, bottom: bottomInset + (stops?.length ? 24 : 90), left: stops?.length ? 110 : 60, right: rightInset + (stops?.length ? 110 : 60) })
    if (points.length === 1) {
      map.easeTo({ center: points[0], zoom: draft ? 17 : Math.max(map.getZoom(), 15), padding, duration: 500 })
      return
    }
    const bounds = points.reduce((b, p) => b.extend(p), new LngLatBounds(points[0], points[0]))
    map.fitBounds(bounds, { padding, maxZoom: fitMaxZoom, duration: 600 })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recadre sur fitKey, pas à chaque mouvement
  }, [ready, fitKey, followed, bottomInset, rightInset, navOn])

  return (
    <div className={base.wrap}>
      <div ref={containerRef} className={base.map} />
      {failed && <p className={base.failed}>La carte ne peut pas s’afficher sur cet appareil.</p>}
      {!followed && (
        <button type="button" className={`${base.recenter} ${styles.recenter} ${navOn ? base.recenterNav : ''}`} onClick={() => setFollowed(true)}>
          Recentrer
        </button>
      )}
    </div>
  )
}
