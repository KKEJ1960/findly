// =============================================================================
// Edge Function « route » — logique pure (aucun appel réseau, aucun secret)
// =============================================================================
// Validation des requêtes, lecture des réponses openrouteservice et PRIM (IDFM).
// Testée par scripts/e2e-test.mjs (Node importe ce fichier directement).
// =============================================================================

export type Point = { lat: number; lng: number };
export type Mode = "walk" | "bike" | "car" | "transit";

/** Qui autorise le calcul : une recherche active, ou un lieu (null : nommer un nouveau fanion). */
export type RouteAccess = { sessionId: string } | { placeId: string | null } | { eventId: string };

export type RouteRequest =
  | { action: "route"; access: RouteAccess; from: Point; to: Point; mode: Mode }
  | { action: "reverse"; access: RouteAccess; point: Point; detail: "city" | "place" }
  | { action: "departures"; access: RouteAccess; stopId: string; lineId: string | null; direction: string | null };

export type TransitLine = { label: string; mode: string; color: string | null; textColor: string | null };

/** Étape d'un trajet en transports (feuille de route façon IDFM). Heures en ISO (fuseau de Paris). */
export type TransitLeg =
  | {
    kind: "walk";
    duration: number;
    distance: number;
    to: string | null;
    geometry: number | null;
    /** Point d'arrivée de la marche (l'arrêt ou l'entrée de la gare). */
    toCoord?: Point | null;
    /** Entrée / sortie de station à prendre (« Accès 2 - Rue de Rivoli »), quand le réseau la connaît. */
    entrance?: string | null;
    /** Position exacte de cette entrée. */
    entranceCoord?: Point | null;
  }
  | { kind: "wait"; duration: number }
  | {
    kind: "ride";
    line: TransitLine;
    /** Terminus affiché (« direction La Défense »). */
    direction: string;
    /** Arrêt de montée / descente, avec la position EXACTE du poteau ou du quai (un par sens de circulation). */
    from: { name: string; id: string | null; coord?: Point | null };
    to: { name: string; id: string | null; coord?: Point | null };
    departure: string;
    arrival: string;
    /** Heures prévues au plan de transport (différentes = retard ou avance). */
    baseDeparture: string | null;
    baseArrival: string | null;
    /** Nombre d'arrêts entre la montée et la descente. */
    stops: number;
    /** Données temps réel du réseau (sinon horaire théorique). */
    realtime: boolean;
    lineId: string | null;
    /** Perturbation signalée sur ce trajet (texte court). */
    disruption: string | null;
    geometry: number | null;
  };

export type TransitPlan = {
  departure: string;
  arrival: string;
  legs: TransitLeg[];
  realtime: boolean;
  /** Autres départs possibles (trajets suivants). */
  alternatives: { departure: string; arrival: string; firstLine: string | null }[];
  /** Aucun bus / train : le trajet proposé est entièrement à pied. */
  walkOnly: boolean;
  /** Durée du trajet entièrement à pied proposé par le réseau (s), s'il y en a un. */
  walkDuration: number | null;
};

/** Prochain passage à un arrêt (temps réel si disponible). */
export type Departure = { time: string; baseTime: string | null; realtime: boolean; direction: string };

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
  transit?: { transfers: number; lines: TransitLine[]; plan?: TransitPlan };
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

/** sessionId, placeId ou eventId valide ; undefined si aucun ; null si invalide. */
function parseAccess(b: Record<string, unknown>): RouteAccess | null | undefined {
  if (b.sessionId !== undefined) return typeof b.sessionId === "string" && UUID.test(b.sessionId) ? { sessionId: b.sessionId } : null;
  if (b.placeId !== undefined) return typeof b.placeId === "string" && UUID.test(b.placeId) ? { placeId: b.placeId } : null;
  if (b.eventId !== undefined) return typeof b.eventId === "string" && UUID.test(b.eventId) ? { eventId: b.eventId } : null;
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
  if (b.action === "departures") {
    // Identifiants Navitia : « stop_point:IDFM:22101 », « line:IDFM:C01742 ».
    const ID = /^[A-Za-z_]+:[A-Za-z0-9:_.-]{1,80}$/;
    if (typeof b.stopId !== "string" || !ID.test(b.stopId)) return null;
    const lineId = typeof b.lineId === "string" && ID.test(b.lineId) ? b.lineId : null;
    const direction = typeof b.direction === "string" ? b.direction.slice(0, 120) : null;
    return { action: "departures", access, stopId: b.stopId, lineId, direction };
  }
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
  if (req.action === "departures") return `dep|${req.stopId}|${req.lineId ?? ""}|${req.direction ?? ""}`;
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

/**
 * Heure Navitia « 20261111T143200 » (heure de Paris, sans fuseau) → ISO avec le bon décalage
 * (heure d'été / d'hiver), pour que l'app calcule les comptes à rebours sans se tromper.
 */
export function parisToIso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi, se] = m.map(Number) as number[];
  const asUtc = Date.UTC(y!, mo! - 1, d!, h!, mi!, se!);
  // Décalage de Paris à cet instant (1 h l'hiver, 2 h l'été).
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Paris", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(asUtc));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  const offset = shown - asUtc;
  return new Date(asUtc - offset).toISOString();
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

