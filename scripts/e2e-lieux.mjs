// =============================================================================
// Findly — Test de bout en bout « Mes lieux » contre le VRAI projet Supabase
// =============================================================================
// Lancer : npm run test:lieux
// Même principe que e2e-test.mjs : tous les appels du scénario passent par la clé
// publique (donc par la RLS). La clé service_role sert UNIQUEMENT à créer des comptes
// à l'email déjà confirmé et à vérifier les suppressions en cascade.
//
// Acteurs : A (propriétaire), B (ami destinataire), C (intrus, jamais ami),
//           D (ami, puis bloqué), anonyme G. Tout est supprimé à la fin.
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

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, opts);
const newClient = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, opts);

const describeError = (e) => (e ? [e.message, e.details].filter(Boolean).join(" — ") : "erreur inconnue");
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function requireContext(...values) {
  if (values.some((v) => v === undefined || v === null)) throw new Error("ignorée : une étape précédente a échoué");
}
async function rpc(client, fn, args) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} : ${describeError(error)}`);
  return data;
}
async function expectError(promise, code) {
  const { data, error } = await promise;
  assert(error, `accepté alors qu'on attendait le refus « ${code} » (${JSON.stringify(data)})`);
  assert(error.message === code || error.code === code, `refusé avec « ${describeError(error)} » (${error.code}), attendu « ${code} »`);
  return describeError(error);
}

const results = [];
async function step(number, title, fn) {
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
    ok = subs.every((c) => c.ok);
  } catch (err) {
    ok = false;
    detail = err.message;
  }
  results.push(ok);
  console.log(`${ok ? "✅" : "❌"} ${number}. ${title}${detail ? ` — ${detail}` : ""}`);
  for (const c of subs) console.log(`     ${c.ok ? "✅" : "❌"} ${c.line}`);
}

// -----------------------------------------------------------------------------
const suffix = Math.random().toString(36).slice(2, 8);
const ACTORS = ["A", "B", "C", "D"];
const clients = Object.fromEntries(ACTORS.map((n) => [n, newClient()]));
const { A, B, C, D } = clients;
const ids = {};
const usernames = Object.fromEntries(ACTORS.map((n) => [n, `lieux_${n.toLowerCase()}_${suffix}`]));
const PASSWORD = `Lieux-${crypto.randomUUID()}`;
const emailOf = (n) => `lieux.${n.toLowerCase()}.${suffix}@example.com`;
const AVATAR = { v: 1, skinColor: "#B16E4B", top: "shortFlat", clothing: "hoodie", clothesColor: "#FF5A1F" };

async function signUp(name) {
  const { error } = await admin.auth.admin.createUser({ email: emailOf(name), password: PASSWORD, email_confirm: true });
  if (error) throw new Error(`création de ${name} : ${describeError(error)}`);
  const c = clients[name];
  const { data, error: e2 } = await c.auth.signInWithPassword({ email: emailOf(name), password: PASSWORD });
  if (e2) throw new Error(`connexion de ${name} : ${describeError(e2)}`);
  ids[name] = data.user.id;
  await c.from("profiles").update({ avatar_config: AVATAR }).eq("id", data.user.id);
  await rpc(c, "complete_onboarding", { p_display_name: `Lieux ${name}`, p_username: usernames[name] });
}

async function befriend(a, b) {
  await rpc(clients[a], "send_friend_request", { p_username: usernames[b], p_invite_token: null });
  const { data } = await clients[b].from("friendships").select("id").eq("requester_id", ids[a]).eq("addressee_id", ids[b]).single();
  await rpc(clients[b], "accept_friend_request", { p_friendship_id: data.id, p_allow_auto_search: false });
}

const PLACE = { name: "  Le banc du parc  ", note: "Sous le grand chêne", icon: "park", color: "#3EE0B0", lat: 48.8566, lng: 2.3522, accuracy_m: 12 };

async function createPlace(client, patch = {}) {
  const { data, error } = await client.from("places").insert({ ...PLACE, ...patch }).select().single();
  if (error) throw new Error(`création du lieu : ${describeError(error)}`);
  return data;
}
const visible = async (client, placeId) => {
  const { data, error } = await client.from("places").select("id").eq("id", placeId);
  if (error) throw new Error(describeError(error));
  return data.length === 1;
};
const shareCount = async (placeId) => {
  const { count } = await admin.from("place_shares").select("*", { count: "exact", head: true }).eq("place_id", placeId);
  return count;
};

