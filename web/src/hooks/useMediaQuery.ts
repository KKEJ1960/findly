import { useSyncExternalStore } from 'react'

/** Points de rupture : < 768 mobile, 768–1199 tablette, ≥ 1200 ordinateur. */
export const DESKTOP_QUERY = '(min-width: 1200px)'

/** Vrai tant que la requête média correspond (suit le redimensionnement). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
  )
}
