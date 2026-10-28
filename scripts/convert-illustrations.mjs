// =============================================================================
// Conversion ponctuelle des illustrations → web/public/illustrations/*.webp
// =============================================================================
// Usage : node scripts/convert-illustrations.mjs "C:\chemin\vers\imageapplication"
//
// - largeur max 800 px, transparence conservée (WebP avec alpha) ;
// - signale toute image sans vrai fond transparent ;
// - les JPEG fournis ont un DAMIER peint dans l'image (fausse transparence) :
//   il est retiré par remplissage depuis les bords (pixels clairs et gris),
//   en pleine résolution, puis le liseré clair des contours est érodé (2 px).
//   Désactiver avec --keep-background.
// - options par image : `largestOnly` (ne garder que la plus grande forme,
//   ex. le personnage sans le petit Blip qui flotte à côté), `trim` (recadrage serré).
// sharp est une dépendance de développement du dépôt, pas de l'app web.
// =============================================================================

import sharp from 'sharp'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const BLIP = '3b97c683-e111-4a24-87cf-996798d31ec9.jpg' // mascotte épingle à longue-vue
const CHARACTER = '7deb4a8e-6a04-47d5-8ae1-19667dc8eb01.jpg' // personnage debout (+ petit Blip)

// Correspondance nom → fichier source (validée à partir de la planche contact).
const MAPPING = {
  hero: { file: BLIP },
  welcome: { file: CHARACTER },
  personnage: { file: CHARACTER, largestOnly: true, trim: true },
  blip: { file: BLIP, trim: true },
  'empty-requests': { file: 'b1a0f660-34c3-4fe4-bfcb-a86b6268208d.jpg' },
  'add-friend': { file: 'c89ea277-4ce8-45fe-8aa9-b239d6f6d96f.jpg' },
  // 'empty-friends' : en attente d'une nouvelle image (l'ancienne laissait voir le damier).
  found: { file: 'ffacdf03-74e6-4319-9667-54241f6ac0a1.jpg' },
}

const MAX_WIDTH = 800
const OUT_DIR = resolve(import.meta.dirname, '../web/public/illustrations')

// Le damier peint est un gris parfaitement neutre (écart entre canaux de 0 à 5) ; les
// blancs « crème » des personnages (casquettes, chaussures) ont un écart de 13 à 25 :
// au-delà de 6, on ne touche pas au pixel.
const MAX_NEUTRAL_SPREAD = 6

// Un pixel de damier est clair et neutre (gris ou blanc).
const isBackdrop = (r, g, b) => Math.min(r, g, b) >= 175 && Math.max(r, g, b) - Math.min(r, g, b) <= MAX_NEUTRAL_SPREAD
// Ombre portée peinte sur le damier : gris neutre plus sombre.
const isShadow = (r, g, b) => Math.min(r, g, b) >= 105 && Math.max(r, g, b) - Math.min(r, g, b) <= MAX_NEUTRAL_SPREAD

// Remplissage depuis `seeds` sur les pixels qui satisfont `accept` ; les rend transparents.
function flood(data, width, height, seeds, accept) {
  const visited = new Uint8Array(width * height)
  const stack = []
  const push = (i) => {
    if (visited[i]) return
    visited[i] = 1
    const p = i * 4
    if (accept(data[p], data[p + 1], data[p + 2], data[p + 3])) stack.push(i)
  }
  for (const i of seeds) push(i)

  while (stack.length) {
    const i = stack.pop()
    data[i * 4 + 3] = 0
    const x = i % width
    if (x > 0) push(i - 1)
    if (x < width - 1) push(i + 1)
    if (i >= width) push(i - width)
    if (i < width * (height - 1)) push(i + width)
  }
}

// Passe 1 : fond clair connecté aux bords. Passe 2 : ombre grise et damier
// enfermé (sous les bancs), atteints depuis le fond déjà retiré.
function removePaintedBackdrop(data, width, height) {
  const border = []
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x)
  for (let y = 0; y < height; y++) border.push(y * width, y * width + width - 1)
  flood(data, width, height, border, isBackdrop)

  const cleared = []
  for (let i = 0; i < width * height; i++) if (data[i * 4 + 3] === 0) cleared.push(i)
  flood(data, width, height, cleared, (r, g, b, a) => a === 0 || isShadow(r, g, b))

  let transparent = 0
  for (let i = 0; i < width * height; i++) if (data[i * 4 + 3] === 0) transparent++
  return transparent / (width * height)
}

