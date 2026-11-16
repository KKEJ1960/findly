// =============================================================================
// Findly Pro — parcours entreprise de bout en bout contre le VRAI projet Supabase
// =============================================================================
// Lancer : npm run test:pro-live
// Tous les appels de l'entreprise et des utilisateurs passent par la clé publique
// (donc par la RLS). La clé service_role sert UNIQUEMENT à créer les comptes, à jouer
// le rôle du serveur de paiement (paiement confirmé) et de l'admin, puis à tout supprimer.
//
// Acteurs : E (entreprise), I (autre entreprise, intruse), U (utilisateur Findly avec un fanion).
// Aucun paiement réel : Stripe est seulement interrogé (création d'une page de paiement test).
// =============================================================================

import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config({ quiet: true });

const SUPABASE_URL = process.env.SUPABASE_URL?.trim();
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY?.trim();
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("❌ SUPABASE_URL, SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY doivent être définis dans .env (racine).");
  process.exit(1);
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, options);
const clients = { E: createClient(SUPABASE_URL, SUPABASE_ANON_KEY, options), I: createClient(SUPABASE_URL, SUPABASE_ANON_KEY, options), U: createClient(SUPABASE_URL, SUPABASE_ANON_KEY, options) };
const suffix = crypto.randomUUID().slice(0, 8);
const PASSWORD = `Pro-${crypto.randomUUID()}`;
const emailOf = (n) => `pro.${n.toLowerCase()}.${suffix}@example.com`;
const ids = {};
const published = new Set();

