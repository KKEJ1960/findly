import type { User } from '@supabase/supabase-js'
import { supabase } from './supabase'

let pending: Promise<User> | null = null

/**
 * Renvoie l'utilisateur connecté ; au premier lancement (aucune session),
 * crée un compte anonyme. Mémorisé : plusieurs appels simultanés (ex. double
 * montage de React.StrictMode) ne créent qu'un seul compte.
 */
export function ensureSession(): Promise<User> {
  pending ??= (async () => {
    const { data, error } = await supabase.auth.getSession()
    if (error) throw error
    if (data.session) return data.session.user

    const { data: signIn, error: signInError } = await supabase.auth.signInAnonymously()
    if (signInError) throw signInError
    if (!signIn.user) throw new Error('Connexion anonyme : aucun utilisateur renvoyé.')
    return signIn.user
  })().catch((err: unknown) => {
    pending = null // nouvel essai possible au prochain appel
    throw err
  })
  return pending
}

/** À appeler après une déconnexion, pour que ensureSession() recrée un compte. */
export function resetSession(): void {
  pending = null
}
