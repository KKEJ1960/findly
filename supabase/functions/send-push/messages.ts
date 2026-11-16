// =============================================================================
// Findly — Quelles notifications envoyer, à qui et quand (logique pure)
// =============================================================================
// Aucune dépendance : importé par index.ts (Edge Function, Deno) et testé par
// scripts/e2e-test.mjs (Node).
// =============================================================================

export type SearchStatus = "pending" | "active" | "refused" | "cancelled" | "ended" | "expired";

export interface SearchSession {
  id: string;
  requester_id: string;
  target_id: string;
  status: SearchStatus;
  created_at: string;
  expires_at: string;
  ended_by: string | null;
  found_at?: string | null;
  extended_minutes?: number;
  extended_by?: string | null;
  extension_requested_by?: string | null;
  reminder_sent_at?: string | null;
}

export interface Friendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
}

/** Partage d'un lieu (envoyé par private.enqueue_place_share_push : aucune coordonnée). */
export interface PlaceShare {
  place_id: string;
  shared_with: string;
  owner_id: string;
  place_name: string;
}

/** Invitation « Viens avec moi » (private.enqueue_event_invite_push). */
export interface EventInvite {
  id: string;
  event_id: string;
  from_id: string;
  to_id: string;
  status: "pending" | "going" | "declined";
  title: string;
  starts_at: string;
}

/** Événement près d'un de mes fanions (private.notify_place_events). */
export interface EventMatch {
  user_id: string;
  event_id: string;
  place_id: string;
  place_name: string;
  title: string;
  starts_at: string;
  /** Annonce payée par une entreprise (Findly Pro) : toujours signalée comme telle. */
  sponsored?: boolean;
}

export type WebhookPayload =
  | { type: "INSERT"; table: "place_shares"; record: PlaceShare; old_record: null }
  | { type: "INSERT" | "UPDATE"; table: "event_invites"; record: EventInvite; old_record: null }
  | { type: "INSERT"; table: "event_matches"; record: EventMatch; old_record: null }
  | { type: "INSERT" | "UPDATE"; table: "search_sessions"; record: SearchSession; old_record: SearchSession | null }
  | { type: "INSERT" | "UPDATE"; table: "friendships"; record: Friendship; old_record: Friendship | null }
  | { type: "TEST"; table: "test"; record: { user_id: string }; old_record: null };

/** Réglage qui autorise (ou non) une notification ; `always` : garde-fou, toujours envoyée. */
export type NotifySetting = "notify_friend_requests" | "notify_searches" | "notify_accepted" | "notify_events" | "always";

export type RecipientSettings = Partial<Record<Exclude<NotifySetting, "always">, boolean>>;

export interface PushMessage {
  recipientId: string;
  setting: NotifySetting;
  title: string;
  body: string;
  tag: string;
  url: string;
  ttl: number; // secondes pendant lesquelles le service push garde le message
  urgency: "very-low" | "low" | "normal" | "high";
  requireInteraction?: boolean;
  actions?: { action: string; title: string }[];
  data: Record<string, string>;
}

/** Premier mot du nom affiché. */
export function firstName(displayName: string | undefined, fallback: string): string {
  return displayName?.trim().split(/\s+/)[0] || fallback;
}

/** Les ids dont on a besoin du prénom pour construire les messages. */
export function peopleInvolved(payload: WebhookPayload): string[] {
  if (payload.table === "test") return [payload.record.user_id];
  if (payload.table === "place_shares") return [payload.record.owner_id, payload.record.shared_with];
  if (payload.table === "event_invites") return [payload.record.from_id, payload.record.to_id];
  if (payload.table === "event_matches") return [payload.record.user_id];
  return payload.table === "search_sessions"
    ? [payload.record.requester_id, payload.record.target_id]
    : [payload.record.requester_id, payload.record.addressee_id];
}

function sessionMinutes(s: SearchSession): number {
  return Math.max(1, Math.round((Date.parse(s.expires_at) - Date.parse(s.created_at)) / 60_000));
}

