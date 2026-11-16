// Types de la base, écrits d'après supabase/migrations (schéma public uniquement).
// Peut être regénéré automatiquement, depuis la racine du dépôt :
//   supabase gen types typescript --db-url "<URI session pooler>" --schema public > web/src/lib/database.types.ts

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type FriendshipStatus = 'pending' | 'accepted'
export type SearchStatus = 'pending' | 'active' | 'refused' | 'cancelled' | 'ended' | 'expired'
export type FriendRequestsFrom = 'pseudo' | 'lien' | 'personne'
export type SessionMinutes = 5 | 15 | 30 | 60

export type ProfileRow = {
  id: string
  display_name: string
  friend_code: string
  /** Une des 5 couleurs autorisées (contrainte en base), tirée au hasard à la création. */
  avatar_color: string
  /** Configuration du créateur d'avatar (objet JSON de 2 Ko max), null tant qu'il n'est pas utilisé. */
  avatar_config: Json | null
  /** false tant que l'écran /bienvenue n'est pas terminé. */
  onboarded: boolean
  /** Pseudo unique (3-20 caractères : a-z, 0-9, _), null avant l'onboarding. */
  username: string | null
  /** Bio facultative (150 caractères max), visible par les amis. */
  bio: string | null
  /** Compte suspendu par l'administration (après des signalements validés). */
  suspended_at?: string | null
  suspended_reason?: string | null
  created_at: string
  updated_at: string
}

/** Colonnes lisibles de friendships (found_count n'est accessible que via list_my_friends). */
export type FriendshipRow = {
  id: string
  requester_id: string
  addressee_id: string
  status: FriendshipStatus
  created_at: string
  responded_at: string | null
}

export type SearchSessionRow = {
  id: string
  requester_id: string
  target_id: string
  status: SearchStatus
  created_at: string
  expires_at: string
  accepted_at: string | null
  ended_at: string | null
  ended_by: string | null
  /** Renseigné par mark_found (« on s'est retrouvés »). */
  found_at: string | null
  /** Minutes ajoutées par les prolongations (60 au plus chacune). */
  extended_minutes: number
  extended_by: string | null
  /** Demande de prolongation en attente de l'autre (null : aucune). */
  extension_requested_by: string | null
  extension_requested_at: string | null
  /** Rappel « plus que 5 min » envoyé. */
  reminder_sent_at: string | null
}

export type PushSubscriptionRow = {
  id: string
  user_id: string
  endpoint: string
  p256dh: string
  auth: string
  user_agent: string | null
  created_at: string
  last_used_at: string | null
}

export type UserSettingsRow = {
  user_id: string
  /** Mode fantôme actif si > maintenant ; 'infinity' = jusqu'à ce que je le coupe. */
  ghost_until: string | null
  default_allow_auto_search: boolean
  friend_requests_from: FriendRequestsFrom
  session_minutes: SessionMinutes
  flash_enabled: boolean
  sound_enabled: boolean
  beeps_enabled: boolean
  notify_friend_requests: boolean
  notify_searches: boolean
  notify_accepted: boolean
  /** Événements près de mes lieux (migration 22 ; absent avant). */
  notify_events?: boolean
  show_found_count: boolean
  updated_at: string
}

export type UserSettingsUpdate = Partial<Omit<UserSettingsRow, 'user_id' | 'updated_at'>>

/** Ligne renvoyée par list_my_friends(). */
export type MyFriendRow = {
  friendship_id: string
  friend_id: string
  display_name: string
  username: string | null
  bio: string | null
  avatar_color: string
  avatar_config: Json | null
  onboarded: boolean
  /** null si l'ami a masqué son compteur (show_found_count = false). */
  found_count: number | null
  /** Mon réglage : cet ami peut me chercher sans demander. */
  allow_auto_search: boolean
}

/** Profil minimal renvoyé par find_profile_by_username(). */
export type PublicProfileRow = Pick<ProfileRow, 'id' | 'display_name' | 'username' | 'avatar_color' | 'avatar_config'>

/** Réponse de send_friend_request() : jamais d'erreur levée, pour compter chaque tentative. */
export type SendFriendRequestResult =
  | { result: 'sent' | 'already_sent' | 'already_friends' | 'accepted'; friendship_id: string }
  | { error: 'user_not_found' | 'cannot_add_self' | 'unavailable' }

// Les écritures passent par les fonctions RPC, sauf : profil (display_name, avatar_config,
// bio) et réglages (user_settings), modifiables par leur propriétaire. onboarded ne passe
// à true que par complete_onboarding() (email confirmé + prénom + pseudo + avatar).
/** Icônes autorisées pour un lieu (liste blanche en base). */
export type PlaceIconName = 'home' | 'food' | 'coffee' | 'park' | 'shop' | 'heart' | 'star' | 'flag' | 'work' | 'sport'

