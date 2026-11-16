// =============================================================================
// Findly — events-sync : transformation des événements des sources (logique pure)
// =============================================================================
// Aucune dépendance : importé par index.ts (Deno) et testé par scripts/e2e-events.mjs (Node).
// =============================================================================

export type Category = "music" | "food" | "market" | "culture" | "sport" | "family" | "party" | "nature" | "other";

/** Ligne de public.events (sans id ni dates techniques). */
export type EventRow = {
  source: "openagenda" | "datatourisme";
  source_id: string;
  title: string;
  summary: string;
  category: Category;
  starts_at: string;
  ends_at: string;
  /** Créneaux à venir [[début, fin], …]. */
  slots: [string, string][];
  lat: number;
  lng: number;
  venue: string;
  address: string;
  city: string;
  image_url: string | null;
  image_credits: string | null;
  link: string | null;
  is_free: boolean | null;
  price_text: string | null;
  licensor: string | null;
  licensor_url: string | null;
  source_updated_at: string | null;
  status: number;
};

/** Jusqu'où on regarde (jours). */
export const HORIZON_DAYS = 31;

// Mots entiers (« vin » ne doit pas attraper « Vincent »), accents compris.
const words = (list: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, "iu");

// Mots-clés → catégorie (le premier groupe qui correspond l'emporte).
const CATEGORY_WORDS: [Category, RegExp][] = [
  ["market", words("march[ée]s?|brocantes?|vide[- ]greniers?|braderies?|foires?|puces|bourse d['’]échanges|march[ée] de no[ëe]l")],
  ["family", words("enfants?|famille|familial|jeune public|tout[- ]petits|b[ée]b[ée]s?|contes?|marionnettes?|kids|d[èe]s \\d+ ans|go[ûu]ter")],
  ["food", words("gastronomi\\p{L}*|d[ée]gustations?|food|cuisine|culinaire|repas|d[îi]ner|brunch|vins?|bi[èe]res?|ap[ée]ro|banquet|pique[- ]nique")],
  ["sport", words("sports?|sportive?|course|marathon|trail|match|tournoi|v[ée]lo|randonn[ée]e|yoga|foot(ball)?|basket|tennis|natation|escalade|fitness")],
  ["music", words("concerts?|musique|musical|musicale|jazz|rock|rap|[ée]lectro|dj|chorale|orchestre|op[ée]ra|chansons?|baroque|symphoni\\p{L}*|r[ée]cital|hip[- ]hop|tribute|trio|quartet|quintet|fanfare|piano|harpe|guitare")],
  ["party", words("f[êe]tes?|soir[ée]es?|bal|carnaval|guinguette|dancing|swing|salsa|lindy hop|karaok[ée]")],
  ["culture", words("expo|expositions?|mus[ée]es?|th[ée][âa]tre|cin[ée]ma|spectacles?|conf[ée]rences?|lectures?|visites?|patrimoine|art|arts|danse|com[ée]die|cirque|acrobates?|po[ée]sie|biblioth[èe]que|m[ée]diath[èe]que|projection|humour|seul en sc[èe]ne|impro|improvisation|pi[èe]ce|com[ée]diens?")],
  ["nature", words("nature|jardins?|parcs?|for[êe]ts?|balades?|plein air|botanique|environnement|oiseaux|ferme")],
];

/** Le titre d'abord, puis les mots-clés de l'organisateur, puis la description. */
export function guessCategory(...texts: (string | null | undefined)[]): Category {
  for (const text of texts) {
    if (!text) continue;
    for (const [category, re] of CATEGORY_WORDS) if (re.test(text)) return category;
  }
  return "other";
}

// Événements professionnels (emploi, entreprise, formations pour les pros) : pas une sortie.
const PROFESSIONAL = words(
  "recrutement|emploi|job dating|business|entreprises?|entrepreneur\\p{L}*|micro[- ]entreprise|cr[ée]ation d['’]entreprise|tr[ée]sorerie|facture [ée]lectronique|convention d['’]affaires|orientation|formations?|france travail|m[ée]tiers|relais|m[ée]diation|enseignants|professionnels|sensibilisation|webinaire|personal branding|ess|conseil municipal|r[ée]union publique|enqu[êe]te publique" +
    // Finance, recherche et monde du travail : séminaires, investissement, offres d'emploi.
    "|private equity|lev[ée]e de fonds|investisseurs?|fintech|start-?ups?|deals?|s[ée]minaires?|colloques?|symposium|doctorants?|soutenance|post-universitaire" +
    "|employeurs|cdi|cdd|alternance|candidat(?:e|s|es)?|statut juridique|comptables?|ressources humaines|management" +
    // Pas une sortie : en ligne, ou réservé à un public inscrit ailleurs.
    "|(?:conf[ée]rences?|ateliers?|cours|rencontres?) en ligne|visioconf[ée]rences?|webinars?" +
    "|r[ée]serv[ée]e?s? aux (?:inscrits|adh[ée]rents|membres|salari[ée]s|entreprises|professionnels|agents)",
);

