// Appels à l'Edge Function « admin ». La session (jeton signé, 8 h) est gardée dans
// sessionStorage : elle disparaît à la fermeture de l'onglet / de l'appli.
const API_URL = `${import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '')}/functions/v1/admin`
const TOKEN_KEY = 'findly-admin:session'

export class AdminError extends Error {
  readonly code: string
  readonly detail: string | null
  constructor(code: string, detail: string | null = null) {
    super(code)
    this.code = code
    this.detail = detail
  }
}

type Listener = () => void
const listeners = new Set<Listener>()
export const onSessionChange = (l: Listener) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function getToken(): string | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY)
    if (!raw) return null
    const { token, expiresAt } = JSON.parse(raw) as { token: string; expiresAt: number }
    return expiresAt > Date.now() ? token : null
  } catch {
    return null
  }
}

export function logout() {
  try {
    sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // ignoré
  }
  listeners.forEach((l) => l())
}

async function post<T>(body: Record<string, unknown>, token: string | null): Promise<T> {
  let response: Response
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'x-admin-token': token } : {}) },
      body: JSON.stringify(body),
    })
  } catch {
    throw new AdminError('network')
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string; detail?: string }
  if (!response.ok) {
    if (response.status === 401 && body.action !== 'login') logout()
    throw new AdminError(data.error ?? 'unknown', data.detail ?? null)
  }
  return data as T
}

export async function login(loginName: string, password: string): Promise<void> {
  const { token, expiresAt } = await post<{ token: string; expiresAt: number }>({ action: 'login', login: loginName, password }, null)
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, expiresAt }))
  listeners.forEach((l) => l())
}

export function call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  return post<T>({ action, ...body }, getToken())
}

export const ERROR_TEXT: Record<string, string> = {
  invalid_credentials: 'Identifiant ou mot de passe incorrect.',
  too_many_attempts: 'Trop d’essais. Réessaie dans 15 minutes.',
  session_expired: 'Session expirée : reconnecte-toi.',
  network: 'Pas de connexion au serveur.',
  not_enough_reports: 'Il faut au moins 2 signalements validés, venant de 2 personnes différentes.',
}

export const errorText = (err: unknown) =>
  err instanceof AdminError ? (err.detail ?? ERROR_TEXT[err.code] ?? 'Action impossible pour le moment.') : 'Action impossible pour le moment.'

// ------------------------------------------------------------------ Types renvoyés par l'API
export type Overview = Record<
  | 'users_total'
  | 'users_members'
  | 'users_anonymous'
  | 'users_suspended'
  | 'active_1d'
  | 'active_7d'
  | 'active_30d'
  | 'new_7d'
  | 'friendships'
  | 'searches_open'
  | 'searches_30d'
  | 'found_total'
  | 'places'
  | 'photos'
  | 'shares'
  | 'push_devices'
  | 'guided_km'
  | 'routes_today'
  | 'routes_month'
  | 'photo_uploads_month'
  | 'reports_pending'
  | 'db_bytes',
  number
>

export type CloudinaryUsage = {
  plan: string | null
  creditsUsed: number | null
  creditsLimit: number | null
  storageBytes: number | null
  bandwidthBytes: number | null
  resources: number | null
} | null

export type DailyRow = { day: string; new_users: number; searches: number; founds: number; places: number }

export type AdminUser = {
  id: string
  display_name: string
  username: string | null
  email: string | null
  avatar_color: string
  avatar_config: unknown
  created_at: string
  last_sign_in_at: string | null
  is_anonymous: boolean
  onboarded: boolean
  suspended_at: string | null
  friends: number
  places: number
  found_total: number
  reports_pending: number
  reports_valid: number
  total_count: number
}

export type ReportReason = 'harcelement' | 'faux_profil' | 'contenu_inapproprie' | 'spam' | 'danger' | 'autre'

export type AdminReport = {
  id: string
  reason: ReportReason
  details: string | null
  status: 'pending' | 'valid' | 'rejected'
  created_at: string
  reporter_id: string | null
  reporter_name: string | null
  reported_id: string
  reported_name: string
  reported_username: string | null
  reported_suspended_at: string | null
  valid_reporters: number
  place_id: string | null
  place_name: string | null
  photo_public_id: string | null
}

export type OpenSearch = { id: string; status: 'pending' | 'active'; created_at: string; expires_at: string; requester_name: string; target_name: string }

export type AppConfig = { notice_message: string | null; notice_level: 'info' | 'warning'; photos_enabled: boolean; routes_enabled: boolean; updated_at: string }

export const REASON_LABEL: Record<ReportReason, string> = {
  harcelement: 'Harcèlement',
  danger: 'Ne se sent pas en sécurité',
  contenu_inapproprie: 'Contenu inapproprié',
  faux_profil: 'Faux profil',
  spam: 'Spam',
  autre: 'Autre',
}

/** « 5 min », « 3 h », « 2 j » : il y a combien de temps. */
export function ago(iso: string | null): string {
  if (!iso) return 'jamais'
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'à l’instant'
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`
  if (s < 86_400) return `il y a ${Math.round(s / 3600)} h`
  return `il y a ${Math.round(s / 86_400)} j`
}
