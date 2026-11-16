// =============================================================================
// Studio d'affiches : le modèle. Une affiche = un fond + des calques (textes,
// photos, autocollants), en pixels sur une affiche de 1080 × 1350 (format 4:5,
// celui des fils d'actualité). x et y désignent le CENTRE de chaque calque.
// =============================================================================

export const W = 1080
export const H = 1350

export const FONTS = [
  { family: 'Anton', label: 'Anton', weight: 400 },
  { family: 'Bebas Neue', label: 'Bebas', weight: 400 },
  { family: 'Archivo Black', label: 'Archivo', weight: 400 },
  { family: 'Bricolage Grotesque', label: 'Bricolage', weight: 800 },
  { family: 'Space Grotesk', label: 'Space', weight: 700 },
  { family: 'Playfair Display', label: 'Playfair', weight: 900 },
  { family: 'DM Serif Display', label: 'Serif', weight: 400 },
  { family: 'Pacifico', label: 'Pacifico', weight: 400 },
  { family: 'Caveat', label: 'Caveat', weight: 700 },
  { family: 'Manrope', label: 'Manrope', weight: 800 },
] as const

export type FontFamily = (typeof FONTS)[number]['family']

export const fontWeight = (family: FontFamily) => FONTS.find((f) => f.family === family)?.weight ?? 400

/** La palette du studio : celle de Findly, plus quelques couleurs d'affiche. */
export const COLORS = ['#121110', '#F7F2EA', '#FF5A1F', '#3EE0B0', '#F2C94C', '#8FB8FF', '#FFAFB9', '#7B4BFF', '#E63946', '#1D3557', '#2A9D8F', '#FFFFFF']

export type TextLayer = {
  id: string
  kind: 'text'
  text: string
  x: number
  y: number
  /** Largeur du bloc (le texte revient à la ligne dedans). */
  w: number
  size: number
  font: FontFamily
  color: string
  align: 'left' | 'center' | 'right'
  upper: boolean
  /** Espacement des lettres (em). */
  letter: number
  /** Interligne (× taille). */
  line: number
  /** Bandeau derrière le texte (null : aucun). */
  bg: string | null
  shadow: boolean
  rotate: number
}

export type ImageLayer = {
  id: string
  kind: 'image'
  src: string
  x: number
  y: number
  w: number
  h: number
  radius: number
  border: string | null
  rotate: number
}

export type StickerShape = 'burst' | 'circle' | 'pill' | 'star' | 'ticket' | 'tape' | 'arrow' | 'heart'

export type StickerLayer = {
  id: string
  kind: 'sticker'
  shape: StickerShape
  x: number
  y: number
  w: number
  color: string
  text: string
  textColor: string
  font: FontFamily
  rotate: number
}

export type Layer = TextLayer | ImageLayer | StickerLayer

export type Pattern = 'none' | 'dots' | 'stripes' | 'grid' | 'grain' | 'sun'

export type Background = {
  color: string
  image: string | null
  /** Assombrit la photo de fond (0 à 0,8) pour que le texte se lise. */
  dim: number
  pattern: Pattern
  patternColor: string
}

export type Design = { v: 1; bg: Background; layers: Layer[] }

export const newId = () => Math.random().toString(36).slice(2, 10)

/** Hauteur d'un autocollant selon sa forme. */
export const stickerHeight = (s: Pick<StickerLayer, 'shape' | 'w'>) =>
  s.shape === 'pill' ? s.w * 0.36 : s.shape === 'ticket' ? s.w * 0.46 : s.shape === 'tape' ? s.w * 0.22 : s.shape === 'arrow' ? s.w * 0.5 : s.w

export const isDesign = (value: unknown): value is Design =>
  !!value && typeof value === 'object' && (value as Design).v === 1 && Array.isArray((value as Design).layers)

// ------------------------------------------------------------------ Remplissage automatique
export type EventFacts = { title: string; date: string; time: string; venue: string; city: string; price: string; day: string; month: string; weekday: string }

/** {titre}, {date}, {heure}, {lieu}, {ville}, {prix}, {jour}, {mois}, {jourSemaine} → infos de l'événement. */
export function fill(text: string, facts: EventFacts): string {
  return text
    .replaceAll('{titre}', facts.title || 'Ton événement')
    .replaceAll('{date}', facts.date || 'Samedi 21 juin')
    .replaceAll('{heure}', facts.time || '20:00')
    .replaceAll('{lieu}', facts.venue || 'Le lieu')
    .replaceAll('{ville}', facts.city || 'Ta ville')
    // Jamais de prix inventé : sans prix renseigné, la pastille prix est retirée (voir fillDesign).
    .replaceAll('{prix}', facts.price)
    .replaceAll('{jour}', facts.day || '21')
    .replaceAll('{mois}', facts.month || 'JUIN')
    .replaceAll('{jourSemaine}', facts.weekday || 'SAMEDI')
}

