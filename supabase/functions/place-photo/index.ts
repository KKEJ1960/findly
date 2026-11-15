// =============================================================================
// Findly — Edge Function « place-photo » : photos des lieux chez Cloudinary
// =============================================================================
// Appelée par l'app (supabase.functions.invoke('place-photo')) avec le jeton de l'utilisateur :
//   { action: 'sign-upload', placeId }   → signature d'envoi direct vers Cloudinary
//                                          (propriétaire seulement, 30 envois / jour)
//   { action: 'sign-view', placeIds[] }  → URL signées : miniature, affichage, original
//                                          (propriétaire OU destinataire d'un partage)
//   { action: 'usage' }                  → nombre et poids de MES photos
// Appelée par la base (trigger places_photo_delete, en-tête x-webhook-secret) :
//   { action: 'delete', publicId }       → supprime le fichier chez Cloudinary
//
// Sécurité :
//   - CLOUDINARY_API_SECRET ne quitte jamais cette fonction (ni l'app, ni le code commité) ;
//   - les droits sont vérifiés par la base, avec le jeton de l'appelant (RLS et règles SQL) ;
//   - les photos sont de type « authenticated » : sans URL signée, Cloudinary refuse de les servir ;
//   - aucun identifiant de photo ni coordonnée dans les journaux.
//
// Deux fichiers à déployer ensemble : index.ts (ce fichier) et logic.ts.
// Secrets : CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, PUSH_WEBHOOK_SECRET.
// SUPABASE_URL et SUPABASE_ANON_KEY sont fournis automatiquement.
// verify_jwt = false (config.toml) : le jeton est vérifié ici, et « delete » vient de la base.
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import { copySignature, MAX_BYTES, parseRequest, photoPublicId, signedDeliveryUrl, signParams, uploadSignature, viewUrls } from "./logic.ts";

function requireEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SUPABASE_ANON_KEY = requireEnv("SUPABASE_ANON_KEY");
const CLOUD_NAME = requireEnv("CLOUDINARY_CLOUD_NAME");
const API_KEY = requireEnv("CLOUDINARY_API_KEY");
const API_SECRET = requireEnv("CLOUDINARY_API_SECRET");
const WEBHOOK_SECRET = requireEnv("PUSH_WEBHOOK_SECRET");
const API_BASE = `https://api.cloudinary.com/v1_1/${CLOUD_NAME}`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

