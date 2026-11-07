// =============================================================================
// Avatars Findly : style DiceBear « avataaars » (Pablo Stanley)
// =============================================================================
// profiles.avatar_config contient un AvatarConfig (JSON, 2 Ko max en base).
// Toute config — la sienne comme celle d'un ami lue en base — passe par
// sanitizeAvatarConfig() : seules les options de la liste blanche et les
// couleurs #RRGGBB sont conservées, avant l'enregistrement ET avant le rendu.
// Rendu : createAvatar(...).toDataUri() dans un <img>, jamais innerHTML.
// =============================================================================

import * as avataaars from '@dicebear/avataaars'
import { createAvatar } from '@dicebear/core'

export type Option<T extends string = string> = { id: T; label: string }

// -----------------------------------------------------------------------------
// Liste blanche (les options « gag » d'avataaars sont volontairement exclues :
// yeux en cœur, en croix, qui pleurent, bouche qui vomit, cache-œil…)
// -----------------------------------------------------------------------------

export const HAIR_FILTERS = [
  { id: 'short', label: 'Courts' },
  { id: 'long', label: 'Longs' },
  { id: 'curly', label: 'Bouclés & afro' },
  { id: 'braids', label: 'Tresses & locs' },
  { id: 'headwear', label: 'Couvre-chefs' },
] as const
export type HairFilter = (typeof HAIR_FILTERS)[number]['id']

/** Coiffures ; « none » = crâne rasé (aucun cheveu). */
export const TOPS: (Option & { filter: HairFilter })[] = [
  { id: 'none', label: 'Rasé', filter: 'short' },
  { id: 'shortFlat', label: 'Court plat', filter: 'short' },
  { id: 'shortRound', label: 'Court arrondi', filter: 'short' },
  { id: 'shortWaved', label: 'Court ondulé', filter: 'short' },
  { id: 'theCaesar', label: 'César', filter: 'short' },
  { id: 'theCaesarAndSidePart', label: 'César avec raie', filter: 'short' },
  { id: 'shavedSides', label: 'Côtés rasés', filter: 'short' },
  { id: 'sides', label: 'Dégarni', filter: 'short' },
  { id: 'shaggy', label: 'Décoiffé', filter: 'short' },
  { id: 'shaggyMullet', label: 'Mulet', filter: 'short' },
  { id: 'bob', label: 'Carré', filter: 'long' },
  { id: 'bun', label: 'Chignon', filter: 'long' },
  { id: 'curvy', label: 'Mi-long ondulé', filter: 'long' },
  { id: 'longButNotTooLong', label: 'Mi-long', filter: 'long' },
  { id: 'miaWallace', label: 'Frange', filter: 'long' },
  { id: 'straight01', label: 'Long lisse', filter: 'long' },
  { id: 'straight02', label: 'Long lisse 2', filter: 'long' },
  { id: 'straightAndStrand', label: 'Long avec mèche', filter: 'long' },
  { id: 'bigHair', label: 'Volumineux', filter: 'long' },
  { id: 'fro', label: 'Afro', filter: 'curly' },
  { id: 'froBand', label: 'Afro avec bandeau', filter: 'curly' },
  { id: 'curly', label: 'Bouclé', filter: 'curly' },
  { id: 'shortCurly', label: 'Court bouclé', filter: 'curly' },
  { id: 'frizzle', label: 'Frisé', filter: 'curly' },
  { id: 'dreads', label: 'Locs longues', filter: 'braids' },
  { id: 'dreads01', label: 'Locs courtes', filter: 'braids' },
  { id: 'dreads02', label: 'Locs mi-longues', filter: 'braids' },
  { id: 'frida', label: 'Couronne de tresses', filter: 'braids' },
  { id: 'hijab', label: 'Hijab', filter: 'headwear' },
  { id: 'turban', label: 'Turban', filter: 'headwear' },
  { id: 'hat', label: 'Chapeau', filter: 'headwear' },
  { id: 'winterHat1', label: 'Bonnet', filter: 'headwear' },
  { id: 'winterHat02', label: 'Bonnet à pompon', filter: 'headwear' },
  { id: 'winterHat03', label: 'Bonnet à oreilles', filter: 'headwear' },
  { id: 'winterHat04', label: 'Bonnet rayé', filter: 'headwear' },
]
export const HEADWEAR_IDS = new Set(TOPS.filter((t) => t.filter === 'headwear').map((t) => t.id))
/** Chapeaux proposés dans l'onglet Accessoires (même emplacement que la coiffure). */
export const HATS = TOPS.filter((t) => ['hat', 'winterHat1', 'winterHat02', 'winterHat03', 'winterHat04'].includes(t.id))

