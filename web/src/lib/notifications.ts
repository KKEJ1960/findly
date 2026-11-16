// Ce que je n'ai pas encore vu (table notifications, remplie par le serveur de notifications).
import { supabase } from './supabase'

export type Unseen = { tag: string; kind: string; target: string; created_at: string }

/** Une nouveauté compte 7 jours ; après, elle n'est plus signalée. */
const WINDOW_MS = 7 * 86_400_000

export async function listUnseen(): Promise<Unseen[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('tag, kind, target, created_at')
    .is('seen_at', null)
    .gt('created_at', new Date(Date.now() - WINDOW_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw error
  return data ?? []
}

/** J'ai ouvert cette page : ses nouveautés sont vues (null : tout). */
export async function markSeen(path: string | null): Promise<void> {
  await supabase.rpc('mark_notifications_seen', { p_target: path })
}

/** Le chemin d'une cible, sans ses paramètres (« /sortir/x?invitation=y » → « /sortir/x »). */
export const pathOf = (target: string) => target.split('?')[0]!.split('#')[0]!

export type TabKey = 'home' | 'friends' | 'places'

/** L'onglet où regarder pour une nouveauté. Sortir et les demandes de recherche sont sur l'Accueil. */
export function tabOf(target: string): TabKey | null {
  const path = pathOf(target)
  if (path.startsWith('/amis')) return 'friends'
  if (path.startsWith('/lieux')) return 'places'
  if (path.startsWith('/sortir') || path.startsWith('/demande')) return 'home'
  return null
}