/** « Test Villeurbanne », « test-mapado-sync », « fcbb2026test2 »… mais pas « Contest » ni « Attestation ». */
export function isTestAgenda(name: string): boolean {
  return /(?:^|[^\p{L}])test(?:[^\p{L}]|$)|\bsynchro\b/iu.test(name);
}

export function isProfessional(title: string, summary: string): boolean {
  return PROFESSIONAL.test(title) || /(?:^|\s)anim[ée] par (?:l['’]|la |le |les )?(?:adie|bge|cci|cma|bpvf|insee|essec|france travail)/iu.test(summary);
}

export function guessFree(conditions: string | null | undefined): boolean | null {
  if (!conditions) return null;
  if (/\b(gratuit|entr[ée]e libre|libre et gratuit|free)\b/i.test(conditions)) return true;
  if (/\d\s?(€|euros?)/i.test(conditions)) return false;
  return null;
}

// deno-lint-ignore no-explicit-any
type Any = any;

/** Texte dans la bonne langue (fr d'abord) ; les champs OpenAgenda sont multilingues. */
export function pickLang(value: Any): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  return String(value.fr ?? value.en ?? Object.values(value).find((v) => typeof v === "string") ?? "");
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Créneaux pas encore terminés (dans l'horizon), du plus proche au plus lointain (60 au plus). */
export function upcomingTimings(timings: Any, now: number): [string, string][] {
  if (!Array.isArray(timings)) return [];
  const horizon = now + HORIZON_DAYS * 86_400_000;
  const slots: [number, number][] = [];
  for (const t of timings) {
    const begin = Date.parse(t?.begin);
    const end = Date.parse(t?.end);
    if (!Number.isFinite(begin) || !Number.isFinite(end) || end < begin) continue;
    if (end <= now || begin > horizon) continue;
    slots.push([begin, end]);
  }
  return slots
    .sort((a, b) => a[0] - b[0])
    .slice(0, 60)
    .map(([b, e]) => [new Date(b).toISOString(), new Date(e).toISOString()]);
}

/** Prochain créneau qui n'est pas terminé (dans l'horizon), ou null. */
export function nextTiming(timings: Any, now: number): { begin: string; end: string } | null {
  const first = upcomingTimings(timings, now)[0];
  return first ? { begin: first[0], end: first[1] } : null;
}

function imageUrl(image: Any): string | null {
  if (!image || typeof image !== "object" || typeof image.base !== "string") return null;
  const variant = Array.isArray(image.variants) ? image.variants.find((v: Any) => v?.type === "base") : null;
  const file = variant?.filename ?? image.filename;
  return typeof file === "string" ? `${image.base}${file}` : null;
}

/**
 * Événement OpenAgenda → ligne de public.events.
 * null : à ignorer (en ligne uniquement, sans position, sans créneau à venir, retiré).
 */
export function fromOpenAgenda(e: Any, now = Date.now()): EventRow | null {
  if (!e || e.removed || e.uid == null) return null;
  if (e.attendanceMode === 2) return null; // en ligne uniquement
  const loc = e.location ?? {};
  const lat = Number(loc.latitude);
  const lng = Number(loc.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  const slots = upcomingTimings(e.timings, now);
  if (slots.length === 0) return null;
  const title = clean(pickLang(e.title));
  if (!title) return null;
  const summary = clean(pickLang(e.description));
  if (isProfessional(title, summary)) return null;
  // Licence Ouverte : on doit citer l'organisation qui publie. Sans elle (pas de bloc « rights »),
  // on ne réutilise pas l'événement. Les agendas de test ne sont pas de vraies sorties.
  const licensor = e.rights?.licensor?.name ? clip(clean(String(e.rights.licensor.name)), 200) : "";
  if (!licensor || isTestAgenda(licensor)) return null;
  const conditions = clean(pickLang(e.conditions));
  const keywords = Array.isArray(e.keywords?.fr) ? e.keywords.fr.join(" ") : Array.isArray(e.keywords) ? e.keywords.join(" ") : "";
  return {
    source: "openagenda",
    source_id: String(e.uid),
    title: clip(title, 200),
    summary: clip(summary, 1000),
    category: guessCategory(title, keywords, summary),
    starts_at: slots[0][0],
    ends_at: slots[0][1],
    slots,
    lat,
    lng,
    venue: clip(clean(String(loc.name ?? "")), 200),
    address: clip(clean(String(loc.address ?? "")), 300),
    city: clip(clean(String(loc.city ?? loc.adminLevel4 ?? "")), 120),
    image_url: imageUrl(e.image),
    image_credits: e.imageCredits ? clip(clean(String(e.imageCredits)), 255) : null,
    link: typeof e.canonicalUrl === "string" ? e.canonicalUrl : null,
    is_free: guessFree(conditions),
    price_text: conditions ? clip(conditions, 255) : null,
    licensor,
    licensor_url: typeof e.rights?.licensor?.url === "string" ? e.rights.licensor.url : null,
    source_updated_at: typeof e.updatedAt === "string" ? new Date(e.updatedAt).toISOString() : null,
    status: Number.isInteger(e.status) ? e.status : 1,
  };
}
