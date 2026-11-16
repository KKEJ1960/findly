// =============================================================================
// Findly — Edge Function « pro » : l'API de Findly Pro (comptes entreprises)
// =============================================================================
// Appelée par l'app pro/ avec le jeton de l'entreprise connectée (verify_jwt = true).
//   { action: 'sign-upload', kind: 'poster' | 'media' | 'logo', eventId? } → envoi direct Cloudinary (public)
//   { action: 'checkout', plan, eventId? }  → page de paiement Stripe (Découverte : un événement ;
//                                              Pro / Premium : abonnement mensuel)
//   { action: 'portal' }                    → espace Stripe (factures, carte, résiliation)
// Les montants viennent de public.promo_plans (modifiables dans l'admin), jamais de l'appli.
// Secrets : STRIPE_SECRET_KEY, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.
// SUPABASE_URL, SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement.
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import { signParams } from "../place-photo/logic.ts";
import { checkSiret } from "./siret.ts";
import { stripe, StripeError } from "./stripe.ts";

function requireEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

const SUPABASE_URL = requireEnv("SUPABASE_URL");
const SUPABASE_ANON_KEY = requireEnv("SUPABASE_ANON_KEY");
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY")?.trim() ?? "";
const CLOUD_NAME = Deno.env.get("CLOUDINARY_CLOUD_NAME")?.trim() ?? "";
const CLOUD_KEY = Deno.env.get("CLOUDINARY_API_KEY")?.trim() ?? "";
const CLOUD_SECRET = Deno.env.get("CLOUDINARY_API_SECRET")?.trim() ?? "";
const admin = createClient(SUPABASE_URL, requireEnv("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

class Failure extends Error {
  constructor(readonly status: number, readonly code: string, readonly detail?: string) {
    super(code);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function userClient(authorization: string) {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type Business = { id: string; name: string; contact_email: string; status: string; stripe_customer_id: string | null; plan_id: string | null; subscription_status: string | null };

async function myBusiness(authorization: string): Promise<Business> {
  const { data, error } = await userClient(authorization).from("businesses").select("id, name, contact_email, status, stripe_customer_id, plan_id, subscription_status").maybeSingle();
  if (error) throw new Failure(401, "not_authenticated");
  if (!data) throw new Failure(403, "business_required", "Crée d’abord la fiche de ton entreprise.");
  if (data.status !== "active") throw new Failure(403, "business_suspended", "Compte suspendu. Contacte Findly.");
  return data as Business;
}

/** Adresse de retour après le paiement : l'app qui a appelé (http(s) seulement). */
function returnBase(request: Request): string {
  const origin = request.headers.get("origin") ?? "";
  if (!/^https?:\/\/[^/]+$/.test(origin)) throw new Failure(400, "invalid_origin");
  return origin;
}

// ------------------------------------------------------------------ SIRET
/**
 * Vérifie le SIRET de MA fiche (après l'avoir enregistrée) auprès de l'API publique de l'État.
 * Le verdict est écrit par le serveur : l'entreprise le lit, ne peut pas le modifier.
 */
async function checkMySiret(authorization: string) {
  const { data: b, error } = await userClient(authorization).from("businesses").select("id, name, siret, lat, lng").maybeSingle();
  if (error) throw new Failure(401, "not_authenticated");
  if (!b) throw new Failure(403, "business_required", "Crée d’abord la fiche de ton entreprise.");
  const check = b.siret ? await checkSiret(b.siret, { name: b.name, lat: b.lat, lng: b.lng }) : null;
  const { error: e2 } = await admin.from("businesses").update({ siret_check: check }).eq("id", b.id);
  if (e2) throw new Error(`siret_check: ${e2.message}`);
  return { check };
}

// ------------------------------------------------------------------ Envoi d'images (affiches, photos du studio, logo)
async function signUpload(authorization: string, body: Record<string, unknown>) {
  if (!CLOUD_NAME || !CLOUD_KEY || !CLOUD_SECRET) throw new Failure(503, "uploads_unavailable");
  const business = await myBusiness(authorization);
  const kind = body.kind === "poster" || body.kind === "logo" ? body.kind : "media";
  let publicId: string;
  if (kind === "poster") {
    const eventId = typeof body.eventId === "string" && UUID.test(body.eventId) ? body.eventId : null;
    if (!eventId) throw new Failure(400, "invalid_request");
    const { data } = await userClient(authorization).from("business_events").select("id, status").eq("id", eventId).maybeSingle();
    if (!data) throw new Failure(403, "event_not_found");
    if (!["draft", "rejected"].includes(data.status)) throw new Failure(409, "event_locked", "Cet événement est déjà envoyé.");
    // Nom unique à chaque export : l'ancienne affiche n'est jamais servie depuis un cache.
    publicId = `findly-pro/${business.id}/${eventId}/poster-${Date.now()}`;
  } else if (kind === "logo") {
    publicId = `findly-pro/${business.id}/logo-${Date.now()}`;
  } else {
    publicId = `findly-pro/${business.id}/media/${crypto.randomUUID()}`;
  }
  const params = {
    allowed_formats: "jpg,jpeg,png,webp",
    overwrite: "true",
    public_id: publicId,
    timestamp: Math.floor(Date.now() / 1000),
  };
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
    maxBytes: 10 * 1024 * 1024,
    publicId,
    params: { ...params, api_key: CLOUD_KEY, signature: await signParams(params, CLOUD_SECRET) },
  };
}

// ------------------------------------------------------------------ Paiement
async function customerFor(business: Business): Promise<string> {
  if (business.stripe_customer_id) return business.stripe_customer_id;
  const customer = await stripe(STRIPE_KEY, "POST", "/customers", {
    email: business.contact_email,
    name: business.name,
    metadata: { business_id: business.id },
  });
  await admin.from("businesses").update({ stripe_customer_id: customer.id }).eq("id", business.id);
  return customer.id;
}

async function checkout(request: Request, authorization: string, body: Record<string, unknown>) {
  if (!STRIPE_KEY) throw new Failure(503, "payments_unavailable", "Les paiements ne sont pas encore ouverts.");
  const business = await myBusiness(authorization);
  const planId = typeof body.plan === "string" ? body.plan : "";
  const { data: plan } = await admin.from("promo_plans").select("*").eq("id", planId).eq("active", true).maybeSingle();
  if (!plan) throw new Failure(400, "invalid_plan");
  const base = returnBase(request);
  const customer = await customerFor(business);

  if (plan.billing === "once") {
    const eventId = typeof body.eventId === "string" && UUID.test(body.eventId) ? body.eventId : null;
    if (!eventId) throw new Failure(400, "invalid_request");
    // Vérifie au nom de l'entreprise : c'est son événement, complet, pas déjà envoyé.
    const { data: event, error } = await userClient(authorization).rpc("business_event_checkout_check", { p_event_id: eventId });
    if (error) throw new Failure(400, error.message, error.details ?? undefined);
    const session = await stripe(STRIPE_KEY, "POST", "/checkout/sessions", {
      mode: "payment",
      customer,
      locale: "fr",
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "eur",
          unit_amount: plan.price_cents,
          product_data: { name: `Findly · ${plan.label} — ${String(event.title).slice(0, 80)}` },
        },
      }],
      metadata: { business_id: business.id, plan: plan.id, event_id: eventId, kind: "once" },
      payment_intent_data: { metadata: { business_id: business.id, plan: plan.id, event_id: eventId } },
      success_url: `${base}/evenements/${eventId}?paiement=ok`,
      cancel_url: `${base}/evenements/${eventId}?paiement=annule`,
    });
    return { url: session.url };
  }

  if (business.subscription_status === "active" && business.plan_id === plan.id) {
    throw new Failure(409, "already_subscribed", "Tu as déjà cette formule.");
  }
  const session = await stripe(STRIPE_KEY, "POST", "/checkout/sessions", {
    mode: "subscription",
    customer,
    locale: "fr",
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "eur",
        unit_amount: plan.price_cents,
        recurring: { interval: "month" },
        product_data: { name: `Findly ${plan.label}` },
      },
    }],
    metadata: { business_id: business.id, plan: plan.id, kind: "subscription" },
    subscription_data: { metadata: { business_id: business.id, plan: plan.id } },
    success_url: `${base}/abonnement?paiement=ok`,
    cancel_url: `${base}/abonnement?paiement=annule`,
  });
  return { url: session.url };
}

