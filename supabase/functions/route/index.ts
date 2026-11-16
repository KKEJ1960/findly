// =============================================================================
// Findly — Edge Function « route » : itinéraires et nom de ville
// =============================================================================
// Appelée par l'app (supabase.functions.invoke('route')) avec le jeton de l'utilisateur.
//
//   { action: 'route', sessionId | placeId | eventId, from: {lat,lng}, to: {lat,lng}, mode: 'walk'|'bike'|'car'|'transit' }
//   { action: 'reverse', sessionId, point: {lat,lng} }                 → ville (longue distance)
//   { action: 'reverse', detail: 'place', point: {lat,lng} }           → nom proposé pour un fanion
//   { action: 'departures', sessionId | placeId | eventId, stopId, lineId?, direction? }
//                                         → prochains passages (temps réel) à l'arrêt de montée
//
// Sécurité :
//   - l'appelant doit être un compte complet ET participant d'une session ACTIVE
//     (public.route_access), OU propriétaire / destinataire du lieu (public.place_route_access),
//     appelées avec SON jeton : la RLS et les règles SQL s'appliquent ;
//   - 60 calculs réels par heure et par utilisateur (les réponses en cache ne comptent pas) ;
//   - cache mémoire de 60 s ;
//   - AUCUNE coordonnée dans les journaux (seulement des codes d'erreur et des statuts HTTP) ;
//   - les clés ORS_API_KEY et PRIM_API_KEY restent ici (secrets Supabase), jamais dans l'app.
//
// Deux fichiers à déployer ensemble : index.ts (ce fichier) et logic.ts.
// SUPABASE_URL et SUPABASE_ANON_KEY sont fournis automatiquement.
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  cacheKey,
  isInIleDeFrance,
  ORS_PROFILE,
  parseOrsDirections,
  parsePrimJourneys,
  parseRequest,
  parseReverse,
  parseReversePlace,
  parsePrimDepartures,
  type RouteAccess,
  type RouteRequest,
} from "./logic.ts";

function requireEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SUPABASE_ANON_KEY = requireEnv("SUPABASE_ANON_KEY");
const ORS_API_KEY = requireEnv("ORS_API_KEY");
const PRIM_API_KEY = requireEnv("PRIM_API_KEY");

const ORS_BASE = "https://api.openrouteservice.org";
const PRIM_BASE = "https://prim.iledefrance-mobilites.fr/marketplace/v2/navitia";
const PRIM_JOURNEYS = `${PRIM_BASE}/journeys`;
/** Prochains passages : gardés 20 s (temps réel, sans submerger le service). */
const DEPARTURES_TTL_MS = 20_000;
const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 500;
const PROVIDER_TIMEOUT_MS = 12_000;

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

// ------------------------------------------------------------------ Cache mémoire (par instance)
const cache = new Map<string, { at: number; value: unknown }>();

function cached(key: string, ttl = CACHE_TTL_MS): unknown | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > ttl) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}

function remember(key: string, value: unknown) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), value });
}

// ------------------------------------------------------------------ Fournisseurs
async function fetchJson(url: string, init: RequestInit, provider: string): Promise<unknown> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
  if (response.ok) return response.json();
  // Statut seulement : la réponse peut contenir les coordonnées demandées.
  console.error(`[route] ${provider} a répondu ${response.status}`);
  await response.body?.cancel();
  if (response.status === 429 || response.status === 403) throw new Failure(503, "provider_quota");
  // ORS : 400/404 = itinéraire impossible ou trop long pour ce mode.
  if (response.status === 400 || response.status === 404) throw new Failure(422, "route_unavailable");
  throw new Failure(502, "provider_error");
}

