// Mise à jour automatique de la PWA : détecte une nouvelle version et l'applique.
// La décision « maintenant ou après la recherche » est prise par UpdateManager.

import { registerSW } from 'virtual:pwa-register'

const CHECK_INTERVAL_MS = 30 * 60_000
/** Sans changement de contrôleur après ce délai, on recharge quand même. */
const APPLY_TIMEOUT_MS = 5_000
/** Protection contre les boucles : pas deux rechargements de mise à jour de suite. */
const RELOAD_GUARD_MS = 10_000
const RELOAD_GUARD_KEY = 'findly:sw-reload-at'

let updateReady = false
const listeners = new Set<() => void>()

let sendSkipWaiting: (() => Promise<void>) | null = null
/** Une page sans contrôleur reçoit son PREMIER service worker : ce n'est pas une mise à jour. */
let hadController = false
let newControllerActive = false
let applyRequested = false
let reloading = false

function setReady() {
  if (updateReady) return
  updateReady = true
  for (const listener of listeners) listener()
}

function reloadOnce() {
  if (reloading) return
  reloading = true
  try {
    const last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) ?? 0)
    if (Date.now() - last < RELOAD_GUARD_MS) return // déjà rechargé à l'instant : on n'insiste pas
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()))
  } catch {
    // Stockage indisponible : le verrou en mémoire protège déjà ce chargement.
  }
  window.location.reload()
}

function onControllerChange() {
  if (!hadController) {
    hadController = true
    return
  }
  // Demandé ici : on recharge. Venu d'un autre onglet : UpdateManager décide (session active ?).
  if (applyRequested) return reloadOnce()
  newControllerActive = true
  setReady()
}

function checkForUpdate(registration: ServiceWorkerRegistration) {
  if (!navigator.onLine || registration.installing) return
  registration.update().catch(() => {
    // Réseau instable : prochain essai au retour sur l'app ou dans 30 min.
  })
}

/** À appeler une fois au démarrage. */
export function initPwaUpdates(): void {
  if (!('serviceWorker' in navigator)) return
  hadController = navigator.serviceWorker.controller !== null
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)

  sendSkipWaiting = registerSW({
    immediate: true,
    onNeedRefresh: setReady,
    // Sans ce rappel, le plugin recharge la page lui-même.
    onNeedReload: onControllerChange,
    onRegisteredSW(_url, registration) {
      if (!registration) return
      checkForUpdate(registration)
      setInterval(() => checkForUpdate(registration), CHECK_INTERVAL_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate(registration)
      })
    },
  })
}

/** Active la nouvelle version puis recharge la page, une seule fois. */
export function applyUpdate(): void {
  if (applyRequested) return
  applyRequested = true
  if (newControllerActive) return reloadOnce()
  void sendSkipWaiting?.()
  setTimeout(reloadOnce, APPLY_TIMEOUT_MS)
}

export function subscribeUpdateReady(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const isUpdateReady = (): boolean => updateReady
