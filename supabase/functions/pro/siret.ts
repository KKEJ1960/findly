// Vérification d'un SIRET avec l'API publique « Recherche d'entreprises » (data.gouv, gratuite, sans clé).
// Seul le SIRET (donnée publique) est envoyé. Logique pure + un appel réseau, testable avec Node.

export type SiretStatus = "verified" | "name_mismatch" | "closed" | "not_found" | "unavailable";

export type SiretCheck = {
  status: SiretStatus;
  siret: string;
  /** Nom officiel (raison sociale) et enseignes de l'établissement. */
  official_name: string | null;
  enseignes: string[];
  official_address: string | null;
  /** Distance entre l'adresse déclarée et l'établissement officiel (m), si connue. */
  distance_m: number | null;
  checked_at: string;
};

// deno-lint-ignore no-explicit-any
type Company = any;

const API = "https://recherche-entreprises.api.gouv.fr/search";

/** Formes juridiques et petits mots qui ne disent rien du nom. */
const NOISE = new Set([
  "sas", "sasu", "sarl", "eurl", "sa", "sci", "snc", "scop", "ei", "eirl", "ste", "societe", "association", "asso", "ets",
  "etablissements", "groupe", "france", "paris", "le", "la", "les", "de", "du", "des", "et", "l", "d", "au", "aux", "chez", "the", "and",
]);

function words(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t !== "" && !NOISE.has(t));
}

/** Les mots qui comptent (3 lettres au moins, sans « SARL », « le »…). */
export function nameTokens(name: string): string[] {
  return words(name).filter((t) => t.length >= 3);
}

/** Le nom collé, petits mots compris : « O'Bar » → « obar ». */
const compact = (name: string) => words(name).join("");

/** Le nom déclaré ressemble-t-il à l'un des noms officiels (raison sociale, enseigne, nom commercial) ? */
export function nameMatches(declared: string, officials: string[]): boolean {
  const mine = nameTokens(declared);
  const minePacked = compact(declared);
  if (mine.length === 0) return false;
  return officials.some((official) => {
    const theirs = nameTokens(official);
    const theirsPacked = compact(official);
    if (mine.some((t) => theirs.includes(t))) return true;
    // « LEPETITBISTROT » / « Le Petit Bistrot », « O'Bar » / « OBAR »
    return minePacked.length >= 4 && theirsPacked.length >= 4 && (theirsPacked.includes(minePacked) || minePacked.includes(theirsPacked));
  });
}

function distance(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
}

/** Verdict à partir de la réponse de l'API (null : aucune entreprise trouvée). */
export function assessSiret(
  siret: string,
  declared: { name: string; lat: number | null; lng: number | null },
  company: Company | null,
  now = new Date(),
): SiretCheck {
  const base = { siret, official_name: null, enseignes: [], official_address: null, distance_m: null, checked_at: now.toISOString() };
  if (!company) return { ...base, status: "not_found" };
  // deno-lint-ignore no-explicit-any
  const places: any[] = [company.siege, ...(company.matching_etablissements ?? [])].filter(Boolean);
  const place = places.find((p) => p?.siret === siret);
  if (!place) return { ...base, status: "not_found" };

  const enseignes: string[] = [...(place.liste_enseignes ?? []), place.nom_commercial].filter((s): s is string => typeof s === "string" && s.trim() !== "");
  const officialName: string | null = company.nom_complet ?? company.nom_raison_sociale ?? null;
  const lat = Number(place.latitude);
  const lng = Number(place.longitude);
  const check: SiretCheck = {
    ...base,
    status: "verified",
    official_name: officialName,
    enseignes,
    official_address: place.adresse ?? null,
    distance_m: declared.lat !== null && declared.lng !== null && Number.isFinite(lat) && Number.isFinite(lng) ? distance(declared as { lat: number; lng: number }, { lat, lng }) : null,
  };
  if (place.etat_administratif === "F" || company.etat_administratif === "C") return { ...check, status: "closed" };
  const officials = [officialName, company.nom_raison_sociale, company.sigle, ...enseignes].filter((s): s is string => typeof s === "string" && s !== "");
  if (!nameMatches(declared.name, officials)) return { ...check, status: "name_mismatch" };
  return check;
}

/** Interroge l'API ; null si aucune entreprise ; lève une erreur si l'API ne répond pas. */
export async function fetchCompany(siret: string, fetcher: typeof fetch = fetch): Promise<Company | null> {
  const url = `${API}?${new URLSearchParams({ q: siret, per_page: "1", minimal: "false" })}`;
  const res = await fetcher(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`recherche-entreprises ${res.status}`);
  const json = await res.json();
  // deno-lint-ignore no-explicit-any
  const results: any[] = Array.isArray(json?.results) ? json.results : [];
  return results.find((r) => r?.siren === siret.slice(0, 9)) ?? null;
}

/** Vérifie un SIRET de bout en bout ; « unavailable » si l'API est injoignable (on réessaiera). */
export async function checkSiret(siret: string, declared: { name: string; lat: number | null; lng: number | null }, fetcher: typeof fetch = fetch): Promise<SiretCheck> {
  try {
    return assessSiret(siret, declared, await fetchCompany(siret, fetcher));
  } catch {
    return { status: "unavailable", siret, official_name: null, enseignes: [], official_address: null, distance_m: null, checked_at: new Date().toISOString() };
  }
}
