// Icônes des lieux (même style que icons.tsx : trait de 2 px, coins arrondis).
// Une seule source de tracés : utilisée par React et par les marqueurs de la carte
// (créés hors React). Ce sont des constantes du code, jamais des données reçues.
import type { SVGProps } from 'react'
import type { PlaceIconName } from '../lib/places'

const INNER: Record<PlaceIconName, string> = {
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  food: '<path d="M7 3v8a2 2 0 0 0 2 2v8"/><path d="M11 3v8a2 2 0 0 1-2 2"/><path d="M17 21V3c-2 1-3 4-3 7 0 2 1 3 3 3"/>',
  coffee:
    '<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z"/><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3c-1 1 1 2 0 3M12 3c-1 1 1 2 0 3"/>',
  park: '<path d="M12 3a5 5 0 0 0-5 5c-1.7.6-3 2.2-3 4a4.5 4.5 0 0 0 4.5 4.5h7A4.5 4.5 0 0 0 20 12c0-1.8-1.3-3.4-3-4a5 5 0 0 0-5-5Z"/><path d="M12 11v10"/>',
  shop: '<path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/>',
  work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/><path d="M3 13h18"/>',
  sport: '<path d="M7 7v10M17 7v10M4 9.5v5M20 9.5v5M7 12h10"/>',
}

const inner = (name: PlaceIconName) => INNER[name] ?? INNER.flag

type Props = SVGProps<SVGSVGElement> & { name: PlaceIconName; size?: number }

export function PlaceIcon({ name, size = 24, ...props }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
      dangerouslySetInnerHTML={{ __html: inner(name) }}
    />
  )
}

/** SVG sérialisé, pour les marqueurs de la carte. */
export function placeIconSvg(name: PlaceIconName, size = 20, color = '#121110'): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner(name)}</svg>`
}
