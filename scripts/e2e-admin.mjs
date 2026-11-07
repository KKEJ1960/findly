// =============================================================================
// Findly — Test de bout en bout : signalements et administration
// =============================================================================
// Lancer : npm run test:admin
// Lit dans .env (racine) : SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// (création des comptes de test seulement) et ADMIN_LOGIN / ADMIN_PASSWORD (pour se
// connecter à l'Edge Function admin, comme l'app d'administration). Rien n'est affiché.
// =============================================================================

import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config({ quiet: true });

const URL_ = process.env.SUPABASE_URL?.trim();
const ANON = process.env.SUPABASE_ANON_KEY?.trim();
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const ADMIN_LOGIN = process.env.ADMIN_LOGIN?.trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
if (!URL_ || !ANON || !SERVICE || !ADMIN_LOGIN || !ADMIN_PASSWORD) {
  console.error("❌ Il manque SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ADMIN_LOGIN ou ADMIN_PASSWORD dans .env.");
  process.exit(1);
}

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(URL_, SERVICE, opts);
const ADMIN_API = `${URL_.replace(/\/$/, "")}/functions/v1/admin`;

const describeError = (e) => (e ? [e.message, e.details].filter(Boolean).join(" — ") : "erreur inconnue");
const assert = (c, m) => {
  if (!c) throw new Error(m);
};
async function rpc(client, fn, args) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} : ${describeError(error)}`);
  return data;
}
async function expectError(promise, code) {
  const { error } = await promise;
  assert(error, `accepté alors qu'on attendait « ${code} »`);
  assert(error.message === code || error.code === code, `refusé avec « ${describeError(error)} » (${error.code}), attendu « ${code} »`);
  return describeError(error);
}
async function admin(action, body = {}, token) {
  const res = await fetch(ADMIN_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { "x-admin-token": token } : {}) },
    body: JSON.stringify({ action, ...body }),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const results = [];
async function step(n, title, fn) {
  const subs = [];
  const check = async (label, f) => {
    try {
      const d = await f();
      subs.push({ ok: true, line: `${label}${d ? ` — ${d}` : ""}` });
    } catch (err) {
      subs.push({ ok: false, line: `${label} — ${err.message}` });
    }
  };
  let ok;
  let detail;
  try {
    detail = await fn(check);
    ok = subs.every((s) => s.ok);
  } catch (err) {
    ok = false;
    detail = err.message;
  }
  results.push(ok);
  console.log(`${ok ? "✅" : "❌"} ${n}. ${title}${detail ? ` — ${detail}` : ""}`);
  for (const s of subs) console.log(`     ${s.ok ? "✅" : "❌"} ${s.line}`);
}

// -----------------------------------------------------------------------------
const suffix = Math.random().toString(36).slice(2, 8);
const ACTORS = ["A", "B", "C", "D"];
const clients = Object.fromEntries(ACTORS.map((n) => [n, createClient(URL_, ANON, opts)]));
const { A, B, C, D } = clients;
const ids = {};
const usernames = Object.fromEntries(ACTORS.map((n) => [n, `adm_${n.toLowerCase()}_${suffix}`]));
const PASSWORD = `Adm-${crypto.randomUUID()}`;
const emailOf = (n) => `adm.${n.toLowerCase()}.${suffix}@example.com`;
const ctx = {};

async function signUp(name) {
  const { error } = await service.auth.admin.createUser({ email: emailOf(name), password: PASSWORD, email_confirm: true });
  if (error) throw new Error(describeError(error));
  const { data, error: e2 } = await clients[name].auth.signInWithPassword({ email: emailOf(name), password: PASSWORD });
  if (e2) throw new Error(describeError(e2));
  ids[name] = data.user.id;
  await clients[name].from("profiles").update({ avatar_config: { v: 1, skinColor: "#B16E4B", top: "shortFlat", clothing: "hoodie", clothesColor: "#FF5A1F" } }).eq("id", data.user.id);
  await rpc(clients[name], "complete_onboarding", { p_display_name: `Adm ${name}`, p_username: usernames[name] });
}
async function befriend(a, b) {
  await rpc(clients[a], "send_friend_request", { p_username: usernames[b], p_invite_token: null });
  const { data } = await clients[b].from("friendships").select("id").eq("requester_id", ids[a]).eq("addressee_id", ids[b]).single();
  await rpc(clients[b], "accept_friend_request", { p_friendship_id: data.id, p_allow_auto_search: false });
}

