export type Category = 'music' | 'food' | 'market' | 'culture' | 'sport' | 'family' | 'party' | 'nature' | 'other'

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'music', label: 'Concert' },
  { id: 'party', label: 'Soirée' },
  { id: 'food', label: 'À table' },
  { id: 'market', label: 'Marché' },
  { id: 'culture', label: 'Scène & expo' },
  { id: 'sport', label: 'Sport' },
  { id: 'family', label: 'En famille' },
  { id: 'nature', label: 'Plein air' },
  { id: 'other', label: 'Autre' },
]

export type PlanId = 'decouverte' | 'pro' | 'premium'

export type Plan = {
  id: PlanId
  label: string
  price_cents: number
  billing: 'once' | 'month'
  promos_per_month: number | null
  duration_days: number
  radius_m: number
  notify: boolean
  active: boolean
  sort: number
}

/** Verdict de l'annuaire officiel des entreprises (écrit par le serveur). */
export type SiretCheck = {
  status: 'verified' | 'name_mismatch' | 'closed' | 'not_found' | 'unavailable'
  siret: string
  official_name: string | null
  enseignes: string[]
  official_address: string | null
  distance_m: number | null
  checked_at: string
}

export type Business = {
  id: string
  owner_id: string
  name: string
  contact_email: string
  phone: string | null
  website: string | null
  siret: string | null
  address: string
  city: string
  lat: number | null
  lng: number | null
  logo_url: string | null
  status: 'active' | 'suspended'
  suspended_reason: string | null
  plan_id: PlanId | null
  subscription_status: string | null
  current_period_start: string | null
  current_period_end: string | null
  stripe_customer_id: string | null
  siret_check: SiretCheck | null
  created_at: string
}

export type EventStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'archived'

export type BusinessEvent = {
  id: string
  business_id: string
  title: string
  summary: string
  category: Category
  starts_at: string | null
  ends_at: string | null
  lat: number | null
  lng: number | null
  venue: string
  address: string
  city: string
  is_free: boolean | null
  price_text: string | null
  link: string | null
  poster_url: string | null
  poster_design: unknown
  status: EventStatus
  reject_reason: string | null
  promotion_plan: PlanId | null
  submitted_at: string | null
  reviewed_at: string | null
  promoted_until: string | null
  event_id: string | null
  created_at: string
  updated_at: string
}

export type Payment = {
  id: string
  amount_cents: number
  currency: string
  kind: 'once' | 'subscription' | 'refund'
  plan_id: string | null
  status: 'paid' | 'refunded' | 'failed'
  livemode: boolean
  created_at: string
}

export type DailyStat = { event_id: string; day: string; views: number; clicks: number; goes: number; invites: number }

export const STATUS_LABEL: Record<EventStatus, string> = {
  draft: 'Brouillon',
  pending: 'En validation',
  approved: 'En ligne',
  rejected: 'À corriger',
  archived: 'Terminé',
}