export const EYES: Option[] = [
  { id: 'default', label: 'Normaux' },
  { id: 'happy', label: 'Joyeux' },
  { id: 'wink', label: 'Clin d’œil' },
  { id: 'winkWacky', label: 'Clin d’œil malicieux' },
  { id: 'squint', label: 'Plissés' },
  { id: 'side', label: 'Regard de côté' },
  { id: 'surprised', label: 'Surpris' },
  { id: 'closed', label: 'Fermés' },
  { id: 'eyeRoll', label: 'Levés au ciel' },
]

export const EYEBROWS: Option[] = [
  { id: 'defaultNatural', label: 'Naturels' },
  { id: 'flatNatural', label: 'Droits' },
  { id: 'raisedExcitedNatural', label: 'Levés' },
  { id: 'upDownNatural', label: 'Un levé' },
  { id: 'frownNatural', label: 'Froncés' },
  { id: 'angryNatural', label: 'Fâchés' },
  { id: 'unibrowNatural', label: 'Monosourcil' },
  { id: 'default', label: 'Fins' },
  { id: 'raisedExcited', label: 'Fins levés' },
  { id: 'upDown', label: 'Fins, un levé' },
  { id: 'angry', label: 'Fins fâchés' },
]

/** Bouches : seulement des expressions positives ou neutres (pas de cri, grimace, tristesse…). */
export const MOUTHS: Option[] = [
  { id: 'smile', label: 'Sourire (dents)' },
  { id: 'default', label: 'Sourire léger' },
  { id: 'twinkle', label: 'Petit sourire' },
  { id: 'tongue', label: 'Langue tirée' },
  { id: 'serious', label: 'Sérieux' },
]

/** Barbes et moustaches ; « none » = rien. */
export const FACIAL_HAIR: Option[] = [
  { id: 'none', label: 'Aucune' },
  { id: 'beardLight', label: 'Barbe légère' },
  { id: 'beardMedium', label: 'Barbe moyenne' },
  { id: 'beardMajestic', label: 'Grande barbe' },
  { id: 'moustacheFancy', label: 'Moustache fine' },
  { id: 'moustacheMagnum', label: 'Grosse moustache' },
]

export const CLOTHING: Option[] = [
  { id: 'hoodie', label: 'Sweat à capuche' },
  { id: 'shirtCrewNeck', label: 'T-shirt col rond' },
  { id: 'shirtVNeck', label: 'T-shirt col V' },
  { id: 'shirtScoopNeck', label: 'T-shirt échancré' },
  { id: 'graphicShirt', label: 'T-shirt imprimé' },
  { id: 'collarAndSweater', label: 'Pull à col' },
  { id: 'blazerAndShirt', label: 'Blazer et chemise' },
  { id: 'blazerAndSweater', label: 'Blazer et pull' },
  { id: 'overall', label: 'Salopette' },
]

/** Motifs du « T-shirt imprimé ». */
export const GRAPHICS: Option[] = [
  { id: 'diamond', label: 'Diamant' },
  { id: 'pizza', label: 'Pizza' },
  { id: 'bear', label: 'Ours' },
  { id: 'deer', label: 'Cerf' },
  { id: 'bat', label: 'Chauve-souris' },
  { id: 'hola', label: 'Hola' },
  { id: 'resist', label: 'Resist' },
  { id: 'cumbia', label: 'Cumbia' },
  { id: 'skull', label: 'Tête de mort' },
  { id: 'skullOutline', label: 'Tête de mort (contour)' },
]