console.log(`\nTest « Mes lieux » sur ${SUPABASE_URL}\n`);
const ctx = {};

try {
  for (const n of ACTORS) await signUp(n);
  await befriend("A", "B");
  await befriend("A", "D");
  console.log(`   4 comptes créés (lieux.*.${suffix}@example.com) ; A est ami avec B et D.\n`);
} catch (err) {
  console.log(`❌ Préparation — ${err.message}`);
}

// =============================================================================
await step(1, "Créer un lieu : valeurs nettoyées, champs protégés", async (check) => {
  const p = await createPlace(A);
  ctx.place = p;
  await check("1a. nom nettoyé, propriétaire = A, 0 visite", () => {
    assert(p.name === "Le banc du parc" && p.user_id === ids.A && p.visits_count === 0 && p.photo_public_id === null, JSON.stringify(p));
  });
  await check("1b. icône hors liste refusée", () => expectError(A.from("places").insert({ ...PLACE, icon: "skull" }), "23514"));
  await check("1c. couleur hors palette refusée", () => expectError(A.from("places").insert({ ...PLACE, color: "#123456" }), "23514"));
  await check("1d. nom vide ou de 41 caractères refusé", async () => {
    await expectError(A.from("places").insert({ ...PLACE, name: "   " }), "23514");
    return expectError(A.from("places").insert({ ...PLACE, name: "x".repeat(41) }), "23514");
  });
  await check("1e. note de 201 caractères refusée", () => expectError(A.from("places").insert({ ...PLACE, note: "x".repeat(201) }), "23514"));
  await check("1f. impossible de créer un lieu au nom d'un autre", () => expectError(A.from("places").insert({ ...PLACE, user_id: ids.B }), "42501"));
  await check("1g. visits_count non modifiable par l'app", () => expectError(A.from("places").update({ visits_count: 99 }).eq("id", p.id), "42501"));
  await check("1h. photo_public_id imposé : findly/{user}/{lieu}/photo", async () => {
    await expectError(A.from("places").update({ photo_public_id: `findly/${ids.B}/${p.id}/photo` }).eq("id", p.id), "23514");
    const good = `findly/${ids.A}/${p.id}/photo`;
    const { data, error } = await A.from("places").update({ photo_public_id: good }).eq("id", p.id).select().single();
    assert(!error && data.photo_public_id === good, describeError(error));
    await A.from("places").update({ photo_public_id: null }).eq("id", p.id);
  });
});

await step(2, "Compte anonyme : aucun lieu", async (check) => {
  const G = newClient();
  const { data, error } = await G.auth.signInAnonymously();
  if (error) throw new Error(describeError(error));
  ctx.anon = { client: G, id: data.user.id };
  await check("2a. création refusée (account_required)", () => expectError(G.from("places").insert(PLACE), "account_required"));
  await check("2b. ne voit pas le lieu de A", async () => assert(!(await visible(G, ctx.place.id)), "visible"));
});

await step(3, "Lieu privé : un autre utilisateur ne le voit pas", async (check) => {
  await check("3a. B (ami, sans partage) ne le voit pas", async () => assert(!(await visible(B, ctx.place.id)), "visible"));
  await check("3b. C (intrus) ne le voit pas", async () => assert(!(await visible(C, ctx.place.id)), "visible"));
  await check("3c. C ne peut ni le modifier ni le supprimer", async () => {
    const u = await C.from("places").update({ name: "Piraté" }).eq("id", ctx.place.id).select();
    const d = await C.from("places").delete().eq("id", ctx.place.id).select();
    assert((u.data ?? []).length === 0 && (d.data ?? []).length === 0, "modifié ou supprimé");
    assert(await visible(A, ctx.place.id), "le lieu a disparu");
  });
  await check("3d. C ne peut pas se le partager à lui-même", () =>
    expectError(C.from("place_shares").insert({ place_id: ctx.place.id, shared_with: ids.C }), "42501"));
});

