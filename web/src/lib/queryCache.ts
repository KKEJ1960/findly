// Mémoire partagée des lectures Supabase.
//
// - Deux écrans (ou deux composants) qui demandent la même chose en même temps
//   partagent UNE seule requête.
// - Une réponse reste valable FRESH_MS : changer d'onglet ne recharge pas tout.
// - Toute modification (fanion planté, ami ajouté, visite…) invalide les clés
//   concernées ; un changement de compte vide tout.
import { supabase } from './supabase'

const FRESH_MS = 30_000

type Entry = { at: number; value?: unknown; has: boolean; pending?: Promise<unknown> }
const entries = new Map<string, Entry>()

export function cachedQuery<T>(key: string, fetcher: () => Promise<T>, freshMs = FRESH_MS): Promise<T> {
  const entry = entries.get(key)
  if (entry?.pending) return entry.pending as Promise<T>
  if (entry?.has && Date.now() - entry.at < freshMs) return Promise.resolve(entry.value as T)

  const pending: Promise<T> = fetcher().then(
    (value) => {
      // Invalidé pendant le chargement : on ne garde pas une réponse peut-être périmée.
      if (entries.get(key)?.pending === pending) entries.set(key, { at: Date.now(), value, has: true })
      return value
    },
    (error: unknown) => {
      if (entries.get(key)?.pending === pending) entries.delete(key)
      throw error
    },
  )
  entries.set(key, { at: entry?.at ?? 0, value: entry?.value, has: entry?.has ?? false, pending })
  return pending
}

/** Oublie les clés qui commencent par l'un des préfixes (tout, sans argument). */
export function invalidateQueries(...prefixes: string[]) {
  if (prefixes.length === 0) {
    entries.clear()
    return
  }
  for (const key of [...entries.keys()]) {
    if (prefixes.some((p) => key === p || key.startsWith(`${p}:`))) entries.delete(key)
  }
}

// Changement de compte : rien ne doit fuiter d'un compte à l'autre.
let lastUser: string | null | undefined
supabase.auth.onAuthStateChange((_event, session) => {
  const id = session?.user.id ?? null
  if (lastUser !== undefined && id !== lastUser) invalidateQueries()
  lastUser = id
})
