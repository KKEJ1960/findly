// =============================================================================
// Findly — Test de bout en bout contre le VRAI projet Supabase
// =============================================================================
// Lancer : npm run test:e2e
// Lit dans .env : SUPABASE_URL, SUPABASE_ANON_KEY (clé publique : TOUS les appels
// du scénario passent par elle et donc par la RLS) et SUPABASE_SERVICE_ROLE_KEY,
// utilisée UNIQUEMENT pour l'API admin de ce script : créer des comptes à l'email
// déjà confirmé (aucun email envoyé) et préparer deux cas de test. Jamais dans l'app.
//
// 5 vrais comptes (A, B, C, D, E) + un compte anonyme G, voir « Acteurs ». Tout ce
// qui est créé est supprimé à la fin par delete_my_account().
// =============================================================================

import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";

dotenv.config({ quiet: true });

const BROADCAST_TIMEOUT_MS = 5000;
const SILENCE_WINDOW_MS = 3000; // durée pendant laquelle on vérifie qu'un message n'arrive PAS

// -----------------------------------------------------------------------------
// Configuration et garde-fous
// -----------------------------------------------------------------------------
const SUPABASE_URL = process.env.SUPABASE_URL?.trim();
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY?.trim();
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error("❌ SUPABASE_URL et SUPABASE_ANON_KEY doivent être définis dans .env (voir .env.example).");
  process.exit(1);
}

// Refuse catégoriquement une clé service_role : le test doit passer par la RLS.
function isServiceRoleKey(key) {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString()).role === "service_role";
  } catch {
    return false;
  }
}

if (isServiceRoleKey(SUPABASE_ANON_KEY)) {
  console.error("❌ SUPABASE_ANON_KEY contient une clé service_role / secrète. Utilise la clé anon (publishable).");
  process.exit(1);
}

if (!SUPABASE_SERVICE_ROLE_KEY || !isServiceRoleKey(SUPABASE_SERVICE_ROLE_KEY)) {
  console.error(
    "❌ SUPABASE_SERVICE_ROLE_KEY manquante ou invalide dans .env (à la racine, jamais dans web/.env).\n" +
      "   Dashboard → Project Settings → API Keys → clé secrète (sb_secret_…) ou service_role.",
  );
  process.exit(1);
}

// Client admin : réservé à la préparation des comptes de test (voir l'en-tête).
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

// Node < 22 n'a pas de WebSocket global : on fournit `ws` à Realtime.
const realtimeOptions = globalThis.WebSocket ? {} : { transport: WebSocket };

function newClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: realtimeOptions,
  });
}

// -----------------------------------------------------------------------------
// Utilitaires
// -----------------------------------------------------------------------------
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function describeError(error) {
  if (!error) return "erreur inconnue";
  return [error.message, error.details].filter(Boolean).join(" — ");
}

async function rpc(client, fn, args) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} : ${describeError(error)}`);
  return data;
}

// Rejoint un canal Realtime ; résout avec le statut final (SUBSCRIBED, CHANNEL_ERROR...).
function subscribe(channel, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ status: "TIMED_OUT", error: null }), timeoutMs);
    channel.subscribe((status, error) => {
      if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        clearTimeout(timer);
        resolve({ status, error: error ?? null });
      }
    });
  });
}

// Canal privé de session qui mémorise tous les messages reçus, pour pouvoir
// attendre un message précis (ou vérifier qu'il n'arrive jamais).
// `honest: true` reproduit la règle de docs/realtime-securite.md : le client
// quitte le canal dès que la session n'est plus active.
function openSessionChannel(client, sessionId, { honest = false, isPrivate = true } = {}) {
  const inbox = [];
  const waiters = new Set();
  const state = { left: null }; // promesse résolue quand le client honnête a quitté le canal
  const channel = client.channel(`session:${sessionId}`, {
    config: { private: isPrivate, broadcast: { ack: true, self: false } },
  });

  const record = (event) => ({ payload }) => {
    const message = { event, payload };
    inbox.push(message);
    for (const waiter of waiters) waiter(message);
    if (honest && event === "status_changed" && payload?.status !== "active" && !state.left) {
      state.left = client.removeChannel(channel);
    }
  };
  channel.on("broadcast", { event: "position" }, record("position"));
  channel.on("broadcast", { event: "status_changed" }, record("status_changed"));

  // Résout avec le message si `predicate` est satisfait avant `timeoutMs`, sinon null.
  function waitFor(predicate, timeoutMs) {
    const already = inbox.find(predicate);
    if (already) return Promise.resolve(already);
    return new Promise((resolve) => {
      const waiter = (message) => {
        if (!predicate(message)) return;
        clearTimeout(timer);
        waiters.delete(waiter);
        resolve(message);
      };
      const timer = setTimeout(() => {
        waiters.delete(waiter);
        resolve(null);
      }, timeoutMs);
      waiters.add(waiter);
    });
  }

  return { channel, waitFor, state };
}

const isPosition = (nonce) => (m) => m.event === "position" && m.payload?.nonce === nonce;

function randomPosition() {
  return {
    lat: 48.8566 + (Math.random() - 0.5) / 100,
    lng: 2.3522 + (Math.random() - 0.5) / 100,
    accuracy: 10,
    nonce: crypto.randomUUID(),
  };
}

// -----------------------------------------------------------------------------
// Exécution des étapes
// -----------------------------------------------------------------------------
const results = [];

// `fn` reçoit `check(label, fn)` : chaque vérification est exécutée même si une
// précédente échoue, et affichée sous l'étape. L'étape échoue si l'une d'elles échoue.
async function step(number, title, fn) {
  const subChecks = [];
  const check = async (label, checkFn) => {
    try {
      const detail = await checkFn();
      subChecks.push({ ok: true, line: `${label}${detail ? ` — ${detail}` : ""}` });
      return true;
    } catch (err) {
      subChecks.push({ ok: false, line: `${label} — ${err.message}` });
      return false;
    }
  };

  let ok;
  let detail;
  try {
    detail = await fn(check);
    ok = subChecks.every((c) => c.ok);
  } catch (err) {
    ok = false;
    detail = err.message;
  }
  results.push(ok);
  console.log(`${ok ? "✅" : "❌"} ${number}. ${title}${detail ? ` — ${detail}` : ""}`);
  for (const c of subChecks) console.log(`     ${c.ok ? "✅" : "❌"} ${c.line}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function requireContext(...values) {
  if (values.some((v) => v === undefined || v === null)) {
    throw new Error("ignorée : une étape précédente a échoué");
  }
}