await step(4, "Partage : seulement vers un ami ; le destinataire lit sans modifier", async (check) => {
  await check("4a. partage vers C (pas ami) refusé", () =>
    expectError(A.from("place_shares").insert({ place_id: ctx.place.id, shared_with: ids.C }), "42501"));
  await check("4b. partage vers soi-même refusé", () =>
    expectError(A.from("place_shares").insert({ place_id: ctx.place.id, shared_with: ids.A }), "42501"));
  await check("4c. partage vers B accepté", async () => {
    const { error } = await A.from("place_shares").insert({ place_id: ctx.place.id, shared_with: ids.B });
    assert(!error, describeError(error));
  });
  await check("4d. B lit le lieu et son partage", async () => {
    assert(await visible(B, ctx.place.id), "invisible");
    const { data } = await B.from("place_shares").select("place_id").eq("shared_with", ids.B);
    assert(data.length === 1, `${data.length} partage(s)`);
  });
  await check("4e. B ne peut ni modifier, ni supprimer, ni repartager", async () => {
    const u = await B.from("places").update({ name: "À moi" }).eq("id", ctx.place.id).select();
    const d = await B.from("places").delete().eq("id", ctx.place.id).select();
    assert((u.data ?? []).length === 0 && (d.data ?? []).length === 0, "modifié ou supprimé");
    await expectError(B.from("place_shares").insert({ place_id: ctx.place.id, shared_with: ids.A }), "42501");
    const { data } = await A.from("places").select("name").eq("id", ctx.place.id).single();
    assert(data.name === "Le banc du parc", data.name);
  });
  await check("4f. B peut ignorer le partage reçu (la croix), A peut le repartager", async () => {
    await B.from("place_shares").delete().eq("place_id", ctx.place.id);
    assert((await shareCount(ctx.place.id)) === 0, "partage toujours là après la croix de B");
    const { error } = await A.from("place_shares").insert({ place_id: ctx.place.id, shared_with: ids.B });
    assert(!error, describeError(error));
    assert((await shareCount(ctx.place.id)) === 1, "repartage impossible");
  });
  await check("4g. C ne voit toujours rien", async () => assert(!(await visible(C, ctx.place.id)), "visible"));
});

await step(5, "Visites : record_visit propriétaire seulement, 1 fois par heure", async (check) => {
  await check("5a. B (destinataire) refusé", () => expectError(B.rpc("record_visit", { p_place_id: ctx.place.id }), "place_not_found"));
  await check("5b. première visite comptée", async () => {
    const [r] = await rpc(A, "record_visit", { p_place_id: ctx.place.id });
    assert(r.counted === true && r.visits_count === 1 && r.last_visited_at, JSON.stringify(r));
  });
  await check("5c. deuxième visite dans l'heure : non comptée", async () => {
    const [r] = await rpc(A, "record_visit", { p_place_id: ctx.place.id });
    assert(r.counted === false && r.visits_count === 1, JSON.stringify(r));
  });
});

await step("5b", "Statistiques : dates des visites et distance guidée (sans position)", async (check) => {
  await check("5d. la visite comptée est datée ; personne d'autre ne la lit", async () => {
    const { data: mine } = await A.from("place_visits").select("place_id, visited_at").eq("place_id", ctx.place.id);
    assert(mine.length === 1, `${mine.length} visite(s) datée(s)`);
    const { data: other } = await C.from("place_visits").select("place_id").eq("place_id", ctx.place.id);
    assert(other.length === 0, "visible par un autre compte");
  });
  await check("5e. distance guidée : additionnée, plafonnée à 100 km, ignorée sous 30 m", async () => {
    await rpc(A, "add_guided_trip", { p_meters: 1250 });
    await rpc(A, "add_guided_trip", { p_meters: 20 });
    await rpc(A, "add_guided_trip", { p_meters: 900000 });
    const { data } = await A.from("user_stats").select("guided_meters, guided_trips").eq("user_id", ids.A).single();
    assert(data.guided_meters === 101250 && data.guided_trips === 2, JSON.stringify(data));
    const { data: other } = await C.from("user_stats").select("user_id").eq("user_id", ids.A);
    assert(other.length === 0, "statistiques lisibles par un autre compte");
  });
  await check("5f. statistiques non modifiables directement", async () => {
    const r = await A.from("user_stats").update({ guided_meters: 999999999 }).eq("user_id", ids.A).select();
    assert(r.error || (r.data ?? []).length === 0, "modifiées par l'app");
  });
});

