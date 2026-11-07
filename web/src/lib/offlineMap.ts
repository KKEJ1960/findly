// Carte hors connexion : pré-télécharge les morceaux de carte (tuiles) autour de mes
// fanions. Le service worker (sw.ts) les garde en cache : la carte s'affiche même sans
// réseau autour de ces lieux. Rien n'est envoyé : on ne fait que télécharger la carte.
import type { LatLng } from './geo'
import type { Place } from './places'

const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark'
/** Lieux couverts au plus (les plus visités, puis les plus récents). */
const MAX_PLACES = 40
/** Zooms téléchargés et rayon autour de chaque fanion (m). */
const ZOOMS: { z: number; radius: number }[] = [
  { z: 12, radius: 1500 },
  { z: 13, radius: 900 },
  { z: 14, radius: 600 },
  { z: 15, radius: 400 },
  { z: 16, radius: 300 },
]
const CONCURRENCY = 6

export type OfflineMeta = { at: number; placeIds: string[]; tiles: number; bytes: number }

const metaKey = (userId: string) => `findly:offline-map:${userId}`

export function offlineMeta(userId: string): OfflineMeta | null {
  try {
    return JSON.parse(localStorage.getItem(metaKey(userId)) ?? 'null') as OfflineMeta | null
  } catch {
    return null
  }
}

function saveMeta(userId: string, meta: OfflineMeta) {
  try {
    localStorage.setItem(metaKey(userId), JSON.stringify(meta))
  } catch {
    // stockage indisponible : on retéléchargera plus tard
  }
}

function tileX(lng: number, z: number) {
  return Math.floor(((lng + 180) / 360) * 2 ** z)
}

function tileY(lat: number, z: number) {
  const r = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z)
}

/** Tuiles qui couvrent un carré de `radius` mètres autour d'un point. */
export function tilesAround(p: LatLng, z: number, radius: number): string[] {
  const dLat = radius / 111_320
  const dLng = dLat / Math.max(0.01, Math.cos((p.lat * Math.PI) / 180))
  const x1 = tileX(p.lng - dLng, z)
  const x2 = tileX(p.lng + dLng, z)
  const y1 = tileY(p.lat + dLat, z)
  const y2 = tileY(p.lat - dLat, z)
  const out: string[] = []
  for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) out.push(`${z}/${x}/${y}`)
  return out
}

/** Lieux à couvrir : les plus visités d'abord, puis les plus récents. */
export function placesToCover(places: Place[]): Place[] {
  return [...places].sort((a, b) => b.visits_count - a.visits_count || b.created_at.localeCompare(a.created_at)).slice(0, MAX_PLACES)
}

/** La couverture est-elle à refaire (nouveaux lieux, ou plus d'une semaine) ? */
export function needsSync(userId: string, places: Place[]): boolean {
  const meta = offlineMeta(userId)
  if (!meta) return places.length > 0
  const ids = new Set(meta.placeIds)
  return placesToCover(places).some((p) => !ids.has(p.id)) || Date.now() - meta.at > 7 * 24 * 3600 * 1000
}

/** L'appareil accepte-t-il de télécharger (en ligne, pas en mode économie de données) ? */
export function canDownload(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return navigator.onLine && !connection?.saveData && 'serviceWorker' in navigator
}

/** Télécharge la carte autour de mes fanions. onProgress reçoit (faits, total). */
export async function syncOfflineMap(userId: string, places: Place[], onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<OfflineMeta> {
  const covered = placesToCover(places)
  const style = (await (await fetch(STYLE_URL, { signal })).json()) as {
    sources: Record<string, { url?: string }>
    glyphs: string
    sprite: string
    layers: { layout?: Record<string, unknown> }[]
  }
  const tileJsonUrl = style.sources.openmaptiles?.url
  if (!tileJsonUrl) throw new Error('style sans tuiles')
  const tileJson = (await (await fetch(tileJsonUrl, { signal })).json()) as { tiles: string[] }
  const template = tileJson.tiles[0]!

  // Polices des noms de rues (caractères latins) et icônes du fond de carte.
  const fonts = new Set<string>()
  for (const layer of style.layers) {
    const f = layer.layout?.['text-font']
    if (Array.isArray(f)) f.forEach((x) => typeof x === 'string' && fonts.add(x))
  }
  const extras = [
    ...[...fonts].flatMap((font) => ['0-255', '256-511', '8192-8447'].map((range) => style.glyphs.replace('{fontstack}', encodeURIComponent(font)).replace('{range}', range))),
    ...['', '@2x'].flatMap((d) => [`${style.sprite}${d}.json`, `${style.sprite}${d}.png`]),
  ]

  const keys = new Set<string>()
  for (const p of covered) for (const { z, radius } of ZOOMS) for (const k of tilesAround(p, z, radius)) keys.add(k)
  const urls = [
    ...extras,
    ...[...keys].map((k) => {
      const [z, x, y] = k.split('/')
      return template.replace('{z}', z!).replace('{x}', x!).replace('{y}', y!)
    }),
  ]

  let done = 0
  let bytes = 0
  let index = 0
  const worker = async () => {
    while (index < urls.length) {
      if (signal?.aborted) return
      const url = urls[index++]!
      try {
        const response = await fetch(url, { signal })
        if (response.ok) bytes += (await response.arrayBuffer()).byteLength
      } catch {
        // une tuile manquante n'empêche pas les autres
      }
      done++
      onProgress?.(done, urls.length)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  const meta = { at: Date.now(), placeIds: covered.map((p) => p.id), tiles: keys.size, bytes }
  if (!signal?.aborted) saveMeta(userId, meta)
  return meta
}