/** Lunettes ; « none » = aucune. */
export const GLASSES: Option[] = [
  { id: 'none', label: 'Aucune' },
  { id: 'prescription01', label: 'Lunettes fines' },
  { id: 'prescription02', label: 'Lunettes épaisses' },
  { id: 'round', label: 'Lunettes rondes' },
  { id: 'kurt', label: 'Lunettes ovales' },
  { id: 'wayfarers', label: 'Lunettes de soleil carrées' },
  { id: 'sunglasses', label: 'Lunettes de soleil' },
]

// -----------------------------------------------------------------------------
// Couleurs
// -----------------------------------------------------------------------------
export type Swatch = { hex: string; label: string }

/** 15 teints naturels, du très clair au très foncé. */
export const SKIN_TONES: Swatch[] = [
  { hex: '#FCE6DA', label: 'Teint 1, très clair' },
  { hex: '#F6D5C2', label: 'Teint 2' },
  { hex: '#F0C4A8', label: 'Teint 3' },
  { hex: '#E8B595', label: 'Teint 4' },
  { hex: '#DDA27E', label: 'Teint 5' },
  { hex: '#D19069', label: 'Teint 6' },
  { hex: '#C27F59', label: 'Teint 7' },
  { hex: '#B16E4B', label: 'Teint 8' },
  { hex: '#9E5F3F', label: 'Teint 9' },
  { hex: '#8A5034', label: 'Teint 10' },
  { hex: '#76432B', label: 'Teint 11' },
  { hex: '#633823', label: 'Teint 12' },
  { hex: '#512D1C', label: 'Teint 13' },
  { hex: '#402316', label: 'Teint 14' },
  { hex: '#2F1A10', label: 'Teint 15, très foncé' },
]

export const HAIR_NATURAL: Swatch[] = [
  { hex: '#16120F', label: 'Noir' },
  { hex: '#2C1B18', label: 'Brun très foncé' },
  { hex: '#4A312C', label: 'Brun foncé' },
  { hex: '#724133', label: 'Brun' },
  { hex: '#A55728', label: 'Châtain' },
  { hex: '#B58143', label: 'Blond foncé' },
  { hex: '#D6B370', label: 'Blond' },
  { hex: '#C93305', label: 'Roux' },
  { hex: '#9C9C9C', label: 'Gris' },
  { hex: '#E8E1E1', label: 'Blanc' },
]

export const FUN_COLORS: Swatch[] = [
  { hex: '#FF5A1F', label: 'Orange' },
  { hex: '#3EE0B0', label: 'Menthe' },
  { hex: '#FF6FAE', label: 'Rose' },
  { hex: '#4F7CFF', label: 'Bleu' },
  { hex: '#8B5CF6', label: 'Violet' },
]

/** Fonds d'avatar, accordés à Findly (avatar_config.background). */
export const AVATAR_BACKGROUNDS: Swatch[] = [
  { hex: '#FF5A1F', label: 'Orange' },
  { hex: '#3EE0B0', label: 'Menthe' },
  { hex: '#F2C94C', label: 'Jaune' },
  { hex: '#F7F2EA', label: 'Crème' },
  { hex: '#8FB8FF', label: 'Bleu doux' },
  { hex: '#9C928A', label: 'Gris chaud' },
]
const BACKGROUND_HEXES: ReadonlySet<string> = new Set(AVATAR_BACKGROUNDS.map((b) => b.hex))

export const CLOTHES_COLORS: Swatch[] = [
  { hex: '#262E33', label: 'Noir' },
  { hex: '#E6E6E6', label: 'Gris clair' },
  { hex: '#929598', label: 'Gris' },
  { hex: '#FFFFFF', label: 'Blanc' },
  { hex: '#25557C', label: 'Marine' },
  { hex: '#5199E4', label: 'Bleu' },
  { hex: '#65C9FF', label: 'Ciel' },
  { hex: '#FF5C5C', label: 'Rouge' },
  ...FUN_COLORS,
]

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------
export type AvatarConfig = {
  v: 1
  skinColor: string
  top: string
  hairColor: string
  hatColor: string
  eyes: string
  eyebrows: string
  mouth: string
  facialHair: string
  facialHairColor: string
  clothing: string
  clothesColor: string
  clothingGraphic: string
  accessories: string
  accessoriesColor: string
  /** Couleur du fond (une de AVATAR_BACKGROUNDS) ; absente : profiles.avatar_color. */
  background?: string
}