async function compute(req: RouteRequest): Promise<unknown> {
  if (req.action === "departures") {
    // Navitia : /lines/{ligne}/stop_points/{arrêt}/departures (temps réel si le réseau le fournit).
    const path = req.lineId ? `lines/${encodeURIComponent(req.lineId)}/stop_points/${encodeURIComponent(req.stopId)}` : `stop_points/${encodeURIComponent(req.stopId)}`;
    const json = await fetchJson(`${PRIM_BASE}/${path}/departures?data_freshness=realtime&count=12&duration=10800`, { headers: { apiKey: PRIM_API_KEY, Accept: "application/json" } }, "prim-departures");
    return { departures: parsePrimDepartures(json, req.direction) };
  }

  if (req.action === "reverse") {
    const place = req.detail === "place";
    const params = new URLSearchParams({
      "point.lat": String(req.point.lat),
      "point.lon": String(req.point.lng),
      size: "1",
      layers: place ? "venue,address,street,neighbourhood,locality" : "locality,localadmin,county,region,country",
    });
    const json = await fetchJson(`${ORS_BASE}/geocode/reverse?${params}`, { headers: { Authorization: ORS_API_KEY } }, "ors-reverse");
    return place ? parseReversePlace(json) : parseReverse(json);
  }

  if (req.mode === "transit") {
    // Transports : uniquement si les DEUX positions sont en Île-de-France.
    if (!isInIleDeFrance(req.from) || !isInIleDeFrance(req.to)) throw new Failure(422, "transit_outside_idf");
    // data_freshness=realtime : heures réelles (retards, suppressions) quand le réseau les publie.
    const url = `${PRIM_JOURNEYS}?from=${req.from.lng};${req.from.lat}&to=${req.to.lng};${req.to.lat}&count=4&data_freshness=realtime`;
    const headers = { apiKey: PRIM_API_KEY, Accept: "application/json" };
    // _access_points : les entrées des gares et stations (« Accès 2 - rue X ») dans le chemin à pied.
    // Si le réseau refuse ce réglage, on redemande sans (le trajet compte plus que l'entrée).
    let json: unknown;
    try {
      json = await fetchJson(`${url}&_access_points=true`, { headers }, "prim");
    } catch (err) {
      if (!(err instanceof Failure) || err.code !== "route_unavailable") throw err;
      json = await fetchJson(url, { headers }, "prim");
    }
    const result = parsePrimJourneys(json);
    if (!result) throw new Failure(422, "route_unavailable");
    return result;
  }

  const json = await fetchJson(
    `${ORS_BASE}/v2/directions/${ORS_PROFILE[req.mode]}/geojson`,
    {
      method: "POST",
      headers: { Authorization: ORS_API_KEY, "Content-Type": "application/json", Accept: "application/geo+json" },
      // radiuses -1 : accroche à la route la plus proche, même loin (positions arrondies « Quartier »).
      // Instructions de guidage en français (étapes, numéros de sortie des ronds-points).
      body: JSON.stringify({
        coordinates: [[req.from.lng, req.from.lat], [req.to.lng, req.to.lat]],
        radiuses: [-1, -1],
        instructions: true,
        language: "fr",
      }),
    },
    "ors-directions",
  );
  const result = parseOrsDirections(json, req.mode);
  if (!result) throw new Failure(422, "route_unavailable");
  return result;
}

// ------------------------------------------------------------------ Accès (avec le jeton de l'appelant)
async function checkAccess(authorization: string, access: RouteAccess, consume: boolean) {
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = "sessionId" in access
    ? await supabase.rpc("route_access", { p_session_id: access.sessionId, p_consume: consume })
    : "eventId" in access
      // Une sortie de « Sortir » : on y va sans en faire un fanion.
      ? await supabase.rpc("event_route_access", { p_event_id: access.eventId, p_consume: consume })
      : await supabase.rpc("place_route_access", { p_place_id: access.placeId, p_consume: consume });
  if (!error) return;
  if (error.message === "rate_limited") throw new Failure(429, "rate_limited");
  if (error.message === "search_not_active") throw new Failure(403, "search_not_active");
  if (error.message === "place_not_found" || error.message === "event_not_found") throw new Failure(403, "place_not_found");
  // Coupé depuis l'administration (quota gratuit presque atteint).
  if (error.message === "feature_disabled") throw new Failure(503, "feature_disabled");
  if (error.message === "not_authenticated" || error.message === "account_required") throw new Failure(401, error.message);
  console.error(`[route] route_access : ${error.code ?? "erreur"}`);
  throw new Failure(403, "forbidden");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "method_not_allowed" });

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply(401, { error: "not_authenticated" });

  let req: RouteRequest | null = null;
  try {
    req = parseRequest(await request.json());
  } catch {
    req = null;
  }
  if (!req) return reply(400, { error: "invalid_request" });

  try {
    await checkAccess(authorization, req.access, false);
    const key = cacheKey(req);

    // Prochains passages : ne comptent pas dans les 60 itinéraires / h (cache de 20 s par arrêt).
    if (req.action === "departures") {
      const hit = cached(key, DEPARTURES_TTL_MS);
      if (hit !== undefined) return reply(200, { ...(hit as object), cached: true });
      const value = await compute(req);
      remember(key, value);
      return reply(200, value);
    }

    const hit = cached(key);
    if (hit !== undefined) return reply(200, { ...(hit as object), cached: true });

    await checkAccess(authorization, req.access, true); // compte dans la limite de 60 / h
    const value = await compute(req);
    remember(key, value);
    return reply(200, value);
  } catch (err) {
    if (err instanceof Failure) return reply(err.status, { error: err.code });
    if (err instanceof Error && err.name === "TimeoutError") return reply(504, { error: "provider_timeout" });
    console.error(`[route] erreur interne : ${err instanceof Error ? err.name : "inconnue"}`);
    return reply(500, { error: "internal_error" });
  }
});
