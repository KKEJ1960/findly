// Préchargement des pages chargées en différé (voir lazyPages.tsx).
const loaders: (() => Promise<unknown>)[] = []

export function registerPreload(load: () => Promise<unknown>) {
  loaders.push(load)
}

/**
 * Dès que l'appli est au repos, on prépare le code des autres pages, une par une :
 * elles s'ouvrent ensuite sans attente (le service worker les a déjà en cache, il
 * ne reste qu'à les lire).
 */
export function preloadTabs() {
  let i = 0
  const next = () => {
    const load = loaders[i++]
    if (!load) return
    void load()
      .catch(() => {})
      .finally(() => schedule())
  }
  const schedule = () => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(next, { timeout: 4000 })
    else setTimeout(next, 500)
  }
  schedule()
}
