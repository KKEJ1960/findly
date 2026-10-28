// =============================================================================
// Comptes permanents : le compte anonyme du premier lancement est CONVERTI
// (même user id, amis, avatar et réglages conservés).
// Ordre documenté par Supabase : updateUser({ email }) → code reçu par email →
// updateUser({ password }) (le mot de passe ne peut être ajouté qu'après la
// vérification de l'email). Prérequis projet : « Manual linking » activé.
// =============================================================================

import type { AuthError, User } from '@supabase/supabase-js'
import { supabase } from './supabase'

export const OTP_LENGTH = 6
export const PASSWORD_MIN = 8

/** Erreur d'authentification, avec un message en français prêt à afficher. */
export class AccountError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'AccountError'
    this.code = code
  }
}

const MESSAGES: Record<string, string> = {
  email_exists: 'Cette adresse email a déjà un compte Findly.',
  user_already_exists: 'Cette adresse email a déjà un compte Findly.',
  email_address_invalid: 'Cette adresse email n’est pas valide.',
  validation_failed: 'Vérifie les informations saisies.',
  otp_expired: 'Ce code est faux ou a expiré. Vérifie-le ou demande-en un nouveau.',
  otp_disabled: 'La connexion par code est désactivée.',
  over_email_send_rate_limit: 'Trop d’emails envoyés. Réessaie dans quelques minutes.',
  over_request_rate_limit: 'Trop de tentatives. Réessaie dans quelques minutes.',
  weak_password: 'Mot de passe trop faible : 8 caractères minimum.',
  same_password: 'Choisis un mot de passe différent de l’ancien.',
  invalid_credentials: 'Email ou mot de passe incorrect.',
  email_not_confirmed: 'Ton email n’est pas encore confirmé.',
  user_not_found: 'Email ou mot de passe incorrect.',
  session_not_found: 'Ta session a expiré. Reconnecte-toi.',
}

/** Traduit une erreur Supabase Auth (ou réseau) en AccountError. */
export function toAccountError(error: unknown): AccountError {
  if (error instanceof AccountError) return error
  const authError = error as Partial<AuthError> & { message?: string }
  const text = authError?.message ?? ''
  // Certaines versions ne renvoient pas de `code` : on se rabat sur le texte.
  const code =
    authError?.code ??
    (authError?.status === 429
      ? 'over_request_rate_limit'
      : /already (been )?registered|already exists/i.test(text)
        ? 'email_exists'
        : /expired|invalid.*(token|otp)/i.test(text)
          ? 'otp_expired'
          : 'unknown')
  return new AccountError(code, MESSAGES[code] ?? 'Une erreur est survenue. Vérifie ta connexion et réessaie.')
}

function check<T extends { error: AuthError | null }>(result: T): T {
  if (result.error) throw toAccountError(result.error)
  return result
}

/** Rafraîchit la session : le jeton reflète alors le compte converti (is_anonymous = false). */
async function refresh(): Promise<User> {
  const { data } = check(await supabase.auth.refreshSession())
  if (!data.user) throw new AccountError('session_not_found', MESSAGES.session_not_found!)
  return data.user
}

// -----------------------------------------------------------------------------
// Création du compte (onboarding, étape « Ton compte »)
// -----------------------------------------------------------------------------

/** Lie l'email au compte anonyme : un code à 6 chiffres est envoyé. */
export async function startEmailLink(email: string): Promise<void> {
  check(await supabase.auth.updateUser({ email: email.trim().toLowerCase() }))
}

/** Renvoie le code de vérification de l'email. */
export async function resendEmailCode(email: string): Promise<void> {
  check(await supabase.auth.resend({ type: 'email_change', email: email.trim().toLowerCase() }))
}

/**
 * Vérifie le code reçu. La documentation ne précise pas le `type` attendu pour un
 * compte anonyme qui lie son email : on essaie 'email_change' (cas général), puis
 * 'email' si le code n'est pas reconnu.
 */
export async function verifyEmailCode(email: string, code: string): Promise<User> {
  const normalized = email.trim().toLowerCase()
  const first = await supabase.auth.verifyOtp({ email: normalized, token: code, type: 'email_change' })
  if (first.error) {
    const second = await supabase.auth.verifyOtp({ email: normalized, token: code, type: 'email' })
    if (second.error) throw toAccountError(first.error)
  }
  return refresh()
}

/** Ajoute le mot de passe (après la vérification de l'email). */
export async function setPassword(password: string): Promise<User> {
  check(await supabase.auth.updateUser({ password, data: { password_set: true } }))
  return refresh()
}

// -----------------------------------------------------------------------------
// Connexion et mot de passe oublié (/connexion)
// -----------------------------------------------------------------------------

export async function signInWithPassword(email: string, password: string): Promise<User> {
  const { data } = check(await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password }))
  if (!data.user) throw new AccountError('invalid_credentials', MESSAGES.invalid_credentials!)
  return data.user
}

/** Envoie un code de réinitialisation (ne révèle pas si le compte existe). */
export async function sendPasswordResetCode(email: string): Promise<void> {
  check(await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase()))
}

/** Vérifie le code de réinitialisation : l'utilisateur est alors connecté. */
export async function verifyPasswordResetCode(email: string, code: string): Promise<void> {
  check(await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code, type: 'recovery' }))
}

export async function updatePassword(password: string): Promise<void> {
  check(await supabase.auth.updateUser({ password, data: { password_set: true } }))
}

// -----------------------------------------------------------------------------
// État du compte, pour reprendre l'onboarding au bon endroit
// -----------------------------------------------------------------------------

export type AccountStage = 'anonymous' | 'email_pending' | 'password_needed' | 'ready'

export function accountStage(user: User): AccountStage {
  if (user.is_anonymous) return user.new_email ? 'email_pending' : 'anonymous'
  if (!user.email_confirmed_at) return 'email_pending'
  return user.user_metadata?.password_set ? 'ready' : 'password_needed'
}

// -----------------------------------------------------------------------------
// Mot de passe : solidité (indicative)
// -----------------------------------------------------------------------------

export type PasswordStrength = { score: 0 | 1 | 2 | 3; label: string }

export function passwordStrength(password: string): PasswordStrength {
  if (password.length < PASSWORD_MIN) return { score: 0, label: `Trop court (${PASSWORD_MIN} caractères minimum)` }
  let points = 0
  if (password.length >= 12) points++
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points++
  if (/\d/.test(password)) points++
  if (/[^A-Za-z0-9]/.test(password)) points++
  if (points >= 3) return { score: 3, label: 'Solide' }
  if (points >= 1) return { score: 2, label: 'Correct' }
  return { score: 1, label: 'Faible' }
}

export const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
