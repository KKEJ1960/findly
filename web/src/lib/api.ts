// Une fonction typée par fonction SQL appelable (supabase/migrations, schéma public).
// Toutes lèvent une ApiError en cas d'échec.

import type { PostgrestError } from '@supabase/supabase-js'
import type {
  MyFriendRow,
  ProfileRow,
  PublicProfileRow,
  SearchSessionRow,
  SendFriendRequestResult,
  UserSettingsRow,
  UserSettingsUpdate,
} from './database.types'
import { sanitizeAvatarConfig } from './avatar'
import { supabase } from './supabase'

/** Un pote (amitié acceptée), tel que renvoyé par list_my_friends(). */
export type Friend = {
  id: string
  display_name: string
  username: string | null
  bio: string | null
  avatar_color: string
  avatar_config: MyFriendRow['avatar_config']
  onboarded: boolean
  friendshipId: string
  /** Nombre de retrouvailles ; null si l'ami l'a masqué. */
  foundCount: number | null
  /** Mon réglage : cet ami peut me chercher sans demander. */
  allowAutoSearch: boolean
}

/** Demande d'ami reçue, en attente. */
export type IncomingFriendRequest = {
  friendshipId: string
  createdAt: string
  from: Pick<ProfileRow, 'id' | 'display_name' | 'username' | 'avatar_color' | 'avatar_config' | 'onboarded'>
}

/** Recherche en cours vue par l'utilisateur, avec l'ami concerné. */
export type OpenSearch = { session: SearchSessionRow; friend: Pick<ProfileRow, 'id' | 'display_name'> }

/** Codes d'erreur métier renvoyés par les fonctions SQL (dans `error.message`). */
export type ApiErrorCode =
  | 'not_authenticated'
  | 'account_required'
  | 'email_not_confirmed'
  | 'avatar_required'
  | 'invalid_bio'
  | 'rate_limited'
  | 'friend_request_not_found'
  | 'cannot_block_self'
  | 'target_unavailable'
  | 'search_not_active'
  | 'not_friends'
  | 'cannot_search_self'
  | 'search_already_open'
  | 'too_many_requests'
  | 'search_not_found'
  | 'not_target'
  | 'search_not_pending'
  | 'search_expired'
  | 'search_already_closed'
  | 'extension_too_early'
  | 'no_extension_request'
  | 'invalid_display_name'
  | 'invalid_username'
  | 'username_taken'

const API_ERROR_CODES: ReadonlySet<string> = new Set<ApiErrorCode>([
  'not_authenticated',
  'account_required',
  'email_not_confirmed',
  'avatar_required',
  'invalid_bio',
  'rate_limited',
  'friend_request_not_found',
  'cannot_block_self',
  'target_unavailable',
  'search_not_active',
  'not_friends',
  'cannot_search_self',
  'search_already_open',
  'too_many_requests',
  'search_not_found',
  'not_target',
  'search_not_pending',
  'search_expired',
  'search_already_closed',
  'extension_too_early',
  'no_extension_request',
  'invalid_display_name',
  'invalid_username',
  'username_taken',
])

export class ApiError extends Error {
  /** Code métier si l'erreur vient d'une règle SQL, sinon `'unknown'` (réseau, droits...). */
  readonly code: ApiErrorCode | 'unknown'
  /** Explication en français fournie par la base, quand elle existe. */
  readonly details: string | null
  readonly postgrestError: PostgrestError

  constructor(error: PostgrestError) {
    super(error.message, { cause: error })
    this.name = 'ApiError'
    this.code = API_ERROR_CODES.has(error.message) ? (error.message as ApiErrorCode) : 'unknown'
    this.details = error.details || null
    this.postgrestError = error
  }
}

function unwrap<T>({ data, error }: { data: T | null; error: PostgrestError | null }): T {
  if (error) throw new ApiError(error)
  return data as T
}

// -----------------------------------------------------------------------------
// Lectures (protégées par la RLS : on ne voit que ses propres données)
// -----------------------------------------------------------------------------

