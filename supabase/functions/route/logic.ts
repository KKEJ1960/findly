// =============================================================================
// Edge Function « route » — logique pure (aucun appel réseau, aucun secret)
// =============================================================================
// Validation des requêtes, lecture des réponses openrouteservice et PRIM (IDFM).
// Testée par scripts/e2e-test.mjs (Node importe ce fichier directement).
// =============================================================================

export type Point = { lat: number; lng: number };
export type Mode = "walk" | "bike" | "car" | "transit";

/** Qui autorise le calcul : une recherche active, ou un lieu (null : nommer un nouveau fanion). */
export type RouteAccess = { sessionId: string } | { placeId: string | null };

export type RouteRequest =
  | { action: "route"; access: RouteAccess; from: Point; to: Point; mode: Mode }
  | { action: "reverse"; access: RouteAccess; point: Point; detail: "city" | "place" };

export type TransitLine = { label: string; mode: string; color: string | null; textColor: string | null };

/**
 * Étape du guidage pas à pas (openrouteservice) : la manœuvre a lieu au point
 * geometry[0][wayPoints[0]]. type : 0 gauche, 1 droite, 2 franchement à gauche,
 * 3 franchement à droite, 4 légèrement à gauche, 5 légèrement à droite, 6 tout droit,
 * 7 entrer dans un rond-point, 8 sortir du rond-point, 9 demi-tour, 10 arrivée,
 * 11 départ, 12 rester à gauche, 13 rester à droite.
 */
export type RouteStep = {
  type: number;
  instruction: string;
  name: string;
  distance: number;
  duration: number;
  wayPoints: [number, number];
  exit?: number;
};

export type RouteResult = {
  mode: Mode;
  /** Mètres (somme des tronçons). */
  distance: number;
  /** Secondes. */
  duration: number;
  /** Tracé : une liste de lignes [lng, lat]. */
  geometry: [number, number][][];
  transit?: { transfers: number; lines: TransitLine[] };
  /** Guidage pas à pas (à pied, vélo, voiture). */
  steps?: RouteStep[];
};

export type ReverseResult = { city: string | null; country: string | null };
export type PlaceNameResult = { name: string | null; city: string | null };

export const ORS_PROFILE: Record<Exclude<Mode, "transit">, string> = {
  walk: "foot-walking",
  bike: "cycling-regular",
  car: "driving-car",
};