console.log(`\nTest signalements et administration sur ${URL_}\n`);
try {
  for (const n of ACTORS) await signUp(n);
  await befriend("B", "A");
  await befriend("C", "A");
  console.log("   4 comptes créés ; A est ami avec B et C ; D ne connaît personne.\n");
} catch (err) {
  console.log(`❌ Préparation — ${err.message}`);
}

await step(1, "Signaler : seulement quelqu'un qu'on connaît, jamais lisible par les utilisateurs", async (check) => {
  await check("1a. B signale A (harcèlement)", () => rpc(B, "report_user", { p_user_id: ids.A, p_reason: "harcelement", p_details: "Me cherche sans arrêt", p_place_id: null }));
  await check("1b. B re-signale A : toujours un seul signalement en attente", async () => {
    await rpc(B, "report_user", { p_user_id: ids.A, p_reason: "spam", p_details: null, p_place_id: null });
    const { count } = await service.from("reports").select("*", { count: "exact", head: true }).eq("reporter_id", ids.B).eq("reported_id", ids.A).eq("status", "pending");
    assert(count === 1, `${count} signalements en attente`);
  });
  await check("1c. se signaler soi-même : refusé", () => expectError(B.rpc("report_user", { p_user_id: ids.B, p_reason: "spam" }), "cannot_report_self"));
  await check("1d. D signale A sans le connaître : refusé", () => expectError(D.rpc("report_user", { p_user_id: ids.A, p_reason: "spam" }), "target_unavailable"));
  await check("1e. personne ne lit les signalements depuis l'appli", async () => {
    const r = await B.from("reports").select("id");
    assert(r.error || (r.data ?? []).length === 0, "signalements lisibles");
  });
  await check("1f. les fonctions admin_* sont interdites aux utilisateurs", async () => {
    await expectError(B.rpc("admin_overview"), "42501");
    await expectError(B.rpc("admin_suspend", { p_user_id: ids.A, p_reason: "x" }), "42501");
  });
});

await step(2, "Connexion à l'administration", async (check) => {
  await check("2a. sans session : refusé", async () => {
    const r = await admin("overview");
    assert(r.status === 401, `${r.status}`);
  });
  await check("2b. mauvais mot de passe : refusé", async () => {
    const r = await admin("login", { login: ADMIN_LOGIN, password: `${ADMIN_PASSWORD}x` });
    assert(r.status === 401 && r.data.error === "invalid_credentials", `${r.status} ${r.data.error}`);
  });
  await check("2c. faux jeton : refusé", async () => {
    const r = await admin("overview", {}, "eyJzdWIiOiJhZG1pbiJ9.ZmF1eA");
    assert(r.status === 401, `${r.status}`);
  });
  await check("2d. bon identifiant : session de 8 h", async () => {
    const r = await admin("login", { login: ADMIN_LOGIN, password: ADMIN_PASSWORD });
    assert(r.status === 200 && r.data.token, `${r.status} ${r.data.error}`);
    ctx.token = r.data.token;
    const hours = (r.data.expiresAt - Date.now()) / 3600_000;
    // Petite marge : l'horloge du serveur peut avoir quelques secondes d'avance.
    assert(hours > 7.9 && hours < 8.1, `${hours.toFixed(2)} h`);
  });
  await check("2e. tableau de bord : chiffres, sans position", async () => {
    const r = await admin("overview", {}, ctx.token);
    assert(r.status === 200 && r.data.overview.users_total > 0 && typeof r.data.overview.db_bytes === "number", JSON.stringify(r.data).slice(0, 120));
    assert(!JSON.stringify(r.data).match(/"(lat|lng)"/), "des coordonnées sont renvoyées");
  });
  await check("2g. invités masqués par défaut, visibles avec la case", async () => {
    const guest = createClient(URL_, ANON, opts);
    const { data, error } = await guest.auth.signInAnonymously();
    assert(!error, describeError(error));
    ctx.guestId = data.user.id;
    const without = await admin("users", { limit: 200 }, ctx.token);
    assert(without.status === 200 && without.data.every((u) => !u.is_anonymous), "des invités sont listés par défaut");
    const withGuests = await admin("users", { limit: 200, includeGuests: true }, ctx.token);
    assert(withGuests.data.some((u) => u.is_anonymous), "aucun invité avec la case cochée");
    await service.auth.admin.deleteUser(ctx.guestId);
  });
  await check("2f. liste des comptes : A en tête (signalé)", async () => {
    const r = await admin("users", { query: suffix }, ctx.token);
    assert(r.status === 200 && r.data[0]?.id === ids.A && r.data[0].reports_pending === 1, JSON.stringify(r.data[0] ?? {}).slice(0, 160));
  });
});