await step(6, "Itinéraires : place_route_access", async (check) => {
  await check("6a. propriétaire et destinataire autorisés", async () => {
    await rpc(A, "place_route_access", { p_place_id: ctx.place.id, p_consume: false });
    await rpc(B, "place_route_access", { p_place_id: ctx.place.id, p_consume: false });
  });
  await check("6b. intrus refusé", () => expectError(C.rpc("place_route_access", { p_place_id: ctx.place.id, p_consume: false }), "place_not_found"));
  await check("6c. sans lieu (nommer un nouveau fanion) : compte complet seulement", async () => {
    await rpc(C, "place_route_access", { p_place_id: null, p_consume: false });
    await expectError(ctx.anon.client.rpc("place_route_access", { p_place_id: null, p_consume: false }), "account_required");
  });
});

await step(7, "Le partage disparaît : retrait, fin d'amitié, blocage", async (check) => {
  await check("7a. A retire le partage → B ne voit plus le lieu", async () => {
    await A.from("place_shares").delete().eq("place_id", ctx.place.id).eq("shared_with", ids.B);
    assert(!(await visible(B, ctx.place.id)), "toujours visible");
  });
  await check("7b. B retire A de ses amis → partage supprimé", async () => {
    const { error } = await A.from("place_shares").insert({ place_id: ctx.place.id, shared_with: ids.B });
    assert(!error, describeError(error));
    await rpc(B, "remove_friend", { p_friend_id: ids.A });
    assert((await shareCount(ctx.place.id)) === 0, "partage restant");
    assert(!(await visible(B, ctx.place.id)), "toujours visible");
  });
  await check("7c. plus amis → nouveau partage refusé", () =>
    expectError(A.from("place_shares").insert({ place_id: ctx.place.id, shared_with: ids.B }), "42501"));
  await check("7d. D bloque A → partage supprimé, D ne voit plus rien", async () => {
    const { error } = await A.from("place_shares").insert({ place_id: ctx.place.id, shared_with: ids.D });
    assert(!error, describeError(error));
    assert(await visible(D, ctx.place.id), "D ne voit pas le lieu partagé");
    await rpc(D, "block_user", { p_user_id: ids.A });
    assert((await shareCount(ctx.place.id)) === 0, "partage restant");
    assert(!(await visible(D, ctx.place.id)), "toujours visible");
  });
});

await step(8, "Limite de 200 lieux", async (check) => {
  await check("8a. jusqu'à 200 : accepté", async () => {
    const rows = Array.from({ length: 199 }, (_, i) => ({ ...PLACE, name: `Lieu ${i + 2}` }));
    const { error } = await A.from("places").insert(rows);
    assert(!error, describeError(error));
    const { count } = await A.from("places").select("*", { count: "exact", head: true });
    assert(count === 200, `${count} lieux`);
  });
  await check("8b. le 201e : refusé (places_limit)", () => expectError(A.from("places").insert(PLACE), "places_limit"));
  await check("8c. après suppression, on peut en replanter un", async () => {
    const { data } = await A.from("places").select("id").neq("id", ctx.place.id).limit(1).single();
    await A.from("places").delete().eq("id", data.id);
    await createPlace(A, { name: "Le nouveau" });
  });
});

await step(9, "Suppressions en cascade", async (check) => {
  await check("9a. supprimer un lieu supprime ses partages", async () => {
    // A est encore ami avec personne : on refait une amitié avec C pour le test.
    await befriend("A", "C");
    const p = await createPlace(C, { name: "Chez C" });
    const { error } = await C.from("place_shares").insert({ place_id: p.id, shared_with: ids.A });
    assert(!error, describeError(error));
    assert(await visible(A, p.id), "A ne voit pas le lieu partagé");
    await C.from("places").delete().eq("id", p.id);
    assert((await shareCount(p.id)) === 0, "partage restant");
  });
  await check("9b. delete_my_account supprime tous les lieux de A", async () => {
    await rpc(A, "delete_my_account");
    const { count } = await admin.from("places").select("*", { count: "exact", head: true }).eq("user_id", ids.A);
    assert(count === 0, `${count} lieux restants`);
    ids.A = null;
  });
});