/** Mes potes (amitiés acceptées), triés par nom. */
export async function listMyFriends(): Promise<Friend[]> {
  const rows = unwrap(await supabase.rpc('list_my_friends'))
  return rows.map((row) => ({
    id: row.friend_id,
    display_name: row.display_name,
    username: row.username,
    bio: row.bio,
    avatar_color: row.avatar_color,
    avatar_config: row.avatar_config,
    onboarded: row.onboarded,
    friendshipId: row.friendship_id,
    foundCount: row.found_count,
    allowAutoSearch: row.allow_auto_search,
  }))
}

/** Demandes d'ami reçues et en attente (les demandes refusées sont masquées par la RLS). */
export async function listIncomingFriendRequests(userId: string): Promise<IncomingFriendRequest[]> {
  const requests = unwrap(
    await supabase
      .from('friendships')
      .select('id, requester_id, created_at')
      .eq('addressee_id', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
  )
  if (!requests.length) return []
  const profiles = unwrap(
    await supabase
      .from('profiles')
      .select('id, display_name, username, avatar_color, avatar_config, onboarded')
      .in(
        'id',
        requests.map((r) => r.requester_id),
      ),
  )
  const byId = new Map(profiles.map((p) => [p.id, p]))
  return requests.flatMap((r) => {
    const from = byId.get(r.requester_id)
    return from ? [{ friendshipId: r.id, createdAt: r.created_at, from }] : []
  })
}

/** Nombre de demandes d'ami reçues en attente (badge de l'onglet Amis). */
export async function countIncomingFriendRequests(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from('friendships')
    .select('id', { count: 'exact', head: true })
    .eq('addressee_id', userId)
    .eq('status', 'pending')
  if (error) throw new ApiError(error)
  return count ?? 0
}

/** Nombre de demandes de recherche reçues, en attente et non expirées. */
export async function countIncomingRequests(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from('search_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('target_id', userId)
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString())
  if (error) throw new ApiError(error)
  return count ?? 0
}

/**
 * Ma recherche en cours, s'il y en a une : active (partage de position), ou
 * lancée par moi et en attente de réponse. `null` sinon.
 */
export async function getOpenSearch(userId: string): Promise<OpenSearch | null> {
  const sessions = unwrap(
    await supabase
      .from('search_sessions')
      .select('*')
      .or(`status.eq.active,and(status.eq.pending,requester_id.eq.${userId})`)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1),
  )
  const session = sessions[0]
  if (!session) return null

  const friendId = session.requester_id === userId ? session.target_id : session.requester_id
  const friend = unwrap(await supabase.from('profiles').select('id, display_name').eq('id', friendId).maybeSingle())
  return { session, friend: friend ?? { id: friendId, display_name: 'ton pote' } }
}

/** L'autre participant d'une recherche (profil lisible : ami). */
export type SearchPeer = Pick<ProfileRow, 'id' | 'display_name' | 'avatar_color' | 'avatar_config' | 'onboarded'>

/** Une recherche vue par l'un des deux participants. */
export type SearchDetails = {
  session: SearchSessionRow
  peer: SearchPeer
  /** requester : c'est moi qui cherche ; target : on me cherche. */
  role: 'requester' | 'target'
}

const PEER_COLUMNS = 'id, display_name, avatar_color, avatar_config, onboarded'

async function withPeer(session: SearchSessionRow, userId: string): Promise<SearchDetails> {
  const role = session.requester_id === userId ? 'requester' : 'target'
  const peerId = role === 'requester' ? session.target_id : session.requester_id
  const peer = unwrap(await supabase.from('profiles').select(PEER_COLUMNS).eq('id', peerId).maybeSingle())
  return {
    session,
    role,
    peer: peer ?? { id: peerId, display_name: 'Ton pote', avatar_color: '#FF5A1F', avatar_config: null, onboarded: true },
  }
}

/** Une recherche dont je suis participant (RLS), ou null. */
export async function getSearch(sessionId: string, userId: string): Promise<SearchDetails | null> {
  const session = unwrap(await supabase.from('search_sessions').select('*').eq('id', sessionId).maybeSingle())
  return session ? withPeer(session, userId) : null
}

