// Repères d'arrêts sur la carte (éléments HTML pour MapLibre) : on doit les comprendre d'un
// coup d'œil, même sans savoir lire une carte. La pointe touche le poteau / le quai exact.
import type { Map as MapLibre, Marker } from 'maplibre-gl'
import { kindOf, lineCode, PICTO, type TransitStop } from '../lib/transit'
import styles from './transitMarkers.module.css'

const ROLE: Record<TransitStop['role'], string> = { board: 'Monte ici', transfer: 'Change ici', alight: 'Descends ici', entrance: 'Entre ici' }

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function stopMarkerElement(stop: TransitStop): HTMLElement {
  const el = document.createElement('div')
  el.className = `${styles.stop} ${styles[stop.role] ?? ''}`
  el.style.setProperty('--line', stop.line.color ?? '#FF5A1F')
  el.style.setProperty('--line-text', stop.line.textColor ?? '#121110')
  const picto = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PICTO[kindOf(stop.line)]}</svg>`
  el.innerHTML = `
    <span class="${styles.card}">
      <span class="${styles.role}">${ROLE[stop.role]}</span>
      <span class="${styles.row}">
        <span class="${styles.badge}">${picto}<b>${escape(lineCode(stop.line))}</b></span>
        <span class="${styles.name}">${escape(stop.name)}</span>
      </span>
    </span>
    <span class="${styles.tail}"></span>
    <span class="${styles.dot}"></span>`
  el.setAttribute('aria-label', `${ROLE[stop.role]} : ${stop.name}, ${stop.line.label}`)
  return el
}

const overlaps = (a: DOMRect, b: DOMRect, gap = 4) =>
  a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap

/**
 * Repères qui se chevauchent (carte dézoomée, arrêts proches) : le premier et le dernier arrêt
 * gardent leur étiquette complète, les autres se réduisent au badge de la ligne (ou à leur
 * point s'il n'y a même pas la place du badge). En zoomant,
 * dès qu'il y a la place, le texte complet revient. Renvoie de quoi arrêter le suivi.
 */
export function declutterStops(map: MapLibre, markers: Marker[]): () => void {
  if (markers.length < 2) return () => {}
  // Priorité : montée, descente finale, puis les correspondances dans l'ordre.
  const order = [markers[0], markers[markers.length - 1], ...markers.slice(1, -1)].filter((m): m is Marker => !!m)
  const compact = styles.compact ?? 'compact'
  const dotOnly = styles.dotOnly ?? 'dotOnly'
  const update = () => {
    const items = order.map((m) => {
      const el = m.getElement()
      el.classList.remove(compact, dotOnly)
      return { el, rect: el.getBoundingClientRect() }
    })
    const placed: DOMRect[] = []
    for (const { el, rect } of items) {
      if (!placed.some((r) => overlaps(r, rect))) {
        placed.push(rect)
        continue
      }
      el.classList.add(compact)
      const small = el.getBoundingClientRect()
      // Même réduit, il en couvre un autre : on ne garde que son point sur la carte.
      if (placed.some((r) => overlaps(r, small))) el.classList.add(dotOnly)
      else placed.push(small)
    }
  }
  update()
  map.on('moveend', update)
  map.once('idle', update)
  return () => {
    map.off('moveend', update)
    map.off('idle', update)
  }
}
