// Repères d'arrêts sur la carte (éléments HTML pour MapLibre) : on doit les comprendre d'un
// coup d'œil, même sans savoir lire une carte. La pointe touche le poteau / le quai exact.
import { kindOf, lineCode, PICTO, type TransitStop } from '../lib/transit'
import styles from './transitMarkers.module.css'

const ROLE: Record<TransitStop['role'], string> = { board: 'Monte ici', transfer: 'Change ici', alight: 'Descends ici' }

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function stopMarkerElement(stop: TransitStop): HTMLElement {
  const el = document.createElement('div')
  el.className = `${styles.stop} ${styles[stop.role]}`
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
