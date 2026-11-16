import { useSyncExternalStore } from 'react'

// Petite navigation par adresse (l'appli a peu de pages ; Stripe revient sur /evenements/:id et /abonnement).
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())
window.addEventListener('popstate', notify)

export function navigate(path: string, replace = false) {
  if (replace) window.history.replaceState(null, '', path)
  else window.history.pushState(null, '', path)
  notify()
  window.scrollTo({ top: 0 })
}

export function usePath(): string {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => window.location.pathname + window.location.search,
  )
}

/** « /evenements/abc?x=1 » → { parts: ['evenements', 'abc'], query } */
export function parsePath(path: string) {
  const [pathname = '/', search = ''] = path.split('?')
  return { parts: pathname.split('/').filter(Boolean), query: new URLSearchParams(search) }
}
