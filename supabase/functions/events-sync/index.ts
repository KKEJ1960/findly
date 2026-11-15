// =============================================================================
// Findly — Edge Function events-sync : récupère les événements publics
// =============================================================================
// Appelée par la base toutes les 2 h (pg_cron → pg_net, en-tête x-webhook-secret).
//
// Source OpenAgenda (clé OPENAGENDA_KEY, côté serveur uniquement) :
//   - recherche sur tous les agendas (/v2/events) quand OpenAgenda a ouvert l'accès ;
//   - sinon, les agendas listés dans OPENAGENDA_AGENDAS (uids ou noms courts, séparés par des virgules).
// Synchronisation progressive : on reprend là où on s'était arrêté (« mis à jour depuis »),
// en s'arrêtant avant la limite de temps de la fonction.
//
// Secrets : OPENAGENDA_KEY, PUSH_WEBHOOK_SECRET ; optionnel : OPENAGENDA_AGENDAS.
// SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement.
// verify_jwt = false (config.toml) : seul l'appel de la base (secret partagé) est accepté.
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import { type EventRow, fromOpenAgenda, HORIZON_DAYS } from "./logic.ts";

function requireEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

const supabase = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});
const WEBHOOK_SECRET = requireEnv("PUSH_WEBHOOK_SECRET");
const OA_KEY = Deno.env.get("OPENAGENDA_KEY")?.trim() ?? "";
const OA_AGENDAS = (Deno.env.get("OPENAGENDA_AGENDAS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const OA_BASE = "https://api.openagenda.com/v2";

/** On s'arrête avant la limite de la fonction ; la suite au prochain passage. */
const TIME_BUDGET_MS = 100_000;
const PAGE_SIZE = 300;
/** À augmenter quand la transformation des événements change (catégories, filtres). */
const SYNC_VERSION = "v3";

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

class Refused extends Error {}

// deno-lint-ignore no-explicit-any
async function oaGet(path: string, params: URLSearchParams): Promise<any> {
  const res = await fetch(`${OA_BASE}${path}?${params}`, { headers: { key: OA_KEY } });
  if (res.status === 401 || res.status === 403) throw new Refused(`OpenAgenda ${res.status} sur ${path}`);
  if (!res.ok) throw new Error(`OpenAgenda ${res.status} sur ${path}`);
  return await res.json();
}

async function upsert(rows: EventRow[], removed: string[]): Promise<void> {
  if (rows.length) {
    const { error } = await supabase.from("events").upsert(
      rows.map((r) => ({ ...r, updated_at: new Date().toISOString() })),
      { onConflict: "source,source_id" },
    );
    if (error) throw new Error(`upsert: ${error.message}`);
  }
  if (removed.length) {
    const { error } = await supabase.from("events").delete().eq("source", "openagenda").in("source_id", removed);
    if (error) throw new Error(`delete: ${error.message}`);
  }
}

/**
 * Parcourt une liste d'événements triée par date de mise à jour, à partir du curseur.
 * Renvoie le nouveau curseur et le nombre d'événements enregistrés.
 */
async function syncPath(path: string, since: string | null, deadline: number): Promise<{ cursor: string | null; count: number }> {
  let cursor = since;
  let count = 0;
  let after: string[] | null = null;
  const until = new Date(Date.now() + HORIZON_DAYS * 86_400_000).toISOString();
  while (Date.now() < deadline) {
    const params = new URLSearchParams({ size: String(PAGE_SIZE), sort: "updatedAt.asc", monolingual: "fr", detailed: "1" });
    params.append("relative[]", "current");
    params.append("relative[]", "upcoming");
    params.set("timings[lte]", until);
    if (since) params.set("updatedAt[gte]", since);
    for (const a of after ?? []) params.append("after[]", a);
    const page = await oaGet(path, params);
    // deno-lint-ignore no-explicit-any
    const events: any[] = Array.isArray(page?.events) ? page.events : [];
    const rows: EventRow[] = [];
    const removed: string[] = [];
    for (const e of events) {
      const row = fromOpenAgenda(e);
      if (row) rows.push(row);
      else if (e?.uid != null) removed.push(String(e.uid));
      if (typeof e?.updatedAt === "string" && (!cursor || e.updatedAt > cursor)) cursor = e.updatedAt;
    }
    await upsert(rows, removed);
    count += rows.length;
    if (!Array.isArray(page?.after) || events.length === 0) break;
    after = page.after.map(String);
  }
  return { cursor, count };
}

async function readCursor(key: string): Promise<string | null> {
  const { data } = await supabase.from("events_sync_state").select("cursor_at").eq("source", key).maybeSingle();
  return data?.cursor_at ?? null;
}

async function writeState(key: string, cursor: string | null, count: number, error: string | null = null) {
  await supabase.from("events_sync_state").upsert({
    source: key,
    cursor_at: cursor,
    last_run_at: new Date().toISOString(),
    last_count: count,
    last_error: error,
  });
}

/** « 12345678 » ou nom court (« mairie-de-poissy ») → uid de l'agenda. */
async function agendaUid(entry: string): Promise<string | null> {
  if (/^\d+$/.test(entry)) return entry;
  const params = new URLSearchParams({ slug: entry, size: "1" });
  const page = await oaGet("/agendas", params);
  const uid = Array.isArray(page?.agendas) ? page.agendas[0]?.uid : null;
  return uid != null ? String(uid) : null;
}

async function syncOpenAgenda(deadline: number): Promise<Record<string, unknown>> {
  try {
    const key = `openagenda:${SYNC_VERSION}:global`;
    const r = await syncPath("/events", await readCursor(key), deadline);
    await writeState(key, r.cursor, r.count);
    return { mode: "global", count: r.count };
  } catch (err) {
    if (!(err instanceof Refused) || OA_AGENDAS.length === 0) throw err;
  }
  // Accès à la recherche globale pas encore ouvert : agendas choisis un par un,
  // chacun avec son propre curseur (une coupure ne fait rien oublier).
  const report: Record<string, number | string> = {};
  let total = 0;
  for (const entry of OA_AGENDAS) {
    if (Date.now() >= deadline) {
      report[entry] = "reporté au prochain passage";
      continue;
    }
    try {
      const uid = await agendaUid(entry);
      if (!uid) {
        report[entry] = "agenda introuvable";
        continue;
      }
      // Version du tri dans la clé : quand le tri change, tout est retraité une fois.
      const key = `openagenda:${SYNC_VERSION}:${uid}`;
      const r = await syncPath(`/agendas/${uid}/events`, await readCursor(key), deadline);
      await writeState(key, r.cursor, r.count);
      report[entry] = r.count;
      total += r.count;
    } catch (err) {
      report[entry] = err instanceof Error ? err.message : String(err);
    }
  }
  await writeState("openagenda", null, total, "recherche globale pas encore ouverte : agendas choisis");
  return { mode: "agendas", count: total, agendas: report };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  if (!safeEqual(req.headers.get("x-webhook-secret") ?? "", WEBHOOK_SECRET)) return new Response("Unauthorized", { status: 401 });

  const deadline = Date.now() + TIME_BUDGET_MS;
  const report: Record<string, unknown> = {};
  if (OA_KEY) {
    try {
      report.openagenda = await syncOpenAgenda(deadline);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("events-sync openagenda:", message);
      await writeState("openagenda", null, 0, message.slice(0, 500));
      report.openagenda = { error: message };
    }
  } else {
    report.openagenda = "clé OPENAGENDA_KEY absente";
  }
  return Response.json(report);
});