// deno-lint-ignore no-explicit-any
function rideLine(info: any): TransitLine {
  const mode = String(info.commercial_mode ?? info.physical_mode ?? "Transport");
  const code = String(info.code ?? info.label ?? "");
  return { label: lineLabel(mode, code), mode, color: hexColor(info.color), textColor: hexColor(info.text_color) };
}

/** Nom d'arrêt : « Parvis Gare / Poissy (Poissy) » → « Parvis Gare / Poissy » (la ville est déjà dans le nom). */
/** Position d'un lieu Navitia (arrêt, adresse, zone d'arrêt), coordonnées en texte « lat / lon ». */
// deno-lint-ignore no-explicit-any
export function coordOf(place: any): Point | null {
  const c = place?.stop_point?.coord ?? place?.coord ?? place?.address?.coord ?? place?.stop_area?.coord ?? place?.poi?.coord ?? null;
  const lat = Number(c?.lat);
  const lng = Number(c?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Entrée de station à emprunter (accès), si le réseau la donne dans le chemin à pied. */
// deno-lint-ignore no-explicit-any
export function entranceOf(section: any): string | null {
  // deno-lint-ignore no-explicit-any
  const path: any[] = Array.isArray(section?.path) ? section.path : [];
  for (const item of path) {
    // deno-lint-ignore no-explicit-any
    const vias: any[] = Array.isArray(item?.vias) ? item.vias : [];
    for (const via of vias) {
      const name = text(via?.access_point?.name ?? via?.name);
      if (name && (via?.is_entrance !== false)) return name;
    }
  }
  return null;
}

/** Position de cette entrée de station (pour la montrer sur la carte), si le réseau la donne. */
// deno-lint-ignore no-explicit-any
export function entranceCoordOf(section: any): Point | null {
  // deno-lint-ignore no-explicit-any
  const path: any[] = Array.isArray(section?.path) ? section.path : [];
  for (const item of path) {
    // deno-lint-ignore no-explicit-any
    const vias: any[] = Array.isArray(item?.vias) ? item.vias : [];
    for (const via of vias) {
      const name = text(via?.access_point?.name ?? via?.name);
      if (!name || via?.is_entrance === false) continue;
      return coordOf(via?.access_point ?? via);
    }
  }
  return null;
}

export function cleanStop(value: unknown): string {
  const raw = text(value) ?? "Arrêt";
  const m = /^(.*?)\s*\(([^)]*)\)$/.exec(raw);
  if (m && m[1] && m[2] && m[1].trim().toLowerCase().includes(m[2].trim().toLowerCase())) return m[1].trim();
  return raw;
}

/** Perturbations qui changent vraiment le trajet (pas les pannes d'ascenseur ou d'escalator). */
const SERIOUS_EFFECTS = new Set(["NO_SERVICE", "REDUCED_SERVICE", "SIGNIFICANT_DELAYS", "DETOUR", "MODIFIED_SERVICE", "STOP_MOVED"]);

// deno-lint-ignore no-explicit-any
export function seriousDisruption(d: any): string | null {
  if (!d) return null;
  const effect = String(d.severity?.effect ?? "").toUpperCase();
  // deno-lint-ignore no-explicit-any
  const raw = d.messages?.find((m: any) => typeof m?.text === "string")?.text ?? null;
  if (!raw) return null;
  const message = String(raw)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&(#39|apos);/g, "’")
    .replace(/&quot;/g, '"')
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/\s+/g, " ")
    .trim();
  if (/ascenseur|escalier|escalator|elevator/i.test(message)) return null;
  if (effect && !SERIOUS_EFFECTS.has(effect)) return null;
  return message.slice(0, 200);
}

/** Nettoie la direction (« Saint-Germain-en-Laye (Saint-Germain-en-Laye) » → « Saint-Germain-en-Laye »). */
export function cleanDirection(value: unknown): string {
  const raw = text(value) ?? "";
  const m = /^(.*?)\s*\(([^)]*)\)$/.exec(raw);
  if (m && m[1] && m[2] && m[1].trim().toLowerCase().includes(m[2].trim().toLowerCase())) return m[1].trim();
  return raw;
}