// -----------------------------------------------------------------------------
// Acteurs : 5 vrais comptes (email confirmé, mot de passe, avatar, pseudo)
//   A : celui qui cherche          B : son ami
//   C : intrus, puis ami, puis bloqué
//   D : envoie une demande refusée ; teste « qui peut m'envoyer une demande »
//   E : ami qui a le droit de chercher A sans demander
// -----------------------------------------------------------------------------
const suffix = Math.random().toString(36).slice(2, 8);
const ACTORS = ["A", "B", "C", "D", "E"];
const clients = Object.fromEntries(ACTORS.map((name) => [name, newClient()]));
const { A, B, C, D, E } = clients;
const ids = {};
const usernames = Object.fromEntries(ACTORS.map((name) => [name, `e2e_${name.toLowerCase()}_${suffix}`]));
const ctx = {};
const channels = [];

const PASSWORD = `E2e-${crypto.randomUUID()}`;
const emailOf = (name) => `e2e.${name.toLowerCase()}.${suffix}@example.com`;
const TEST_AVATAR = { v: 1, skinColor: "#B16E4B", top: "shortFlat", clothing: "hoodie", clothesColor: "#FF5A1F" };

// Vrai compte : créé par l'API admin avec l'email déjà confirmé (aucun email envoyé),
// puis tout le reste passe par la clé publique, comme dans l'app.
async function signUp(name) {
  const { error: createError } = await admin.auth.admin.createUser({
    email: emailOf(name),
    password: PASSWORD,
    email_confirm: true,
  });
  if (createError) throw new Error(`création du compte ${name} : ${describeError(createError)}`);

  const client = clients[name];
  const { data, error } = await client.auth.signInWithPassword({ email: emailOf(name), password: PASSWORD });
  if (error) throw new Error(`connexion de ${name} impossible : ${describeError(error)}`);
  // Le jeton de l'utilisateur doit être transmis à Realtime pour les canaux privés.
  await client.realtime.setAuth(data.session.access_token);
  ids[name] = data.user.id;

  const { error: avatarError } = await client.from("profiles").update({ avatar_config: TEST_AVATAR }).eq("id", data.user.id);
  if (avatarError) throw new Error(`avatar de ${name} : ${describeError(avatarError)}`);
  await rpc(client, "complete_onboarding", { p_display_name: `E2E ${name}`, p_username: usernames[name] });
}