const MODES: ReadonlySet<string> = new Set<Mode>(["walk", "bike", "car", "transit"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePoint(value: unknown): Point | null {
  const p = value as Partial<Point> | null;
  if (!p || typeof p.lat !== "number" || typeof p.lng !== "number") return null;
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null;
  return { lat: p.lat, lng: p.lng };
}

/** sessionId ou placeId valide ; undefined si aucun des deux ; null si invalide. */
function parseAccess(b: Record<string, unknown>): RouteAccess | null | undefined {
  if (b.sessionId !== undefined) return typeof b.sessionId === "string" && UUID.test(b.sessionId) ? { sessionId: b.sessionId } : null;
  if (b.placeId !== undefined) return typeof b.placeId === "string" && UUID.test(b.placeId) ? { placeId: b.placeId } : null;
  return undefined;
}

/** Requête du navigateur → requête validée, ou null (400). */
export function parseRequest(body: unknown): RouteRequest | null {
  const b = body as Record<string, unknown> | null;
  if (!b) return null;
  const access = parseAccess(b);
  if (access === null) return null;
  if (b.action === "reverse") {
    const point = parsePoint(b.point);
    const detail = b.detail === "place" ? "place" : "city";
    // Sans recherche ni lieu : seulement pour nommer un nouveau fanion.
    if (!point || (access === undefined && detail !== "place")) return null;
    return { action: "reverse", access: access ?? { placeId: null }, point, detail };
  }
  if (!access || ("placeId" in access && access.placeId === null)) return null;
  if (b.action !== "route" || typeof b.mode !== "string" || !MODES.has(b.mode)) return null;
  const from = parsePoint(b.from);
  const to = parsePoint(b.to);
  return from && to ? { action: "route", access, from, to, mode: b.mode as Mode } : null;
}

/** Boîte englobante de l'Île-de-France (même valeur que web/src/lib/geo.ts). */
export function isInIleDeFrance({ lat, lng }: Point): boolean {
  return lat >= 48.11 && lat <= 49.25 && lng >= 1.44 && lng <= 3.56;
}

/** Clé de cache (≈ 10 m) : deux demandes presque identiques partagent le résultat. */
export function cacheKey(req: RouteRequest): string {
  const r = (p: Point) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
  return req.action === "reverse" ? `rev-${req.detail}|${r(req.point)}` : `${req.mode}|${r(req.from)}|${r(req.to)}`;
}

function haversine(a: [number, number], b: [number, number]): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function lineLength(line: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += haversine(line[i - 1], line[i]);
  return total;
}

const isCoord = (c: unknown): c is [number, number] =>
  Array.isArray(c) && c.length >= 2 && typeof c[0] === "number" && typeof c[1] === "number";

// -----------------------------------------------------------------------------
// openrouteservice — POST /v2/directions/{profile}/geojson
// -----------------------------------------------------------------------------
export function parseOrsDirections(json: unknown, mode: Exclude<Mode, "transit">): RouteResult | null {
  // deno-lint-ignore no-explicit-any
  const feature = (json as any)?.features?.[0];
  const summary = feature?.properties?.summary;
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || !coords.every(isCoord)) return null;
  const line = coords.map((c: [number, number]) => [c[0], c[1]] as [number, number]);
  const steps: RouteStep[] = [];
  for (const segment of Array.isArray(feature?.properties?.segments) ? feature.properties.segments : []) {
    for (const s of Array.isArray(segment?.steps) ? segment.steps : []) {
      const wp = s?.way_points;
      if (!Array.isArray(wp) || wp.length !== 2 || !wp.every((i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < line.length)) continue;
      steps.push({
        type: Number.isInteger(s.type) ? s.type : 6,
        instruction: typeof s.instruction === "string" ? s.instruction.slice(0, 160) : "",
        name: typeof s.name === "string" && s.name !== "-" ? s.name.slice(0, 80) : "",
        distance: typeof s.distance === "number" ? s.distance : 0,
        duration: typeof s.duration === "number" ? s.duration : 0,
        wayPoints: [wp[0], wp[1]],
        ...(Number.isInteger(s.exit_number) ? { exit: s.exit_number } : {}),
      });
    }
  }
  return {
    mode,
    distance: typeof summary?.distance === "number" ? summary.distance : lineLength(line),
    duration: typeof summary?.duration === "number" ? summary.duration : 0,
    geometry: [line],
    ...(steps.length ? { steps } : {}),
  };
}

// -----------------------------------------------------------------------------
// PRIM (Navitia IDFM) — GET /marketplace/v2/navitia/journeys
// -----------------------------------------------------------------------------

/** « RER A », « M14 », « T3a », « Bus 258 », « Train J »… */
export function lineLabel(commercialMode: string, code: string): string {
  const mode = commercialMode.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const c = code.trim();
  if (mode.includes("metro")) return `M${c}`;
  if (mode.includes("rer")) return `RER ${c}`;
  if (mode.includes("tram")) return `T${c.replace(/^t/i, "")}`;
  if (mode.includes("transilien") || mode.includes("train") || mode.includes("ter")) return `Train ${c}`;
  if (mode.includes("bus")) return `Bus ${c}`;
  return c ? `${commercialMode} ${c}` : commercialMode;
}

const hexColor = (value: unknown): string | null =>
  typeof value === "string" && /^[0-9a-f]{6}$/i.test(value) ? `#${value}` : null;

export function parsePrimJourneys(json: unknown): RouteResult | null {
  // deno-lint-ignore no-explicit-any
  const journeys: any[] = Array.isArray((json as any)?.journeys) ? (json as any).journeys : [];
  if (journeys.length === 0) return null;
  const journey = journeys.find((j) => j?.type === "best") ?? journeys[0];
  if (typeof journey?.duration !== "number") return null;

  const geometry: [number, number][][] = [];
  const lines: TransitLine[] = [];
  // deno-lint-ignore no-explicit-any
  for (const section of (journey.sections ?? []) as any[]) {
    const coords = section?.geojson?.coordinates;
    if (Array.isArray(coords) && coords.length > 1 && coords.every(isCoord)) {
      geometry.push(coords.map((c: [number, number]) => [c[0], c[1]] as [number, number]));
    }
    if (section?.type === "public_transport") {
      const info = section.display_informations ?? {};
      const mode = String(info.commercial_mode ?? info.physical_mode ?? "Transport");
      const code = String(info.code ?? info.label ?? "");
      lines.push({ label: lineLabel(mode, code), mode, color: hexColor(info.color), textColor: hexColor(info.text_color) });
    }
  }

  return {
    mode: "transit",
    distance: geometry.reduce((sum, line) => sum + lineLength(line), 0),
    duration: journey.duration,
    geometry,
    transit: { transfers: typeof journey.nb_transfers === "number" ? journey.nb_transfers : Math.max(0, lines.length - 1), lines },
  };
}

// -----------------------------------------------------------------------------
// openrouteservice — GET /geocode/reverse (nom de la ville, mode longue distance)
// -----------------------------------------------------------------------------
export function parseReverse(json: unknown): ReverseResult {
  // deno-lint-ignore no-explicit-any
  const p = (json as any)?.features?.[0]?.properties ?? {};
  const pick = (...values: unknown[]) => values.find((v): v is string => typeof v === "string" && v.trim() !== "") ?? null;
  return {
    city: pick(p.locality, p.localadmin, p.county, p.region, p.name),
    country: pick(p.country),
  };
}

/** Nom proposé pour un fanion : lieu nommé, rue, quartier ou ville la plus proche. */
export function parseReversePlace(json: unknown): PlaceNameResult {
  // deno-lint-ignore no-explicit-any
  const p = (json as any)?.features?.[0]?.properties ?? {};
  const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
  const city = text(p.locality) ?? text(p.localadmin) ?? text(p.county);
  let name: string | null;
  if (p.layer === "address") name = text(p.street) ?? text(p.name);
  else name = text(p.name) ?? text(p.street) ?? text(p.neighbourhood) ?? city;
  if (name && name.length > 40) name = name.slice(0, 40).trim();
  return { name, city };
}