export const DEFAULT_AVATAR: AvatarConfig = {
  v: 1,
  skinColor: '#C27F59',
  top: 'shortFlat',
  hairColor: '#2C1B18',
  hatColor: '#262E33',
  eyes: 'default',
  eyebrows: 'defaultNatural',
  mouth: 'smile',
  facialHair: 'none',
  facialHairColor: '#2C1B18',
  clothing: 'hoodie',
  clothesColor: '#FF5A1F',
  clothingGraphic: 'diamond',
  accessories: 'none',
  accessoriesColor: '#262E33',
}

const HEX = /^#[0-9A-Fa-f]{6}$/

const ALLOWED: Record<string, ReadonlySet<string>> = {
  top: new Set(TOPS.map((o) => o.id)),
  eyes: new Set(EYES.map((o) => o.id)),
  eyebrows: new Set(EYEBROWS.map((o) => o.id)),
  mouth: new Set(MOUTHS.map((o) => o.id)),
  facialHair: new Set(FACIAL_HAIR.map((o) => o.id)),
  clothing: new Set(CLOTHING.map((o) => o.id)),
  clothingGraphic: new Set(GRAPHICS.map((o) => o.id)),
  accessories: new Set(GLASSES.map((o) => o.id)),
}
const COLOR_KEYS = ['skinColor', 'hairColor', 'hatColor', 'facialHairColor', 'clothesColor', 'accessoriesColor'] as const

/**
 * Ne garde que des options de la liste blanche et des couleurs #RRGGBB ; tout le
 * reste reprend la valeur par défaut. Renvoie null si l'entrée n'est pas un objet.
 */
export function sanitizeAvatarConfig(input: unknown): AvatarConfig | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const raw = input as Record<string, unknown>
  const config: AvatarConfig = { ...DEFAULT_AVATAR }
  for (const [key, allowed] of Object.entries(ALLOWED)) {
    const value = raw[key]
    if (typeof value === 'string' && allowed.has(value)) (config as Record<string, unknown>)[key] = value
  }
  for (const key of COLOR_KEYS) {
    const value = raw[key]
    if (typeof value === 'string' && HEX.test(value)) config[key] = value.toUpperCase()
  }
  const background = typeof raw.background === 'string' ? raw.background.toUpperCase() : null
  if (background && BACKGROUND_HEXES.has(background)) config.background = background
  return config
}

/** Fond de l'avatar : celui choisi dans le créateur, sinon la couleur du profil. */
export function avatarBackground(config: unknown, fallback: string): string {
  return sanitizeAvatarConfig(config)?.background ?? fallback
}

/** Expression joyeuse imposée (écran « Retrouvés ! »), sans toucher à la config enregistrée. */
export function joyful(config: AvatarConfig): AvatarConfig {
  return { ...config, mouth: 'smile', eyes: 'happy' }
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)] ?? items[0]!
}

/** Avatar au hasard, avec des choix réalistes (couleurs de cheveux naturelles, pas de couvre-chef). */
export function randomAvatarConfig(): AvatarConfig {
  const hair = pick(HAIR_NATURAL).hex
  return {
    v: 1,
    skinColor: pick(SKIN_TONES).hex,
    top: pick(TOPS.filter((t) => t.filter !== 'headwear')).id,
    hairColor: hair,
    hatColor: pick(CLOTHES_COLORS).hex,
    eyes: pick(['default', 'happy', 'wink', 'squint', 'side']),
    eyebrows: pick(['defaultNatural', 'flatNatural', 'raisedExcitedNatural', 'upDownNatural']),
    mouth: pick(['smile', 'twinkle', 'default']),
    facialHair: Math.random() < 0.2 ? pick(FACIAL_HAIR.slice(1)).id : 'none',
    facialHairColor: hair,
    clothing: pick(CLOTHING).id,
    clothesColor: pick(CLOTHES_COLORS).hex,
    clothingGraphic: pick(GRAPHICS.slice(0, 6)).id,
    accessories: Math.random() < 0.2 ? pick(GLASSES.slice(1)).id : 'none',
    accessoriesColor: '#262E33',
    background: pick(AVATAR_BACKGROUNDS).hex,
  }
}