export type PlaceRow = {
  id: string
  user_id: string
  name: string
  note: string
  icon: PlaceIconName
  color: string
  lat: number
  lng: number
  accuracy_m: number | null
  /** Cloudinary : findly/{user_id}/{id}/photo, ou null. */
  photo_public_id: string | null
  visits_count: number
  created_at: string
  last_visited_at: string | null
  /** Me prévenir des événements à ce lieu (migration 22 ; lu à part). */
  notify_events?: boolean
}

export type PlaceInsert = Pick<PlaceRow, 'name' | 'icon' | 'color' | 'lat' | 'lng'> & { note?: string; accuracy_m?: number | null }
export type PlaceUpdate = Partial<Pick<PlaceRow, 'name' | 'note' | 'icon' | 'color' | 'lat' | 'lng' | 'accuracy_m' | 'photo_public_id' | 'notify_events'>>

// -----------------------------------------------------------------------------
// « Sortir » (migration 22)
// -----------------------------------------------------------------------------
export type EventCategory = 'music' | 'food' | 'market' | 'culture' | 'sport' | 'family' | 'party' | 'nature' | 'other'

export type EventRow = {
  id: string
  source: 'openagenda' | 'datatourisme' | 'pro'
  title: string
  summary: string
  category: EventCategory
  starts_at: string
  ends_at: string
  lat: number
  lng: number
  venue: string
  address: string
  city: string
  image_url: string | null
  image_credits: string | null
  link: string | null
  is_free: boolean | null
  price_text: string | null
  licensor: string | null
  licensor_url: string | null
  source_updated_at: string | null
  /** 1 prévu, 2 reporté, 4 repoussé, 5 complet, 6 annulé. */
  status: number
  /** Annonce d'une entreprise (Findly Pro), « Sponsorisé » jusqu'à cette date. */
  business_id?: string | null
  sponsored_until?: string | null
}

export type EventNearRow = EventRow & { distance_m: number; sponsored?: boolean }

/** Événement à côté d'un de mes fanions (le plus proche). */
export type EventAtPlaceRow = EventRow & { place_id: string; place_name: string; place_icon: PlaceIconName; place_color: string; distance_m: number; sponsored?: boolean }

export type EventInviteRow = {
  id: string
  event_id: string
  from_id: string
  to_id: string
  status: 'pending' | 'going' | 'declined'
  created_at: string
  responded_at: string | null
}

export type PlaceShareRow = { place_id: string; shared_with: string; created_at: string }

/** Compteurs personnels (aucune position) : retrouvailles et distance guidée. */
export type UserStatsRow = {
  user_id: string
  found_total: number
  found_fast: number
  best_found_seconds: number | null
  guided_meters: number
  guided_trips: number
  updated_at: string
}

export type PlaceVisitRow = { id: number; place_id: string; visited_at: string }

export type ReportReason = 'harcelement' | 'faux_profil' | 'contenu_inapproprie' | 'spam' | 'danger' | 'autre'