class Failure extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function userClient(authorization: string) {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function mapRpcError(error: { message: string; code?: string }): never {
  if (error.message === "rate_limited") throw new Failure(429, "rate_limited");
  if (error.message === "place_not_found") throw new Failure(403, "place_not_found");
  if (error.message === "feature_disabled") throw new Failure(503, "feature_disabled");
  if (error.message === "not_authenticated" || error.message === "account_required") throw new Failure(401, error.message);
  console.error(`[place-photo] rpc : ${error.code ?? "erreur"}`);
  throw new Failure(403, "forbidden");
}

// ------------------------------------------------------------------ Actions
async function signUpload(authorization: string, placeId: string) {
  const { data: ownerId, error } = await userClient(authorization).rpc("place_photo_upload_access", { p_place_id: placeId });
  if (error) mapRpcError(error);
  const publicId = photoPublicId(String(ownerId), placeId);
  const params = await uploadSignature(publicId, API_KEY, API_SECRET);
  return { uploadUrl: `${API_BASE}/image/upload`, maxBytes: MAX_BYTES, publicId, params };
}

async function signView(authorization: string, placeIds: string[]) {
  const { data, error } = await userClient(authorization).rpc("place_photos_visible", { p_place_ids: placeIds });
  if (error) mapRpcError(error);
  const photos: Record<string, { thumb: string; display: string; original: string }> = {};
  for (const row of (data ?? []) as { place_id: string; photo_public_id: string }[]) {
    photos[row.place_id] = await viewUrls(CLOUD_NAME, row.photo_public_id, API_SECRET);
  }
  return { photos };
}

async function usage(authorization: string) {
  const { data, error } = await userClient(authorization).auth.getUser();
  if (error || !data.user) throw new Failure(401, "not_authenticated");
  let count = 0;
  let bytes = 0;
  let cursor: string | undefined;
  // Admin API : uniquement MON dossier (findly/{mon id}/).
  do {
    const params = new URLSearchParams({ prefix: `findly/${data.user.id}/`, max_results: "500" });
    if (cursor) params.set("next_cursor", cursor);
    const response = await fetch(`${API_BASE}/resources/image/authenticated?${params}`, {
      headers: { Authorization: `Basic ${btoa(`${API_KEY}:${API_SECRET}`)}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      console.error(`[place-photo] Cloudinary (usage) a répondu ${response.status}`);
      await response.body?.cancel();
      throw new Failure(502, "provider_error");
    }
    const json = (await response.json()) as { resources?: { bytes?: number }[]; next_cursor?: string };
    for (const r of json.resources ?? []) {
      count++;
      bytes += r.bytes ?? 0;
    }
    cursor = json.next_cursor;
  } while (cursor);
  return { count, bytes };
}

async function destroy(publicId: string) {
  const params = { invalidate: "true", public_id: publicId, timestamp: Math.floor(Date.now() / 1000), type: "authenticated" };
  const body = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), api_key: API_KEY });
  body.set("signature", await signParams(params, API_SECRET));
  const response = await fetch(`${API_BASE}/image/destroy`, { method: "POST", body, signal: AbortSignal.timeout(12_000) });
  const json = (await response.json().catch(() => ({}))) as { result?: string };
  if (!response.ok) {
    console.error(`[place-photo] Cloudinary (destroy) a répondu ${response.status}`);
    throw new Failure(502, "provider_error");
  }
  return { result: json.result ?? "unknown" }; // « ok » ou « not found »
}

/**
 * « Enregistrer dans mon carnet » AVEC la photo : la base crée ma copie du lieu
 * (et retire le partage), puis la photo de l'ami est copiée dans MON dossier
 * Cloudinary. Ma copie est indépendante : si l'ami change ou supprime sa photo,
 * je garde la mienne. Si la copie de la photo échoue, le lieu est quand même enregistré.
 */
async function saveShared(authorization: string, placeId: string) {
  const client = userClient(authorization);
  // Avant l'enregistrement : le partage existe encore, la photo m'est donc visible.
  const { data: visible } = await client.rpc("place_photos_visible", { p_place_ids: [placeId] });
  const sourcePhoto = ((visible ?? []) as { photo_public_id: string }[])[0]?.photo_public_id ?? null;

  const { data: newId, error } = await client.rpc("save_shared_place", { p_place_id: placeId });
  if (error) {
    // Erreur métier (déjà enregistré, 200 lieux…) : renvoyée telle quelle à l'appli.
    return { status: 400, body: { error: error.message, details: error.details ?? null } };
  }
  if (!sourcePhoto) return { status: 200, body: { placeId: newId, photo: false } };

  try {
    const { data: me } = await client.auth.getUser();
    if (!me.user) throw new Error("utilisateur introuvable");
    const target = photoPublicId(me.user.id, String(newId));
    const params = await copySignature(target, API_KEY, API_SECRET);
    const body = new URLSearchParams(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])));
    body.set("file", await signedDeliveryUrl(CLOUD_NAME, sourcePhoto, "", API_SECRET));
    const response = await fetch(`${API_BASE}/image/upload`, { method: "POST", body, signal: AbortSignal.timeout(25_000) });
    if (!response.ok) {
      console.error(`[place-photo] Cloudinary (copie) a répondu ${response.status}`);
      await response.body?.cancel();
      return { status: 200, body: { placeId: newId, photo: false } };
    }
    await response.body?.cancel();
    const { error: updateError } = await client.from("places").update({ photo_public_id: target }).eq("id", newId);
    if (updateError) {
      console.error(`[place-photo] copie : association refusée (${updateError.code ?? "?"})`);
      return { status: 200, body: { placeId: newId, photo: false } };
    }
    return { status: 200, body: { placeId: newId, photo: true } };
  } catch (err) {
    console.error(`[place-photo] copie de la photo impossible : ${err instanceof Error ? err.name : "inconnue"}`);
    return { status: 200, body: { placeId: newId, photo: false } };
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "method_not_allowed" });

  let req = null;
  try {
    req = parseRequest(await request.json());
  } catch {
    req = null;
  }
  if (!req) return reply(400, { error: "invalid_request" });

  try {
    if (req.action === "delete") {
      // Seule la base (trigger) peut demander une suppression.
      if (!safeEqual(request.headers.get("x-webhook-secret") ?? "", WEBHOOK_SECRET)) return reply(401, { error: "unauthorized" });
      return reply(200, await destroy(req.publicId));
    }

    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return reply(401, { error: "not_authenticated" });
    if (req.action === "sign-upload") return reply(200, await signUpload(authorization, req.placeId));
    if (req.action === "sign-view") return reply(200, await signView(authorization, req.placeIds));
    if (req.action === "save-shared") {
      const result = await saveShared(authorization, req.placeId);
      return reply(result.status, result.body);
    }
    return reply(200, await usage(authorization));
  } catch (err) {
    if (err instanceof Failure) return reply(err.status, { error: err.code });
    if (err instanceof Error && err.name === "TimeoutError") return reply(504, { error: "provider_timeout" });
    console.error(`[place-photo] erreur interne : ${err instanceof Error ? err.name : "inconnue"}`);
    return reply(500, { error: "internal_error" });
  }
});
