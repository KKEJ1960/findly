import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { FanionCelebration } from '../../components/FanionCelebration'
import { ChevronLeftIcon } from '../../components/icons'
import { PageSkeleton } from '../../components/PageSkeleton'
import { PhotoPicker } from '../../components/PhotoPicker'
import { PlaceForm, type PlaceDraft } from '../../components/PlaceForm'
import { DESKTOP_QUERY, useMediaQuery } from '../../hooks/useMediaQuery'
import { useMySettings } from '../../hooks/useMySettings'
import { usePlacePhotos } from '../../hooks/usePlacePhotos'
import { usePosition } from '../../hooks/usePosition'
import { ApiError } from '../../lib/api'
import type { LatLng } from '../../lib/geo'
import { PHOTO_ERROR_TEXT, PhotoError, removePlacePhoto, uploadPlacePhoto } from '../../lib/photos'
import { APPROXIMATE_ACCURACY_M, createPlace, getPlace, updatePlace, type Place } from '../../lib/places'
import { fetchPlaceName } from '../../lib/route'
import { plantSound, unlockAudio } from '../../lib/sound'
import { useSession } from '../../session/useSession'
import search from '../search.module.css'
import ui from '../ui.module.css'
import styles from './places.module.css'

const PlacesMap = lazy(() => import('../../components/PlacesMap'))

/** Sans position : la carte s'ouvre ici, on place le fanion à la main. */
const FALLBACK: LatLng = { lat: 48.8534, lng: 2.3488 }

/** /lieux/planter et /lieux/:placeId/modifier. */
export default function PlantFlag() {
  const { placeId } = useParams()
  const session = useSession()
  const userId = session.user?.id ?? null
  const [existing, setExisting] = useState<Place | null | undefined>(placeId ? undefined : null)

  useEffect(() => {
    if (!placeId) return
    getPlace(placeId)
      .then((p) => setExisting(p))
      .catch(() => setExisting(null))
  }, [placeId])

  if (placeId && existing === undefined) return <PageSkeleton />
  if (placeId && (!existing || existing.user_id !== userId)) return <Navigate to="/lieux" replace />
  return <PlantScreen key={placeId ?? 'new'} existing={existing ?? null} />
}

