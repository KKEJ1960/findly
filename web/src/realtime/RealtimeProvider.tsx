import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { countIncomingFriendRequests, friendsChanged, getActiveSearch, getIncomingSearch, type SearchDetails } from '../lib/api'
import { invalidateQueries } from '../lib/queryCache'
import { syncPushSubscription } from '../lib/push'
import { supabase } from '../lib/supabase'
import { useSession } from '../session/useSession'
import { RealtimeContext, type RealtimeValue } from './RealtimeContext'

/** Journal des canaux ouverts (développement uniquement). */
function logChannels(reason: string) {
  if (!import.meta.env.DEV) return
  const topics = supabase.getChannels().map((c) => c.topic)
  console.debug(`[realtime] ${reason} — ${topics.length} canal(aux) ouvert(s)`, topics)
}

if (import.meta.env.DEV) {
  // Pour les tests et le débogage : liste des canaux ouverts.
  ;(window as unknown as { __findlyChannels: () => string[] }).__findlyChannels = () =>
    supabase.getChannels().map((c) => c.topic)
}

/**
 * Abonnements temps réel de l'utilisateur, centralisés : UN seul canal
 * `user-activity:<id>` (amitiés + recherches), ouvert une fois sous SessionProvider.
 * Les hooks lisent ce contexte au lieu d'ouvrir leur propre canal : deux composants
 * ne peuvent plus demander le même canal (erreur « cannot add postgres_changes
 * callbacks … after subscribe() »).
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const session = useSession()
  // Seuls les comptes complets ont des amis et des recherches.
  const userId = session.status === 'ready' && session.profile.onboarded ? session.user.id : null

  const [friendshipsVersion, setFriendshipsVersion] = useState(0)
  const [searchesVersion, setSearchesVersion] = useState(0)
  const [friendRequestCount, setFriendRequestCount] = useState(0)
  const [refreshTick, setRefreshTick] = useState(0)
  const [incomingSearch, setIncomingSearch] = useState<SearchDetails | null>(null)
  const [activeSearch, setActiveSearch] = useState<SearchDetails | null>(null)

  // ------------------------------------------------------------------ Canal unique
  useEffect(() => {
    if (!userId) return
    const topic = `user-activity:${userId}`

    // Garde-fou (double montage StrictMode, remontage rapide) : un canal resté ouvert
    // pour ce sujet est fermé avant d'en ouvrir un nouveau, jamais réutilisé.
    for (const existing of supabase.getChannels()) {
      if (existing.topic === `realtime:${topic}`) void supabase.removeChannel(existing)
    }

    const onFriendships = () => {
      friendsChanged()
      setFriendshipsVersion((v) => v + 1)
    }
    const onSearches = () => setSearchesVersion((v) => v + 1)

    // Tous les .on() AVANT .subscribe().
    const channel = supabase
      .channel(topic)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `addressee_id=eq.${userId}` }, onFriendships)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `requester_id=eq.${userId}` }, onFriendships)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'search_sessions', filter: `target_id=eq.${userId}` }, onSearches)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'search_sessions', filter: `requester_id=eq.${userId}` }, onSearches)
    channel.subscribe()
    logChannels('ouverture')

    return () => {
      void supabase.removeChannel(channel).then(() => logChannels('fermeture'))
    }
  }, [userId])

  // ------------------------------------------------------------------ Abonnement push (rattrapage au lancement)
  useEffect(() => {
    if (userId) void syncPushSubscription()
  }, [userId])

  // ------------------------------------------------------------------ Badge des demandes d'ami
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    countIncomingFriendRequests(userId)
      .then((n) => {
        if (!cancelled) setFriendRequestCount(n)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId, friendshipsVersion, refreshTick])

  // ------------------------------------------------------------------ Recherche reçue (carte en haut de l'écran)
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    let expiryTimer: ReturnType<typeof setTimeout> | undefined
    Promise.all([getIncomingSearch(userId), getActiveSearch(userId)])
      .then(([incoming, current]) => {
        if (cancelled) return
        setIncomingSearch(incoming)
        setActiveSearch(current)
        // Les deux disparaissent d'elles-mêmes à l'expiration, même sans événement.
        const ends = [incoming, current].filter((x) => x !== null).map((x) => new Date(x.session.expires_at).getTime())
        if (ends.length) {
          expiryTimer = setTimeout(() => setSearchesVersion((v) => v + 1), Math.max(0, Math.min(...ends) - Date.now()) + 1000)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
      clearTimeout(expiryTimer)
    }
  }, [userId, searchesVersion])

  // Retour sur l'app : on recompte et on prévient les écrans (événements manqués en veille).
  useEffect(() => {
    if (!userId) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      // Retour sur l'appli : des choses ont pu changer ailleurs (partages reçus, amis…).
      invalidateQueries()
      setFriendshipsVersion((v) => v + 1)
      setSearchesVersion((v) => v + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [userId])

  const refreshFriendRequests = useCallback(() => setRefreshTick((t) => t + 1), [])

  const value = useMemo<RealtimeValue>(
    () => ({
      friendshipsVersion,
      searchesVersion,
      friendRequestCount: userId ? friendRequestCount : 0,
      refreshFriendRequests,
      incomingSearch: userId ? incomingSearch : null,
      activeSearch: userId ? activeSearch : null,
    }),
    [friendshipsVersion, searchesVersion, friendRequestCount, refreshFriendRequests, userId, incomingSearch, activeSearch],
  )

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>
}