export function fillDesign(design: Design, facts: EventFacts): Design {
  return {
    ...design,
    layers: design.layers
      // Un élément qui n'affiche que le prix, sans prix connu : on ne le met pas (pas de fausse promesse).
      .filter((l) => !(l.kind !== 'image' && !facts.price.trim() && l.text.trim() === '{prix}'))
      .map((l) => (l.kind === 'text' ? { ...l, text: fill(l.text, facts) } : l.kind === 'sticker' ? { ...l, text: fill(l.text, facts) } : l)),
  }
}

// ------------------------------------------------------------------ Modèles
const t = (p: Partial<TextLayer> & Pick<TextLayer, 'text' | 'y'>): TextLayer => ({
  id: newId(),
  kind: 'text',
  x: W / 2,
  w: 920,
  size: 96,
  font: 'Anton',
  color: '#F7F2EA',
  align: 'center',
  upper: false,
  letter: 0,
  line: 1.02,
  bg: null,
  shadow: false,
  rotate: 0,
  ...p,
})

const s = (p: Partial<StickerLayer> & Pick<StickerLayer, 'shape' | 'x' | 'y' | 'w'>): StickerLayer => ({
  id: newId(),
  kind: 'sticker',
  color: '#FF5A1F',
  text: '',
  textColor: '#121110',
  font: 'Anton',
  rotate: 0,
  ...p,
})

export type Template = { id: string; label: string; design: () => Design }

