import { useEffect, useState } from 'react'
import { countIncomingFriendRequests } from '../lib/api'
import { supabase } from '../lib/supabase'

/** Nombre de demandes d'ami reçues en attente, mis à jour en temps réel (badge de l'onglet Amis). */
export function useFriendRequestCount(userId: string | null): number {
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const reload = () =>
      countIncomingFriendRequests(userId)
        .then((n) => !cancelled && setCount(n))
        .catch(() => {})

    void reload()
    const channel = supabase
      .channel(`friend-requests:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `addressee_id=eq.${userId}` }, reload)
      .subscribe()
    // Un refus ne modifie pas la ligne (il reste discret) : on recompte aussi au retour sur l'app.
    const onVisible = () => document.visibilityState === 'visible' && void reload()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('findly:friend-requests-changed', reload)

    return () => {
      cancelled = true
      void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('findly:friend-requests-changed', reload)
    }
  }, [userId])

  return count
}

/** À appeler après avoir accepté ou refusé une demande, pour mettre le badge à jour tout de suite. */
export function notifyFriendRequestsChanged(): void {
  window.dispatchEvent(new Event('findly:friend-requests-changed'))
}