function PlantScreen({ existing }: { existing: Place | null }) {
  const editing = existing !== null
  const navigate = useNavigate()
  const session = useSession()
  const { settings } = useMySettings(session.user?.id ?? null)
  const me = session.status === 'ready' ? session.profile : null
  const isDesktop = useMediaQuery(DESKTOP_QUERY)
  const { fix, status, retry } = usePosition(true)

  const [position, setPosition] = useState<LatLng | null>(existing ? { lat: existing.lat, lng: existing.lng } : null)
  const [moved, setMoved] = useState(editing) // déplacé à la main : on ne suit plus le GPS
  const [draft, setDraft] = useState<PlaceDraft>(
    existing
      ? { name: existing.name, icon: existing.icon, color: existing.color, note: existing.note }
      : { name: '', icon: 'flag', color: '#FF5A1F', note: '' },
  )
  const [nameTouched, setNameTouched] = useState(editing)
  const nameTouchedRef = useRef(editing)
  useEffect(() => {
    nameTouchedRef.current = nameTouched
  }, [nameTouched])
  const [suggesting, setSuggesting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [planted, setPlanted] = useState<Place | null>(null)
  // Photo : choisie ici, envoyée APRÈS l'enregistrement du lieu (qui reste enregistré si l'envoi échoue).
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [removeCurrent, setRemoveCurrent] = useState(false)
  const currentPhotos = usePlacePhotos(existing ? [existing] : null)
  const currentUrl = existing && !removeCurrent ? (currentPhotos[existing.id]?.thumb ?? null) : null
  const [upload, setUpload] = useState<{ place: Place; progress: number; error: string | null } | null>(null)

  // Tant que le fanion n'a pas été déplacé, il suit ma position (qui s'affine).
  useEffect(() => {
    if (!moved && fix) setPosition({ lat: fix.lat, lng: fix.lng })
  }, [moved, fix])

  // Pas de position : on pose le fanion au centre de la carte, à déplacer à la main.
  useEffect(() => {
    if (!position && (status === 'denied' || status === 'unsupported')) setPosition(FALLBACK)
  }, [position, status])

  const move = (p: LatLng) => {
    setMoved(true)
    setPosition(p)
  }

  // Nom proposé par géocodage inverse : à la première position, puis après chaque déplacement
  // (1,2 s après le dernier), tant que l'utilisateur n'a pas écrit de nom.
  const suggestAt = useRef<string | null>(null)
  const settleKey = position ? `${moved ? 'm' : 'g'}|${moved ? `${position.lat.toFixed(5)},${position.lng.toFixed(5)}` : ''}` : null
  useEffect(() => {
    if (nameTouched || !position || !settleKey || suggestAt.current === settleKey) return
    if (!moved && status !== 'ok') return
    const timer = setTimeout(() => {
      suggestAt.current = settleKey
      setSuggesting(true)
      fetchPlaceName(position)
        .then((r) => {
          // Si l'utilisateur a écrit pendant ce temps, son nom l'emporte.
          if (r.name && !nameTouchedRef.current) setDraft((d) => ({ ...d, name: r.name!.slice(0, 40) }))
        })
        .catch(() => {})
        .finally(() => setSuggesting(false))
    }, 1200)
    return () => clearTimeout(timer)
  }, [settleKey, nameTouched, position, moved, status])

  // Hauteur du panneau → cadrage de la carte.
  const panelRef = useRef<HTMLElement>(null)
  const [panelHeight, setPanelHeight] = useState(0)
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const observer = new ResizeObserver(() => setPanelHeight(panel.offsetHeight))
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])

  const approximate = !moved && fix !== null && fix.accuracy > APPROXIMATE_ACCURACY_M
  const canSave = position !== null && draft.name.trim().length > 0 && !busy

  const soundOn = settings?.sound_enabled ?? true

  const finish = (place: Place) => {
    if (editing) {
      navigate(`/lieux/${place.id}`, { replace: true })
      return
    }
    setPlanted(place)
    if (soundOn) setTimeout(plantSound, 420) // au moment où le fanion touche le sol
  }

  const sendPhoto = async (place: Place) => {
    if (!photoFile) return finish(place)
    setUpload({ place, progress: 0, error: null })
    try {
      await uploadPlacePhoto(place.id, photoFile, (ratio) => setUpload((u) => (u ? { ...u, progress: ratio } : u)))
      finish(place)
    } catch (err) {
      setUpload((u) => (u ? { ...u, error: PHOTO_ERROR_TEXT[err instanceof PhotoError ? err.code : 'unknown'] } : u))
    }
  }

  const save = async () => {
    if (!position) return
    if (soundOn && !editing) unlockAudio() // iPhone : le son doit être débloqué pendant le toucher
    setBusy(true)
    setError(null)
    const fields = {
      name: draft.name.trim(),
      note: draft.note.trim(),
      icon: draft.icon,
      color: draft.color,
      lat: position.lat,
      lng: position.lng,
      accuracy_m: moved ? null : (fix?.accuracy ?? null),
    }
    try {
      const place = existing ? await updatePlace(existing.id, fields) : await createPlace(fields)
      if (existing && removeCurrent && !photoFile && existing.photo_public_id) await removePlacePhoto(existing.id)
      await sendPhoto(place)
    } catch (err) {
      setError(err instanceof ApiError && err.details ? err.details : 'Impossible d’enregistrer ce lieu. Réessaie.')
      setBusy(false)
    }
  }

  // Après l'animation : la fiche du lieu.
  useEffect(() => {
    if (!planted) return
    const timer = setTimeout(() => navigate(`/lieux/${planted.id}`, { replace: true }), 2600)
    return () => clearTimeout(timer)
  }, [planted, navigate])

  if (upload && !planted) {
    const percent = Math.round(upload.progress * 100)
    return (
      <main className={search.screen}>
        <h1 className={search.title}>{upload.error ? 'La photo n’est pas partie' : 'Envoi de la photo…'}</h1>
        {upload.error ? (
          <>
            <p className={ui.error} role="alert">
              {upload.error}
            </p>
            <p className={search.text}>Ton lieu est bien enregistré : seule la photo manque.</p>
            <div className={search.actions}>
              <button type="button" className={`${ui.primary} ${ui.full}`} onClick={() => void sendPhoto(upload.place)}>
                Réessayer
              </button>
              <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={() => finish(upload.place)}>
                Continuer sans photo
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={styles.progress} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <span style={{ width: `${percent}%` }} />
            </div>
            <p className={search.text}>{percent} % · qualité d’origine</p>
          </>
        )}
      </main>
    )
  }

  if (planted) {
    return (
      <FanionCelebration icon={planted.icon} color={planted.color} title="Fanion planté !" subtitle={planted.name}>
        <button type="button" className={`${ui.primary} ${ui.full}`} onClick={() => navigate(`/lieux/${planted.id}`, { replace: true })}>
          Voir la fiche
        </button>
      </FanionCelebration>
    )
  }

  let positionLine: string | null = null
  if (!moved) {
    if (status === 'locating' || status === 'idle') positionLine = 'Recherche de ta position…'
    else if (status === 'denied') positionLine = 'Localisation refusée : touche la carte pour placer le fanion.'
    else if (status === 'unavailable') positionLine = 'Position introuvable pour l’instant : touche la carte pour placer le fanion.'
    else if (status === 'unsupported') positionLine = 'Pas de localisation sur cet appareil : touche la carte pour placer le fanion.'
  }

  return (
    <div className={search.mapScreen} style={{ ['--map-panel-height' as string]: `${isDesktop ? 0 : panelHeight}px` }}>
      <Suspense fallback={null}>
        <PlacesMap
          me={fix}
          meAvatar={me ? { name: me.display_name, color: me.avatar_color, config: me.avatar_config } : null}
          draft={position ? { position, icon: draft.icon, color: draft.color, onMove: move } : null}
          fitKey={`${!!position}|${editing}`}
          bottomInset={isDesktop ? 0 : panelHeight}
          rightInset={isDesktop ? 380 : 0}
        />
      </Suspense>

      <header className={search.topBar}>
        <button type="button" className={search.roundButton} onClick={() => navigate(-1)} aria-label="Retour">
          <ChevronLeftIcon />
        </button>
        <span className={search.topTitle}>
          <span className={search.topName}>{editing ? 'Modifier le lieu' : 'Planter un fanion'}</span>
          <span className={search.topMeta}>Glisse le fanion ou touche la carte</span>
        </span>
      </header>

      <section ref={panelRef} className={`${search.panel} ${styles.formPanel}`} aria-label={editing ? 'Modifier le lieu' : 'Nouveau fanion'}>
        <span className={styles.grabber} aria-hidden="true" />
        {positionLine && (
          <p className={styles.locating} role="status">
            {positionLine}
            {status === 'unavailable' && (
              <>
                {' '}
                <button type="button" className={search.link} onClick={retry}>
                  Réessayer
                </button>
              </>
            )}
          </p>
        )}
        {approximate && (
          <p className={styles.approx} role="status">
            <span>
              <strong>Ta position est approximative</strong> (± {Math.round(fix!.accuracy)} m) : déplace le fanion au bon endroit.
            </span>
          </p>
        )}

        <PlaceForm
          value={draft}
          sounds={soundOn}
          suggesting={suggesting && !nameTouched}
          onChange={(patch) => {
            if (patch.name !== undefined) setNameTouched(true)
            setDraft((d) => ({ ...d, ...patch }))
          }}
        />

        <PhotoPicker
          file={photoFile}
          onFile={setPhotoFile}
          currentUrl={currentUrl}
          onRemoveCurrent={() => setRemoveCurrent(true)}
        />

        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}
        <button type="button" className={`${ui.primary} ${ui.full}`} disabled={!canSave} onClick={() => void save()}>
          {busy ? 'Enregistrement…' : editing ? 'Enregistrer' : 'Planter le fanion'}
        </button>
      </section>
    </div>
  )
}