export const TEMPLATES: Template[] = [
  {
    id: 'concert',
    label: 'Concert',
    design: () => ({
      v: 1,
      bg: { color: '#121110', image: null, dim: 0.35, pattern: 'grain', patternColor: '#F7F2EA' },
      layers: [
        t({ text: '{jourSemaine} {jour} {mois}', y: 170, size: 54, font: 'Space Grotesk', color: '#FF5A1F', upper: true, letter: 0.12 }),
        t({ text: '{titre}', y: 560, size: 210, upper: true, line: 0.92 }),
        t({ text: '{lieu} · {heure}', y: 1080, size: 50, font: 'Space Grotesk', upper: true, letter: 0.08 }),
        s({ shape: 'pill', x: W / 2, y: 1210, w: 420, color: '#FF5A1F', text: '{prix}', textColor: '#121110', font: 'Space Grotesk' }),
      ],
    }),
  },
  {
    id: 'soiree',
    label: 'Soirée',
    design: () => ({
      v: 1,
      bg: { color: '#1A0B2E', image: null, dim: 0.4, pattern: 'sun', patternColor: '#7B4BFF' },
      layers: [
        t({ text: 'ce {jourSemaine}', y: 230, size: 110, font: 'Pacifico', color: '#FFAFB9', rotate: -6 }),
        t({ text: '{titre}', y: 640, size: 190, font: 'Bebas Neue', color: '#F7F2EA', upper: true, letter: 0.02, line: 0.9 }),
        t({ text: '{heure} — {lieu}', y: 1010, size: 56, font: 'Bebas Neue', color: '#3EE0B0', upper: true, letter: 0.14 }),
        s({ shape: 'burst', x: 860, y: 1180, w: 300, color: '#F2C94C', text: '{prix}', font: 'Bebas Neue', rotate: 12 }),
      ],
    }),
  },
  {
    id: 'marche',
    label: 'Marché',
    design: () => ({
      v: 1,
      bg: { color: '#F7F2EA', image: null, dim: 0, pattern: 'stripes', patternColor: '#F2C94C' },
      layers: [
        s({ shape: 'tape', x: W / 2, y: 120, w: 520, color: '#3EE0B0', rotate: -3 }),
        t({ text: '{titre}', y: 470, size: 150, font: 'Playfair Display', color: '#1D3557', line: 0.98 }),
        t({ text: '{jourSemaine} {jour} {mois} · {heure}', y: 820, size: 50, font: 'Manrope', color: '#1D3557', upper: true, letter: 0.08 }),
        t({ text: '{lieu}, {ville}', y: 900, size: 46, font: 'Manrope', color: '#E63946' }),
        s({ shape: 'circle', x: 860, y: 1160, w: 300, color: '#E63946', text: '{prix}', textColor: '#F7F2EA', font: 'Archivo Black', rotate: -10 }),
      ],
    }),
  },
  {
    id: 'expo',
    label: 'Expo',
    design: () => ({
      v: 1,
      bg: { color: '#EDEAE4', image: null, dim: 0, pattern: 'grid', patternColor: '#D6D1C8' },
      layers: [
        t({ text: '{jour}', x: 300, y: 330, w: 520, size: 360, font: 'Archivo Black', color: '#121110', align: 'left' }),
        t({ text: '{mois}', x: 300, y: 560, w: 520, size: 90, font: 'Archivo Black', color: '#FF5A1F', align: 'left', upper: true }),
        t({ text: '{titre}', x: W / 2, y: 900, w: 940, size: 96, font: 'Space Grotesk', color: '#121110', align: 'left', line: 1.05 }),
        t({ text: '{lieu} — {heure}', x: W / 2, y: 1200, w: 940, size: 40, font: 'Space Grotesk', color: '#121110', align: 'left', upper: true, letter: 0.1 }),
      ],
    }),
  },
  {
    id: 'brunch',
    label: 'À table',
    design: () => ({
      v: 1,
      bg: { color: '#FFE8D6', image: null, dim: 0, pattern: 'dots', patternColor: '#FFAFB9' },
      layers: [
        t({ text: '{titre}', y: 380, size: 140, font: 'DM Serif Display', color: '#6B2E1F', line: 1 }),
        t({ text: 'on vous attend !', y: 610, size: 90, font: 'Caveat', color: '#E63946', rotate: -4 }),
        s({ shape: 'ticket', x: W / 2, y: 900, w: 720, color: '#6B2E1F', text: '{jourSemaine} {jour} {mois} · {heure}', textColor: '#FFE8D6', font: 'Space Grotesk' }),
        t({ text: '{lieu}', y: 1160, size: 52, font: 'Manrope', color: '#6B2E1F' }),
      ],
    }),
  },
  {
    id: 'sport',
    label: 'Sport',
    design: () => ({
      v: 1,
      bg: { color: '#0B3D2E', image: null, dim: 0.45, pattern: 'stripes', patternColor: '#3EE0B0' },
      layers: [
        t({ text: '{titre}', y: 470, size: 200, font: 'Anton', color: '#3EE0B0', upper: true, line: 0.88, rotate: -4, shadow: true }),
        t({ text: '{jourSemaine} {jour} {mois}', y: 860, size: 70, font: 'Bebas Neue', color: '#F7F2EA', letter: 0.1, bg: '#121110' }),
        t({ text: '{lieu} · {heure}', y: 980, size: 50, font: 'Bebas Neue', color: '#F7F2EA', letter: 0.12 }),
        s({ shape: 'arrow', x: 820, y: 1180, w: 300, color: '#F2C94C', rotate: -12 }),
      ],
    }),
  },
  {
    id: 'promo',
    label: 'Offre spéciale',
    design: () => ({
      v: 1,
      bg: { color: '#FF5A1F', image: null, dim: 0, pattern: 'sun', patternColor: '#FF7A45' },
      layers: [
        s({ shape: 'burst', x: W / 2, y: 430, w: 640, color: '#F2C94C', text: '-20%', font: 'Anton', rotate: -8 }),
        t({ text: '{titre}', y: 870, size: 110, font: 'Archivo Black', color: '#121110', upper: true, line: 0.95 }),
        t({ text: '{jourSemaine} {jour} {mois} · {lieu}', y: 1120, size: 46, font: 'Manrope', color: '#121110', upper: true, letter: 0.06 }),
      ],
    }),
  },
  {
    id: 'famille',
    label: 'En famille',
    design: () => ({
      v: 1,
      bg: { color: '#8FB8FF', image: null, dim: 0, pattern: 'dots', patternColor: '#B9D2FF' },
      layers: [
        s({ shape: 'star', x: 190, y: 190, w: 220, color: '#F2C94C', rotate: -12 }),
        s({ shape: 'heart', x: 900, y: 260, w: 180, color: '#FFAFB9', rotate: 10 }),
        t({ text: '{titre}', y: 600, size: 140, font: 'Bricolage Grotesque', color: '#121110', line: 0.98 }),
        t({ text: 'pour petits et grands', y: 830, size: 80, font: 'Caveat', color: '#121110' }),
        s({ shape: 'pill', x: W / 2, y: 1080, w: 760, color: '#121110', text: '{jourSemaine} {jour} {mois} · {heure}', textColor: '#F7F2EA', font: 'Bricolage Grotesque' }),
        t({ text: '{lieu}', y: 1230, size: 46, font: 'Manrope', color: '#121110' }),
      ],
    }),
  },
]

export const blankDesign = (): Design => TEMPLATES[0]!.design()
