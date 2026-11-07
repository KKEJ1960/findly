// Photos des lieux : envoi DIRECT du fichier original vers Cloudinary, avec une
// signature fournie par l'Edge Function « place-photo » (le secret reste côté serveur).
// Aucune recompression ni redimensionnement : métadonnées conservées. Seule exception :
// un HEIC/HEIF est converti en JPEG qualité 95, à la même taille.
import { FunctionsHttpError } from '@supabase/supabase-js'
import { updatePlace } from './places'
import { supabase } from './supabase'

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024

export type PhotoUrls = { thumb: string; display: string; original: string }

export type PhotoErrorCode = 'too_big' | 'not_image' | 'heic_unsupported' | 'rate_limited' | 'place_not_found' | 'feature_disabled' | 'network' | 'unknown'

export const PHOTO_ERROR_TEXT: Record<PhotoErrorCode, string> = {
  too_big: 'Photo trop lourde (max 10 Mo)',
  not_image: 'Ce fichier n’est pas une image.',
  heic_unsupported: 'Ce navigateur ne sait pas lire les photos HEIC. Choisis une photo en JPEG.',
  rate_limited: 'Trop de photos envoyées aujourd’hui (30 par jour). Réessaie demain.',
  place_not_found: 'Ce lieu n’existe plus.',
  feature_disabled: 'Les photos sont momentanément désactivées. Ton lieu est bien enregistré.',
  network: 'L’envoi a échoué (connexion ?). Réessaie.',
  unknown: 'L’envoi de la photo a échoué. Réessaie.',
}

export class PhotoError extends Error {
  readonly code: PhotoErrorCode
  constructor(code: PhotoErrorCode) {
    super(code)
    this.name = 'PhotoError'
    this.code = code
  }
}

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('place-photo', { body })
  if (!error && data) return data
  let code: PhotoErrorCode = 'unknown'
  if (error instanceof FunctionsHttpError) {
    try {
      const reason = String(((await error.context.json()) as { error?: string }).error ?? '')
      if (reason === 'rate_limited' || reason === 'place_not_found' || reason === 'feature_disabled') code = reason
    } catch {
      // réponse illisible
    }
  } else if (error) code = 'network'
  throw new PhotoError(code)
}

const isHeic = (file: File) => /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)

/** Prépare le fichier choisi : HEIC → JPEG 95 (même taille), puis contrôle des 10 Mo. */
export async function preparePhoto(file: File): Promise<File> {
  if (!file.type.startsWith('image/') && !isHeic(file)) throw new PhotoError('not_image')
  let result = file
  if (isHeic(file)) {
    let bitmap: ImageBitmap
    try {
      bitmap = await createImageBitmap(file)
    } catch {
      throw new PhotoError('heic_unsupported')
    }
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95))
    if (!blob) throw new PhotoError('heic_unsupported')
    result = new File([blob], file.name.replace(/\.hei[cf]$/i, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified })
  }
  if (result.size > MAX_PHOTO_BYTES) throw new PhotoError('too_big')
  return result
}

type SignedUpload = { uploadUrl: string; maxBytes: number; publicId: string; params: Record<string, string | number> }

/**
 * Envoie la photo d'un lieu (le fichier tel quel) puis l'associe au lieu.
 * onProgress reçoit un nombre entre 0 et 1. Annulable avec signal.
 */
export async function uploadPlacePhoto(placeId: string, file: File, onProgress: (ratio: number) => void, signal?: AbortSignal): Promise<string> {
  if (file.size > MAX_PHOTO_BYTES) throw new PhotoError('too_big')
  const signed = await invoke<SignedUpload>({ action: 'sign-upload', placeId })
  const form = new FormData()
  form.append('file', file)
  for (const [key, value] of Object.entries(signed.params)) form.append(key, String(value))

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', signed.uploadUrl)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve()
      // 400 : format refusé ou fichier trop lourd pour Cloudinary.
      reject(new PhotoError(xhr.status === 400 && /size|large/i.test(xhr.responseText) ? 'too_big' : 'unknown'))
    }
    xhr.onerror = () => reject(new PhotoError('network'))
    xhr.onabort = () => reject(new PhotoError('network'))
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(form)
  })
  onProgress(1)
  await updatePlace(placeId, { photo_public_id: signed.publicId })
  forgetPhoto(placeId)
  return signed.publicId
}

/** Retire la photo du lieu (la base demande sa suppression chez Cloudinary). */
export async function removePlacePhoto(placeId: string): Promise<void> {
  await updatePlace(placeId, { photo_public_id: null })
  forgetPhoto(placeId)
}

// ------------------------------------------------------------------ URL signées (cache 50 min)
const cache = new Map<string, { at: number; urls: PhotoUrls | null }>()
const CACHE_MS = 50 * 60_000

export function forgetPhoto(placeId: string) {
  cache.delete(placeId)
}

/** URL signées des photos de ces lieux (seulement ceux que j'ai le droit de voir). */
export async function getPhotoUrls(placeIds: string[]): Promise<Record<string, PhotoUrls>> {
  const now = Date.now()
  const result: Record<string, PhotoUrls> = {}
  const missing: string[] = []
  for (const id of new Set(placeIds)) {
    const hit = cache.get(id)
    if (hit && now - hit.at < CACHE_MS) {
      if (hit.urls) result[id] = hit.urls
    } else missing.push(id)
  }
  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50)
    const { photos } = await invoke<{ photos: Record<string, PhotoUrls> }>({ action: 'sign-view', placeIds: chunk })
    for (const id of chunk) {
      cache.set(id, { at: now, urls: photos[id] ?? null })
      if (photos[id]) result[id] = photos[id]
    }
  }
  return result
}

/** Nombre et poids de MES photos chez Cloudinary. */
export function getPhotoUsage(): Promise<{ count: number; bytes: number }> {
  return invoke({ action: 'usage' })
}

/** « 2,4 Mo », « 850 Ko ». */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`
}
