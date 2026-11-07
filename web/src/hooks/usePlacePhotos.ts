import { useEffect, useState } from 'react'
import { getPhotoUrls, type PhotoUrls } from '../lib/photos'

/** URL signées des photos des lieux qui en ont une (les autres sont ignorés). */
export function usePlacePhotos(places: { id: string; photo_public_id: string | null }[] | null | undefined) {
  const [urls, setUrls] = useState<Record<string, PhotoUrls>>({})
  const key = (places ?? [])
    .filter((p) => p.photo_public_id)
    .map((p) => p.id)
    .sort()
    .join(',')

  useEffect(() => {
    if (!key) return
    let alive = true
    getPhotoUrls(key.split(','))
      .then((r) => {
        if (alive) setUrls(r)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [key])

  return urls
}