/** Marche (secondes) avant de monter dans le premier bus / train. */
// deno-lint-ignore no-explicit-any
export function walkToFirstStop(journey: any): number {
  let total = 0;
  // deno-lint-ignore no-explicit-any
  for (const s of (Array.isArray(journey?.sections) ? journey.sections : []) as any[]) {
    if (s?.type === "public_transport") break;
    if (s?.type === "street_network" || s?.type === "crow_fly" || s?.type === "transfer") total += typeof s.duration === "number" ? s.duration : 0;
  }
  return total;
}

/**
 * Le trajet à proposer parmi ceux avec bus / train. Le « meilleur » du réseau est celui qui
 * arrive le plus tôt, quitte à marcher 12 min jusqu'à un arrêt lointain alors qu'il y en a un
 * en bas de chez soi. Ici, la marche jusqu'au premier arrêt compte double : l'arrêt proche
 * l'emporte, sauf s'il fait arriver nettement plus tard.
 */
// deno-lint-ignore no-explicit-any
export function pickJourney(withRide: any[]): any | null {
  // deno-lint-ignore no-explicit-any
  let best: any = null;
  let bestCost = Infinity;
  for (const j of withRide) {
    const arrival = Date.parse(parisToIso(j?.arrival_date_time) ?? "");
    if (!Number.isFinite(arrival)) continue;
    const cost = arrival / 1000 + 2 * walkToFirstStop(j);
    if (cost < bestCost) {
      best = j;
      bestCost = cost;
    }
  }
  return best ?? withRide.find((j) => j?.type === "best") ?? withRide[0] ?? null;
}

