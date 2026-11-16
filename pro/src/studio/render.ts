// =============================================================================
// Studio d'affiches : le moteur de dessin. UN seul moteur pour l'aperçu, les
// vignettes des modèles et l'export final en 1080 × 1350 : ce qu'on voit est
// exactement ce qui sera publié.
// =============================================================================
import { fontWeight, H, stickerHeight, W, type Background, type Design, type ImageLayer, type Layer, type StickerLayer, type TextLayer } from './model'

/** Boîte d'un calque (centre, taille, rotation en degrés), en pixels d'affiche. */
export type Box = { id: string; x: number; y: number; w: number; h: number; rotate: number }

// ------------------------------------------------------------------ Images et polices
const images = new Map<string, Promise<HTMLImageElement>>()
const ready = new Map<string, HTMLImageElement>()

export function loadImage(src: string): Promise<HTMLImageElement> {
  let p = images.get(src)
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        ready.set(src, img)
        resolve(img)
      }
      img.onerror = () => {
        images.delete(src)
        reject(new Error('image'))
      }
      img.src = src
    })
    images.set(src, p)
  }
  return p
}

/** Polices et images nécessaires à une affiche (avant de la dessiner). */
export async function prepare(design: Design): Promise<void> {
  const fonts = new Set<string>()
  const srcs = new Set<string>()
  if (design.bg.image) srcs.add(design.bg.image)
  for (const l of design.layers) {
    if (l.kind === 'text' || l.kind === 'sticker') fonts.add(`${fontWeight(l.font)} 64px "${l.font}"`)
    if (l.kind === 'image') srcs.add(l.src)
  }
  await Promise.all([
    ...[...fonts].map((f) => document.fonts.load(f).catch(() => [])),
    ...[...srcs].map((s) => loadImage(s).catch(() => null)),
  ])
}

// ------------------------------------------------------------------ Texte
type Ctx = CanvasRenderingContext2D

