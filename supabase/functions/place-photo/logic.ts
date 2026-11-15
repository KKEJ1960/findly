// =============================================================================
// Edge Function « place-photo » — logique pure (aucun appel réseau, aucun secret)
// =============================================================================
// Signatures Cloudinary (envoi, affichage, suppression) et validation des requêtes.
// Le secret est passé en paramètre : il ne vit que dans index.ts (Deno.env).
// Testé par scripts/e2e-lieux.mjs (Node importe ce fichier directement).
// =============================================================================

export const MAX_BYTES = 10 * 1024 * 1024;
export const ALLOWED_FORMATS = "jpg,jpeg,png,webp,heic,heif,gif,avif,tiff";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_ID = /^findly\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/photo$/i;

export type PhotoRequest =
  | { action: "sign-upload"; placeId: string }
  | { action: "sign-view"; placeIds: string[] }
  | { action: "usage" }
  | { action: "delete"; publicId: string }
  | { action: "save-shared"; placeId: string };

/** Requête → requête validée, ou null (400). */
export function parseRequest(body: unknown): PhotoRequest | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b.action !== "string") return null;
  switch (b.action) {
    case "sign-upload":
      return typeof b.placeId === "string" && UUID.test(b.placeId) ? { action: "sign-upload", placeId: b.placeId } : null;
    case "sign-view": {
      if (!Array.isArray(b.placeIds) || b.placeIds.length === 0 || b.placeIds.length > 50) return null;
      if (!b.placeIds.every((id) => typeof id === "string" && UUID.test(id))) return null;
      return { action: "sign-view", placeIds: [...new Set(b.placeIds as string[])] };
    }
    case "usage":
      return { action: "usage" };
    case "save-shared":
      return typeof b.placeId === "string" && UUID.test(b.placeId) ? { action: "save-shared", placeId: b.placeId } : null;
    case "delete":
      return typeof b.publicId === "string" && PUBLIC_ID.test(b.publicId) ? { action: "delete", publicId: b.publicId } : null;
    default:
      return null;
  }
}

/** Identifiant imposé : findly/{user_id}/{place_id}/photo (même règle que la contrainte SQL). */
export function photoPublicId(userId: string, placeId: string): string {
  return `findly/${userId}/${placeId}/photo`;
}

async function sha1(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text)));
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Signature d'API Cloudinary : paramètres triés « a=1&b=2 » + secret, SHA-1 en hexadécimal. */
export async function signParams(params: Record<string, string | number | boolean>, apiSecret: string): Promise<string> {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== "" && params[k] !== undefined)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return hex(await sha1(toSign + apiSecret));
}

/** Paramètres signés d'un envoi direct du navigateur vers Cloudinary (fichier ORIGINAL, sans retouche). */
export async function uploadSignature(publicId: string, apiKey: string, apiSecret: string, now = Date.now()) {
  const params = {
    allowed_formats: ALLOWED_FORMATS,
    invalidate: "true",
    overwrite: "true",
    public_id: publicId,
    timestamp: Math.floor(now / 1000),
    type: "authenticated",
  };
  return { ...params, api_key: apiKey, signature: await signParams(params, apiSecret) };
}

/**
 * Copie d'une photo vers un nouvel identifiant : Cloudinary va chercher l'original
 * (URL de livraison signée) et l'enregistre sous `publicId`, en « authenticated ».
 * Le paramètre `file` n'entre pas dans la signature.
 */
export async function copySignature(publicId: string, apiKey: string, apiSecret: string, now = Date.now()) {
  const params = {
    invalidate: "true",
    overwrite: "true",
    public_id: publicId,
    timestamp: Math.floor(now / 1000),
    type: "authenticated",
  };
  return { ...params, api_key: apiKey, signature: await signParams(params, apiSecret) };
}

export const VARIANTS = {
  thumb: "c_fill,w_480,h_360,g_auto,f_auto,q_auto",
  display: "c_limit,w_1600,f_auto,q_auto",
  original: "",
} as const;

/**
 * URL de livraison signée d'une image « authenticated » : sans la signature
 * (calculée avec le secret), Cloudinary refuse de la servir.
 */
export async function signedDeliveryUrl(cloudName: string, publicId: string, transformation: string, apiSecret: string): Promise<string> {
  const path = transformation ? `${transformation}/${publicId}` : publicId;
  const signature = base64url(await sha1(path + apiSecret)).slice(0, 8);
  return `https://res.cloudinary.com/${cloudName}/image/authenticated/s--${signature}--/${path}`;
}

export async function viewUrls(cloudName: string, publicId: string, apiSecret: string) {
  const [thumb, display, original] = await Promise.all([
    signedDeliveryUrl(cloudName, publicId, VARIANTS.thumb, apiSecret),
    signedDeliveryUrl(cloudName, publicId, VARIANTS.display, apiSecret),
    signedDeliveryUrl(cloudName, publicId, VARIANTS.original, apiSecret),
  ]);
  return { thumb, display, original };
}