/** Demande de recherche reçue, en attente de ma réponse (la plus récente). null sinon. */
export async function getIncomingSearch(userId: string): Promise<SearchDetails | null> {
  const sessions = unwrap(
    await supabase
      .from('search_sessions')
      .select('*')
      .eq('target_id', userId)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1),
  )
  return sessions[0] ? withPeer(sessions[0], userId) : null
}

/** Recherche ACTIVE (que je cherche ou qu'on me cherche), retrouvée au lancement de l'app. */
export async function getActiveSearch(userId: string): Promise<SearchDetails | null> {
  const sessions = unwrap(
    await supabase
      .from('search_sessions')
      .select('*')
      .eq('status', 'active')
      .gt('expires_at', new Date().toISOString())
      .order('accepted_at', { ascending: false })
      .limit(1),
  )
  return sessions[0] ? withPeer(sessions[0], userId) : null
}

/** Demandes de recherche reçues, en attente et non expirées (écran /demandes). */
export async function listIncomingSearches(userId: string): Promise<SearchDetails[]> {
  const sessions = unwrap(
    await supabase
      .from('search_sessions')
      .select('*')
      .eq('target_id', userId)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }),
  )
  return Promise.all(sessions.map((s) => withPeer(s, userId)))
}

// -----------------------------------------------------------------------------
// Amis
// -----------------------------------------------------------------------------

/** Profil minimal d'un pseudo EXACT (insensible à la casse), ou null. 20 appels par heure. */
export async function findProfileByUsername(username: string): Promise<PublicProfileRow | null> {
  const rows = unwrap(await supabase.rpc('find_profile_by_username', { p_username: username }))
  return rows[0] ?? null
}

/**
 * Demande d'ami par pseudo exact (10 tentatives par jour). `inviteToken` : jeton du
 * lien / QR code, nécessaire si la personne n'accepte les demandes que par lien.
 */
export async function sendFriendRequest(username: string, inviteToken?: string | null): Promise<SendFriendRequestResult> {
  return unwrap(
    await supabase.rpc('send_friend_request', { p_username: username, p_invite_token: inviteToken ?? null }),
  )
}

/** Accepte une demande reçue ; `allowAutoSearch` : cet ami peut me chercher sans demander. */
export async function acceptFriendRequest(friendshipId: string, allowAutoSearch: boolean): Promise<void> {
  unwrap(
    await supabase.rpc('accept_friend_request', {
      p_friendship_id: friendshipId,
      p_allow_auto_search: allowAutoSearch,
    }),
  )
}

/** Refus discret : l'envoyeur n'est pas prévenu. */
export async function declineFriendRequest(friendshipId: string): Promise<void> {
  unwrap(await supabase.rpc('decline_friend_request', { p_friendship_id: friendshipId }))
}

/** Jeton d'invitation (lien / QR code), réutilisable 7 jours. */
export async function createFriendInvite(): Promise<string> {
  return unwrap(await supabase.rpc('create_friend_invite'))
}

/** « Cet ami peut me chercher sans demander » (mes réglages uniquement). */
export async function setFriendAutoSearch(friendId: string, allow: boolean): Promise<void> {
  unwrap(await supabase.rpc('set_friend_auto_search', { p_friend_id: friendId, p_allow: allow }))
}

/** Bloque : supprime l'amitié, termine les recherches, plus aucune demande possible. */
export async function blockUser(userId: string): Promise<void> {
  unwrap(await supabase.rpc('block_user', { p_user_id: userId }))
}

export async function unblockUser(userId: string): Promise<void> {
  unwrap(await supabase.rpc('unblock_user', { p_user_id: userId }))
}

/** Retire un ami (ou annule une demande) et ferme toute recherche ouverte avec lui. */
export async function removeFriend(friendId: string): Promise<void> {
  unwrap(await supabase.rpc('remove_friend', { p_friend_id: friendId }))
}

// -----------------------------------------------------------------------------
// Recherches
// -----------------------------------------------------------------------------

/** Lance une recherche vers un ami (statut 'pending', 5 min pour répondre). */
export async function createSearch(targetId: string): Promise<SearchSessionRow> {
  return unwrap(await supabase.rpc('create_search', { p_target_id: targetId }))
}

