// Règles du profil (prénom, pseudo), identiques à celles de la base
// (migrations 20261026000007 et 20261026000008).

export const DISPLAY_NAME_MAX = 30
export const BIO_MAX = 150
export const USERNAME_MIN = 3
export const USERNAME_MAX = 20
const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/

/** Message d'erreur pour un prénom, ou null s'il est valide. */
export function displayNameError(raw: string): string | null {
  const name = raw.trim()
  if (!name) return 'Indique ton prénom.'
  if (name.length > DISPLAY_NAME_MAX) return `${DISPLAY_NAME_MAX} caractères maximum.`
  return null
}

/**
 * Transforme une saisie en pseudo valide caractère par caractère :
 * minuscules, sans accents, espaces → _, autres caractères supprimés, 20 max.
 */
export function toUsername(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, USERNAME_MAX)
}

/** Message d'erreur pour un pseudo déjà filtré par toUsername(), ou null s'il est valide. */
export function usernameError(username: string): string | null {
  if (username.length < USERNAME_MIN) return `${USERNAME_MIN} caractères minimum.`
  if (!USERNAME_PATTERN.test(username)) return 'Lettres minuscules, chiffres ou _ uniquement.'
  return null
}

/** Suggestion quand un pseudo est pris : le même + 2 chiffres (en restant sous 20 caractères). */
export function suggestUsername(username: string): string {
  const digits = String(Math.floor(Math.random() * 90) + 10)
  return `${username.slice(0, USERNAME_MAX - 2)}${digits}`
}
