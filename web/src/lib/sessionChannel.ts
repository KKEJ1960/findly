// =============================================================================
// Canal privé d'une session de recherche (`session:<id>`) + GPS
// =============================================================================
// Règles (docs/realtime-securite.md) :
//   - tous les .on() AVANT .subscribe() ;
//   - à `status_changed` non actif, ou à l'expiration : clearWatch + removeChannel ;
//   - aucune position affichée après la fin.
// Le nom du canal ne peut PAS être rendu unique par instance : la politique RLS de
// realtime.messages n'accepte que le sujet exact `session:<id>`. À la place, une
// seule instance par session : un canal resté ouvert sur ce sujet est fermé d'abord.
// =============================================================================

import { supabase } from './supabase'

export type Position = { lat: number; lng: number; accuracy: number }

type Sharing = { stop: () => void }

/** Partages de position en cours (pour tout couper en cas d'erreur, de déconnexion…). */
const activeSharings = new Set<Sharing>()

/** Coupe GPS et canal de toutes les sessions en cours. */
export function stopAllSharing(): void {
  for (const sharing of [...activeSharings]) sharing.stop()
}

type Handlers = {
  onPosition: (position: Position) => void
  /** Statut reçu en direct (« ended », « expired »…) ; le partage s'arrête de lui-même. */
  onStatus?: (status: string) => void
  /** Date d'expiration de la session : arrêt local à l'échéance, même sans événement. */
  expiresAt: string
}

export function joinSessionChannel(sessionId: string, { onPosition, onStatus, expiresAt }: Handlers) {
  const topic = `session:${sessionId}`
  for (const existing of supabase.getChannels()) {
    if (existing.topic === `realtime:${topic}`) void supabase.removeChannel(existing)
  }

  let stopped = false
  let watchId: number | null = null

  const channel = supabase
    .channel(topic, { config: { private: true } })
    .on('broadcast', { event: 'position' }, ({ payload }) => {
      if (!stopped) onPosition(payload as Position)
    })
    .on('broadcast', { event: 'status_changed' }, ({ payload }) => {
      const status = String((payload as { status?: string }).status ?? '')
      onStatus?.(status)
      if (status !== 'active') stop()
    })
  channel.subscribe()

  const expiryTimer = setTimeout(stop, Math.max(0, new Date(expiresAt).getTime() - Date.now()))

  function stop() {
    if (stopped) return
    stopped = true
    if (watchId !== null) navigator.geolocation.clearWatch(watchId)
    clearTimeout(expiryTimer)
    void supabase.removeChannel(channel)
    activeSharings.delete(sharing)
  }
  const sharing: Sharing = { stop }
  activeSharings.add(sharing)

  return {
    /** Commence à envoyer sa position (à appeler une fois la session active). */
    startGps(onError?: (error: GeolocationPositionError) => void) {
      if (stopped || watchId !== null) return
      watchId = navigator.geolocation.watchPosition(
        ({ coords }) => {
          if (stopped) return
          void channel.send({
            type: 'broadcast',
            event: 'position',
            payload: { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy },
          })
        },
        onError,
        { enableHighAccuracy: true, maximumAge: 2000 },
      )
    },
    stop,
  }
}