/** La personne recherchée accepte : statut 'active' pour 2 h. */
export async function acceptSearch(sessionId: string): Promise<SearchSessionRow> {
  return unwrap(await supabase.rpc('accept_search', { p_session_id: sessionId }))
}

/** La personne recherchée refuse. */
export async function refuseSearch(sessionId: string): Promise<SearchSessionRow> {
  return unwrap(await supabase.rpc('refuse_search', { p_session_id: sessionId }))
}

/** « On s'est retrouvés » : termine la session et compte une retrouvaille (une seule fois). */
export async function markFound(sessionId: string): Promise<SearchSessionRow> {
  return unwrap(await supabase.rpc('mark_found', { p_session_id: sessionId }))
}

/**
 * Prolonger une recherche active (10 dernières minutes) : directe si l'autre m'y autorise,
 * sinon demande envoyée à l'autre.
 */
export async function extendSession(sessionId: string): Promise<{ status: 'extended' | 'requested'; minutes: number }> {
  const result = unwrap(await supabase.rpc('extend_session', { p_session_id: sessionId }))
  return { status: result.status, minutes: result.minutes }
}

/** Répondre à la demande de prolongation de l'autre. */
export async function respondExtension(sessionId: string, accept: boolean): Promise<SearchSessionRow> {
  return unwrap(await supabase.rpc('respond_extension', { p_session_id: sessionId, p_accept: accept }))
}

/** « M'envoyer une notification de test » (5 par heure). */
export async function sendTestNotification(): Promise<void> {
  unwrap(await supabase.rpc('send_test_notification'))
}

/** Termine une recherche (annulée, refusée ou terminée selon son état et l'appelant). */
export async function endSearch(sessionId: string): Promise<SearchSessionRow> {
  return unwrap(await supabase.rpc('end_search', { p_session_id: sessionId }))
}

// -----------------------------------------------------------------------------
// Notifications push
// -----------------------------------------------------------------------------

/** Enregistre l'abonnement push de ce navigateur pour l'utilisateur connecté. */
export async function registerPushSubscription(subscription: PushSubscription): Promise<void> {
  const { endpoint, keys } = subscription.toJSON()
  if (!endpoint || !keys?.p256dh || !keys.auth) {
    throw new Error('Abonnement push incomplet (endpoint ou clés manquants).')
  }
  unwrap(
    await supabase.rpc('register_push_subscription', {
      p_endpoint: endpoint,
      p_p256dh: keys.p256dh,
      p_auth: keys.auth,
      p_user_agent: navigator.userAgent,
    }),
  )
}

/** Supprime l'abonnement push de ce navigateur. */
export async function unregisterPushSubscription(endpoint: string): Promise<void> {
  unwrap(await supabase.rpc('unregister_push_subscription', { p_endpoint: endpoint }))
}

// -----------------------------------------------------------------------------
// Profil et onboarding
// -----------------------------------------------------------------------------

/** Le pseudo est-il libre ? (false aussi s'il ne respecte pas le format.) */
export async function isUsernameAvailable(username: string): Promise<boolean> {
  return unwrap(await supabase.rpc('is_username_available', { p_username: username }))
}

/**
 * Termine l'onboarding (email confirmé et avatar déjà enregistré) : prénom, pseudo,
 * bio facultative, onboarded = true. Lève `username_taken` en cas de conflit.
 */
export async function completeOnboarding(displayName: string, username: string, bio: string): Promise<ProfileRow> {
  return unwrap(
    await supabase.rpc('complete_onboarding', { p_display_name: displayName, p_username: username, p_bio: bio }),
  )
}

/** Modifie sa bio (150 caractères max ; vide = aucune). */
export async function updateBio(userId: string, bio: string): Promise<ProfileRow> {
  const value = bio.trim() || null
  return unwrap(await supabase.from('profiles').update({ bio: value }).eq('id', userId).select('*').single())
}

