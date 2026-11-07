// Petites illustrations « cartoon » des statistiques (même esprit que les avatars :
// formes rondes, aplats, contour sombre, visages souriants). Dessins constants du code.
import type { CSSProperties } from 'react'

export type StatArtName = 'found' | 'speed' | 'route' | 'streak'

const INK = '#121110'
const line = `stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"`
const eyes = (x1: number, x2: number, y: number) => `<circle cx="${x1}" cy="${y}" r="1.8" fill="${INK}"/><circle cx="${x2}" cy="${y}" r="1.8" fill="${INK}"/>`
const smile = (x: number, y: number, w = 6) => `<path d="M${x} ${y} q${w / 2} ${w / 2} ${w} 0" fill="none" ${line}/>`

const ART: Record<StatArtName, string> = {
  // Deux potes côte à côte, un cœur au-dessus.
  found:
    `<path d="M5 60c0-11 5-19 13-19s13 8 13 19z" fill="#FF5A1F" ${line}/>` +
    `<path d="M33 60c0-11 5-19 13-19s13 8 13 19z" fill="#3EE0B0" ${line}/>` +
    `<circle cx="18" cy="30" r="10" fill="#F1C27D" ${line}/>` +
    `<circle cx="46" cy="30" r="10" fill="#B16E4B" ${line}/>` +
    `<path d="M10 25c2-8 14-9 17-2-5 0-11-1-17 2z" fill="${INK}"/>` +
    `<path d="M37 26c0-8 15-10 18 0-4-2-10-3-18 0z" fill="${INK}"/>` +
    eyes(14.5, 21.5, 30) + smile(15, 34) + eyes(42.5, 49.5, 30) + smile(43, 34) +
    `<path d="M32 13c-2-4-8-3-8 1 0 4 8 8 8 8s8-4 8-8c0-4-6-5-8-1z" fill="#FF5A1F" ${line}/>`,
  // Éclair rigolo, avec ses traits de vitesse.
  speed:
    `<path d="M5 22h9M3 32h9M7 42h6" fill="none" ${line}/>` +
    `<path d="M38 3 16 35h14l-6 26 28-37H36l6-21z" fill="#F2C94C" ${line}/>` +
    eyes(29, 37, 30) + smile(29.5, 35, 7),
  // Basket qui file.
  route:
    `<path d="M2 30h7M4 38h5" fill="none" ${line}/>` +
    `<path d="M13 44c0-7 3-16 8-21l7 5c3 2 8 2 11 0l4-4c3 7 9 11 16 13 3 1 4 4 4 7v3H13z" fill="#3EE0B0" ${line}/>` +
    `<path d="M11 47h52v5c0 3-2 5-5 5H16c-3 0-5-2-5-5z" fill="#F7F2EA" ${line}/>` +
    `<path d="M25 31l7 2M29 27l6 2" fill="none" ${line}/>` +
    `<circle cx="47" cy="35" r="2" fill="${INK}"/>`,
  // Petite flamme souriante.
  streak:
    `<path d="M32 62c12 0 20-8 20-19 0-10-7-15-11-24-1 6-4 9-8 10 1-9-3-17-11-23 1 9-10 18-10 33 0 14 8 23 20 23z" fill="#FF5A1F" ${line}/>` +
    `<path d="M32 59c7 0 11-5 11-11 0-5-4-8-6-13-1 3-3 6-6 7 0-4-1-7-4-10 0 6-6 10-6 17 0 6 4 10 11 10z" fill="#F2C94C"/>` +
    eyes(27.5, 36.5, 46) + smile(28.5, 50, 7),
}

type Props = { name: StatArtName; size?: number; muted?: boolean; style?: CSSProperties }

export function StatArt({ name, size = 56, muted = false, style }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      style={{ ...(muted ? { filter: 'grayscale(1)', opacity: 0.45 } : null), ...style }}
      dangerouslySetInnerHTML={{ __html: ART[name] }}
    />
  )
}