async function portal(request: Request, authorization: string) {
  if (!STRIPE_KEY) throw new Failure(503, "payments_unavailable");
  const business = await myBusiness(authorization);
  if (!business.stripe_customer_id) throw new Failure(409, "no_customer", "Aucun paiement pour l’instant.");
  const session = await stripe(STRIPE_KEY, "POST", "/billing_portal/sessions", {
    customer: business.stripe_customer_id,
    locale: "fr",
    return_url: `${returnBase(request)}/abonnement`,
  });
  return { url: session.url };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "method_not_allowed" });
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply(401, { error: "not_authenticated" });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return reply(400, { error: "invalid_request" });
  }
  try {
    switch (body.action) {
      case "sign-upload":
        return reply(200, await signUpload(authorization, body));
      case "checkout":
        return reply(200, await checkout(request, authorization, body));
      case "portal":
        return reply(200, await portal(request, authorization));
      case "check-siret":
        return reply(200, await checkMySiret(authorization));
      default:
        return reply(400, { error: "invalid_request" });
    }
  } catch (err) {
    if (err instanceof Failure) return reply(err.status, { error: err.code, detail: err.detail });
    if (err instanceof StripeError) {
      console.error(`[pro] Stripe ${err.status} ${err.stripeCode ?? ""}`);
      return reply(502, { error: "payment_provider_error" });
    }
    console.error(`[pro] erreur interne : ${err instanceof Error ? err.message : "inconnue"}`);
    return reply(500, { error: "internal_error" });
  }
});
