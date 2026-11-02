// Notifications push : détection de la plateforme et abonnement.

import { registerPushSubscription } from './api'
import { getVapidPublicKey } from './supabase'

/** L'app tourne-t-elle installée (écran d'accueil) ? */
export function isStandalone(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return iosStandalone || window.matchMedia('(display-mode: standalone)').matches
}

/** iPhone / iPad (y compris iPadOS qui se présente comme un Mac). */
export function isIOS(): boolean {
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
}

/** Sur iOS, les push web n'existent que pour une app ajoutée à l'écran d'accueil. */
export function iosNeedsInstall(): boolean {
  return isIOS() && !isStandalone()
}

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4)
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export type EnablePushResult = 'enabled' | 'denied' | 'unsupported' | 'sw_timeout'

export const PUSH_TIMEOUT_MESSAGE = 'Le service de notifications ne répond pas. Ferme Findly, rouvre-le, puis réessaie.'

const SW_READY_TIMEOUT_MS = 10_000

/** navigator.serviceWorker.ready, ou null après 10 s (service worker qui ne s'installe pas). */
function serviceWorkerReady(): Promise<ServiceWorkerRegistration | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), SW_READY_TIMEOUT_MS)
    void navigator.serviceWorker.ready.then((registration) => {
      clearTimeout(timer)
      resolve(registration)
    })
  })
}

/**
 * Demande la permission (à appeler uniquement depuis un clic), abonne ce navigateur
 * et enregistre l'abonnement dans push_subscriptions.
 */
export async function enablePushNotifications(): Promise<EnablePushResult> {
  if (!pushSupported()) return 'unsupported'

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'denied'

  const registration = await serviceWorkerReady()
  if (!registration) return 'sw_timeout'
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(getVapidPublicKey()),
    }))

  await registerPushSubscription(subscription)
  return 'enabled'
}

/**
 * Au lancement : si la permission est déjà accordée, (ré)abonne ce navigateur et
 * réenregistre l'abonnement. iOS peut supprimer un abonnement : sans ce rattrapage,
 * les notifications s'arrêteraient sans prévenir.
 */
export async function syncPushSubscription(): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted') return
  try {
    const registration = await navigator.serviceWorker.ready
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(getVapidPublicKey()),
      }))
    await registerPushSubscription(subscription)
  } catch {
    // Hors ligne ou refus du service push : nouvel essai au prochain lancement.
  }
}