// La base impose 30 s entre deux recherches d'une même personne vers le même ami :
// on patiente si besoin (sans contourner la règle).
async function createSearchWhenAllowed(client, targetId) {
  for (let i = 0; i < 8; i++) {
    const { data, error } = await client.rpc("create_search", { p_target_id: targetId });
    if (!error) return data;
    if (error.message !== "too_many_requests") throw new Error(`create_search : ${describeError(error)}`);
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error("create_search : toujours refusée après 40 s");
}

const sendRequest = (client, username, token) =>
  rpc(client, "send_friend_request", { p_username: username, p_invite_token: token ?? null });
const friendsOf = (client) => rpc(client, "list_my_friends");
const friendIn = (list, id) => list.find((f) => f.friend_id === id);
const minutesUntil = (iso) => (new Date(iso).getTime() - Date.now()) / 60_000;

async function settings(name, patch) {
  const { data, error } = await clients[name].from("user_settings").update(patch).eq("user_id", ids[name]).select().single();
  if (error) throw new Error(`réglages de ${name} : ${describeError(error)}`);
  return data;
}

// Attend une erreur métier précise d'un appel RPC.
async function expectError(promise, code) {
  const { data, error } = await promise;
  assert(error, `accepté alors qu'on attendait le refus « ${code} » (${JSON.stringify(data)})`);
  assert(error.message === code, `refusé avec « ${describeError(error)} », attendu « ${code} »`);
  return describeError(error);
}

console.log(`\nTest de bout en bout Findly sur ${SUPABASE_URL}\n`);

try {
  for (const name of ACTORS) await signUp(name);
  console.log(`   5 vrais comptes créés et onboardés (e2e.*.${suffix}@example.com).\n`);
} catch (err) {
  console.log(`❌ Préparation — ${err.message}`);
  console.log("   → Vérifie la clé SUPABASE_SERVICE_ROLE_KEY et que les migrations sont appliquées.");
}

// =============================================================================
const G = newClient(); // compte anonyme, tel qu'au premier lancement de l'app
await step(0, "Compte anonyme : ni ajouter, ni chercher, ni être trouvé", async (check) => {
  requireContext(ids.A);
  const { data, error } = await G.auth.signInAnonymously();
  if (error) throw new Error(`connexion anonyme : ${describeError(error)}`);
  ids.G = data.user.id;

  await check("0a. l'anonyme ne peut pas terminer l'onboarding (email non confirmé)", async () => {
    await G.from("profiles").update({ avatar_config: TEST_AVATAR }).eq("id", ids.G);
    return expectError(G.rpc("complete_onboarding", { p_display_name: "G", p_username: `e2e_g_${suffix}` }), "email_not_confirmed");
  });
  await check("0b. ni demande d'ami, ni recherche, ni recherche par pseudo, ni liste d'amis", async () => {
    await expectError(G.rpc("send_friend_request", { p_username: usernames.A }), "account_required");
    await expectError(G.rpc("create_search", { p_target_id: ids.A }), "account_required");
    await expectError(G.rpc("find_profile_by_username", { p_username: usernames.A }), "account_required");
    await expectError(G.rpc("list_my_friends"), "account_required");
  });
  await check("0c. onboarded n'est pas modifiable directement", async () => {
    const { error: e } = await G.from("profiles").update({ onboarded: true }).eq("id", ids.G);
    assert(e?.code === "42501", `modification acceptée (${e?.code ?? "aucune erreur"})`);
  });
  await check("0d. même avec un pseudo, un anonyme n'est ni trouvable ni ajoutable", async () => {
    // Préparation par l'API admin (impossible depuis l'app) : on force un pseudo.
    const { error: e } = await admin.from("profiles").update({ username: `e2e_g_${suffix}` }).eq("id", ids.G);
    if (e) throw new Error(`préparation : ${describeError(e)}`);
    const found = await rpc(A, "find_profile_by_username", { p_username: `e2e_g_${suffix}` });
    assert(found.length === 0, "A trouve le compte anonyme par son pseudo");
    const r = await sendRequest(A, `e2e_g_${suffix}`);
    assert(r.error === "user_not_found", `demande : ${JSON.stringify(r)}`);
  });
  await check("0e. conversion en compte permanent : même identifiant, puis onboarding possible", async () => {
    // L'app passe par updateUser({ email }) + code reçu par email ; ici l'API admin
    // confirme l'email directement pour ne pas envoyer de vrai email.
    const { error: e } = await admin.auth.admin.updateUserById(ids.G, {
      email: emailOf("G"),
      password: PASSWORD,
      email_confirm: true,
    });
    if (e) throw new Error(`conversion : ${describeError(e)}`);
    const { data: signedIn, error: signInError } = await G.auth.signInWithPassword({ email: emailOf("G"), password: PASSWORD });
    if (signInError) throw new Error(`connexion après conversion : ${describeError(signInError)}`);
    assert(signedIn.user.id === ids.G, "l'identifiant a changé");
    await rpc(G, "complete_onboarding", { p_display_name: "E2E G", p_username: `e2e_g_${suffix}` });
    const found = await rpc(A, "find_profile_by_username", { p_username: `e2e_g_${suffix}` });
    assert(found.length === 1, "le compte converti n'est pas trouvable");
    return `is_anonymous après conversion : ${signedIn.user.is_anonymous}`;
  });
});

// =============================================================================
await step(1, "Profils : lecture limitée, recherche de pseudo exacte", async (check) => {
  requireContext(ids.A, ids.C);

  await check("1a. C ne lit pas le profil de A", async () => {
    const { data, error } = await C.from("profiles").select("id").eq("id", ids.A);
    if (error) throw new Error(describeError(error));
    assert(data.length === 0, "C voit le profil de A");
  });

  await check("1b. pseudo partiel → aucun résultat", async () => {
    const found = await rpc(C, "find_profile_by_username", { p_username: usernames.A.slice(0, 7) });
    assert(found.length === 0, `${found.length} résultat(s) pour un pseudo partiel`);
  });

  await check("1c. pseudo exact (en MAJUSCULES) → profil minimal", async () => {
    const found = await rpc(C, "find_profile_by_username", { p_username: usernames.A.toUpperCase() });
    assert(found.length === 1 && found[0].id === ids.A, "profil de A introuvable");
    const keys = Object.keys(found[0]).sort().join(", ");
    assert(keys === "avatar_color, avatar_config, display_name, id, username", `champs renvoyés : ${keys}`);
    return keys;
  });
});

// =============================================================================
await step(2, "Demande d'ami A → B par pseudo, acceptée", async (check) => {
  requireContext(ids.A, ids.B);
  const sent = await sendRequest(A, usernames.B);
  assert(sent.result === "sent", `résultat ${JSON.stringify(sent)}`);

  await check("2a. B voit la demande et le profil de A", async () => {
    const { data } = await B.from("friendships").select("id").eq("addressee_id", ids.B).eq("status", "pending");
    assert(data?.some((f) => f.id === sent.friendship_id), "demande absente chez B");
    const { data: profile } = await B.from("profiles").select("id").eq("id", ids.A);
    assert(profile?.length === 1, "B ne voit pas le profil de A");
  });

  await check("2b. B accepte → amis, compteur à 0, pas de recherche automatique", async () => {
    await rpc(B, "accept_friend_request", { p_friendship_id: sent.friendship_id, p_allow_auto_search: false });
    const friendOfA = friendIn(await friendsOf(A), ids.B);
    assert(friendOfA, "B absent des amis de A");
    assert(friendOfA.found_count === 0, `found_count = ${friendOfA.found_count}`);
    assert(friendIn(await friendsOf(B), ids.A)?.allow_auto_search === false, "réglage de B incorrect");
  });

  await check("2c. found_count n'est pas lisible directement dans friendships", async () => {
    const { error } = await A.from("friendships").select("found_count");
    assert(error?.code === "42501", `lecture directe autorisée (${error?.code ?? "aucune erreur"})`);
  });
  ctx.abFriends = true;
});

// =============================================================================
await step(3, "Refus discret : D ne sait pas que A a refusé", async (check) => {
  requireContext(ids.A, ids.D);
  const sent = await sendRequest(D, usernames.A);
  assert(sent.result === "sent", `résultat ${JSON.stringify(sent)}`);
  await rpc(A, "decline_friend_request", { p_friendship_id: sent.friendship_id });

  await check("3a. la demande disparaît chez A", async () => {
    const { data } = await A.from("friendships").select("id").eq("id", sent.friendship_id);
    assert(data?.length === 0, "A voit encore la demande refusée");
  });
  await check("3b. elle reste « en attente » chez D, et le renvoi dit « déjà envoyée »", async () => {
    const { data } = await D.from("friendships").select("status").eq("id", sent.friendship_id).single();
    assert(data?.status === "pending", `statut vu par D : ${data?.status}`);
    const again = await sendRequest(D, usernames.A);
    assert(again.result === "already_sent", `renvoi : ${JSON.stringify(again)}`);
  });
});

// =============================================================================
await step(4, "C ne peut chercher A qu'après être devenu son ami", async (check) => {
  requireContext(ids.A, ids.C);

  await check("4a. avant l'amitié → refus not_friends", () =>
    expectError(C.rpc("create_search", { p_target_id: ids.A }), "not_friends"));

  await check("4b. après acceptation → recherche créée", async () => {
    const sent = await sendRequest(C, usernames.A);
    await rpc(A, "accept_friend_request", { p_friendship_id: sent.friendship_id, p_allow_auto_search: null });
    const session = await rpc(C, "create_search", { p_target_id: ids.A });
    assert(session.status === "pending", `statut ${session.status}`);
    await rpc(C, "end_search", { p_session_id: session.id });
  });
});

// =============================================================================
await step(5, "A cherche B : C ne voit rien, B accepte pour 15 min (son réglage)", async (check) => {
  requireContext(ctx.abFriends);
  const session = await rpc(A, "create_search", { p_target_id: ids.B });
  assert(session.status === "pending", `statut ${session.status}`);
  ctx.sessionId = session.id;

  await check("5a. C ne lit pas la recherche (RLS)", async () => {
    const { data } = await C.from("search_sessions").select("id").eq("id", session.id);
    assert(data?.length === 0, `C voit ${data?.length} ligne(s)`);
  });

  await check("5b. B accepte → 'active', expire dans ≈ 15 min", async () => {
    const accepted = await rpc(B, "accept_search", { p_session_id: session.id });
    assert(accepted.status === "active", `statut ${accepted.status}`);
    const minutes = minutesUntil(accepted.expires_at);
    assert(Math.abs(minutes - 15) < 2, `expire dans ${minutes.toFixed(1)} min`);
    ctx.accepted = true;
    return `expire dans ${minutes.toFixed(1)} min`;
  });
});

// =============================================================================
await step(6, "A et B rejoignent le canal privé, B reçoit la position de A en < 5 s", async () => {
  requireContext(ctx.accepted);
  ctx.chanA = openSessionChannel(A, ctx.sessionId);
  ctx.chanB = openSessionChannel(B, ctx.sessionId, { honest: true });
  channels.push([A, ctx.chanA.channel], [B, ctx.chanB.channel]);

  const [joinA, joinB] = await Promise.all([subscribe(ctx.chanA.channel), subscribe(ctx.chanB.channel)]);
  assert(joinA.status === "SUBSCRIBED", `A n'a pas pu rejoindre le canal (${joinA.status} ${joinA.error?.message ?? ""})`);
  assert(joinB.status === "SUBSCRIBED", `B n'a pas pu rejoindre le canal (${joinB.status} ${joinB.error?.message ?? ""})`);

  const position = randomPosition();
  const started = Date.now();
  const ack = await ctx.chanA.channel.send({ type: "broadcast", event: "position", payload: position });
  assert(ack === "ok", `le serveur n'a pas accepté le broadcast de A (réponse : ${ack})`);
  const received = await ctx.chanB.waitFor(isPosition(position.nonce), BROADCAST_TIMEOUT_MS);
  assert(received, `B n'a rien reçu en ${BROADCAST_TIMEOUT_MS / 1000} s`);
  ctx.realtimeOk = true;
  return `reçu en ${Date.now() - started} ms`;
});

// =============================================================================
await step(7, "C ne peut pas rejoindre le canal ni écouter les positions", async (check) => {
  requireContext(ctx.realtimeOk);
  const attempt = async (isPrivate) => {
    const chanC = openSessionChannel(C, ctx.sessionId, { isPrivate });
    channels.push([C, chanC.channel]);
    try {
      const join = await subscribe(chanC.channel);
      if (join.status !== "SUBSCRIBED") {
        return `abonnement refusé (${join.status}${join.error?.message ? ` : ${join.error.message}` : ""})`;
      }
      const position = randomPosition();
      await ctx.chanA.channel.send({ type: "broadcast", event: "position", payload: position });
      const leaked = await chanC.waitFor(isPosition(position.nonce), SILENCE_WINDOW_MS);
      assert(!leaked, "C a rejoint le canal ET reçu la position de A");
      return "abonnement accepté mais aucun message reçu";
    } finally {
      await C.removeChannel(chanC.channel).catch(() => {});
    }
  };
  await check("7a. canal privé", () => attempt(true));
  await check("7b. même nom de canal en PUBLIC (contournement)", () => attempt(false));
});

// =============================================================================
await step(8, "A termine la session → plus aucune position ne circule", async (check) => {
  requireContext(ctx.realtimeOk);

  await check("8a. A termine la session → statut 'ended'", async () => {
    const session = await rpc(A, "end_search", { p_session_id: ctx.sessionId });
    assert(session.status === "ended", `statut = '${session.status}'`);
  });
  await check("8b. B reçoit 'status_changed' et quitte le canal (client honnête)", async () => {
    const notice = await ctx.chanB.waitFor((m) => m.event === "status_changed" && m.payload?.status !== "active", BROADCAST_TIMEOUT_MS);
    assert(notice, "aucun 'status_changed' reçu");
    await ctx.chanB.state.left;
    assert(!B.getChannels().includes(ctx.chanB.channel), "le canal de B est toujours ouvert");
  });
  await check("8c. A envoie une position sur son canal resté ouvert → B ne reçoit rien", async () => {
    const position = randomPosition();
    await ctx.chanA.channel.send({ type: "broadcast", event: "position", payload: position });
    assert(!(await ctx.chanB.waitFor(isPosition(position.nonce), SILENCE_WINDOW_MS)), "B a reçu la position");
  });
  for (const [name, client, previous] of [["A", A, ctx.chanA], ["B", B, ctx.chanB]]) {
    await check(`8${name === "A" ? "d" : "e"}. ${name} tente de rejoindre à nouveau le canal → refusé`, async () => {
      await client.removeChannel(previous.channel).catch(() => {});
      const rejoin = openSessionChannel(client, ctx.sessionId);
      channels.push([client, rejoin.channel]);
      const join = await subscribe(rejoin.channel);
      assert(join.status !== "SUBSCRIBED", `${name} peut encore rejoindre le canal`);
      await client.removeChannel(rejoin.channel).catch(() => {});
      return join.status;
    });
  }
});

// =============================================================================
await step(9, "Recherche automatique, retrouvailles et compteur", async (check) => {
  requireContext(ids.A, ids.E);
  const sent = await sendRequest(E, usernames.A);
  // A accepte E en l'autorisant à le chercher sans demander.
  await rpc(A, "accept_friend_request", { p_friendship_id: sent.friendship_id, p_allow_auto_search: true });

  // A écoute ses amitiés en temps réel, pour vérifier que found_count ne fuit pas.
  const events = [];
  const watch = A.channel(`friendships-${suffix}`).on(
    "postgres_changes",
    { event: "UPDATE", schema: "public", table: "friendships", filter: `addressee_id=eq.${ids.A}` },
    (payload) => events.push(payload),
  );
  channels.push([A, watch]);
  const watchJoin = await subscribe(watch);

  let session;
  await check("9a. A autorise E : la recherche de E est 'active' tout de suite (15 min)", async () => {
    session = await rpc(E, "create_search", { p_target_id: ids.A });
    assert(session.status === "active", `statut ${session.status}`);
    const minutes = minutesUntil(session.expires_at);
    assert(Math.abs(minutes - 15) < 2, `expire dans ${minutes.toFixed(1)} min`);
  });

  await check("9b. mark_found deux fois → found_count +1 une seule fois", async () => {
    requireContext(session);
    const first = await rpc(E, "mark_found", { p_session_id: session.id });
    const second = await rpc(A, "mark_found", { p_session_id: session.id });
    assert(first.status === "ended" && first.found_at, "session non terminée par mark_found");
    assert(second.found_at === first.found_at, "le second appel a modifié la session");
    const count = friendIn(await friendsOf(E), ids.A)?.found_count;
    assert(count === 1, `found_count = ${count}`);
  });

  await check("9c. dans l'autre sens, A n'est PAS autorisé par E : demande 'pending'", async () => {
    assert(friendIn(await friendsOf(E), ids.A)?.allow_auto_search === false, "E autorise A par défaut");
    const reverse = await rpc(A, "create_search", { p_target_id: ids.E });
    assert(reverse.status === "pending", `statut ${reverse.status}`);
    await rpc(A, "end_search", { p_session_id: reverse.id });
  });

  await check("9d. E masque son compteur : A ne le voit plus", async () => {
    await settings("E", { show_found_count: false });
    const count = friendIn(await friendsOf(A), ids.E)?.found_count;
    assert(count === null, `A voit found_count = ${count}`);
  });

  await check("9e. Realtime ne transmet pas found_count", async () => {
    await sleep(1500);
    if (watchJoin.status !== "SUBSCRIBED") return `abonnement impossible (${watchJoin.status}) : non vérifiable`;
    const leaked = events.filter((e) => "found_count" in (e.new ?? {}));
    assert(leaked.length === 0, `${leaked.length} événement(s) contiennent found_count`);
    return `${events.length} événement(s) reçu(s), aucun avec found_count`;
  });
});

// =============================================================================
await step(10, "Mode fantôme, durée (1 h max), itinéraires, prolongation", async (check) => {
  requireContext(ids.A, ids.C);

  await check("10a. C en mode fantôme → la recherche de A est refusée", async () => {
    await settings("C", { ghost_until: new Date(Date.now() + 10 * 60_000).toISOString() });
    return expectError(A.rpc("create_search", { p_target_id: ids.C }), "target_unavailable");
  });

  await check("10b. fantôme expiré + C règle 5 min → acceptée pour ≈ 5 min", async () => {
    await settings("C", { ghost_until: new Date(Date.now() - 1000).toISOString(), session_minutes: 5 });
    const session = await rpc(A, "create_search", { p_target_id: ids.C });
    const accepted = await rpc(C, "accept_search", { p_session_id: session.id });
    const minutes = minutesUntil(accepted.expires_at);
    assert(Math.abs(minutes - 5) < 1, `expire dans ${minutes.toFixed(1)} min`);
    ctx.acSession = session.id;
    return `expire dans ${minutes.toFixed(1)} min`;
  });

  await check("10c. A règle 1 h : la recherche de B acceptée dure ≈ 60 min (plafond)", async () => {
    await settings("A", { session_minutes: 60 });
    const session = await rpc(B, "create_search", { p_target_id: ids.A });
    const accepted = await rpc(A, "accept_search", { p_session_id: session.id });
    const minutes = minutesUntil(accepted.expires_at);
    assert(Math.abs(minutes - 60) < 1, `expire dans ${minutes.toFixed(1)} min`);
    ctx.baSession = session.id;
    return `expire dans ${minutes.toFixed(1)} min`;
  });

  await check("10d. une durée hors liste (90 min) est refusée", async () => {
    const { error } = await clients.A.from("user_settings").update({ session_minutes: 90 }).eq("user_id", ids.A);
    assert(error, "90 min acceptée");
    return describeError(error);
  });

  await check("10e. itinéraires (route_access) : participants oui, intrus non", async () => {
    requireContext(ctx.baSession);
    assert((await rpc(A, "route_access", { p_session_id: ctx.baSession, p_consume: false })) === true, "A refusé");
    assert((await rpc(B, "route_access", { p_session_id: ctx.baSession, p_consume: false })) === true, "B refusé");
    return expectError(D.rpc("route_access", { p_session_id: ctx.baSession, p_consume: false }), "search_not_active");
  });

  await check("10f. itinéraires : 60 calculs par heure, le 61e est refusé", async () => {
    for (let i = 0; i < 60; i++) await rpc(B, "route_access", { p_session_id: ctx.baSession });
    return expectError(B.rpc("route_access", { p_session_id: ctx.baSession }), "rate_limited");
  });

  await check("10g. session terminée → plus d'itinéraire", async () => {
    await rpc(A, "end_search", { p_session_id: ctx.baSession });
    return expectError(A.rpc("route_access", { p_session_id: ctx.baSession, p_consume: false }), "search_not_active");
  });

  // Prolongation (migration 13).
  await check("10h. prolongation directe : A autorise E sans demander → +5 min tout de suite", async () => {
    await settings("A", { session_minutes: 5 });
    const s = await createSearchWhenAllowed(E, ids.A);
    assert(s.status === "active", `statut ${s.status}`);
    const before = Date.parse(s.expires_at);
    const r = await rpc(E, "extend_session", { p_session_id: s.id });
    const after = Date.parse(r.session.expires_at);
    assert(r.status === "extended" && r.minutes === 5, JSON.stringify({ status: r.status, minutes: r.minutes }));
    assert(Math.round((after - before) / 60_000) === 5 && r.session.extended_by === ids.E, "durée ou auteur incorrect");
    await expectError(A.rpc("respond_extension", { p_session_id: s.id, p_accept: true }), "no_extension_request");
    await rpc(A, "end_search", { p_session_id: s.id });
    return `+${r.minutes} min, expire dans ${minutesUntil(r.session.expires_at).toFixed(1)} min`;
  });

  await check("10i. sans autorisation : A demande, B doit accepter ; un intrus ne peut rien", async () => {
    await settings("B", { session_minutes: 5 });
    const s = await createSearchWhenAllowed(A, ids.B);
    await rpc(B, "accept_search", { p_session_id: s.id });
    ctx.extSession = s.id;
    const r1 = await rpc(A, "extend_session", { p_session_id: s.id });
    const r2 = await rpc(A, "extend_session", { p_session_id: s.id });
    assert(r1.status === "requested" && r2.status === "requested", `${r1.status} / ${r2.status}`);
    assert(r1.session.extension_requested_by === ids.A, "demandeur non enregistré");
    await expectError(A.rpc("respond_extension", { p_session_id: s.id, p_accept: true }), "no_extension_request");
    await expectError(D.rpc("extend_session", { p_session_id: s.id }), "search_not_found");
    return "demande en attente de B";
  });

  await check("10j. B accepte → +5 min ; B demande à son tour, A refuse → rien ne change", async () => {
    requireContext(ctx.extSession);
    const { data: row } = await A.from("search_sessions").select("expires_at").eq("id", ctx.extSession).single();
    const before = minutesUntil(row.expires_at);
    const accepted = await rpc(B, "respond_extension", { p_session_id: ctx.extSession, p_accept: true });
    const gained = minutesUntil(accepted.expires_at) - before;
    assert(Math.abs(gained - 5) < 0.2 && accepted.extended_minutes === 5 && accepted.extension_requested_by === null, `+${gained.toFixed(1)} min`);
    const asked = await rpc(B, "extend_session", { p_session_id: ctx.extSession });
    assert(asked.status === "requested", asked.status);
    const refused = await rpc(A, "respond_extension", { p_session_id: ctx.extSession, p_accept: false });
    assert(refused.expires_at === accepted.expires_at && refused.extension_requested_by === null, "refus mal appliqué");
    return `+${gained.toFixed(1)} min puis refus`;
  });

  await check("10k. trop tôt (plus de 10 min restantes) → refusé ; session terminée → refusé", async () => {
    requireContext(ctx.extSession);
    await rpc(A, "extend_session", { p_session_id: ctx.extSession });
    const r = await rpc(B, "respond_extension", { p_session_id: ctx.extSession, p_accept: true }); // ≈ 15 min restantes
    assert(minutesUntil(r.expires_at) > 10 && r.extended_minutes === 10, `${minutesUntil(r.expires_at).toFixed(1)} min`);
    await expectError(A.rpc("extend_session", { p_session_id: ctx.extSession }), "extension_too_early");
    await settings("B", { session_minutes: 60 });
    await rpc(A, "end_search", { p_session_id: ctx.extSession });
    return expectError(A.rpc("extend_session", { p_session_id: ctx.extSession }), "search_not_active");
  });
});

// =============================================================================
await step(11, "Blocage : amitié supprimée, session terminée, plus rien de possible", async (check) => {
  requireContext(ctx.acSession);
  await rpc(A, "block_user", { p_user_id: ids.C });

  await check("11a. la session active A–C est terminée", async () => {
    const { data } = await A.from("search_sessions").select("status").eq("id", ctx.acSession).single();
    assert(data?.status === "ended", `statut ${data?.status}`);
  });
  await check("11b. C n'est plus dans les amis de A", async () => {
    assert(!friendIn(await friendsOf(A), ids.C), "C est encore ami");
  });
  await check("11c. C ne peut plus envoyer de demande ni chercher A, ni le trouver", async () => {
    const again = await sendRequest(C, usernames.A);
    assert(again.error === "unavailable", `demande : ${JSON.stringify(again)}`);
    await expectError(C.rpc("create_search", { p_target_id: ids.A }), "not_friends");
    const found = await rpc(C, "find_profile_by_username", { p_username: usernames.A });
    assert(found.length === 0, "C trouve encore A par son pseudo");
  });
});

// =============================================================================
await step(12, "Qui peut m'envoyer une demande d'ami (réglage de D)", async (check) => {
  requireContext(ids.D, ids.E);

  await check("12a. 'personne' → la demande de E est refusée (message neutre)", async () => {
    await settings("D", { friend_requests_from: "personne" });
    const r = await sendRequest(E, usernames.D);
    assert(r.error === "unavailable", JSON.stringify(r));
  });

  await check("12b. 'lien' → refusée sans jeton, acceptée avec le jeton de D", async () => {
    await settings("D", { friend_requests_from: "lien" });
    const without = await sendRequest(E, usernames.D);
    assert(without.error === "unavailable", `sans jeton : ${JSON.stringify(without)}`);
    const token = await rpc(D, "create_friend_invite");
    const withToken = await sendRequest(E, usernames.D, token);
    assert(withToken.result === "sent", `avec jeton : ${JSON.stringify(withToken)}`);
  });
});

// =============================================================================
await step(13, "Notifications (logique de send-push/messages.ts)", async (check) => {
  const { buildMessages, shouldSend } = await import("../supabase/functions/send-push/messages.ts");
  const names = new Map([["a", "Emma Martin"], ["b", "Rose"]]);
  const now = Date.now();
  const session = (status, extra = {}) => ({
    id: "s", requester_id: "a", target_id: "b", status, ended_by: null,
    created_at: new Date(now).toISOString(), expires_at: new Date(now + 15 * 60_000).toISOString(), ...extra,
  });
  const muted = { notify_searches: false, notify_friend_requests: false, notify_accepted: false };

  await check("13a. recherche automatique : part même si notify_searches = false", () => {
    const [m] = buildMessages({ type: "INSERT", table: "search_sessions", record: session("active"), old_record: null }, names);
    assert(m && shouldSend(m, muted), "notification non envoyée");
    assert(m.title === "Emma te cherche" && m.url === "/demande/s", `${m.title} → ${m.url}`);
    return `« ${m.title} — ${m.body} »`;
  });
  await check("13b. demande de recherche : respecte notify_searches, ouvre /demande/:id", () => {
    const [m] = buildMessages({ type: "INSERT", table: "search_sessions", record: session("pending"), old_record: null }, names);
    assert(m.title === "Emma veut te retrouver" && m.url === "/demande/s", `${m.title} → ${m.url}`);
    assert(!shouldSend(m, muted) && shouldSend(m, {}), "réglage ignoré");
  });
  await check("13c. demande d'ami → /amis/demandes ; acceptée → /amis", () => {
    const f = { id: "f", requester_id: "a", addressee_id: "b", status: "pending" };
    const [req] = buildMessages({ type: "INSERT", table: "friendships", record: f, old_record: null }, names);
    const [ok] = buildMessages({ type: "UPDATE", table: "friendships", record: { ...f, status: "accepted" }, old_record: f }, names);
    assert(req.body === "Emma veut être ton pote" && req.url === "/amis/demandes", `${req.body} → ${req.url}`);
    assert(ok.body === "Rose a accepté ta demande" && ok.url === "/amis", `${ok.body} → ${ok.url}`);
    assert(!shouldSend(req, muted), "notify_friend_requests ignoré");
  });
  await check("13e. prolongation : demande → l'autre (Accepter / Refuser), acceptation → le demandeur", () => {
    const active = session("active", { extended_minutes: 0, extension_requested_by: null, reminder_sent_at: null });
    const [ask] = buildMessages({ type: "UPDATE", table: "search_sessions", record: { ...active, extension_requested_by: "a" }, old_record: active }, names);
    assert(ask.recipientId === "b" && ask.title === "Emma veut prolonger" && ask.actions?.length === 2, `${ask.recipientId} ${ask.title}`);
    const [ok] = buildMessages({
      type: "UPDATE", table: "search_sessions",
      record: { ...active, extended_minutes: 15, extended_by: "a", extension_requested_by: "a" },
      old_record: { ...active, extension_requested_by: "a" },
    }, names);
    assert(ok.recipientId === "a" && ok.title === "Prolongation acceptée", `${ok.recipientId} ${ok.title}`);
    return `« ${ask.title} » → ${ask.url}`;
  });
  await check("13f. prolongation directe : l'autre est TOUJOURS prévenu ; rappel 5 min aux deux", () => {
    const active = session("active", { extended_minutes: 0, extension_requested_by: null, reminder_sent_at: null });
    const direct = buildMessages({ type: "UPDATE", table: "search_sessions", record: { ...active, extended_minutes: 15, extended_by: "b" }, old_record: active }, names);
    const toA = direct.find((m) => m.recipientId === "a");
    assert(toA?.setting === "always" && toA.body.startsWith("Rose a prolongé"), toA?.body);
    const reminders = buildMessages({ type: "UPDATE", table: "search_sessions", record: { ...active, reminder_sent_at: "x" }, old_record: active }, names);
    assert(reminders.length === 2 && reminders.every((m) => m.title.startsWith("Plus que 5 min")), `${reminders.length} rappel(s)`);
    assert(shouldSend(reminders[0], {}) && !shouldSend(reminders[0], muted), "rappel : réglage ignoré");
    return `« ${reminders[0].title} »`;
  });
  await check("13g. notification de test : à moi seul, toujours envoyée", () => {
    const [m] = buildMessages({ type: "TEST", table: "test", record: { user_id: "a" }, old_record: null }, names);
    assert(m.recipientId === "a" && m.setting === "always" && m.url === "/parametres", JSON.stringify(m));
  });
  await check("13d. aucune notification pour un refus ni pour des retrouvailles", () => {
    const refused = buildMessages({ type: "UPDATE", table: "search_sessions", record: session("refused"), old_record: session("pending") }, names);
    const found = buildMessages({ type: "UPDATE", table: "search_sessions", record: session("ended", { found_at: "x", ended_by: "a" }), old_record: session("active") }, names);
    assert(refused.length === 0 && found.length === 0, `${refused.length} + ${found.length} message(s)`);
  });
});

// =============================================================================
await step(14, "Itinéraires (logique de route/logic.ts, sans appel réseau)", async (check) => {
  const logic = await import("../supabase/functions/route/logic.ts");
  const sid = "0b6f1c2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b";

  await check("14a. requêtes validées : coordonnées, mode, identifiant de session", () => {
    const ok = logic.parseRequest({ action: "route", sessionId: sid, mode: "transit", from: { lat: 48.9, lng: 2.05 }, to: { lat: 48.85, lng: 2.35 } });
    assert(ok?.mode === "transit", "requête valide refusée");
    for (const bad of [
      { action: "route", sessionId: sid, mode: "plane", from: { lat: 1, lng: 1 }, to: { lat: 1, lng: 1 } },
      { action: "route", sessionId: "x", mode: "walk", from: { lat: 1, lng: 1 }, to: { lat: 1, lng: 1 } },
      { action: "route", sessionId: sid, mode: "walk", from: { lat: 95, lng: 1 }, to: { lat: 1, lng: 1 } },
      { action: "reverse", sessionId: sid, point: { lat: "48", lng: 2 } },
    ]) assert(logic.parseRequest(bad) === null, `acceptée : ${JSON.stringify(bad)}`);
  });

  await check("14b. Île-de-France : Carrières-sous-Poissy, Paris, Meaux oui ; Rouen, Abidjan non", () => {
    const idf = [[48.947, 2.04], [48.8566, 2.3522], [48.96, 2.88]].every(([lat, lng]) => logic.isInIleDeFrance({ lat, lng }));
    const out = [[49.44, 1.1], [5.36, -4.008]].some(([lat, lng]) => logic.isInIleDeFrance({ lat, lng }));
    assert(idf && !out, "boîte de l'Île-de-France incorrecte");
  });

  await check("14c. PRIM : durée, correspondances, lignes (RER A, M14…) et tracé", () => {
    const r = logic.parsePrimJourneys({
      journeys: [{
        type: "best", duration: 2940, nb_transfers: 1,
        sections: [
          { type: "street_network", geojson: { coordinates: [[2.04, 48.947], [2.05, 48.94]] } },
          { type: "public_transport", display_informations: { commercial_mode: "RER", code: "A", color: "E3051C", text_color: "FFFFFF" }, geojson: { coordinates: [[2.05, 48.94], [2.3, 48.87]] } },
          { type: "transfer" },
          { type: "public_transport", display_informations: { commercial_mode: "Métro", code: "14", color: "62259D", text_color: "FFFFFF" }, geojson: { coordinates: [[2.3, 48.87], [2.35, 48.85]] } },
        ],
      }],
    });
    assert(r && r.duration === 2940 && r.transit.transfers === 1, JSON.stringify(r?.transit));
    const labels = r.transit.lines.map((l) => l.label).join(", ");
    assert(labels === "RER A, M14" && r.transit.lines[0].color === "#E3051C", labels);
    assert(r.geometry.length === 3 && r.distance > 20_000, `${r.geometry.length} tronçons, ${r.distance} m`);
    return `${labels} · ${Math.round(r.duration / 60)} min · ${r.transit.transfers} correspondance`;
  });

  await check("14d. noms de lignes : T3a, Bus 258, Train J", () => {
    const got = [["Tramway", "T3a"], ["Bus", "258"], ["Transilien", "J"]].map(([m, c]) => logic.lineLabel(m, c)).join(", ");
    assert(got === "T3a, Bus 258, Train J", got);
  });

  await check("14e. openrouteservice : distance, durée, tracé ; ville par géocodage inverse", () => {
    const r = logic.parseOrsDirections({ features: [{ geometry: { coordinates: [[2.35, 48.85], [2.36, 48.86]] }, properties: { summary: { distance: 1500, duration: 1080 } } }] }, "walk");
    assert(r && r.distance === 1500 && r.duration === 1080 && r.geometry[0].length === 2, JSON.stringify(r));
    assert(logic.parseOrsDirections({ error: { code: 2004 } }, "car") === null, "erreur ORS non détectée");
    const city = logic.parseReverse({ features: [{ properties: { locality: "Abidjan", country: "Côte d'Ivoire" } }] });
    assert(city.city === "Abidjan" && city.country === "Côte d'Ivoire", JSON.stringify(city));
  });

  await check("14f. cache : clé arrondie à ≈ 10 m, sans identifiant de session", () => {
    const a = logic.cacheKey({ action: "route", sessionId: sid, mode: "walk", from: { lat: 48.85661, lng: 2.35221 }, to: { lat: 48.9, lng: 2.3 } });
    const b = logic.cacheKey({ action: "route", sessionId: sid, mode: "walk", from: { lat: 48.85664, lng: 2.35218 }, to: { lat: 48.9, lng: 2.3 } });
    assert(a === b && !a.includes(sid), a);
  });
});

// =============================================================================
await step(15, "Nettoyage : tous les comptes de test suppriment leur compte", async (check) => {
  for (const [client, channel] of channels) await client.removeChannel(channel).catch(() => {});
  const remaining = [];
  clients.G = G;
  for (const name of [...ACTORS, "G"]) {
    if (!ids[name]) continue;
    const client = clients[name];
    const ok = await check(`${name} : compte supprimé`, async () => {
      const { error } = await client.rpc("delete_my_account");
      if (error) throw new Error(`delete_my_account : ${describeError(error)}`);
      const { data: profile } = await client.from("profiles").select("id").eq("id", ids[name]);
      assert(profile?.length === 0, "le profil existe encore");
    });
    if (!ok) remaining.push(`${name} (${ids[name]})`);
    await client.auth.signOut({ scope: "local" }).catch(() => {});
  }
  return remaining.length ? `⚠️ à supprimer à la main : ${remaining.join(", ")}` : "rien à supprimer à la main";
});

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} étapes réussies\n`);

// Pas de process.exit() immédiat : sous Windows, il fait planter Node pendant la
// fermeture des sockets. On laisse le processus se terminer, avec un filet de sécurité.
for (const client of Object.values(clients)) client.realtime.disconnect();
process.exitCode = passed === results.length ? 0 : 1;
setTimeout(() => process.exit(), 2000).unref();
