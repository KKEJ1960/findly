// =============================================================================
// Findly — Edge Function des notifications push (Web Push)
// =============================================================================
// Appelée UNIQUEMENT par la base de données (trigger private.enqueue_push via
// pg_net), authentifiée par l'en-tête `x-webhook-secret`.
//
// Deux fichiers à déployer ensemble : index.ts (ce fichier) et messages.ts
// (quels messages envoyer, à qui ; logique pure, testée par scripts/e2e-test.mjs).
//
// Réglages du destinataire (user_settings.notify_*) respectés, SAUF le garde-fou
// « … te cherche, tu es visible » (recherche automatique) qui part toujours.
//
// Secrets requis :
//   PUSH_WEBHOOK_SECRET  même valeur que le secret Vault `push_webhook_secret`
//   VAPID_PUBLIC_KEY     \  générées avec : npx web-push generate-vapid-keys
//   VAPID_PRIVATE_KEY    /
//   VAPID_SUBJECT        ex. mailto:contact@exemple.fr
// SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement.
//
// Le payload envoyé au service worker est un JSON :
//   { title, body, tag, url, requireInteraction, actions?, data: { type, sessionId?, friendshipId?, placeId? } }
// =============================================================================

import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  buildMessages,
  peopleInvolved,
  type PushMessage,
  type RecipientSettings,
  shouldSend,
  type WebhookPayload,
} from "./messages.ts";

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

// Les clés copiées depuis un terminal embarquent souvent espaces, retours à la ligne,
// guillemets ou « = » de fin : on les retire, puis on vérifie l'alphabet base64url.
function requireVapidKey(name: string, expectedLength: number): string {
  const key = requireEnv(name).replace(/[\s"'=]/g, "");
  const invalid = [...new Set(key.replace(/[A-Za-z0-9_-]/g, ""))];
  if (invalid.length || key.length !== expectedLength) {
    throw new Error(
      `${name} invalide : ${key.length} caractères (attendu ${expectedLength})` +
        (invalid.length ? `, caractères interdits : ${JSON.stringify(invalid.join(""))}` : ""),
    );
  }
  return key;
}

const WEBHOOK_SECRET = requireEnv("PUSH_WEBHOOK_SECRET").trim();

webpush.setVapidDetails(
  requireEnv("VAPID_SUBJECT").trim(),
  requireVapidKey("VAPID_PUBLIC_KEY", 87),
  requireVapidKey("VAPID_PRIVATE_KEY", 43),
);

const supabase = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Comparaison à temps constant pour ne pas révéler le secret par mesure de durée.
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function getNames(ids: string[]): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("profiles").select("id, display_name").in("id", ids);
  if (error) throw error;
  return new Map((data ?? []).map((p) => [p.id as string, p.display_name as string]));
}

async function getSettings(ids: string[]): Promise<Map<string, RecipientSettings>> {
  const { data, error } = await supabase
    .from("user_settings")
    .select("user_id, notify_friend_requests, notify_searches, notify_accepted, notify_events")
    .in("user_id", ids);
  if (error) throw error;
  return new Map((data ?? []).map((s) => [s.user_id as string, s as RecipientSettings]));
}

// Envoie un message à tous les appareils du destinataire. Retourne le nombre d'envois réussis.
async function sendToUser(msg: PushMessage): Promise<number> {
  const { data: subs, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", msg.recipientId);
  if (error) throw error;
  if (!subs?.length) return 0;

  const payload = JSON.stringify({
    title: msg.title,
    body: msg.body,
    tag: msg.tag,
    url: msg.url,
    requireInteraction: msg.requireInteraction ?? false,
    actions: msg.actions,
    data: msg.data,
  });

  const results = await Promise.all(subs.map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { TTL: msg.ttl, urgency: msg.urgency },
      );
      await supabase.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", sub.id);
      return true;
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        // Abonnement expiré ou révoqué par le navigateur : on le supprime.
        await supabase.from("push_subscriptions").delete().eq("id", sub.id);
      } else {
        console.error(`Échec de l'envoi push (${statusCode ?? "?"}) vers ${sub.endpoint}`, err);
      }
      return false;
    }
  }));

  return results.filter(Boolean).length;
}


Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (!safeEqual(req.headers.get("x-webhook-secret") ?? "", WEBHOOK_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }

  let payload: WebhookPayload;
  try {
    payload = await req.json();
  } catch {
    return new Response("Bad Request", { status: 400 });
  }
  if (!["search_sessions", "friendships", "place_shares", "event_invites", "event_matches", "test"].includes(payload.table)) {
    return Response.json({ messages: 0, delivered: 0 });
  }

  try {
    const ids = peopleInvolved(payload);
    const [names, settings] = await Promise.all([getNames(ids), getSettings(ids)]);
    const messages = buildMessages(payload, names).filter((m) => shouldSend(m, settings.get(m.recipientId)));
    const sent = await Promise.all(messages.map(sendToUser));
    return Response.json({ messages: messages.length, delivered: sent.reduce((a, b) => a + b, 0) });
  } catch (err) {
    console.error("send-push:", err);
    return new Response("Internal Server Error", { status: 500 });
  }
});