function setFont(ctx: Ctx, family: TextLayer['font'], size: number, letter = 0) {
  ctx.font = `${fontWeight(family)} ${size}px "${family}", system-ui, sans-serif`
  if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${letter * size}px`
}

/** Découpe en lignes dans la largeur donnée (les retours à la ligne voulus sont gardés). */
export function wrap(ctx: Ctx, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      lines.push('')
      continue
    }
    let line = words[0]!
    for (const word of words.slice(1)) {
      const test = `${line} ${word}`
      if (ctx.measureText(test).width <= maxWidth) line = test
      else {
        lines.push(line)
        line = word
      }
    }
    lines.push(line)
  }
  return lines
}

function textMetrics(ctx: Ctx, l: TextLayer) {
  setFont(ctx, l.font, l.size, l.letter)
  const content = l.upper ? l.text.toLocaleUpperCase('fr-FR') : l.text
  const lines = wrap(ctx, content, l.w)
  const lineHeight = l.size * l.line
  const height = Math.max(lineHeight, lines.length * lineHeight)
  return { lines, lineHeight, height }
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function drawText(ctx: Ctx, l: TextLayer): Box {
  const { lines, lineHeight, height } = textMetrics(ctx, l)
  ctx.save()
  ctx.translate(l.x, l.y)
  ctx.rotate((l.rotate * Math.PI) / 180)
  if (l.bg) {
    // Bandeau ajusté au texte le plus large.
    const widest = Math.min(l.w, Math.max(...lines.map((s) => ctx.measureText(s).width)))
    const padX = l.size * 0.35
    const padY = l.size * 0.18
    const bx = l.align === 'left' ? -l.w / 2 - padX : l.align === 'right' ? l.w / 2 - widest - padX : -widest / 2 - padX
    ctx.fillStyle = l.bg
    roundRect(ctx, bx, -height / 2 - padY, widest + padX * 2, height + padY * 2, l.size * 0.22)
    ctx.fill()
  }
  if (l.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = l.size * 0.18
    ctx.shadowOffsetY = l.size * 0.06
  }
  ctx.fillStyle = l.color
  ctx.textAlign = l.align
  ctx.textBaseline = 'middle'
  const x = l.align === 'left' ? -l.w / 2 : l.align === 'right' ? l.w / 2 : 0
  lines.forEach((line, i) => ctx.fillText(line, x, -height / 2 + lineHeight * (i + 0.5)))
  ctx.restore()
  return { id: l.id, x: l.x, y: l.y, w: l.w, h: height, rotate: l.rotate }
}

// ------------------------------------------------------------------ Photos
function drawCover(ctx: Ctx, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight)
  const sw = w / scale
  const sh = h / scale
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h)
}

function drawImage(ctx: Ctx, l: ImageLayer): Box {
  const img = ready.get(l.src)
  ctx.save()
  ctx.translate(l.x, l.y)
  ctx.rotate((l.rotate * Math.PI) / 180)
  roundRect(ctx, -l.w / 2, -l.h / 2, l.w, l.h, l.radius)
  ctx.save()
  ctx.clip()
  if (img) drawCover(ctx, img, -l.w / 2, -l.h / 2, l.w, l.h)
  else {
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    ctx.fillRect(-l.w / 2, -l.h / 2, l.w, l.h)
  }
  ctx.restore()
  if (l.border) {
    ctx.lineWidth = 14
    ctx.strokeStyle = l.border
    roundRect(ctx, -l.w / 2, -l.h / 2, l.w, l.h, l.radius)
    ctx.stroke()
  }
  ctx.restore()
  return { id: l.id, x: l.x, y: l.y, w: l.w, h: l.h, rotate: l.rotate }
}

// ------------------------------------------------------------------ Autocollants
function starPath(ctx: Ctx, points: number, outer: number, inner: number) {
  ctx.beginPath()
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a = (Math.PI * i) / points - Math.PI / 2
    ctx[i === 0 ? 'moveTo' : 'lineTo'](Math.cos(a) * r, Math.sin(a) * r)
  }
  ctx.closePath()
}

function drawSticker(ctx: Ctx, l: StickerLayer): Box {
  const w = l.w
  const h = stickerHeight(l)
  ctx.save()
  ctx.translate(l.x, l.y)
  ctx.rotate((l.rotate * Math.PI) / 180)
  ctx.fillStyle = l.color
  switch (l.shape) {
    case 'burst':
      starPath(ctx, 14, w / 2, w * 0.4)
      ctx.fill()
      break
    case 'star':
      starPath(ctx, 5, w / 2, w * 0.22)
      ctx.fill()
      break
    case 'circle':
      ctx.beginPath()
      ctx.arc(0, 0, w / 2, 0, Math.PI * 2)
      ctx.fill()
      break
    case 'pill':
      roundRect(ctx, -w / 2, -h / 2, w, h, h / 2)
      ctx.fill()
      break
    case 'tape':
      ctx.globalAlpha = 0.8
      ctx.fillRect(-w / 2, -h / 2, w, h)
      ctx.globalAlpha = 1
      break
    case 'ticket': {
      roundRect(ctx, -w / 2, -h / 2, w, h, h * 0.12)
      ctx.fill()
      // Encoches du billet.
      ctx.globalCompositeOperation = 'destination-out'
      ctx.beginPath()
      ctx.arc(-w / 2, 0, h * 0.16, 0, Math.PI * 2)
      ctx.arc(w / 2, 0, h * 0.16, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'arrow': {
      ctx.beginPath()
      ctx.moveTo(-w / 2, -h * 0.18)
      ctx.lineTo(w * 0.12, -h * 0.18)
      ctx.lineTo(w * 0.12, -h / 2)
      ctx.lineTo(w / 2, 0)
      ctx.lineTo(w * 0.12, h / 2)
      ctx.lineTo(w * 0.12, h * 0.18)
      ctx.lineTo(-w / 2, h * 0.18)
      ctx.closePath()
      ctx.fill()
      break
    }
    case 'heart': {
      const s = w / 2
      ctx.beginPath()
      ctx.moveTo(0, s * 0.9)
      ctx.bezierCurveTo(-s * 1.4, -s * 0.1, -s * 0.6, -s * 1.1, 0, -s * 0.45)
      ctx.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.4, -s * 0.1, 0, s * 0.9)
      ctx.fill()
      break
    }
  }
  if (l.text) {
    // Texte ajusté pour tenir dans la forme.
    const inner = l.shape === 'pill' || l.shape === 'ticket' ? w * 0.8 : w * 0.62
    let size = l.shape === 'pill' || l.shape === 'ticket' ? h * 0.42 : w * 0.2
    setFont(ctx, l.font, size)
    let lines = wrap(ctx, l.text.toLocaleUpperCase('fr-FR'), inner)
    while ((lines.length * size * 1.02 > h * 0.7 || lines.some((s) => ctx.measureText(s).width > inner)) && size > 12) {
      size *= 0.92
      setFont(ctx, l.font, size)
      lines = wrap(ctx, l.text.toLocaleUpperCase('fr-FR'), inner)
    }
    ctx.fillStyle = l.textColor
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const total = lines.length * size * 1.02
    lines.forEach((line, i) => ctx.fillText(line, 0, -total / 2 + size * 1.02 * (i + 0.5)))
  }
  ctx.restore()
  return { id: l.id, x: l.x, y: l.y, w, h, rotate: l.rotate }
}

// ------------------------------------------------------------------ Fond
/** Petit générateur pseudo-aléatoire : le grain est identique à chaque dessin. */
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

function drawBackground(ctx: Ctx, bg: Background) {
  ctx.fillStyle = bg.color
  ctx.fillRect(0, 0, W, H)
  const img = bg.image ? ready.get(bg.image) : null
  if (img) {
    drawCover(ctx, img, 0, 0, W, H)
    if (bg.dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${bg.dim})`
      ctx.fillRect(0, 0, W, H)
    }
  }
  ctx.save()
  ctx.fillStyle = bg.patternColor
  ctx.strokeStyle = bg.patternColor
  switch (bg.pattern) {
    case 'dots':
      ctx.globalAlpha = 0.55
      for (let y = 30; y < H; y += 60) for (let x = (y / 60) % 2 ? 60 : 30; x < W; x += 60) {
        ctx.beginPath()
        ctx.arc(x, y, 7, 0, Math.PI * 2)
        ctx.fill()
      }
      break
    case 'stripes':
      ctx.globalAlpha = 0.25
      ctx.lineWidth = 34
      for (let x = -H; x < W + H; x += 110) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x + H, H)
        ctx.stroke()
      }
      break
    case 'grid':
      ctx.globalAlpha = 0.7
      ctx.lineWidth = 2
      for (let x = 0; x <= W; x += 90) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, H)
        ctx.stroke()
      }
      for (let y = 0; y <= H; y += 90) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(W, y)
        ctx.stroke()
      }
      break
    case 'sun': {
      // Rayons de soleil partant du bas : l'énergie d'une affiche de fête.
      ctx.globalAlpha = 0.35
      const cx = W / 2
      const cy = H * 1.05
      for (let i = 0; i < 24; i += 2) {
        const a1 = (Math.PI * i) / 24 + Math.PI
        const a2 = (Math.PI * (i + 1)) / 24 + Math.PI
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(cx + Math.cos(a1) * H * 2, cy + Math.sin(a1) * H * 2)
        ctx.lineTo(cx + Math.cos(a2) * H * 2, cy + Math.sin(a2) * H * 2)
        ctx.closePath()
        ctx.fill()
      }
      break
    }
    case 'grain': {
      const rand = seeded(42)
      ctx.globalAlpha = 0.07
      for (let i = 0; i < 9000; i++) ctx.fillRect(rand() * W, rand() * H, 2, 2)
      break
    }
    case 'none':
      break
  }
  ctx.restore()
}

