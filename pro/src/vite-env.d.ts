/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Adresse publique du projet Supabase (pas un secret). */
  readonly VITE_SUPABASE_URL: string
  /** Clé publique (anon) : les droits sont contrôlés par la base. */
  readonly VITE_SUPABASE_ANON_KEY: string
}