await step(3, "Suspension : 2 signalements validés de 2 personnes", async (check) => {
  const reports = async () => (await admin("reports", { status: "pending" }, ctx.token)).data.filter((r) => r.reported_id === ids.A);
  await check("3a. 1 signalement validé : suspension refusée", async () => {
    const [r] = await reports();
    assert((await admin("review", { reportId: r.id, valid: true }, ctx.token)).status === 200, "validation");
    const s = await admin("suspend", { userId: ids.A, reason: "test" }, ctx.token);
    assert(s.status === 409 && s.data.error === "not_enough_reports", `${s.status} ${s.data.error}`);
  });
  await check("3b. un signalement rejeté ne compte pas", async () => {
    await rpc(C, "report_user", { p_user_id: ids.A, p_reason: "autre", p_details: "Rien de grave en fait", p_place_id: null });
    const [r] = await reports();
    await admin("review", { reportId: r.id, valid: false }, ctx.token);
    const s = await admin("suspend", { userId: ids.A, reason: "test" }, ctx.token);
    assert(s.status === 409, `${s.status}`);
  });
  await check("3c. 2e personne, motif valable : suspension possible", async () => {
    // C re-signale (son précédent a été rejeté), cette fois pour un vrai motif.
    await rpc(C, "report_user", { p_user_id: ids.A, p_reason: "danger", p_details: "Me suit", p_place_id: null });
    const [r] = await reports();
    await admin("review", { reportId: r.id, valid: true }, ctx.token);
    const s = await admin("suspend", { userId: ids.A, reason: "Signalements validés (test)" }, ctx.token);
    assert(s.status === 200, `${s.status} ${s.data.error}`);
  });
  await check("3d. compte suspendu : plus aucune action", () => expectError(A.rpc("list_my_friends"), "account_suspended"));
  await check("3e. compte suspendu : plus de connexion", async () => {
    const c = createClient(URL_, ANON, opts);
    const { error } = await c.auth.signInWithPassword({ email: emailOf("A"), password: PASSWORD });
    assert(error, "connexion acceptée");
  });
  await check("3f. personne ne peut plus le chercher", () => expectError(B.rpc("create_search", { p_target_id: ids.A }), "target_unavailable"));
  await check("3g. réactivation : il peut de nouveau se connecter", async () => {
    assert((await admin("unsuspend", { userId: ids.A }, ctx.token)).status === 200, "unsuspend");
    const { error } = await A.auth.signInWithPassword({ email: emailOf("A"), password: PASSWORD });
    assert(!error, describeError(error));
    await rpc(A, "list_my_friends");
  });
});

await step(4, "Dépannage : couper une fonction, message dans l'appli", async (check) => {
  const config = (await admin("config", {}, ctx.token)).data;
  await check("4a. itinéraires coupés : refus clair dans l'appli", async () => {
    await admin("set_config", { noticeMessage: config.notice_message, noticeLevel: config.notice_level, photosEnabled: config.photos_enabled, routesEnabled: false }, ctx.token);
    await expectError(B.rpc("place_route_access", { p_place_id: null, p_consume: true }), "feature_disabled");
  });
  await check("4b. message lisible par l'appli, puis tout est remis comme avant", async () => {
    await admin("set_config", { noticeMessage: "Test de message", noticeLevel: "info", photosEnabled: config.photos_enabled, routesEnabled: true }, ctx.token);
    const { data } = await B.from("app_config").select("notice_message").single();
    assert(data.notice_message === "Test de message", JSON.stringify(data));
    await admin("set_config", { noticeMessage: config.notice_message, noticeLevel: config.notice_level, photosEnabled: config.photos_enabled, routesEnabled: config.routes_enabled }, ctx.token);
    await rpc(B, "place_route_access", { p_place_id: null, p_consume: false });
  });
  await check("4c. l'appli ne peut pas modifier les réglages", async () => {
    const r = await B.from("app_config").update({ routes_enabled: false }).eq("id", true).select();
    assert(r.error || (r.data ?? []).length === 0, "modifiés par un utilisateur");
  });
});

await step(5, "Nettoyage : comptes de test supprimés", async (check) => {
  for (const n of ACTORS) {
    if (!ids[n]) continue;
    await check(`${n} supprimé`, async () => {
      const { error } = await service.auth.admin.deleteUser(ids[n]);
      assert(!error, describeError(error));
    });
  }
});

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} étapes réussies\n`);
process.exitCode = passed === results.length ? 0 : 1;
setTimeout(() => process.exit(), 1500).unref();
