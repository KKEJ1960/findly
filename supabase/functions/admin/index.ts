// =============================================================================
// Findly — Edge Function « admin » : l'API de l'application d'administration
// =============================================================================
// Appelée UNIQUEMENT par l'app d'administration (dossier admin/).
//   { action: 'login', login, password }  → { token, expiresAt }
//   toutes les autres actions : en-tête x-admin-token (session signée, 8 h).
//
// Sécurité :
//   - aucun compte administrateur à créer : un seul identifiant, défini dans les
//     secrets ADMIN_LOGIN et ADMIN_PASSWORD_HASH (empreinte PBKDF2, jamais le mot de passe) ;
//   - 5 échecs en 15 min par adresse → blocage temporaire ; chaque échec attend ~1 s ;
//   - les fonctions SQL admin_* ne sont exécutables qu'avec la clé de service (ici) ;
//   - aucune position ni coordonnée de lieu n'est renvoyée ; aucun secret dans les journaux.
//
// Fichiers à déployer ensemble : index.ts, auth.ts (+ ../place-photo/logic.ts et ../pro/stripe.ts, importés).
// Secrets : ADMIN_LOGIN, ADMIN_PASSWORD_HASH, ADMIN_SESSION_SECRET, CLOUDINARY_*, STRIPE_SECRET_KEY (remboursements).
// SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement.
// verify_jwt = false (config.toml) : l'authentification est faite ici.
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import { viewUrls } from "../place-photo/logic.ts";
import { stripe } from "../pro/stripe.ts";
import { checkSiret } from "../pro/siret.ts";
import { clearFailures, createSession, isLocked, recordFailure, safeEqual, verifyPassword, verifySession } from "./auth.ts";

function requireEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

const ADMIN_LOGIN = requireEnv("ADMIN_LOGIN");
const ADMIN_PASSWORD_HASH = requireEnv("ADMIN_PASSWORD_HASH");
const SESSION_SECRET = requireEnv("ADMIN_SESSION_SECRET");
const CLOUD_NAME = Deno.env.get("CLOUDINARY_CLOUD_NAME")?.trim() ?? "";
const CLOUD_KEY = Deno.env.get("CLOUDINARY_API_KEY")?.trim() ?? "";
const CLOUD_SECRET = Deno.env.get("CLOUDINARY_API_SECRET")?.trim() ?? "";
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY")?.trim() ?? "";

const db = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-admin-token, apikey, authorization, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

class Failure extends Error {
  constructor(readonly status: number, readonly code: string, readonly detail?: string) {
    super(code);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new Failure(400, "invalid_request");
  return v;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    if (error.message === "not_enough_reports") throw new Failure(409, error.message, error.details ?? undefined);
    console.error(`[admin] ${fn} : ${error.code ?? "erreur"}`);
    throw new Failure(500, "database_error");
  }
  return data as T;
}

