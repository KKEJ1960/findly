// Le fanion de Findly : un mât et un drapeau à la couleur du lieu, avec son icône.
// Version React (cartes, animations) et version texte (marqueurs de la carte).
import { placeIconSvg } from './PlaceIcon'
import type { PlaceIconName } from '../lib/places'

const POLE = '#F7F2EA'
const INK = '#121110'

export type Topper = 'star' | 'crown' | null

const GOLD = '#F2C94C'
const TOPPERS: Record<'star' | 'crown', string> = {
  // Étoile dorée (Habitué) et couronne (Chez moi) en haut du mât.
  star: `<path d="M14 -1.5 15.9 2.6 20.4 3.1 17 6.1 18 10.5 14 8.2 10 10.5 11 6.1 7.6 3.1 12.1 2.6Z" fill="${GOLD}" stroke="#121110" stroke-width="0.8"/>`,
  crown: `<path d="M6.5 9.5 7.5 1.5 11 5 14 -0.5 17 5 20.5 1.5 21.5 9.5Z" fill="${GOLD}" stroke="#121110" stroke-width="0.8"/>`,
}

function markup(icon: PlaceIconName, color: string, topper: Topper = null): string {
  return (
    `<ellipse cx="14" cy="76" rx="9" ry="3" fill="rgba(0,0,0,0.35)"/>` +
    `<rect x="11.5" y="4" width="5" height="73" rx="2.5" fill="${POLE}"/>` +
    (topper ? TOPPERS[topper] : `<circle cx="14" cy="5" r="4.5" fill="${POLE}"/>`) +
    `<path d="M16 10h40c1.6 0 2.5 1.8 1.6 3.1L50 24l7.6 10.9c.9 1.3 0 3.1-1.6 3.1H16Z" fill="${color}"/>` +
    `<g transform="translate(23 13)">${placeIconSvg(icon, 22, INK)}</g>`
  )
}

type Props = {
  icon: PlaceIconName
  color: string
  size?: number
  className?: string
  /** Ornement selon le niveau du lieu. */
  topper?: Topper
}

/** Fanion planté (largeur = size, hauteur proportionnelle). */
export function Fanion({ icon, color, size = 64, className, topper = null }: Props) {
  return (
    <svg
      className={className}
      width={size}
      height={(size * 80) / 64}
      viewBox="0 0 64 80"
      aria-hidden="true"
      focusable="false"
      overflow="visible"
      dangerouslySetInnerHTML={{ __html: markup(icon, color, topper) }}
    />
  )
}

/** Fanion pour un marqueur MapLibre (le pied du mât est le point d'ancrage). */
export function fanionMarkerHtml(icon: PlaceIconName, color: string, size = 40, topper: Topper = null): string {
  return `<svg width="${size}" height="${(size * 80) / 64}" viewBox="0 0 64 80" overflow="visible" aria-hidden="true">${markup(icon, color, topper)}</svg>`
}
