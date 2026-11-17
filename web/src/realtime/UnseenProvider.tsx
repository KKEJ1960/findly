import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { listUnseen, markSeen, pathOf, tabOf, type TabKey, type Unseen } from '../lib/notifications'
import { UnseenContext, type UnseenValue } from './unseenContext'
import { supabase } from '../lib/supabase'
import { useSession } from '../session/useSession'

/** Chiffre sur l'icône de l'appli installée (Android, iPhone, ordinateur), quand c'est possible. */
function setAppBadge(n: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  try {
    if (n > 0) void nav.setAppBadge?.(n).catch(() => {})
    else void nav.clearAppBadge?.().catch(() => {})
  } catch {
    // pas de pastille sur ce navigateur
  }
}

/**
 * Ce que je n'ai pas encore vu, en direct (canal `unseen:<id>`) : chiffres de l'icône,
 * des onglets et des éléments. Une nouveauté devient vue quand j'ouvre sa page.
 */
export function UnseenProvider({ children }: { children: ReactNode }) {
  const session = useSession()
  const userId = session.status === 'ready' && session.profile.onboarded ? session.user.id : null
  const [items, setItems] = useState<Unseen[]>([])
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!userId) return
    let alive = true
    listUnseen()
      .then((list) => alive && setItems(list))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [userId, tick])

  // Nouveautés en direct, et relecture au retour dans l'appli.
  useEffect(() => {
    if (!userId) return
    const topic = `unseen:${userId}`
    for (const existing of supabase.getChannels()) {
      if (existing.topic === `realtime:${topic}`) void supabase.removeChannel(existing)
    }
    const channel = supabase
      .channel(topic)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => setTick((t) => t + 1))
    channel.subscribe()
    const onVisible = () => document.visibilityState === 'visible' && setTick((t) => t + 1)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(channel)
    }
  }, [userId])

  const visible = useMemo(() => (userId ? items : []), [userId, items])

  useEffect(() => setAppBadge(visible.length), [visible.length])

  // Appelée seulement quand la page a vraiment du nouveau (SeenTracker).
  const seen = useCallback((path: string) => {
    setItems((list) => list.filter((u) => pathOf(u.target) !== path))
    void markSeen(path).catch(() => {})
  }, [])

  const value = useMemo<UnseenValue>(() => {
    const byTab: Record<TabKey, number> = { home: 0, friends: 0, places: 0 }
    for (const u of visible) {
      const tab = tabOf(u.target)
      if (tab) byTab[tab]++
    }
    const paths = new Set(visible.map((u) => pathOf(u.target)))
    return {
      total: visible.length,
      byTab,
      has: (path) => paths.has(path),
      countUnder: (prefix) => visible.filter((u) => pathOf(u.target).startsWith(prefix)).length,
      pathsUnder: (prefix) => [
        ...new Set(
          [...visible]
            .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
            .map((u) => pathOf(u.target))
            .filter((p) => p.startsWith(prefix)),
        ),
      ],
      seen,
    }
  }, [visible, seen])

  return <UnseenContext.Provider value={value}>{children}</UnseenContext.Provider>
}
