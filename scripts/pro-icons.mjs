// Icônes de Findly Pro à partir de pro/brand/mark.svg : node scripts/pro-icons.mjs
// sharp est une dépendance de développement du dépôt.
import sharp from 'sharp'
import { readFileSync } from 'node:fs'

const mark = readFileSync('pro/brand/mark.svg')
const BG = { r: 18, g: 17, b: 16, alpha: 1 }

/** Le logo sur fond sombre ; `scale` : part de l'icône occupée (zone sûre des icônes « maskable »). */
async function icon(size, scale, file) {
  const inner = Math.round(size * scale)
  const logo = await sharp(mark, { density: 300 }).resize(inner, inner).png().toBuffer()
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: logo, gravity: 'centre' }])
    .png()
    .toFile(`pro/public/${file}`)
  console.log(`✅ ${file}`)
}

await icon(512, 0.9, 'pwa-512x512.png')
await icon(192, 0.9, 'pwa-192x192.png')
await icon(512, 0.68, 'maskable-512x512.png')
await icon(180, 0.84, 'apple-touch-icon-180x180.png')
await icon(64, 0.98, 'favicon-64x64.png')