// =============================================================================
// Photos (Cloudinary, via l'Edge Function place-photo). Le secret Cloudinary n'est
// connu que de la fonction : ce test ne voit que ce qu'un utilisateur verrait.
// =============================================================================
const sharp = (await import("sharp")).default;
const photoFn = async (client, body) => {
  const { data, error } = await client.functions.invoke("place-photo", { body });
  if (!error) return { status: 200, data };
  const status = error.context?.status ?? 0;
  let reason = null;
  try {
    reason = (await error.context.json()).error;
  } catch {}
  return { status, reason };
};
// Petite image PNG (générée), envoyée comme le ferait l'app : directement à Cloudinary.
async function uploadTestPhoto(client, placeId) {
  const signed = await photoFn(client, { action: "sign-upload", placeId });
  if (signed.status !== 200) throw new Error(`sign-upload : ${signed.status} ${signed.reason}`);
  const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#3EE0B0" } }).png().toBuffer();
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/png" }), "test.png");
  for (const [k, v] of Object.entries(signed.data.params)) form.append(k, String(v));
  const res = await fetch(signed.data.uploadUrl, { method: "POST", body: form });
  if (!res.ok) throw new Error(`envoi Cloudinary : ${res.status} ${await res.text()}`);
  const { error } = await client.from("places").update({ photo_public_id: signed.data.publicId }).eq("id", placeId);
  if (error) throw new Error(describeError(error));
  return signed.data;
}
const httpStatus = async (url) => (await fetch(url, { method: "GET" })).status;
const waitFor = async (fn, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
};

