import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Business, BusinessEvent, DailyStat, Payment, Plan, PlanId } from './types'

/** Erreur lisible : le message en français de la base ou du serveur quand il existe. */
export class ProError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const MESSAGES: Record<string, string> = {
  payments_unavailable: 'Les paiements ne sont pas encore ouverts. Réessaie bientôt.',
  payment_provider_error: 'Le service de paiement ne répond pas. Réessaie dans un instant.',
  uploads_unavailable: 'L’envoi d’images est momentanément indisponible.',
  invalid_plan: 'Cette formule n’existe plus.',
  already_subscribed: 'Tu as déjà cette formule.',
  no_customer: 'Aucun paiement pour l’instant.',
  business_suspended: 'Ton compte est suspendu. Contacte Findly.',
}

const FALLBACK = 'Une erreur est survenue. Réessaie.'

export const errorText = (err: unknown, fallback = FALLBACK) => (err instanceof ProError ? err.message : fallback)

function check<T>({ data, error }: { data: T | null; error: { message: string; details?: string | null } | null }): T {
  if (error) throw new ProError(error.message, error.details || MESSAGES[error.message] || FALLBACK)
  return data as T
}

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('pro', { body })
  if (!error && data) return data
  if (error instanceof FunctionsHttpError) {
    const json = (await error.context.json().catch(() => ({}))) as { error?: string; detail?: string }
    const code = json.error ?? 'unknown'
    throw new ProError(code, json.detail || MESSAGES[code] || FALLBACK)
  }
  throw new ProError('network', 'Pas de connexion. Réessaie.')
}

// ------------------------------------------------------------------ Entreprise
export async function myBusiness(): Promise<Business | null> {
  return check(await supabase.from('businesses').select('*').maybeSingle()) as Business | null
}

export type BusinessInput = {
  name: string
  email: string
  phone?: string
  website?: string
  siret?: string
  address?: string
  city?: string
  lat?: number | null
  lng?: number | null
}

/** Vérifie le SIRET de ma fiche auprès de l'annuaire officiel (sans SIRET : rien). Jamais bloquant. */
export async function verifySiret(business: Business): Promise<Business> {
  if (!business.siret) return business
  try {
    const { check: verdict } = await invoke<{ check: Business['siret_check'] }>({ action: 'check-siret' })
    return { ...business, siret_check: verdict }
  } catch {
    return business
  }
}

export async function createBusiness(input: BusinessInput): Promise<Business> {
  const created = check(
    await supabase.rpc('create_business', {
      p_name: input.name,
      p_contact_email: input.email,
      p_phone: input.phone || null,
      p_website: input.website || null,
      p_siret: input.siret || null,
      p_address: input.address ?? '',
      p_city: input.city ?? '',
      p_lat: input.lat ?? null,
      p_lng: input.lng ?? null,
    }),
  ) as Business
  return verifySiret(created)
}

type BusinessPatch = Partial<Pick<Business, 'name' | 'contact_email' | 'phone' | 'website' | 'siret' | 'address' | 'city' | 'lat' | 'lng' | 'logo_url'>>

export async function updateBusiness(id: string, patch: BusinessPatch): Promise<Business> {
  const saved = check(await supabase.from('businesses').update(patch).eq('id', id).select('*').single()) as Business
  // SIRET, nom ou adresse changés : le verdict a été effacé, on le refait.
  return saved.siret && !saved.siret_check ? verifySiret(saved) : saved
}

// ------------------------------------------------------------------ Formules et paiements
export async function listPlans(): Promise<Plan[]> {
  return check(await supabase.from('promo_plans').select('*').order('sort')) as Plan[]
}

export async function listPayments(): Promise<Payment[]> {
  return check(await supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(50)) as Payment[]
}

/** Ouvre la page de paiement Stripe (Découverte : pour un événement ; Pro/Premium : abonnement). */
export async function checkout(plan: PlanId, eventId?: string): Promise<void> {
  const { url } = await invoke<{ url: string }>({ action: 'checkout', plan, eventId })
  window.location.assign(url)
}

export async function openPortal(): Promise<void> {
  const { url } = await invoke<{ url: string }>({ action: 'portal' })
  window.location.assign(url)
}

// ------------------------------------------------------------------ Événements
export async function listEvents(): Promise<BusinessEvent[]> {
  return check(await supabase.from('business_events').select('*').order('created_at', { ascending: false })) as BusinessEvent[]
}

export async function getEvent(id: string): Promise<BusinessEvent | null> {
  return check(await supabase.from('business_events').select('*').eq('id', id).maybeSingle()) as BusinessEvent | null
}

export async function createEvent(businessId: string): Promise<BusinessEvent> {
  return check(await supabase.from('business_events').insert({ business_id: businessId }).select('*').single()) as BusinessEvent
}

export type EventPatch = Partial<
  Pick<
    BusinessEvent,
    'title' | 'summary' | 'category' | 'starts_at' | 'ends_at' | 'lat' | 'lng' | 'venue' | 'address' | 'city' | 'is_free' | 'price_text' | 'link' | 'poster_url' | 'poster_design'
  >
>

export async function saveEvent(id: string, patch: EventPatch): Promise<BusinessEvent> {
  return check(await supabase.from('business_events').update(patch).eq('id', id).select('*').single()) as BusinessEvent
}

export async function deleteEvent(id: string): Promise<void> {
  check(await supabase.from('business_events').delete().eq('id', id))
}

export async function promoteWithSubscription(id: string): Promise<BusinessEvent> {
  return check(await supabase.rpc('promote_with_subscription', { p_event_id: id })) as BusinessEvent
}

export async function listStats(days = 30): Promise<DailyStat[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
  return check(await supabase.from('sponsored_stats').select('event_id, day, views, clicks, goes, invites').gte('day', since)) as DailyStat[]
}

// ------------------------------------------------------------------ Images (Cloudinary, envoi direct)
type Signed = { uploadUrl: string; maxBytes: number; publicId: string; params: Record<string, string | number> }

export async function uploadImage(file: Blob, kind: 'poster' | 'media' | 'logo', eventId?: string): Promise<string> {
  const signed = await invoke<Signed>({ action: 'sign-upload', kind, eventId })
  if (file.size > signed.maxBytes) throw new ProError('too_big', 'Image trop lourde (10 Mo au maximum).')
  const form = new FormData()
  for (const [k, v] of Object.entries(signed.params)) form.append(k, String(v))
  form.append('file', file)
  const response = await fetch(signed.uploadUrl, { method: 'POST', body: form })
  const json = (await response.json().catch(() => ({}))) as { secure_url?: string }
  if (!response.ok || !json.secure_url) throw new ProError('upload_failed', 'L’envoi de l’image a échoué. Réessaie.')
  return json.secure_url
}
