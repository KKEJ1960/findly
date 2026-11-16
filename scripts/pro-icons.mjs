// Icônes de Findly Pro : node scripts/pro-icons.mjs
// Symbole (pro/brand/symbol.svg) posé sur une tuile orange en dégradé.
// sharp est une dépendance de développement du dépôt.
import sharp from 'sharp'
import { readFileSync, writeFileSync } from 'node:fs'

const symbol = readFileSync('pro/brand/symbol.svg', 'utf8')
const inner = symbol.slice(symbol.indexOf('<path'), symbol.lastIndexOf('</svg>'))

/** La tuile : `radius` arrondi (0 = carré plein, pour les icônes « maskable »), `scale` taille du symbole. */
function tile(radius, scale) {
  const s = 512 * scale
  const o = (512 - s) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF7A3D"/><stop offset="1" stop-color="#E8430F"/></linearGradient></defs>
  <rect width="512" height="512" rx="${radius}" fill="url(#g)"/>
  <g transform="translate(${o} ${o + s * 0.02}) scale(${scale})">${inner}</g>
</svg>`
}

async function png(svg, size, file) {
  await sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png().toFile(`pro/public/${file}`)
  console.log(`✅ ${file}`)
}

// Logo dans l'appli (menu, connexion) : tuile arrondie.
writeFileSync('pro/public/mark.svg', tile(116, 1.02))
writeFileSync('pro/brand/mark.svg', tile(116, 1.02))
await png(tile(0, 1.02), 512, 'pwa-512x512.png')
await png(tile(0, 1.02), 192, 'pwa-192x192.png')
await png(tile(0, 0.8), 512, 'maskable-512x512.png')
await png(tile(0, 1.02), 180, 'apple-touch-icon-180x180.png')
await png(tile(112, 1.1), 64, 'favicon-64x64.png')