await step(11, "Photos : signature d'envoi et URL signées réservées aux bons comptes", async (check) => {
  // Nouveaux acteurs (A a supprimé son compte à l'étape 9) : B possède un lieu, D le reçoit en partage, C est intrus.
  await befriend("B", "D");
  const place = await createPlace(B, { name: "Photo test" });
  ctx.photoPlace = place;
  await check("11a. intrus : pas de signature d'envoi", async () => {
    const r = await photoFn(C, { action: "sign-upload", placeId: place.id });
    assert(r.status === 403 && r.reason === "place_not_found", `${r.status} ${r.reason}`);
  });
  await check("11b. propriétaire : envoi direct du fichier original vers Cloudinary", async () => {
    const up = await uploadTestPhoto(B, place.id);
    assert(up.publicId === `findly/${ids.B}/${place.id}/photo` && up.params.type === "authenticated", JSON.stringify(up.params));
    assert(!JSON.stringify(up).includes("secret"), "le secret apparaît dans la réponse");
  });
  await check("11c. propriétaire : miniature, affichage et original servis", async () => {
    const r = await photoFn(B, { action: "sign-view", placeIds: [place.id] });
    const urls = r.data?.photos?.[place.id];
    assert(urls?.thumb && urls.display && urls.original, JSON.stringify(r));
    ctx.urls = urls;
    const [t, d] = await Promise.all([httpStatus(urls.thumb), httpStatus(urls.display)]);
    assert(t === 200 && d === 200, `miniature ${t}, affichage ${d}`);
    assert(urls.thumb.includes("c_fill,w_480") && urls.display.includes("w_1600"), urls.thumb);
  });
  await check("11d. sans signature, Cloudinary refuse la photo", async () => {
    const unsigned = ctx.urls.display.replace(/\/s--[^/]+--\//, "/");
    const st = await httpStatus(unsigned);
    assert(st === 401 || st === 403 || st === 404, `servie sans signature (${st})`);
  });
  await check("11e. intrus : aucune URL de photo", async () => {
    const r = await photoFn(C, { action: "sign-view", placeIds: [place.id] });
    assert(r.status === 200 && Object.keys(r.data.photos).length === 0, JSON.stringify(r));
  });
  await check("11f. destinataire d'un partage : URL de photo oui, signature d'envoi non", async () => {
    const { error } = await B.from("place_shares").insert({ place_id: place.id, shared_with: ids.D });
    assert(!error, describeError(error));
    const view = await photoFn(D, { action: "sign-view", placeIds: [place.id] });
    assert(view.data?.photos?.[place.id]?.display, JSON.stringify(view));
    const up = await photoFn(D, { action: "sign-upload", placeId: place.id });
    assert(up.status === 403, `${up.status}`);
  });
  await check("11i. « Enregistrer dans mon carnet » : une seule fois, puis le partage disparaît", async () => {
    const { data: copyId, error } = await D.rpc("save_shared_place", { p_place_id: place.id });
    assert(!error && copyId, describeError(error));
    const { data: copy } = await D.from("places").select("user_id, name, photo_public_id").eq("id", copyId).single();
    assert(copy.user_id === ids.D && copy.name === "Photo test" && copy.photo_public_id === null, JSON.stringify(copy));
    const { data: left } = await D.from("place_shares").select("place_id").eq("shared_with", ids.D);
    assert(left.length === 0, "le partage est toujours là");
    await expectError(D.rpc("save_shared_place", { p_place_id: place.id }), "place_not_found");
    const { count } = await D.from("places").select("*", { count: "exact", head: true }).eq("user_id", ids.D).eq("name", "Photo test");
    assert(count === 1, `${count} copies`);
    await D.from("places").delete().eq("id", copyId);
  });
  await check("11g. espace utilisé : seulement MES photos", async () => {
    const mine = await photoFn(B, { action: "usage" });
    const other = await photoFn(D, { action: "usage" });
    assert(mine.data.count === 1 && mine.data.bytes > 0 && other.data.count === 0, `${JSON.stringify(mine.data)} / ${JSON.stringify(other.data)}`);
  });
  await check("11h. suppression demandée sans le secret de la base : refusée", async () => {
    const r = await photoFn(C, { action: "delete", publicId: `findly/${ids.B}/${place.id}/photo` });
    assert(r.status === 401, `${r.status}`);
    assert((await photoFn(B, { action: "usage" })).data.count === 1, "photo supprimée");
  });
});

await step("11b", "Retrouvailles comptées pour les deux (total, rapides, record)", async (check) => {
  await check("11j. « On s'est trouvés ! » : +1 pour chacun, rapide car moins de 5 min", async () => {
    const session = await rpc(B, "create_search", { p_target_id: ids.D });
    await rpc(D, "accept_search", { p_session_id: session.id });
    await rpc(B, "mark_found", { p_session_id: session.id });
    for (const [name, client] of [["B", B], ["D", D]]) {
      const { data } = await client.from("user_stats").select("found_total, found_fast, best_found_seconds").eq("user_id", ids[name]).single();
      assert(data.found_total === 1 && data.found_fast === 1 && data.best_found_seconds !== null && data.best_found_seconds < 300, `${name} : ${JSON.stringify(data)}`);
    }
  });
});

await step(12, "Photos : supprimées chez Cloudinary avec le lieu et avec le compte", async (check) => {
  requireContext(ctx.photoPlace);
  await check("12a. supprimer le lieu supprime sa photo", async () => {
    await B.from("places").delete().eq("id", ctx.photoPlace.id);
    const gone = await waitFor(async () => (await photoFn(B, { action: "usage" })).data.count === 0);
    assert(gone, "la photo est toujours chez Cloudinary");
  });
  await check("12b. delete_my_account supprime toutes les photos du compte", async () => {
    const p1 = await createPlace(D, { name: "Photo D 1" });
    const p2 = await createPlace(D, { name: "Photo D 2" });
    await uploadTestPhoto(D, p1.id);
    await uploadTestPhoto(D, p2.id);
    const urls = (await photoFn(D, { action: "sign-view", placeIds: [p1.id, p2.id] })).data.photos;
    assert((await photoFn(D, { action: "usage" })).data.count === 2, "2 photos attendues");
    await rpc(D, "delete_my_account");
    ids.D = null;
    // Les originaux n'ont jamais été affichés : aucun cache, Cloudinary répond 404 une fois supprimés.
    const gone = await waitFor(async () => (await httpStatus(urls[p1.id].original)) === 404 && (await httpStatus(urls[p2.id].original)) === 404);
    assert(gone, "photos encore servies après la suppression du compte");
  });
});

// =============================================================================
await step(13, "Nettoyage : comptes de test supprimés", async (check) => {
  for (const n of ACTORS) {
    if (!ids[n]) continue;
    await check(`${n} supprimé`, async () => rpc(clients[n], "delete_my_account"));
  }
  if (ctx.anon) await check("anonyme supprimé", async () => rpc(ctx.anon.client, "delete_my_account"));
});

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} étapes réussies\n`);
process.exitCode = passed === results.length ? 0 : 1;
setTimeout(() => process.exit(), 1500).unref();
