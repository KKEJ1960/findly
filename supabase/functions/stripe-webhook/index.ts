// =============================================================================
// Findly — Edge Function « stripe-webhook » : Stripe nous prévient des paiements
// =============================================================================
// Appelée UNIQUEMENT par Stripe ; chaque message est signé (Stripe-Signature) avec
// STRIPE_WEBHOOK_SECRET : un message non signé ou trop vieux est refusé.
// Événements à cocher dans le tableau de bord Stripe :
//   checkout.session.completed, invoice.paid,
//   customer.subscription.updated, customer.subscription.deleted
// Idempotent : un même message reçu deux fois n'enregistre qu'un paiement.
// Secrets : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET. verify_jwt = false.
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import { stripe, subscriptionPeriod, verifyStripeSignature } from "../pro/stripe.ts";

function requireEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

const STRIPE_KEY = requireEnv("STRIPE_SECRET_KEY");
const WEBHOOK_SECRET = requireEnv("STRIPE_WEBHOOK_SECRET");
const db = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function businessName(id: string | null): Promise<string> {
  if (!id) return "";
  const { data } = await db.from("businesses").select("name").eq("id", id).maybeSingle();
  return data?.name ?? "";
}

async function businessByCustomer(customer: string | null): Promise<{ id: string; name: string } | null> {
  if (!customer) return null;
  const { data } = await db.from("businesses").select("id, name").eq("stripe_customer_id", customer).maybeSingle();
  return data ?? null;
}

// deno-lint-ignore no-explicit-any
async function applySubscription(sub: any, businessId: string | null) {
  const id = businessId ?? sub.metadata?.business_id ?? (await businessByCustomer(sub.customer))?.id ?? null;
  if (!id) return;
  const period = subscriptionPeriod(sub);
  const ended = sub.status === "canceled" || sub.status === "incomplete_expired";
  await db.from("businesses").update({
    plan_id: ended ? null : (sub.metadata?.plan ?? null),
    subscription_status: sub.status === "incomplete_expired" ? "canceled" : sub.status,
    stripe_subscription_id: ended ? null : sub.id,
    current_period_start: period.start,
    current_period_end: period.end,
    updated_at: new Date().toISOString(),
  }).eq("id", id);
}

// deno-lint-ignore no-explicit-any
async function handle(event: any) {
  const object = event.data?.object ?? {};
  switch (event.type) {
    case "checkout.session.completed": {
      const meta = object.metadata ?? {};
      if (object.mode === "payment" && object.payment_status === "paid") {
        await db.from("payments").upsert({
          business_id: meta.business_id ?? null,
          business_name: await businessName(meta.business_id ?? null),
          amount_cents: object.amount_total ?? 0,
          currency: object.currency ?? "eur",
          kind: "once",
          plan_id: meta.plan ?? null,
          business_event_id: meta.event_id ?? null,
          status: "paid",
          stripe_session_id: object.id,
          stripe_payment_intent: object.payment_intent ?? null,
          livemode: !!event.livemode,
        }, { onConflict: "stripe_session_id", ignoreDuplicates: true });
        if (meta.event_id) await db.rpc("mark_business_event_paid", { p_event_id: meta.event_id, p_plan: meta.plan ?? "decouverte" });
      }
      if (object.mode === "subscription" && object.subscription) {
        const sub = await stripe(STRIPE_KEY, "GET", `/subscriptions/${object.subscription}`);
        await applySubscription(sub, meta.business_id ?? null);
      }
      return;
    }
    case "invoice.paid": {
      const subId = object.subscription ?? object.parent?.subscription_details?.subscription ?? null;
      if (!subId || !(object.amount_paid > 0)) return;
      const business = await businessByCustomer(object.customer);
      const line = object.lines?.data?.[0];
      await db.from("payments").upsert({
        business_id: business?.id ?? null,
        business_name: business?.name ?? "",
        amount_cents: object.amount_paid,
        currency: object.currency ?? "eur",
        kind: "subscription",
        plan_id: line?.metadata?.plan ?? object.subscription_details?.metadata?.plan ?? null,
        status: "paid",
        stripe_invoice_id: object.id,
        stripe_payment_intent: object.payment_intent ?? null,
        livemode: !!event.livemode,
      }, { onConflict: "stripe_invoice_id", ignoreDuplicates: true });
      // Nouvelle période : le quota du mois repart à zéro.
      const sub = await stripe(STRIPE_KEY, "GET", `/subscriptions/${subId}`);
      await applySubscription(sub, business?.id ?? null);
      return;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await applySubscription(object, null);
      return;
    default:
      return;
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const payload = await request.text();
  if (!(await verifyStripeSignature(payload, request.headers.get("stripe-signature"), WEBHOOK_SECRET))) {
    return new Response("Invalid signature", { status: 400 });
  }
  try {
    await handle(JSON.parse(payload));
    return Response.json({ received: true });
  } catch (err) {
    // 500 : Stripe renverra le message plus tard.
    console.error(`[stripe-webhook] ${err instanceof Error ? err.message : "erreur"}`);
    return new Response("Error", { status: 500 });
  }
});