function searchMessages(
  type: "INSERT" | "UPDATE",
  s: SearchSession,
  old: SearchSession | null,
  names: Map<string, string>,
): PushMessage[] {
  const requester = firstName(names.get(s.requester_id), "Un pote");
  const target = firstName(names.get(s.target_id), "Ton pote");
  // Même tag pour toute la vie d'une recherche : chaque notification remplace la précédente.
  const tag = `search-${s.id}`;
  const data = { type: "search", sessionId: s.id, status: s.status };

  if (type === "INSERT") {
    if (s.status === "active") {
      // Recherche automatique : la cible est visible tout de suite. Garde-fou :
      // cette notification part TOUJOURS, quels que soient ses réglages.
      return [{
        recipientId: s.target_id,
        setting: "always",
        title: `${requester} te cherche`,
        body: `Tu es visible ${sessionMinutes(s)} min. Tu peux arrêter à tout moment.`,
        tag,
        // /demande/:id affiche « Tu es visible pour … », le compte à rebours et « Arrêter ».
        url: `/demande/${s.id}`,
        ttl: 5 * 60,
        urgency: "high",
        requireInteraction: true,
        actions: [{ action: "stop", title: "Arrêter" }],
        data,
      }];
    }
    if (s.status === "pending") {
      return [{
        recipientId: s.target_id,
        setting: "notify_searches",
        title: `${requester} veut te retrouver`,
        body: "Accepter de partager ta position ?",
        tag,
        url: `/demande/${s.id}`,
        ttl: 5 * 60,
        urgency: "high",
        requireInteraction: true,
        actions: [
          { action: "accept", title: "Accepter" },
          { action: "refuse", title: "Refuser" },
        ],
        data,
      }];
    }
    return [];
  }

  if (!old) return [];
  if (old.status === s.status) return s.status === "active" ? sessionEventMessages(s, old, names, tag, data) : [];
  const base = { tag, url: `/recherche/${s.id}`, data };

  switch (s.status) {
    case "active":
      return [{
        ...base,
        recipientId: s.requester_id,
        setting: "notify_accepted",
        title: "C'est parti !",
        body: `${target} a accepté. Ouvre Findly pour vous retrouver.`,
        ttl: 10 * 60,
        urgency: "high",
      }];

    case "refused":
      // Pas de notification pour un refus.
      return [];

    case "cancelled":
      // Remplace la notification « … te cherche » restée chez la personne cherchée.
      return [{
        ...base,
        recipientId: s.target_id,
        setting: "notify_searches",
        title: "Recherche annulée",
        body: `${requester} a annulé sa recherche.`,
        ttl: 60 * 60,
        urgency: "low",
      }];

    case "ended": {
      if (s.found_at) return []; // « On s'est retrouvés » : rien à annoncer.
      const endedBy = s.ended_by === s.requester_id ? requester : target;
      return [s.requester_id, s.target_id]
        .filter((id) => id !== s.ended_by)
        .map((recipientId) => ({
          ...base,
          recipientId,
          setting: "notify_searches" as const,
          title: "Recherche terminée",
          body: `${endedBy} a arrêté le partage de position.`,
          ttl: 60 * 60,
          urgency: "normal" as const,
        }));
    }

    case "expired":
      if (old.status === "pending") {
        return [{
          ...base,
          recipientId: s.requester_id,
          setting: "notify_searches",
          title: "Pas de réponse",
          body: `${target} n'a pas répondu à ta demande.`,
          ttl: 60 * 60,
          urgency: "normal",
        }];
      }
      return [s.requester_id, s.target_id].map((recipientId) => ({
        ...base,
        recipientId,
        setting: "notify_searches" as const,
        title: "Recherche terminée",
        body: "Le partage de position s'est arrêté (durée maximale atteinte).",
        ttl: 60 * 60,
        urgency: "normal" as const,
      }));

    default:
      return [];
  }
}

/**
 * Pendant une recherche active (statut inchangé) : demande de prolongation,
 * prolongation accordée, rappel 5 min avant la fin.
 */
