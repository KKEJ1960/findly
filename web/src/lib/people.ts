// Présentation des personnes : prénom, initiales, nom choisi.

/** Nom attribué automatiquement à la création du compte (trigger handle_new_user). */
const DEFAULT_DISPLAY_NAME = 'Anonyme'

/** Premier mot du nom affiché (« Emma Dupont » → « Emma »). */
export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName
}

/** Une ou deux initiales en majuscules. */
export function initials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0] ?? '?']
  return letters
    .map((w) => [...(w ?? '')][0] ?? '')
    .join('')
    .toUpperCase()
}

/** Le nom a-t-il été choisi par l'utilisateur (et pas le nom par défaut) ? */
export function hasChosenName(displayName: string | null | undefined): displayName is string {
  const name = displayName?.trim()
  return !!name && name !== DEFAULT_DISPLAY_NAME
}
