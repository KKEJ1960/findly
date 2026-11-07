// =============================================================================
// Edge Function « admin » — connexion de l'administrateur (logique pure)
// =============================================================================
// Mot de passe : jamais stocké en clair. Le secret ADMIN_PASSWORD_HASH contient
//   pbkdf2-sha256$<itérations>$<sel base64>$<empreinte base64>
// (créé par scripts/admin-secrets.mjs à partir du .env, jamais affiché).
// Session : jeton signé HMAC-SHA256 avec ADMIN_SESSION_SECRET, valable 8 h.
// Testé par scripts/e2e-admin.mjs (Node importe ce fichier directement).
// =============================================================================

const enc = new TextEncoder();

export const SESSION_HOURS = 8;

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function unb64(text: string): Uint8Array {
  const bin = atob(text);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const b64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (text: string) => unb64(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));

/** Comparaison à temps constant. */
export function safeEqual(a: Uint8Array | string, b: Uint8Array | string): boolean {
  const x = typeof a === "string" ? enc.encode(a) : a;
  const y = typeof b === "string" ? enc.encode(b) : b;
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

/** Empreinte d'un mot de passe (utilisée par le script qui prépare les secrets). */
export async function hashPassword(password: string, iterations = 210_000): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(await pbkdf2(password, salt, iterations))}`;
}

/** Le mot de passe correspond-il à l'empreinte ? */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iter, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2-sha256" || !iter || !salt || !hash) return false;
  const iterations = Number(iter);
  if (!Number.isInteger(iterations) || iterations < 100_000) return false;
  return safeEqual(await pbkdf2(password, unb64(salt), iterations), unb64(hash));
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

/** Jeton de session : « charge.signature », charge = { sub: 'admin', exp }. */
export async function createSession(secret: string, now = Date.now()): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = now + SESSION_HOURS * 3600_000;
  const payload = b64url(enc.encode(JSON.stringify({ sub: "admin", exp: expiresAt, n: b64url(crypto.getRandomValues(new Uint8Array(8))) })));
  return { token: `${payload}.${b64url(await hmac(secret, payload))}`, expiresAt };
}

/** Jeton valide et non expiré ? */
export async function verifySession(secret: string, token: string | null, now = Date.now()): Promise<boolean> {
  if (!token) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  let expected: Uint8Array;
  let given: Uint8Array;
  try {
    expected = await hmac(secret, payload);
    given = unb64url(signature);
  } catch {
    return false;
  }
  if (!safeEqual(expected, given)) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(unb64url(payload))) as { sub?: string; exp?: number };
    return data.sub === "admin" && typeof data.exp === "number" && data.exp > now;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ Anti-force brute (par instance)
const failures = new Map<string, number[]>();
const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;

/** Trop d'échecs récents pour cette adresse ? */
export function isLocked(key: string, now = Date.now()): boolean {
  const recent = (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  failures.set(key, recent);
  return recent.length >= MAX_FAILURES;
}

export function recordFailure(key: string, now = Date.now()) {
  failures.set(key, [...(failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS), now]);
}

export function clearFailures(key: string) {
  failures.delete(key);
}