// ------------------------------------------------------------------ Quotas des offres gratuites
async function cloudinaryUsage() {
  if (!CLOUD_NAME || !CLOUD_KEY || !CLOUD_SECRET) return null;
  try {
    const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/usage`, {
      headers: { Authorization: `Basic ${btoa(`${CLOUD_KEY}:${CLOUD_SECRET}`)}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const u = (await response.json()) as Record<string, any>;
    return {
      plan: u.plan ?? null,
      creditsUsed: u.credits?.usage ?? null,
      creditsLimit: u.credits?.limit ?? null,
      storageBytes: u.storage?.usage ?? null,
      bandwidthBytes: u.bandwidth?.usage ?? null,
      resources: u.resources ?? null,
    };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ Actions
async function handle(action: string, body: Record<string, unknown>): Promise<unknown> {
  switch (action) {
    case "overview": {
      const [overview, cloudinary] = await Promise.all([rpc<Record<string, number>>("admin_overview"), cloudinaryUsage()]);
      return { overview, cloudinary };
    }
    case "daily":
      return rpc("admin_daily", { p_days: Number(body.days) || 30 });
    case "users":
      return rpc("admin_list_users", {
        p_query: typeof body.query === "string" ? body.query.slice(0, 80) : null,
        p_limit: Number(body.limit) || 50,
        p_offset: Number(body.offset) || 0,
        // Invités (comptes anonymes d'avant l'inscription) masqués par défaut.
        p_include_guests: body.includeGuests === true,
      });
    case "reports":
      return rpc("admin_list_reports", { p_status: typeof body.status === "string" ? body.status : null });
    case "review":
      return rpc("admin_review_report", { p_report_id: uuid(body.reportId), p_valid: body.valid === true });
    case "suspend": {
      const id = uuid(body.userId);
      await rpc("admin_suspend", { p_user_id: id, p_reason: typeof body.reason === "string" ? body.reason : null });
      // Connexion bloquée aussi côté authentification (≈ 100 ans).
      const { error } = await db.auth.admin.updateUserById(id, { ban_duration: "876000h" });
      if (error) console.error("[admin] ban : échec");
      return { ok: true };
    }
    case "unsuspend": {
      const id = uuid(body.userId);
      await rpc("admin_unsuspend", { p_user_id: id });
      const { error } = await db.auth.admin.updateUserById(id, { ban_duration: "none" });
      if (error) console.error("[admin] fin du ban : échec");
      return { ok: true };
    }
    case "delete_user": {
      const id = uuid(body.userId);
      // Ferme ses recherches puis supprime le compte (lieux, photos, partages suivent en cascade).
      await db.from("search_sessions").update({ status: "ended", ended_at: new Date().toISOString() }).in("status", ["pending", "active"]).or(`requester_id.eq.${id},target_id.eq.${id}`);
      const { error } = await db.auth.admin.deleteUser(id);
      if (error) throw new Failure(500, "delete_failed");
      return { ok: true };
    }
    case "searches":
      return rpc("admin_open_searches");
    case "end_search":
      return rpc("admin_end_search", { p_session_id: uuid(body.sessionId) });
    case "reset_limits":
      return { removed: await rpc<number>("admin_reset_limits", { p_user_id: uuid(body.userId) }) };
    case "remove_photo":
      return rpc("admin_remove_photo", { p_place_id: uuid(body.placeId) });
    case "photo_url": {
      // Uniquement pour une photo signalée : on l'affiche pour juger.
      const reportId = uuid(body.reportId);
      const { data } = await db.from("reports").select("place_id, places(photo_public_id)").eq("id", reportId).maybeSingle();
      const publicId = (data as { places?: { photo_public_id?: string | null } | null } | null)?.places?.photo_public_id;
      if (!publicId || !CLOUD_SECRET) return { url: null };
      return { url: (await viewUrls(CLOUD_NAME, publicId, CLOUD_SECRET)).display };
    }
    case "config": {
      const { data, error } = await db.from("app_config").select("*").single();
      if (error) throw new Failure(500, "database_error");
      return data;
    }
    case "set_config":
      return rpc("admin_set_config", {
        p_notice_message: typeof body.noticeMessage === "string" ? body.noticeMessage : null,
        p_notice_level: body.noticeLevel === "warning" ? "warning" : "info",
        p_photos_enabled: body.photosEnabled !== false,
        p_routes_enabled: body.routesEnabled !== false,
      });
    // ---------------------------------------------------------------- Findly Pro
    case "pro_queue":
      return rpc("admin_pro_queue");
    case "pro_review": {
      const result = await rpc<{ published: string | null; refund: { payment_id: string; payment_intent: string | null } | null }>(
        "admin_review_business_event",
        { p_id: uuid(body.id), p_approve: body.approve === true, p_reason: typeof body.reason === "string" ? body.reason : null },
      );
      // Refus d'une annonce payée à l'unité : remboursement automatique.
      let refunded = false;
      if (result.refund?.payment_intent && STRIPE_KEY) {
        try {
          const refund = await stripe(STRIPE_KEY, "POST", "/refunds", { payment_intent: result.refund.payment_intent });
          const { data: original } = await db.from("payments").select("*").eq("id", result.refund.payment_id).single();
          await db.from("payments").update({ status: "refunded" }).eq("id", result.refund.payment_id);
          await db.from("payments").insert({
            business_id: original.business_id,
            business_name: original.business_name,
            amount_cents: refund.amount ?? original.amount_cents,
            currency: original.currency,
            kind: "refund",
            plan_id: original.plan_id,
            business_event_id: original.business_event_id,
            status: "paid",
            stripe_payment_intent: result.refund.payment_intent,
            livemode: !!refund.livemode,
          });
          refunded = true;
        } catch (err) {
          console.error(`[admin] remboursement impossible : ${err instanceof Error ? err.message : "erreur"}`);
        }
      }
      return { published: result.published, refunded, refundPending: !!result.refund && !refunded };
    }
    case "pro_reports":
      return rpc("admin_resolve_event_reports", { p_event_id: uuid(body.eventId), p_remove: body.remove === true });
    case "pro_businesses":
      return rpc("admin_list_businesses");
    case "pro_check_siret": {
      // Revérifier le SIRET d'une entreprise auprès de l'API publique de l'État.
      const { data: b, error } = await db.from("businesses").select("id, name, siret, lat, lng").eq("id", uuid(body.id)).maybeSingle();
      if (error || !b) throw new Error("business_not_found");
      const check = b.siret ? await checkSiret(b.siret, { name: b.name, lat: b.lat, lng: b.lng }) : null;
      await db.from("businesses").update({ siret_check: check }).eq("id", b.id);
      return { check };
    }
    case "pro_business_status":
      return rpc("admin_set_business_status", {
        p_id: uuid(body.id),
        p_suspend: body.suspend === true,
        p_reason: typeof body.reason === "string" ? body.reason : null,
      });
    case "revenue":
      return rpc("admin_revenue");
    case "update_plan": {
      const int = (v: unknown, min: number, max: number) => {
        const n = Number(v);
        if (!Number.isInteger(n) || n < min || n > max) throw new Failure(400, "invalid_request");
        return n;
      };
      if (!["decouverte", "pro", "premium"].includes(String(body.id))) throw new Failure(400, "invalid_request");
      return rpc("admin_update_plan", {
        p_id: body.id,
        p_price_cents: int(body.priceCents, 100, 100000),
        p_promos_per_month: body.promosPerMonth === null ? null : int(body.promosPerMonth, 1, 1000),
        p_duration_days: int(body.durationDays, 1, 90),
        p_radius_m: int(body.radiusM, 250, 20000),
        p_notify: body.notify === true,
        p_active: body.active !== false,
      });
    }
    default:
      throw new Failure(400, "invalid_request");
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "method_not_allowed" });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return reply(400, { error: "invalid_request" });
  }
  const action = typeof body.action === "string" ? body.action : "";

  // ---------------------------------------------------------------- Connexion
  if (action === "login") {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "inconnue";
    if (isLocked(ip)) return reply(429, { error: "too_many_attempts" });
    const login = typeof body.login === "string" ? body.login.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const loginOk = safeEqual(login.toLowerCase(), ADMIN_LOGIN.toLowerCase());
    const passwordOk = await verifyPassword(password, ADMIN_PASSWORD_HASH);
    if (!loginOk || !passwordOk) {
      recordFailure(ip);
      await sleep(900 + Math.random() * 400);
      return reply(401, { error: "invalid_credentials" });
    }
    clearFailures(ip);
    return reply(200, await createSession(SESSION_SECRET));
  }

  // ---------------------------------------------------------------- Actions (session requise)
  if (!(await verifySession(SESSION_SECRET, request.headers.get("x-admin-token")))) {
    return reply(401, { error: "session_expired" });
  }
  try {
    return reply(200, (await handle(action, body)) ?? { ok: true });
  } catch (err) {
    if (err instanceof Failure) return reply(err.status, { error: err.code, detail: err.detail });
    console.error(`[admin] erreur interne : ${err instanceof Error ? err.name : "inconnue"}`);
    return reply(500, { error: "internal_error" });
  }
});
