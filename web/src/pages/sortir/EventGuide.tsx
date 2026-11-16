import { useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router'
import { PageSkeleton } from '../../components/PageSkeleton'
import type { PlaceIconName } from '../../lib/database.types'
import { getEvent, type EventCategory, type EventRow } from '../../lib/events'
import type { Place } from '../../lib/places'
import { Guide } from '../places/PlaceGuide'

/** Pictogramme du repère sur la carte selon le type de sortie. */
const ICONS: Record<EventCategory, PlaceIconName> = {
  music: 'star',
  party: 'star',
  food: 'food',
  market: 'shop',
  culture: 'heart',
  sport: 'sport',
  family: 'heart',
  nature: 'park',
  other: 'flag',
}

/** La sortie, présentée au guidage comme une destination (rien n'est ajouté à Mes lieux). */
function asDestination(event: EventRow): Place {
  return {
    id: event.id,
    user_id: '',
    name: (event.venue || event.title).slice(0, 60),
    note: '',
    icon: ICONS[event.category as EventCategory] ?? 'flag',
    color: '#F2C94C',
    lat: event.lat,
    lng: event.lng,
    accuracy_m: null,
    photo_public_id: null,
    visits_count: 0,
    created_at: event.starts_at,
    last_visited_at: null,
  }
}

/** /sortir/:eventId/y-aller : guidage jusqu'au lieu exact d'une sortie. Ma position n'est jamais enregistrée. */
export default function EventGuide() {
  const { eventId } = useParams()
  const [event, setEvent] = useState<EventRow | null | undefined>(undefined)

  useEffect(() => {
    if (!eventId) return
    getEvent(eventId)
      .then(setEvent)
      .catch(() => setEvent(null))
  }, [eventId])

  if (event === undefined) return <PageSkeleton />
  if (event === null) return <Navigate to="/sortir" replace />
  return <Guide place={asDestination(event)} access={{ eventId: event.id }} backTo={`/sortir/${event.id}`} event />
}
