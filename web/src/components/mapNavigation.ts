// Mode navigation commun aux cartes (lieux et recherche d'un ami) : bâtiments 3D,
// flèche orientée qui glisse entre deux positions, caméra qui suit et s'incline.
import { Marker, type Map as MapLibre } from 'maplibre-gl'
import type { LatLng } from '../lib/geo'

export type NavView = { position: LatLng; heading: number; zoom: number; top: number; bottom: number }

const PUCK_SVG =
  '<svg width="56" height="56" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20" fill="rgba(255,90,31,0.18)"/><circle cx="22" cy="22" r="13" fill="#F7F2EA"/><path d="M22 10 L30 30 L22 25.5 L14 30 Z" fill="#FF5A1F"/></svg>'

/** Bâtiments en 3D (cachés tant qu'on ne guide pas). À appeler au chargement du style. */
export function addBuildings(map: MapLibre) {
  if (!map.getSource('openmaptiles') || map.getLayer('buildings-3d')) return
  map.addLayer({
    id: 'buildings-3d',
    type: 'fill-extrusion',
    source: 'openmaptiles',
    'source-layer': 'building',
    minzoom: 15,
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': '#26231f',
      'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      // Discrets : l'itinéraire orange doit rester visible à travers.
      'fill-extrusion-opacity': 0.45,
    },
  })
}

/** Style de la carte en guidage : bâtiments visibles, itinéraire plus épais. */
export function setNavStyle(map: MapLibre, on: boolean) {
  if (map.getLayer('buildings-3d')) map.setLayoutProperty('buildings-3d', 'visibility', on ? 'visible' : 'none')
  if (map.getLayer('route')) map.setPaintProperty('route', 'line-width', on ? 9 : 5)
  if (map.getLayer('route-casing')) map.setPaintProperty('route-casing', 'line-width', on ? 14 : 9)
  if (!on) map.easeTo({ pitch: 0, bearing: 0, duration: 600 })
}

/** Ma flèche de guidage, qui glisse en douceur vers chaque nouvelle position. */
export class NavPuck {
  private marker: Marker
  private frame: number | null = null

  constructor(map: MapLibre, start: LatLng, className = '') {
    const el = document.createElement('div')
    el.className = className
    el.style.lineHeight = '0'
    el.style.filter = 'drop-shadow(0 4px 8px rgba(0,0,0,0.5))'
    el.innerHTML = PUCK_SVG
    el.setAttribute('aria-label', 'Ma position')
    this.marker = new Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([start.lng, start.lat]).addTo(map)
  }

  moveTo(to: LatLng, heading: number, duration = 900) {
    this.marker.setRotation(heading)
    const from = this.marker.getLngLat()
    const start = performance.now()
    if (this.frame !== null) cancelAnimationFrame(this.frame)
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      this.marker.setLngLat([from.lng + (to.lng - from.lng) * t, from.lat + (to.lat - from.lat) * t])
      this.frame = t < 1 ? requestAnimationFrame(step) : null
    }
    this.frame = requestAnimationFrame(step)
  }

  remove() {
    if (this.frame !== null) cancelAnimationFrame(this.frame)
    this.marker.remove()
  }
}

/** Caméra de guidage : centrée sur moi, dans mon sens de marche, inclinée. */
export function followCamera(map: MapLibre, view: NavView, rightInset: number, duration = 900) {
  map.easeTo({
    center: [view.position.lng, view.position.lat],
    bearing: view.heading,
    pitch: 50,
    zoom: view.zoom,
    padding: { top: view.top, bottom: view.bottom, left: 0, right: rightInset },
    duration,
    easing: (t) => t,
  })
}

type Padding = { top: number; bottom: number; left: number; right: number }

/**
 * Marges de cadrage qui tiennent dans la carte. Quand la fiche du bas couvre presque tout
 * l'écran, des marges trop grandes font dézoomer la carte à l'extrême ou la décalent ailleurs :
 * on garde toujours au moins `min` px de carte visible, en réduisant d'abord la marge du haut.
 */
export function fitPadding(map: MapLibre, pad: Padding, min = 140): Padding {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  const fit = (a: number, b: number, size: number): [number, number] => {
    const room = size - min
    if (a + b <= room) return [a, b]
    const a2 = Math.max(16, room - b)
    return a2 + b <= room ? [a2, b] : [16, Math.max(0, room - 16)]
  }
  const [top, bottom] = fit(pad.top, pad.bottom, h)
  const [left, right] = fit(pad.left, pad.right, w)
  return { top, bottom, left, right }
}

/** Caméra de guidage (inclinée, marges de suivi) remise à plat avant un cadrage classique. */
export function resetNavCamera(map: MapLibre) {
  const p = map.getPadding()
  if (map.getPitch() !== 0 || map.getBearing() !== 0 || p.top || p.bottom || p.left || p.right)
    map.jumpTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } })
}