export function parsePrimJourneys(json: unknown): RouteResult | null {
  // deno-lint-ignore no-explicit-any
  const journeys: any[] = Array.isArray((json as any)?.journeys) ? (json as any).journeys : [];
  if (journeys.length === 0) return null;
  // On veut un trajet AVEC bus / train dès qu'il en existe un (même s'il part plus tard) :
  // le trajet « le plus rapide » du réseau est parfois une longue marche.
  // deno-lint-ignore no-explicit-any
  const hasRide = (j: any) => Array.isArray(j?.sections) && j.sections.some((s: any) => s?.type === "public_transport");
  const withRide = journeys.filter(hasRide);
  const walking = journeys.filter((j) => !hasRide(j) && typeof j?.duration === "number").sort((a, b) => a.duration - b.duration)[0] ?? null;
  const journey = pickJourney(withRide) ?? journeys.find((j) => j?.type === "best") ?? journeys[0];
  if (typeof journey?.duration !== "number") return null;
  // deno-lint-ignore no-explicit-any
  const disruptions: any[] = Array.isArray((json as any)?.disruptions) ? (json as any).disruptions : [];

  const geometry: [number, number][][] = [];
  const lines: TransitLine[] = [];
  const legs: TransitLeg[] = [];
  let anyRealtime = false;
  // deno-lint-ignore no-explicit-any
  for (const section of (journey.sections ?? []) as any[]) {
    const coords = section?.geojson?.coordinates;
    let geomIndex: number | null = null;
    if (Array.isArray(coords) && coords.length > 1 && coords.every(isCoord)) {
      geometry.push(coords.map((c: [number, number]) => [c[0], c[1]] as [number, number]));
      geomIndex = geometry.length - 1;
    }
    const duration = typeof section?.duration === "number" ? section.duration : 0;
    if (section?.type === "public_transport") {
      const info = section.display_informations ?? {};
      const line = rideLine(info);
      lines.push(line);
      const realtime = section.data_freshness === "realtime" || section.data_freshness === "adapted_schedule";
      anyRealtime ||= realtime;
      // Liens Navitia : sur la section ET dans display_informations.
      // deno-lint-ignore no-explicit-any
      const links: any[] = [...(Array.isArray(section.links) ? section.links : []), ...(Array.isArray(info.links) ? info.links : [])];
      const lineLink = links.find((l) => l?.type === "line")?.id ?? null;
      const disruptionIds = new Set(links.filter((l) => l?.type === "disruption").map((l) => l.id));
      const message = disruptions.filter((d) => disruptionIds.has(d?.id)).map(seriousDisruption).find((m) => m) ?? null;
      const stopTimes = Array.isArray(section.stop_date_times) ? section.stop_date_times.length : 0;
      legs.push({
        kind: "ride",
        line,
        direction: cleanDirection(info.direction ?? info.headsign),
        from: { name: cleanStop(section.from?.name), id: text(section.from?.stop_point?.id ?? section.from?.id), coord: coordOf(section.from) },
        to: { name: cleanStop(section.to?.name), id: text(section.to?.stop_point?.id ?? section.to?.id), coord: coordOf(section.to) },
        departure: parisToIso(section.departure_date_time) ?? "",
        arrival: parisToIso(section.arrival_date_time) ?? "",
        baseDeparture: parisToIso(section.base_departure_date_time),
        baseArrival: parisToIso(section.base_arrival_date_time),
        stops: Math.max(1, stopTimes - 1),
        realtime,
        lineId: text(lineLink),
        disruption: message,
        geometry: geomIndex,
      });
    } else if (section?.type === "street_network" || section?.type === "transfer" || section?.type === "crow_fly") {
      if (duration > 0) {
        legs.push({
          kind: "walk",
          duration,
          distance: typeof section.geojson?.properties?.[0]?.length === "number" ? section.geojson.properties[0].length : 0,
          to: section.to?.name ? cleanStop(section.to.name) : null,
          geometry: geomIndex,
          toCoord: coordOf(section.to),
          entrance: entranceOf(section),
          entranceCoord: entranceCoordOf(section),
        });
      }
    } else if (section?.type === "waiting" && duration > 0) {
      legs.push({ kind: "wait", duration });
    }
  }

  const alternatives = withRide
    .filter((j) => j !== journey && typeof j?.departure_date_time === "string")
    .map((j) => {
      // deno-lint-ignore no-explicit-any
      const firstRide = (j.sections ?? []).find((s: any) => s?.type === "public_transport");
      return {
        departure: parisToIso(j.departure_date_time) ?? "",
        arrival: parisToIso(j.arrival_date_time) ?? "",
        firstLine: firstRide ? rideLine(firstRide.display_informations ?? {}).label : null,
      };
    })
    // Ni départ déjà passé (avant le trajet proposé), ni doublon.
    .filter((a, i, all) => a.departure && a.departure > (parisToIso(journey.departure_date_time) ?? "") && all.findIndex((b) => b.departure === a.departure && b.firstLine === a.firstLine) === i)
    .sort((a, b) => a.departure.localeCompare(b.departure))
    .slice(0, 4);

  return {
    mode: "transit",
    distance: geometry.reduce((sum, line) => sum + lineLength(line), 0),
    duration: journey.duration,
    geometry,
    transit: {
      transfers: typeof journey.nb_transfers === "number" ? journey.nb_transfers : Math.max(0, lines.length - 1),
      lines,
      plan: {
        departure: parisToIso(journey.departure_date_time) ?? "",
        arrival: parisToIso(journey.arrival_date_time) ?? "",
        legs,
        realtime: anyRealtime,
        alternatives,
        walkOnly: !hasRide(journey),
        walkDuration: walking ? walking.duration : null,
      },
    },
  };
}

/** Prochains passages (Navitia /departures), filtrés sur la direction voulue. */
export function parsePrimDepartures(json: unknown, direction: string | null): Departure[] {
  // deno-lint-ignore no-explicit-any
  const list: any[] = Array.isArray((json as any)?.departures) ? (json as any).departures : [];
  const wanted = direction ? direction.toLowerCase() : null;
  return list
    .map((d) => {
      const info = d?.display_informations ?? {};
      const dt = d?.stop_date_time ?? {};
      return {
        time: parisToIso(dt.departure_date_time) ?? "",
        baseTime: parisToIso(dt.base_departure_date_time),
        realtime: dt.data_freshness === "realtime" || dt.data_freshness === "adapted_schedule",
        direction: cleanDirection(info.direction ?? info.headsign),
      };
    })
    .filter((d) => d.time && (!wanted || d.direction.toLowerCase().includes(wanted) || wanted.includes(d.direction.toLowerCase())))
    .slice(0, 5);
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
