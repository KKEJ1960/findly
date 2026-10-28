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