let passed = 0;
let failed = 0;
const notes = [];
async function check(label, fn) {
  try {
    const extra = await fn();
    console.log(`✅ ${label}${extra ? ` — ${extra}` : ""}`);
    passed++;
  } catch (err) {
    console.log(`❌ ${label} — ${err instanceof Error ? err.message : err}`);
    failed++;
  }
}
const assert = (cond, message) => {
  if (!cond) throw new Error(message);
};
const describeError = (e) => `${e.code ?? ""} ${e.message ?? ""} ${e.details ?? ""}`.trim();
async function rpc(client, name, args) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(`${name} : ${describeError(error)}`);
  return data;
}
async function expectError(promise, needle) {
  const { error } = await promise;
  assert(error, "aurait dû être refusé");
  assert(!needle || describeError(error).includes(needle), `refusé, mais pas pour la bonne raison : ${describeError(error)}`);
  return `refusé (${needle ?? error.code})`;
}
async function invokePro(client, body) {
  const { data: session } = await client.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/pro`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: SUPABASE_ANON_KEY, authorization: `Bearer ${session.session?.access_token}`, origin: "http://localhost:5175" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function signUp(name) {
  const { error } = await admin.auth.admin.createUser({ email: emailOf(name), password: PASSWORD, email_confirm: true });
  if (error) throw new Error(`création de ${name} : ${describeError(error)}`);
  const { data, error: e2 } = await clients[name].auth.signInWithPassword({ email: emailOf(name), password: PASSWORD });
  if (e2) throw new Error(`connexion de ${name} : ${describeError(e2)}`);
  ids[name] = data.user.id;
  // Un utilisateur Findly a fini son inscription (nom, pseudo) : sinon pas de fanion.
  if (name === "U") {
    await clients.U.from("profiles").update({ avatar_config: { v: 1, skinColor: "#B16E4B", top: "shortFlat", clothing: "hoodie", clothesColor: "#FF5A1F" } }).eq("id", data.user.id);
    await rpc(clients.U, "complete_onboarding", { p_display_name: "Pro U", p_username: `pro_u_${suffix}` });
  }
}

// L'événement a lieu demain soir, à ~90 m du fanion de U (Paris, Hôtel de Ville).
const tomorrow = new Date(Date.now() + 24 * 3600_000);
tomorrow.setUTCHours(18, 0, 0, 0);
const EVENT = {
  title: "Concert test Findly Pro",
  summary: "Un concert de test, supprimé à la fin.",
  category: "music",
  starts_at: tomorrow.toISOString(),
  ends_at: new Date(tomorrow.getTime() + 4 * 3600_000).toISOString(),
  lat: 48.8574,
  lng: 2.3522,
  venue: "Salle test",
  address: "1 rue de test",
  city: "Paris",
  is_free: false,
  price_text: "10 €",
  poster_url: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
};
const PLACE = { name: "Mon coin test", icon: "park", color: "#3EE0B0", lat: 48.8566, lng: 2.3522, accuracy_m: 12 };

async function main() {
  for (const n of ["E", "I", "U"]) await signUp(n);
  const { E, I, U } = clients;
  let business;
  let draft;

  // ---------------------------------------------------------------- 1. Compte entreprise
  await check("1a. création de la fiche entreprise", async () => {
    business = await rpc(E, "create_business", {
      p_name: "Le Bar Test", p_contact_email: emailOf("E"), p_phone: "0102030405", p_website: "https://example.com",
      p_siret: "73282932000074", p_address: "1 rue de test", p_city: "Paris", p_lat: 48.8574, p_lng: 2.3522,
    });
    assert(business?.id && business.owner_id === ids.E, "fiche non créée");
    return business.name;
  });
  await check("1a-bis. SIRET inventé (bonne clé de contrôle) : introuvable dans l'annuaire", async () => {
    const { status, body } = await invokePro(E, { action: "check-siret" });
    assert(status === 200 && body.check?.status === "not_found", `${status} ${JSON.stringify(body).slice(0, 160)}`);
  });
  await check("1a-ter. vrai SIRET d'une autre entreprise : nom différent signalé", async () => {
    const { error } = await E.from("businesses").update({ siret: "44306184100047" }).eq("id", business.id);
    if (error) throw new Error(describeError(error));
    const { status, body } = await invokePro(E, { action: "check-siret" });
    assert(status === 200 && body.check?.status === "name_mismatch", `${status} ${JSON.stringify(body).slice(0, 160)}`);
    return `l'annuaire dit « ${body.check.official_name} »`;
  });
  await check("1a-quater. l'entreprise ne peut pas s'écrire « vérifié »", () =>
    expectError(E.from("businesses").update({ siret_check: { status: "verified" } }).eq("id", business.id)),
  );
  await check("1a-quinquies. SIRET modifié : l'ancien verdict est effacé", async () => {
    await E.from("businesses").update({ siret: "73282932000074" }).eq("id", business.id);
    const { data } = await E.from("businesses").select("siret_check").eq("id", business.id).single();
    assert(data.siret_check === null, JSON.stringify(data.siret_check));
  });
  await check("1b. une seule fiche par compte", () => expectError(E.rpc("create_business", { p_name: "Doublon", p_contact_email: emailOf("E") })));
  await check("1c. l'intruse ne voit pas la fiche de E", async () => {
    await rpc(I, "create_business", { p_name: "Intruse SARL", p_contact_email: emailOf("I") });
    const { data } = await I.from("businesses").select("id").eq("id", business.id);
    assert(data.length === 0, "fiche visible");
  });

  // ---------------------------------------------------------------- 2. Brouillon
  await check("2a. brouillon créé, statut « draft »", async () => {
    const { data, error } = await E.from("business_events").insert({ business_id: business.id, title: "Concert" }).select().single();
    if (error) throw new Error(describeError(error));
    draft = data;
    assert(draft.status === "draft", draft.status);
  });
  await check("2b. paiement impossible tant que c'est incomplet", () => expectError(E.rpc("business_event_checkout_check", { p_event_id: draft.id }), "event_incomplete"));
  await check("2c. l'entreprise ne peut pas se valider elle-même", () => expectError(E.from("business_events").update({ status: "approved" }).eq("id", draft.id)));
  await check("2d. l'intruse ne voit ni ne modifie le brouillon", async () => {
    const { data } = await I.from("business_events").select("id").eq("id", draft.id);
    assert(data.length === 0, "brouillon visible");
    const { data: upd } = await I.from("business_events").update({ title: "Piraté" }).eq("id", draft.id).select();
    assert(!upd?.length, "modifié par l'intruse");
  });
  await check("2e. l'intruse ne peut pas créer d'événement au nom de E", () => expectError(I.from("business_events").insert({ business_id: business.id, title: "Faux" })));
  await check("2f. fiche complétée : prête à payer", async () => {
    const { error } = await E.from("business_events").update(EVENT).eq("id", draft.id);
    if (error) throw new Error(describeError(error));
    const ready = await rpc(E, "business_event_checkout_check", { p_event_id: draft.id });
    assert(ready.id === draft.id, "non prête");
  });
  await check("2g. sans abonnement, pas de promotion « incluse »", () => expectError(E.rpc("promote_with_subscription", { p_event_id: draft.id })));

  // ---------------------------------------------------------------- 3. Serveur de paiement (fonction pro)
  await check("3a. page de paiement Stripe « Découverte 9 € »", async () => {
    const { status, body } = await invokePro(E, { action: "checkout", plan: "decouverte", eventId: draft.id });
    if (status === 503) {
      notes.push("Stripe : STRIPE_SECRET_KEY absente des secrets Supabase (paiements fermés).");
      throw new Error("paiements fermés : STRIPE_SECRET_KEY absente");
    }
    assert(status === 200 && /^https:\/\/checkout\.stripe\.com\//.test(body.url ?? ""), `${status} ${JSON.stringify(body).slice(0, 120)}`);
    return "page Stripe créée (mode test)";
  });
  await check("3b. abonnement Pro 29 €/mois : page de paiement", async () => {
    const { status, body } = await invokePro(E, { action: "checkout", plan: "pro" });
    assert(status === 200 && /^https:\/\/checkout\.stripe\.com\//.test(body.url ?? ""), `${status} ${JSON.stringify(body).slice(0, 120)}`);
  });
  await check("3c. l'intruse ne peut pas payer pour l'événement de E", async () => {
    const { status } = await invokePro(I, { action: "checkout", plan: "decouverte", eventId: draft.id });
    assert(status >= 400, `statut ${status}`);
    return status === 503 ? "refusé, mais à revérifier une fois Stripe branché (paiements fermés)" : `refusé (${status})`;
  });
  await check("3d. signature d'envoi d'affiche (Cloudinary)", async () => {
    const { status, body } = await invokePro(E, { action: "sign-upload", kind: "poster", eventId: draft.id });
    assert(status === 200 && body.params?.signature && body.publicId?.startsWith(`findly-pro/${business.id}/`), `${status} ${JSON.stringify(body).slice(0, 120)}`);
    return "rangée dans le dossier de l'entreprise";
  });
  await check("3e. le webhook Stripe refuse un message non signé", async () => {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/stripe-webhook`, { method: "POST", headers: { "stripe-signature": "t=1,v1=00" }, body: "{}" });
    const text = await res.text();
    if (res.status === 500 && text.includes("WORKER_ERROR")) {
      notes.push("Webhook : la fonction stripe-webhook ne démarre pas (STRIPE_SECRET_KEY ou STRIPE_WEBHOOK_SECRET manquant).");
      throw new Error("la fonction ne démarre pas : secret Stripe manquant");
    }
    assert(res.status === 400, `statut ${res.status}`);
  });

  // ---------------------------------------------------------------- 4. Paiement confirmé → file de l'admin
  await check("4a. paiement confirmé : en attente de validation", async () => {
    await rpc(admin, "mark_business_event_paid", { p_event_id: draft.id, p_plan: "decouverte" });
    const { data } = await E.from("business_events").select("status, promotion_plan").eq("id", draft.id).single();
    assert(data.status === "pending" && data.promotion_plan === "decouverte", JSON.stringify(data));
  });
  await check("4b. l'entreprise ne peut pas marquer « payé » elle-même", () => expectError(E.rpc("mark_business_event_paid", { p_event_id: draft.id, p_plan: "premium" })));
  await check("4c. l'annonce apparaît dans la file de l'admin", async () => {
    const queue = await rpc(admin, "admin_pro_queue", {});
    const item = JSON.stringify(queue);
    assert(item.includes(draft.id) && item.includes("Le Bar Test"), "absente de la file");
  });

  // ---------------------------------------------------------------- 5. Validation → visible dans Findly
  let eventId;
  await check("5a. l'admin publie : l'annonce est en ligne", async () => {
    const res = await rpc(admin, "admin_review_business_event", { p_id: draft.id, p_approve: true });
    eventId = res.published;
    published.add(eventId);
    const { data } = await E.from("business_events").select("status, promoted_until, event_id").eq("id", draft.id).single();
    assert(data.status === "approved" && data.event_id === eventId && data.promoted_until, JSON.stringify(data));
  });
  await check("5b. Findly : l'annonce apparaît « Sponsorisé » près du fanion de U", async () => {
    const { error } = await U.from("places").insert(PLACE);
    if (error) throw new Error(describeError(error));
    const rows = await rpc(U, "events_at_my_places", {});
    const row = rows.find((r) => r.id === eventId);
    assert(row, "absente de « près de mes fanions »");
    assert(row.sponsored === true && row.place_name === PLACE.name, JSON.stringify({ sponsored: row.sponsored, place: row.place_name }));
    return `à ${row.distance_m} m de « ${row.place_name} »`;
  });
  await check("5c. Findly : visible aussi « autour de moi », en tête de sa journée", async () => {
    const rows = await rpc(U, "events_near", { p_lat: PLACE.lat, p_lng: PLACE.lng, p_radius_m: 3000, p_to: new Date(Date.now() + 3 * 86400_000).toISOString() });
    const row = rows.find((r) => r.id === eventId);
    assert(row?.sponsored === true, "absente ou non marquée");
    const sameDay = rows.filter((r) => r.starts_at.slice(0, 10) === row.starts_at.slice(0, 10));
    assert(sameDay[0].id === eventId || sameDay[0].sponsored, "pas en tête de sa journée");
  });

  // ---------------------------------------------------------------- 6. Statistiques
  await check("6a. vues comptées une fois par personne et par jour", async () => {
    await rpc(U, "track_sponsored", { p_event_id: eventId, p_kind: "view" });
    await rpc(U, "track_sponsored", { p_event_id: eventId, p_kind: "view" });
    await rpc(U, "track_sponsored", { p_event_id: eventId, p_kind: "click" });
    await rpc(U, "track_sponsored", { p_event_id: eventId, p_kind: "go" });
    const { data, error } = await E.from("sponsored_stats").select("views, clicks, goes, invites").eq("event_id", eventId);
    if (error) throw new Error(describeError(error));
    const t = data.reduce((a, r) => ({ views: a.views + r.views, clicks: a.clicks + r.clicks, goes: a.goes + r.goes }), { views: 0, clicks: 0, goes: 0 });
    assert(t.views === 1 && t.clicks === 1 && t.goes === 1, JSON.stringify(t));
    return "1 vue, 1 ouverture, 1 « j'y vais »";
  });
  await check("6b. l'intruse ne voit pas les statistiques de E", async () => {
    const { data } = await I.from("sponsored_stats").select("event_id").eq("event_id", eventId);
    assert(!data?.length, "statistiques visibles");
  });
  await check("6c. revenus : le tableau de l'admin répond", async () => {
    const revenue = await rpc(admin, "admin_revenue", {});
    assert(revenue && typeof revenue === "object", "réponse vide");
    return Object.keys(revenue).slice(0, 6).join(", ");
  });

  // ---------------------------------------------------------------- 7. Signalement → retrait
  await check("7a. U signale l'annonce, l'admin la retire de Findly", async () => {
    await rpc(U, "report_event", { p_event_id: eventId, p_reason: "fake", p_details: "test" });
    await rpc(admin, "admin_resolve_event_reports", { p_event_id: eventId, p_remove: true });
    const rows = await rpc(U, "events_at_my_places", {});
    assert(!rows.some((r) => r.id === eventId), "toujours visible");
  });

  // ---------------------------------------------------------------- 8. Refus
  await check("8a. annonce refusée avec un motif, puis corrigeable", async () => {
    const { data: second, error } = await E.from("business_events").insert({ ...EVENT, business_id: business.id, title: "Soirée test 2" }).select().single();
    if (error) throw new Error(describeError(error));
    await rpc(admin, "mark_business_event_paid", { p_event_id: second.id, p_plan: "decouverte" });
    const res = await rpc(admin, "admin_review_business_event", { p_id: second.id, p_approve: false, p_reason: "Photo trompeuse" });
    const { data } = await E.from("business_events").select("status, reject_reason").eq("id", second.id).single();
    assert(data.status === "rejected" && data.reject_reason === "Photo trompeuse", JSON.stringify(data));
    await E.from("business_events").update({ title: "Soirée test 2 corrigée" }).eq("id", second.id);
    const { data: again } = await E.from("business_events").select("status").eq("id", second.id).single();
    assert(again.status === "draft", again.status);
    return `remboursement à faire : ${res.refund ? "oui" : "aucun paiement réel"}`;
  });

  // ---------------------------------------------------------------- 9. Suspension
  await check("9a. entreprise suspendue : plus de paiement possible", async () => {
    await rpc(admin, "admin_set_business_status", { p_id: business.id, p_suspend: true, p_reason: "test" });
    const { data: third } = await E.from("business_events").insert({ ...EVENT, business_id: business.id, title: "Soirée test 3" }).select().single();
    if (third) await expectError(E.rpc("business_event_checkout_check", { p_event_id: third.id }));
    else return "création bloquée";
  });
}

async function cleanup() {
  // Seulement les annonces des entreprises créées par ce test.
  const { data: mine } = await admin.from("businesses").select("id").in("owner_id", Object.values(ids));
  const businessIds = (mine ?? []).map((b) => b.id);
  if (businessIds.length) await admin.from("events").delete().in("business_id", businessIds);
  for (const id of published) await admin.from("events").delete().eq("id", id);
  for (const n of Object.keys(ids)) await admin.auth.admin.deleteUser(ids[n]);
  const { data: left } = await admin.from("businesses").select("id").in("owner_id", Object.values(ids));
  console.log(left?.length ? `⚠️ ${left.length} fiche(s) entreprise restée(s)` : "🧹 comptes de test, fiches et annonces supprimés");
}

try {
  await main();
} catch (err) {
  console.log(`❌ arrêt : ${err instanceof Error ? err.message : err}`);
  failed++;
} finally {
  await cleanup();
}
for (const n of notes) console.log(`ℹ️  ${n}`);
console.log(`\n${passed} réussis, ${failed} échoués`);
process.exit(failed ? 1 : 0);
