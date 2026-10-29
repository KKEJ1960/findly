// =============================================================================
// Canal privé d'une session de recherche (`session:<id>`)
// =============================================================================
// Règles (docs/realtime-securite.md) :
//   - tous les .on() AVANT .subscribe() ;
//   - à `status_changed` non actif, ou à l'expiration : arrêt (GPS via onStop + removeChannel) ;
//   - aucune position transmise après la fin.
// Le nom du canal ne peut PAS être rendu unique par instance : la politique RLS de
// realtime.messages n'accepte que le sujet exact `session:<id>`. À la place, une
// seule instance par session : un canal resté ouvert sur ce sujet est fermé d'abord.
//
// Messages (broadcast, jamais stockés) :
//   position : position DÉJÀ arrondie par l'expéditeur selon le niveau de précision ;
//   hello    : « je viens d'arriver » → l'autre renvoie sa dernière position ;
//   paused   : « j'ai quitté l'écran » (veille, autre appli) → l'autre grise ma position ;
//   signal   : dernier mètre, « flash » (écran qui clignote) ou « ring » (sonnerie) ;
//   status_changed : envoyé par la base (trigger broadcast_search_status).
// =============================================================================

import type { Precision } from './geo'
import { supabase } from './supabase'

export type SharedPosition = {
  lat: number
  lng: number
  precision: Precision
  /** Précision du GPS de l'expéditeur, en mètres (arrondie à 10 m) ; absente au niveau Ville. */
  accuracy?: number
  /** Longue distance : position unique, l'expéditeur a coupé son GPS. */
  once?: boolean
}

export type SignalKind = 'flash' | 'ring'

type Sharing = { stop: () => void }

/** Partages de position en cours (pour tout couper en cas d'erreur, de déconnexion…). */
const activeSharings = new Set<Sharing>()

/** Coupe GPS et canal de toutes les sessions en cours. */
export function stopAllSharing(): void {
  for (const sharing of [...activeSharings]) sharing.stop()
}

type Handlers = {
  onPosition: (position: SharedPosition) => void
  onHello: () => void
  onPaused: () => void
  onSignal: (kind: SignalKind) => void
  /** Canal rejoint (ou rejoint à nouveau après une coupure). */
  onJoined: () => void
  /** Statut reçu en direct (« ended », « expired »…) ; le partage s'arrête de lui-même. */
  onStatus: (status: string) => void
  /** Appelé une fois à l'arrêt, quelle qu'en soit la raison (GPS, Wake Lock…). */
  onStop: () => void
  /** Date d'expiration de la session : arrêt local à l'échéance, même sans événement. */
  expiresAt: string
}

const isFiniteNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const PRECISIONS: ReadonlySet<string> = new Set<Precision>(['ville', 'quartier', 'precis'])

/** Le contenu vient de l'autre appareil : on le valide avant de l'afficher. */
function parsePosition(payload: unknown): SharedPosition | null {
  const p = payload as Partial<SharedPosition> | null
  if (!p || !isFiniteNumber(p.lat) || !isFiniteNumber(p.lng)) return null
  if (Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180 || !PRECISIONS.has(String(p.precision))) return null
  const accuracy = isFiniteNumber(p.accuracy) && p.accuracy >= 0 ? Math.min(p.accuracy, 50_000) : undefined
  return { lat: p.lat, lng: p.lng, precision: p.precision as Precision, accuracy, once: p.once === true }
}

export function joinSessionChannel(sessionId: string, handlers: Handlers) {
  const topic = `session:${sessionId}`
  for (const existing of supabase.getChannels()) {
    if (existing.topic === `realtime:${topic}`) void supabase.removeChannel(existing)
  }

  let stopped = false

  const channel = supabase
    .channel(topic, { config: { private: true, broadcast: { self: false } } })
    .on('broadcast', { event: 'position' }, ({ payload }) => {
      if (stopped) return // règle 3 : rien après la fin
      const position = parsePosition(payload)
      if (position) handlers.onPosition(position)
    })
    .on('broadcast', { event: 'hello' }, () => {
      if (!stopped) handlers.onHello()
    })
    .on('broadcast', { event: 'paused' }, () => {
      if (!stopped) handlers.onPaused()
    })
    .on('broadcast', { event: 'signal' }, ({ payload }) => {
      const kind = (payload as { kind?: string } | null)?.kind
      if (!stopped && (kind === 'flash' || kind === 'ring')) handlers.onSignal(kind)
    })
    .on('broadcast', { event: 'status_changed' }, ({ payload }) => {
      const status = String((payload as { status?: string }).status ?? '')
      handlers.onStatus(status)
      if (status !== 'active') stop()
    })
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED' && !stopped) handlers.onJoined()
  })

  let expiryTimer = setTimeout(stop, Math.max(0, new Date(handlers.expiresAt).getTime() - Date.now()))

  function stop() {
    if (stopped) return
    stopped = true
    clearTimeout(expiryTimer)
    void supabase.removeChannel(channel)
    activeSharings.delete(sharing)
    handlers.onStop()
  }
  const sharing: Sharing = { stop }
  activeSharings.add(sharing)

  return {
    sendPosition(position: SharedPosition) {
      if (stopped) return
      void channel.send({ type: 'broadcast', event: 'position', payload: position })
    },
    sendHello() {
      if (stopped) return
      void channel.send({ type: 'broadcast', event: 'hello', payload: {} })
    },
    sendPaused() {
      if (stopped) return
      void channel.send({ type: 'broadcast', event: 'paused', payload: {} })
    },
    sendSignal(kind: SignalKind) {
      if (stopped) return
      void channel.send({ type: 'broadcast', event: 'signal', payload: { kind } })
    },
    /** Session prolongée : nouvelle échéance locale, sans quitter le canal. */
    setExpiry(expiresAt: string) {
      if (stopped) return
      clearTimeout(expiryTimer)
      expiryTimer = setTimeout(stop, Math.max(0, new Date(expiresAt).getTime() - Date.now()))
    },
    get stopped() {
      return stopped
    },
    stop,
  }
}

export type SessionChannel = ReturnType<typeof joinSessionChannel>