/** Réglages publics de l'appli (message d'information, fonctions coupées). */
export type AppConfigRow = {
  id: boolean
  notice_message: string | null
  notice_level: 'info' | 'warning'
  photos_enabled: boolean
  routes_enabled: boolean
  updated_at: string
}

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow
        Insert: never
        Update: { display_name?: string; avatar_config?: Json | null; avatar_color?: string; bio?: string | null }
        Relationships: []
      }
      friendships: {
        Row: FriendshipRow
        Insert: never
        Update: never
        Relationships: []
      }
      search_sessions: {
        Row: SearchSessionRow
        Insert: never
        Update: never
        Relationships: []
      }
      push_subscriptions: {
        Row: PushSubscriptionRow
        Insert: never
        Update: never
        Relationships: []
      }
      user_settings: {
        Row: UserSettingsRow
        Insert: never
        Update: UserSettingsUpdate
        Relationships: []
      }
      friend_settings: {
        Row: { user_id: string; friend_id: string; allow_auto_search: boolean; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      places: {
        Row: PlaceRow
        Insert: PlaceInsert
        Update: PlaceUpdate
        Relationships: []
      }
      place_shares: {
        Row: PlaceShareRow
        Insert: { place_id: string; shared_with: string }
        Update: never
        Relationships: []
      }
      app_config: {
        Row: AppConfigRow
        Insert: never
        Update: never
        Relationships: []
      }
      user_stats: {
        Row: UserStatsRow
        Insert: never
        Update: never
        Relationships: []
      }
      place_visits: {
        Row: PlaceVisitRow
        Insert: never
        Update: never
        Relationships: []
      }
      events: {
        Row: EventRow
        Insert: never
        Update: never
        Relationships: []
      }
      notifications: {
        Row: { id: string; user_id: string; tag: string; kind: string; target: string; title: string | null; body: string | null; created_at: string; seen_at: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
      event_plans: {
        Row: { user_id: string; event_id: string; created_at: string }
        Insert: { user_id: string; event_id: string }
        Update: never
        Relationships: []
      }
      event_invites: {
        Row: EventInviteRow
        Insert: never
        Update: never
        Relationships: []
      }
      blocks: {
        Row: { blocker_id: string; blocked_id: string; created_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: Record<never, never>
    Functions: {
      find_profile_by_username: {
        Args: { p_username: string }
        Returns: PublicProfileRow[]
      }
      is_username_available: {
        Args: { p_username: string }
        Returns: boolean
      }
      mark_notifications_seen: {
        Args: { p_target: string | null }
        Returns: number
      }
      complete_onboarding: {
        Args: { p_display_name: string; p_username: string; p_bio?: string | null }
        Returns: ProfileRow
      }
      create_friend_invite: {
        Args: never
        Returns: string
      }
      send_friend_request: {
        Args: { p_username: string; p_invite_token?: string | null }
        Returns: SendFriendRequestResult
      }
      accept_friend_request: {
        Args: { p_friendship_id: string; p_allow_auto_search?: boolean | null }
        Returns: undefined
      }
      decline_friend_request: {
        Args: { p_friendship_id: string }
        Returns: undefined
      }
      remove_friend: {
        Args: { p_friend_id: string }
        Returns: undefined
      }
      block_user: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      unblock_user: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      set_friend_auto_search: {
        Args: { p_friend_id: string; p_allow: boolean }
        Returns: undefined
      }
      list_my_friends: {
        Args: never
        Returns: MyFriendRow[]
      }
      create_search: {
        Args: { p_target_id: string }
        Returns: SearchSessionRow
      }
      accept_search: {
        Args: { p_session_id: string }
        Returns: SearchSessionRow
      }
      refuse_search: {
        Args: { p_session_id: string }
        Returns: SearchSessionRow
      }
      end_search: {
        Args: { p_session_id: string }
        Returns: SearchSessionRow
      }
      mark_found: {
        Args: { p_session_id: string }
        Returns: SearchSessionRow
      }
      extend_session: {
        Args: { p_session_id: string }
        Returns: { status: 'extended' | 'requested'; minutes: number; session: SearchSessionRow }
      }
      respond_extension: {
        Args: { p_session_id: string; p_accept: boolean }
        Returns: SearchSessionRow
      }
      send_test_notification: {
        Args: never
        Returns: undefined
      }
      events_near: {
        Args: {
          p_lat: number
          p_lng: number
          p_radius_m?: number
          p_from?: string
          p_to?: string
          p_category?: EventCategory | null
          p_limit?: number
        }
        Returns: EventNearRow[]
      }
      events_at_my_places: {
        Args: { p_from?: string; p_to?: string; p_radius_m?: number; p_limit?: number }
        Returns: EventAtPlaceRow[]
      }
      track_sponsored: {
        Args: { p_event_id: string; p_kind: 'view' | 'click' | 'go' | 'invite' }
        Returns: undefined
      }
      report_event: {
        Args: { p_event_id: string; p_reason: 'fake' | 'misleading' | 'offensive' | 'cancelled' | 'other'; p_details?: string | null }
        Returns: undefined
      }
      invite_to_event: {
        Args: { p_event_id: string; p_friend_ids: string[] }
        Returns: number
      }
      respond_event_invite: {
        Args: { p_invite_id: string; p_going: boolean }
        Returns: EventInviteRow
      }
      /** Réservée à l'Edge Function « route » (participant d’une session active, 60 calculs / h). */
      route_access: {
        Args: { p_session_id: string; p_consume?: boolean }
        Returns: boolean
      }
      /** Signaler un compte (10 par jour). */
      report_user: {
        Args: { p_user_id: string; p_reason: ReportReason; p_details?: string | null; p_place_id?: string | null }
        Returns: undefined
      }
      /** Ajoute un trajet guidé (mètres, plafonné) aux statistiques. */
      add_guided_trip: {
        Args: { p_meters: number }
        Returns: undefined
      }
      /** Lieu partagé → copie dans mon carnet (sans photo) et retrait du partage, une seule fois. */
      save_shared_place: {
        Args: { p_place_id: string }
        Returns: string
      }
      /** +1 visite, au plus une fois par heure et par lieu (propriétaire). */
      record_visit: {
        Args: { p_place_id: string }
        Returns: { counted: boolean; visits_count: number; last_visited_at: string }[]
      }
      /** Réservée à l'Edge Function « route » : itinéraire vers un lieu (ou nommer un nouveau fanion). */
      place_route_access: {
        Args: { p_place_id: string | null; p_consume?: boolean }
        Returns: boolean
      }
      register_push_subscription: {
        Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_user_agent?: string | null }
        Returns: undefined
      }
      unregister_push_subscription: {
        Args: { p_endpoint: string }
        Returns: undefined
      }
      delete_my_account: {
        Args: never
        Returns: undefined
      }
    }
    Enums: {
      friendship_status: FriendshipStatus
      search_status: SearchStatus
    }
    CompositeTypes: Record<never, never>
  }
}