function sessionEventMessages(
  s: SearchSession,
  old: SearchSession,
  names: Map<string, string>,
  tag: string,
  data: Record<string, string>,
): PushMessage[] {
  const name = (id: string | null | undefined) => firstName(names.get(id ?? ""), "Ton pote");
  const other = (id: string) => (id === s.requester_id ? s.target_id : s.requester_id);
  const url = `/recherche/${s.id}?prolonger=1`;
  const added = (s.extended_minutes ?? 0) - (old.extended_minutes ?? 0);

  if (added > 0) {
    if (old.extension_requested_by) {
      // Demande acceptée : on prévient celui qui avait demandé.
      return [{
        recipientId: old.extension_requested_by,
        setting: "notify_accepted",
        title: "Prolongation acceptée",
        body: `${name(other(old.extension_requested_by))} partage sa position ${added} min de plus.`,
        tag, url: `/recherche/${s.id}`, ttl: 10 * 60, urgency: "high", data,
      }];
    }
    // Prolongation directe (autorisation « sans demander ») : l'autre est TOUJOURS prévenu.
    const by = s.extended_by ?? s.requester_id;
    return [s.requester_id, s.target_id].map((recipientId) => ({
      recipientId,
      setting: "always" as const,
      title: "Recherche prolongée",
      body: recipientId === by ? `Ta recherche continue ${added} min de plus.` : `${name(by)} a prolongé la recherche de ${added} min. Tu peux arrêter à tout moment.`,
      tag, url: `/recherche/${s.id}`, ttl: 10 * 60, urgency: "high" as const, data,
    }));
  }

  if (s.extension_requested_by && s.extension_requested_by !== old.extension_requested_by) {
    return [{
      recipientId: other(s.extension_requested_by),
      setting: "notify_searches",
      title: `${name(s.extension_requested_by)} veut prolonger`,
      body: "Continuer à partager vos positions ?",
      tag, url, ttl: 10 * 60, urgency: "high", requireInteraction: true,
      actions: [
        { action: "accept", title: "Accepter" },
        { action: "refuse", title: "Refuser" },
      ],
      data,
    }];
  }

  if (!old.reminder_sent_at && s.reminder_sent_at) {
    return [s.requester_id, s.target_id].map((recipientId) => ({
      recipientId,
      setting: "notify_searches" as const,
      title: `Plus que 5 min avec ${name(other(recipientId))}`,
      body: "Touche pour prolonger la recherche.",
      tag, url, ttl: 5 * 60, urgency: "high" as const, data,
    }));
  }
  return [];
}

function friendshipMessages(
  type: "INSERT" | "UPDATE",
  f: Friendship,
  old: Friendship | null,
  names: Map<string, string>,
): PushMessage[] {
  const data = { type: "friendship", friendshipId: f.id, status: f.status };

  if (type === "INSERT" && f.status === "pending") {
    return [{
      recipientId: f.addressee_id,
      setting: "notify_friend_requests",
      title: "Nouvelle demande d'ami",
      body: `${firstName(names.get(f.requester_id), "Quelqu'un")} veut être ton pote`,
      tag: `friend-${f.id}`,
      url: "/amis/demandes",
      ttl: 24 * 60 * 60,
      urgency: "normal",
      data,
    }];
  }

  if (type === "UPDATE" && old?.status === "pending" && f.status === "accepted") {
    return [{
      recipientId: f.requester_id,
      setting: "notify_accepted",
      title: "Nouveau pote",
      body: `${firstName(names.get(f.addressee_id), "Ton pote")} a accepté ta demande`,
      tag: `friend-${f.id}`,
      url: "/amis",
      ttl: 24 * 60 * 60,
      urgency: "normal",
      data,
    }];
  }

  // Aucune notification pour un refus ou une suppression.
  return [];
}

/** « ce soir 20:30 », « demain 14:00 », « samedi 10:00 » (heure de Paris). */
export function whenText(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const tz = "Europe/Paris";
  const day = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: tz });
  const time = date.toLocaleTimeString("fr-FR", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  if (day(date) === day(now)) {
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(date));
    return `${hour >= 18 ? "ce soir" : "aujourd'hui"} ${time}`;
  }
  if (day(date) === day(new Date(now.getTime() + 86_400_000))) return `demain ${time}`;
  return `${date.toLocaleDateString("fr-FR", { timeZone: tz, weekday: "long", day: "numeric", month: "short" })} ${time}`;
}

