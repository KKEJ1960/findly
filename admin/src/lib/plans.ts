import type { CloudinaryUsage, Overview } from './api'

// Limites des offres GRATUITES utilisées par Findly. Elles changent parfois :
// vérifie de temps en temps les pages tarifs (liens) et ajuste ici.
export type Plan = {
  id: 'db' | 'mau' | 'routes' | 'cloudinary'
  service: string
  label: string
  limit: number
  unit: 'octets' | 'nombre'
  period: string
  url: string
  hint: string
}

export const PLANS: Plan[] = [
  {
    id: 'db',
    service: 'Supabase',
    label: 'Taille de la base de données',
    limit: 500 * 1024 * 1024,
    unit: 'octets',
    period: 'au total',
    url: 'https://supabase.com/pricing',
    hint: 'Au-delà, la base passe en lecture seule : il faut l’offre Pro.',
  },
  {
    id: 'mau',
    service: 'Supabase',
    label: 'Utilisateurs actifs',
    limit: 50_000,
    unit: 'nombre',
    period: 'sur 30 jours',
    url: 'https://supabase.com/pricing',
    hint: 'Comptes qui se sont connectés dans le mois.',
  },
  {
    id: 'routes',
    service: 'openrouteservice',
    label: 'Itinéraires et noms de lieux',
    limit: 2_000,
    unit: 'nombre',
    period: 'aujourd’hui',
    url: 'https://openrouteservice.org/plans/',
    hint: 'Si ça sature : coupe les itinéraires dans Dépannage le temps de changer d’offre.',
  },
  {
    id: 'cloudinary',
    service: 'Cloudinary',
    label: 'Crédits photos',
    limit: 25,
    unit: 'nombre',
    period: 'ce mois-ci',
    url: 'https://cloudinary.com/pricing',
    hint: '1 crédit ≈ 1 Go de stockage ou de bande passante. Si ça sature : coupe les photos dans Dépannage.',
  },
]

/** Seuil d'alerte : au-delà, il est temps de penser à l'offre payante. */
export const WARN_RATIO = 0.8

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`
  return `${(bytes / 1024 ** 3).toFixed(2).replace('.', ',')} Go`
}

export const formatNumber = (n: number) => Math.round(n).toLocaleString('fr-FR')

/** Usage de chaque offre gratuite, en proportion (0 à 1). */
export function planRatios(o: Overview, cloud: CloudinaryUsage): Record<string, number> {
  const limit = (id: Plan['id']) => PLANS.find((p) => p.id === id)!.limit
  return {
    db: o.db_bytes / limit('db'),
    mau: o.active_30d / limit('mau'),
    routes: o.routes_today / limit('routes'),
    cloudinary: cloud?.creditsUsed != null ? cloud.creditsUsed / (cloud.creditsLimit || limit('cloudinary')) : 0,
  }
}
