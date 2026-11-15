import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

function requireEnv(name: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_ANON_KEY' | 'VITE_VAPID_PUBLIC_KEY'): string {
  const value = import.meta.env[name]?.trim()
  if (!value) {
    throw new Error(`${name} manquant : copie web/.env.example en web/.env et renseigne-le.`)
  }
  return value
}

const supabaseUrl = requireEnv('VITE_SUPABASE_URL')
const supabaseAnonKey = requireEnv('VITE_SUPABASE_ANON_KEY')

/**
 * Clé publique VAPID, pour `pushManager.subscribe({ applicationServerKey })`.
 * Lue à la demande : son absence ne bloque que l'activation des notifications.
 */
export function getVapidPublicKey(): string {
  return requireEnv('VITE_VAPID_PUBLIC_KEY')
}

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})

/**
 * Données « Mes lieux » gardées sur l'appareil (hors connexion, badges vus, photos en cache) :
 * effacées à la déconnexion et à la suppression du compte.
 */
export function clearLocalPlaceData(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key && /^findly:(places|offline-map|badges|shared-seen|profile):/.test(key)) localStorage.removeItem(key)
    }
  } catch {
    // stockage indisponible
  }
  if (typeof caches !== 'undefined') void caches.delete('findly-photos').catch(() => {})
}

supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') clearLocalPlaceData()
})