/** Enregistre l'avatar du créateur, après validation par la liste blanche (null = aucun). */
/** Enregistre l'avatar (le fond choisi fait partie de la config : avatar_config.background). */
export async function updateAvatarConfig(userId: string, config: unknown): Promise<ProfileRow> {
  const safe = config === null ? null : sanitizeAvatarConfig(config)
  if (config !== null && !safe) throw new Error('Avatar invalide.')
  return unwrap(await supabase.from('profiles').update({ avatar_config: safe }).eq('id', userId).select('*').single())
}

// -----------------------------------------------------------------------------
// Réglages (user_settings, une ligne par utilisateur)
// -----------------------------------------------------------------------------

export async function getMySettings(userId: string): Promise<UserSettingsRow> {
  return unwrap(await supabase.from('user_settings').select('*').eq('user_id', userId).single())
}

/** Enregistre immédiatement un ou plusieurs réglages ; renvoie la ligne à jour. */
export async function updateMySettings(userId: string, patch: UserSettingsUpdate): Promise<UserSettingsRow> {
  return unwrap(await supabase.from('user_settings').update(patch).eq('user_id', userId).select('*').single())
}

// -----------------------------------------------------------------------------
// Compte
// -----------------------------------------------------------------------------

/** Supprime définitivement le compte connecté (profil, amis, recherches, abonnements), puis déconnecte. */
export async function deleteMyAccount(): Promise<void> {
  unwrap(await supabase.rpc('delete_my_account'))
  await supabase.auth.signOut({ scope: 'local' })
}

// -----------------------------------------------------------------------------
// Dernières activités (accueil sur ordinateur) : uniquement des données lisibles
// par la RLS, jamais de position.
// -----------------------------------------------------------------------------
export type ActivityKind = 'friend' | 'found' | 'refused' | 'expired'

export type Activity = {
  id: string
  kind: ActivityKind
  at: string
  peer: SearchPeer
  /** Recherche : c'est moi qui cherchais. Amitié : c'est moi qui avais demandé. */
  mine: boolean
  /** Recherche expirée : elle avait été acceptée (sinon : restée sans réponse). */
  accepted?: boolean
}

export async function listRecentActivity(userId: string, limit = 5): Promise<Activity[]> {
  const [friendships, searches] = await Promise.all([
    supabase
      .from('friendships')
      .select('id, requester_id, addressee_id, responded_at, created_at')
      .eq('status', 'accepted')
      .order('responded_at', { ascending: false, nullsFirst: false })
      .limit(limit),
    supabase
      .from('search_sessions')
      .select('id, requester_id, target_id, status, found_at, ended_at, expires_at, created_at, accepted_at')
      .in('status', ['ended', 'refused', 'expired'])
      .order('created_at', { ascending: false })
      .limit(limit * 3),
  ])
  const items: (Omit<Activity, 'peer'> & { peerId: string })[] = []
  for (const f of unwrap(friendships)) {
    const mine = f.requester_id === userId
    items.push({ id: `f-${f.id}`, kind: 'friend', at: f.responded_at ?? f.created_at, peerId: mine ? f.addressee_id : f.requester_id, mine })
  }
  for (const s of unwrap(searches)) {
    const mine = s.requester_id === userId
    const peerId = mine ? s.target_id : s.requester_id
    const at = s.found_at ?? s.ended_at ?? s.expires_at
    if (s.found_at) items.push({ id: `s-${s.id}`, kind: 'found', at, peerId, mine })
    else if (s.status === 'refused') items.push({ id: `s-${s.id}`, kind: 'refused', at, peerId, mine })
    else if (s.status === 'expired') items.push({ id: `s-${s.id}`, kind: 'expired', at, peerId, mine, accepted: s.accepted_at !== null })
  }
  items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const top = items.slice(0, limit)
  if (!top.length) return []
  const profiles = unwrap(await supabase.from('profiles').select(PEER_COLUMNS).in('id', [...new Set(top.map((i) => i.peerId))]))
  const byId = new Map(profiles.map((p) => [p.id, p]))
  return top.flatMap(({ peerId, ...item }) => {
    const peer = byId.get(peerId)
    return peer ? [{ ...item, peer }] : []
  })
}