// -----------------------------------------------------------------------------
// Rendu (mis en cache : les vignettes du créateur sont régénérées souvent)
// -----------------------------------------------------------------------------
const cache = new Map<string, string>()
const CACHE_MAX = 400
const noHash = (hex: string) => hex.slice(1)

/** Data URI SVG de l'avatar (fond transparent : le cercle coloré est dessiné autour). */
export function renderAvatar(config: AvatarConfig): string {
  // Le fond ne fait pas partie du dessin : une seule entrée de cache par apparence.
  const { background: _background, ...drawn } = config
  const key = JSON.stringify(drawn)
  const hit = cache.get(key)
  if (hit) return hit

  const uri = createAvatar(avataaars, {
    seed: 'findly',
    backgroundColor: ['transparent'],
    skinColor: [noHash(config.skinColor)],
    top: config.top === 'none' ? undefined : [config.top as never],
    topProbability: config.top === 'none' ? 0 : 100,
    hairColor: [noHash(config.hairColor)],
    hatColor: [noHash(config.hatColor)],
    eyes: [config.eyes as never],
    eyebrows: [config.eyebrows as never],
    mouth: [config.mouth as never],
    facialHair: config.facialHair === 'none' ? undefined : [config.facialHair as never],
    facialHairProbability: config.facialHair === 'none' ? 0 : 100,
    facialHairColor: [noHash(config.facialHairColor)],
    clothing: [config.clothing as never],
    clothesColor: [noHash(config.clothesColor)],
    clothingGraphic: [config.clothingGraphic as never],
    accessories: config.accessories === 'none' ? undefined : [config.accessories as never],
    accessoriesProbability: config.accessories === 'none' ? 0 : 100,
    accessoriesColor: [noHash(config.accessoriesColor)],
  }).toDataUri()

  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!)
  cache.set(key, uri)
  return uri
}

// -----------------------------------------------------------------------------
// Avatars fixes de la démo (étape 1 de l'onboarding), faits avec le créateur
// -----------------------------------------------------------------------------
export const DEMO_AVATARS = {
  emmanuel: {
    ...DEFAULT_AVATAR,
    skinColor: '#76432B',
    top: 'shortCurly',
    hairColor: '#16120F',
    eyes: 'happy',
    eyebrows: 'raisedExcitedNatural',
    mouth: 'smile',
    clothing: 'hoodie',
    clothesColor: '#FF5A1F',
  },
  rose: {
    ...DEFAULT_AVATAR,
    skinColor: '#9E5F3F',
    top: 'curly',
    hairColor: '#2C1B18',
    eyes: 'default',
    eyebrows: 'defaultNatural',
    mouth: 'smile',
    clothing: 'collarAndSweater',
    clothesColor: '#3EE0B0',
    accessories: 'round',
  },
} satisfies Record<string, AvatarConfig>

// -----------------------------------------------------------------------------
// Parcours guidé : base neutre et libellés des choix (récapitulatif)
// -----------------------------------------------------------------------------

/** Point de départ du parcours guidé : teint moyen, rasé, souriant, t-shirt uni gris. */
export const NEUTRAL_AVATAR: AvatarConfig = {
  ...DEFAULT_AVATAR,
  skinColor: '#B16E4B',
  top: 'none',
  hairColor: '#2C1B18',
  eyes: 'default',
  eyebrows: 'defaultNatural',
  mouth: 'smile',
  facialHair: 'none',
  facialHairColor: '#2C1B18',
  clothing: 'shirtCrewNeck',
  clothesColor: '#929598',
  accessories: 'none',
}

const ALL_SWATCHES = [...SKIN_TONES, ...HAIR_NATURAL, ...CLOTHES_COLORS]

/** Libellé d'une option (ou l'identifiant si inconnu). */
export function optionLabel(options: Option[], id: string): string {
  return options.find((o) => o.id === id)?.label ?? id
}

/** Nom d'une couleur de la palette, ou « Couleur personnalisée ». */
export function colorLabel(hex: string): string {
  return ALL_SWATCHES.find((s) => s.hex.toUpperCase() === hex.toUpperCase())?.label ?? 'Couleur personnalisée'
}