// Ne garde que la plus grande forme opaque d'un seul tenant (4-connexité).
function keepLargestComponent(data, width, height) {
  const label = new Int32Array(width * height).fill(-1)
  let best = -1
  let bestSize = 0
  let current = 0
  for (let start = 0; start < width * height; start++) {
    if (label[start] !== -1 || data[start * 4 + 3] === 0) continue
    let size = 0
    const stack = [start]
    label[start] = current
    while (stack.length) {
      const i = stack.pop()
      size++
      const x = i % width
      for (const n of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (n < 0 || n >= width * height || label[n] !== -1 || data[n * 4 + 3] === 0) continue
        label[n] = current
        stack.push(n)
      }
    }
    if (size > bestSize) {
      bestSize = size
      best = current
    }
    current++
  }
  for (let i = 0; i < width * height; i++) if (label[i] !== best) data[i * 4 + 3] = 0
}

// Pixels opaques qui touchent un pixel transparent.
function edgePixels(data, width, height) {
  const edges = []
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3] === 0) continue
    const x = i % width
    const transparent = (n) => n >= 0 && n < width * height && data[n * 4 + 3] === 0
    if ((x > 0 && transparent(i - 1)) || (x < width - 1 && transparent(i + 1)) || transparent(i - width) || transparent(i + width)) {
      edges.push(i)
    }
  }
  return edges
}

// Liseré : au bord du sujet, les pixels clairs peu colorés sont un mélange avec le
// damier blanc. On les retire sur `iterations` px, puis on adoucit le nouveau contour.
function defringe(data, width, height, iterations = 2) {
  for (let it = 0; it < iterations; it++) {
    for (const i of edgePixels(data, width, height)) {
      const p = i * 4
      const r = data[p], g = data[p + 1], b = data[p + 2]
      if (Math.min(r, g, b) >= 150 && Math.max(r, g, b) - Math.min(r, g, b) <= 40) data[p + 3] = 0
    }
  }
  for (const i of edgePixels(data, width, height)) data[i * 4 + 3] = 170
}

// Boîte englobante des pixels opaques, avec une marge.
function opaqueBounds(data, width, height, margin = 8) {
  let left = width, top = height, right = -1, bottom = -1
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3] === 0) continue
    const x = i % width, y = (i - x) / width
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    if (y > bottom) bottom = y
  }
  left = Math.max(0, left - margin)
  top = Math.max(0, top - margin)
  return { left, top, width: Math.min(width, right + margin + 1) - left, height: Math.min(height, bottom + margin + 1) - top }
}

const sourceDir = process.argv[2]
const keepBackground = process.argv.includes('--keep-background')
if (!sourceDir) {
  console.error('Usage : node scripts/convert-illustrations.mjs <dossier des images> [--keep-background]')
  process.exit(1)
}

mkdirSync(OUT_DIR, { recursive: true })
const warnings = []

for (const [name, { file, largestOnly = false, trim = false }] of Object.entries(MAPPING)) {
  const input = sharp(join(sourceDir, file)).rotate()
  const meta = await input.metadata()
  if (!meta.hasAlpha) warnings.push(`${name}.webp (${file}) : pas de fond transparent (${meta.format}, ${meta.channels} canaux)`)

  // Traitement en pleine résolution : le redimensionnement vient après, une fois le fond transparent.
  const { data, info } = await input.ensureAlpha().raw().toBuffer({ resolveWithObject: true })

  let note = ''
  if (!meta.hasAlpha && !keepBackground) {
    const ratio = removePaintedBackdrop(data, info.width, info.height)
    if (largestOnly) keepLargestComponent(data, info.width, info.height)
    defringe(data, info.width, info.height)
    note = ` — damier retiré sur ${(ratio * 100).toFixed(0)} % de l'image, contour érodé`
  }

  let image = sharp(data, { raw: info })
  if (trim) image = sharp(await image.extract(opaqueBounds(data, info.width, info.height)).png().toBuffer())

  const out = join(OUT_DIR, `${name}.webp`)
  const result = await image
    .resize({ width: MAX_WIDTH, height: MAX_WIDTH, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85, alphaQuality: 90 })
    .toFile(out)
  console.log(`✓ ${name}.webp  ${result.width}×${result.height}  ${(result.size / 1024).toFixed(0)} Ko${note}`)
}

if (warnings.length) {
  console.log('\n⚠️  Images SANS vraie transparence :')
  for (const w of warnings) console.log(`   - ${w}`)
}
