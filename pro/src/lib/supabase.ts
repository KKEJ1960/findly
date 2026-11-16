import { createClient } from '@supabase/supabase-js'

// Clé PUBLIQUE : ce que chaque entreprise peut lire ou modifier est décidé par la base (RLS).
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'findly-pro-auth' },
})