// ------------------------------------------------------------------ Affiche complète
/** Dessine l'affiche. `scale` : taille du canevas / 1080. Renvoie la boîte de chaque calque. */
export function draw(ctx: Ctx, design: Design, scale: number): Box[] {
  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, W, H)
  drawBackground(ctx, design.bg)
  const boxes = design.layers.map((l: Layer) => (l.kind === 'text' ? drawText(ctx, l) : l.kind === 'image' ? drawImage(ctx, l) : drawSticker(ctx, l)))
  ctx.restore()
  return boxes
}

/** Le calque sous le doigt (le plus haut d'abord), en tenant compte de la rotation. */
export function hit(boxes: Box[], px: number, py: number): Box | null {
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i]!
    const a = (-b.rotate * Math.PI) / 180
    const dx = px - b.x
    const dy = py - b.y
    const lx = dx * Math.cos(a) - dy * Math.sin(a)
    const ly = dx * Math.sin(a) + dy * Math.cos(a)
    const pad = 18
    if (Math.abs(lx) <= b.w / 2 + pad && Math.abs(ly) <= b.h / 2 + pad) return b
  }
  return null
}

/** L'affiche finale (JPEG, 1080 × 1350). */
export async function exportPoster(design: Design): Promise<Blob> {
  await prepare(design)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  draw(canvas.getContext('2d')!, design, 1)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('export'))), 'image/jpeg', 0.92))
}