function eventInviteMessages(type: "INSERT" | "UPDATE", invite: EventInvite, names: Map<string, string>): PushMessage[] {
  const from = firstName(names.get(invite.from_id), "Un pote");
  const to = firstName(names.get(invite.to_id), "Ton pote");
  const data = { type: "event_invite", eventId: invite.event_id, inviteId: invite.id };
  if (type === "INSERT") {
    return [{
      recipientId: invite.to_id,
      setting: "notify_friend_requests",
      title: `${from} te propose une sortie`,
      body: `${invite.title} · ${whenText(invite.starts_at)}. Tu viens ?`,
      tag: `event-invite-${invite.id}`,
      url: `/sortir/${invite.event_id}?invitation=${invite.id}`,
      ttl: 24 * 60 * 60,
      urgency: "normal",
      actions: [{ action: "open", title: "Voir" }],
      data,
    }];
  }
  if (invite.status === "going") {
    return [{
      recipientId: invite.from_id,
      setting: "notify_accepted",
      title: `${to} vient avec toi !`,
      body: `${invite.title} · ${whenText(invite.starts_at)}`,
      tag: `event-invite-${invite.id}`,
      url: `/sortir/${invite.event_id}`,
      ttl: 24 * 60 * 60,
      urgency: "normal",
      data,
    }];
  }
  // Un refus ne dérange personne.
  return [];
}

/** Messages à envoyer pour un événement de la base (avant filtrage par les réglages). */
export function buildMessages(payload: WebhookPayload, names: Map<string, string>): PushMessage[] {
  if (payload.table === "test") {
    return [{
      recipientId: payload.record.user_id,
      setting: "always",
      title: "Notification de test",
      body: "Si tu lis ceci, les notifications de Findly marchent sur cet appareil.",
      tag: `test-${Date.now()}`,
      url: "/parametres",
      ttl: 10 * 60,
      urgency: "high",
      data: { type: "test" },
    }];
  }
  if (payload.table === "place_shares") {
    const share = payload.record;
    // Réglage « Demandes d'ami » : tout ce qui vient d'un pote, hors recherches.
    return [{
      recipientId: share.shared_with,
      setting: "notify_friend_requests",
      title: "Nouveau lieu partagé",
      body: `${firstName(names.get(share.owner_id), "Un pote")} t'a partagé un lieu : ${share.place_name}`,
      tag: `place-${share.place_id}`,
      url: `/lieux/${share.place_id}`,
      ttl: 24 * 60 * 60,
      urgency: "normal",
      data: { type: "place_share", placeId: share.place_id },
    }];
  }
  if (payload.table === "event_invites") return eventInviteMessages(payload.type, payload.record, names);
  if (payload.table === "event_matches") {
    const m = payload.record;
    return [{
      recipientId: m.user_id,
      setting: "notify_events",
      title: m.sponsored ? `Sponsorisé · près de ${m.place_name}` : `Ça bouge à ${m.place_name}`,
      body: `${m.title} · ${whenText(m.starts_at)}`,
      tag: `event-${m.event_id}`,
      url: `/sortir/${m.event_id}`,
      ttl: 12 * 60 * 60,
      urgency: "low",
      data: { type: m.sponsored ? "event_sponsored" : "event_match", eventId: m.event_id, placeId: m.place_id },
    }];
  }
  return payload.table === "search_sessions"
    ? searchMessages(payload.type, payload.record, payload.old_record, names)
    : friendshipMessages(payload.type, payload.record, payload.old_record, names);
}

/** Le destinataire veut-il ce message ? Les garde-fous (`always`) passent toujours. */
export function shouldSend(message: PushMessage, settings: RecipientSettings | null | undefined): boolean {
  if (message.setting === "always") return true;
  return settings?.[message.setting] ?? true;
}
