// Nouvelle version en ligne pendant que l'appli est ouverte : l'ancienne page demande un
// morceau de code (un onglet chargé à la demande) qui n'existe plus sur le serveur, et plante.
// Dans ce cas, on recharge une seule fois pour passer sur la nouvelle version.

const GUARD_KEY = 'findly:chunk-reload-at'
const GUARD_MS = 15_000

/** L'erreur vient-elle d'un morceau de code introuvable (ancienne version) ? */
export function isStaleVersionError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '')
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Expected a JavaScript-or-Wasm module script/i.test(message)
}

/** Recharge la page une fois (jamais deux fois de suite). Renvoie true si le rechargement part. */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(GUARD_KEY) ?? 0)
    if (Date.now() - last < GUARD_MS) return false
    sessionStorage.setItem(GUARD_KEY, String(Date.now()))
  } catch {
    // Stockage indisponible : on recharge quand même, une fois par chargement de page.
    if ((window as { __findlyReloaded?: boolean }).__findlyReloaded) return false
    ;(window as { __findlyReloaded?: boolean }).__findlyReloaded = true
  }
  window.location.reload()
  return true
}

/** À appeler une fois au démarrage : Vite signale ici les morceaux introuvables. */
export function initStaleVersionReload(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadForNewVersion()) event.preventDefault()
  })
}
