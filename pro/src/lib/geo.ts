// Recherche d'adresse (Photon, données OpenStreetMap, gratuit et sans clé) : seule
// l'adresse tapée par l'entreprise est envoyée, jamais la position de quelqu'un.
export type Place = { label: string; venue: string; address: string; city: string; lat: number; lng: number }

type PhotonFeature = {
  geometry: { coordinates: [number, number] }
  properties: { name?: string; street?: string; housenumber?: string; city?: string; postcode?: string; county?: string; type?: string }
}

export async function searchAddress(query: string, near?: { lat: number; lng: number } | null): Promise<Place[]> {
  const q = query.trim()
  if (q.length < 3) return []
  const params = new URLSearchParams({ q, lang: 'fr', limit: '6' })
  if (near) {
    params.set('lat', String(near.lat))
    params.set('lon', String(near.lng))
  }
  const response = await fetch(`https://photon.komoot.io/api/?${params}`, { signal: AbortSignal.timeout(8000) })
  if (!response.ok) return []
  const json = (await response.json()) as { features?: PhotonFeature[] }
  return (json.features ?? []).map((f) => {
    const p = f.properties
    const street = [p.housenumber, p.street].filter(Boolean).join(' ')
    const city = p.city ?? p.county ?? ''
    const venue = p.type === 'house' || p.type === 'street' ? '' : (p.name ?? '')
    const address = street || (p.type === 'street' ? (p.name ?? '') : '')
    return {
      label: [venue, address, [p.postcode, city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      venue,
      address,
      city,
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
    }
  })
}
