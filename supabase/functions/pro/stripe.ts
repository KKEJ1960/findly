// =============================================================================
// Findly — petit client Stripe (sans dépendance) : appels API et vérification
// de la signature des webhooks. Importé par pro/, stripe-webhook/ et admin/.
// Aucun secret ici : la clé est passée en paramètre (elle vit dans les secrets).
// =============================================================================

type Params = Record<string, unknown>;

/** { a: { b: 1 }, list: [{ x: 2 }] } → « a[b]=1&list[0][x]=2 » (format attendu par Stripe). */
export function formEncode(params: Params, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        if (item !== null && typeof item === "object") formEncode(item as Params, `${name}[${i}]`, out);
        else out.append(`${name}[${i}]`, String(item));
      });
    } else if (typeof value === "object") {
      formEncode(value as Params, name, out);
    } else {
      out.append(name, String(value));
    }
  }
  return out;
}

export class StripeError extends Error {
  readonly status: number;
  readonly stripeCode: string | null;
  constructor(status: number, stripeCode: string | null, message: string) {
    super(message);
    this.status = status;
    this.stripeCode = stripeCode;
  }
}

// deno-lint-ignore no-explicit-any
export async function stripe(secret: string, method: "GET" | "POST", path: string, params: Params = {}): Promise<any> {
  const body = method === "POST" ? formEncode(params) : undefined;
  const query = method === "GET" && Object.keys(params).length ? `?${formEncode(params)}` : "";
  const response = await fetch(`https://api.stripe.com/v1${path}${query}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2024-06-20",
    },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new StripeError(response.status, json?.error?.code ?? null, json?.error?.message ?? `Stripe ${response.status}`);
  }
  return json;
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * En-tête « Stripe-Signature: t=…,v1=… » : HMAC-SHA256 de « t.corps » avec le secret
 * du webhook. Refusé si la signature ne correspond pas ou si le message a plus de 5 min.
 */
export async function verifyStripeSignature(payload: string, header: string | null, secret: string, now = Date.now(), toleranceSec = 300): Promise<boolean> {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.trim().split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || signatures.length === 0) return false;
  if (Math.abs(now / 1000 - Number(t)) > toleranceSec) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`)));
  return signatures.some((s) => safeEqual(s, expected));
}

/** Période d'un abonnement (champ déplacé sur les éléments dans les versions récentes de l'API). */
// deno-lint-ignore no-explicit-any
export function subscriptionPeriod(sub: any): { start: string | null; end: string | null } {
  const item = sub?.items?.data?.[0];
  const start = sub?.current_period_start ?? item?.current_period_start ?? null;
  const end = sub?.current_period_end ?? item?.current_period_end ?? null;
  return {
    start: start ? new Date(start * 1000).toISOString() : null,
    end: end ? new Date(end * 1000).toISOString() : null,
  };
}
