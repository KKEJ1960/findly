import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { Avatar } from '../../components/Avatar'
import { Fanion } from '../../components/Fanion'
import { ChevronLeftIcon } from '../../components/icons'
import { PageSkeleton } from '../../components/PageSkeleton'
import { ReportForm } from '../../components/ReportForm'
import { DismissShared } from '../../components/DismissShared'
import { PlaceEvents } from '../../components/PlaceEvents'
import { SharePlaceSheet } from '../../components/SharePlaceSheet'
import { Sheet } from '../../components/Sheet'
import { usePlacePhotos } from '../../hooks/usePlacePhotos'
import { BadgeWatcher } from '../../components/Badges'
import { LevelProgress } from '../../components/LevelProgress'
import { levelTopper } from '../../lib/fun'
import { usePosition } from '../../hooks/usePosition'
import { distanceMeters, formatDistance } from '../../lib/geo'
import { firstName } from '../../lib/people'
import {
  deletePlace,
  dismissSharedPlace,
  discoveredOn,
  getPlace,
  getPlaceOwner,
  saveSharedPlace,
  PLACE_ICONS,
  visitsLabel,
  type Place,
  type PlaceOwner,
} from '../../lib/places'
import { ApiError } from '../../lib/api'
import { useSession } from '../../session/useSession'
import search from '../search.module.css'
import ui from '../ui.module.css'
import styles from './places.module.css'

/** /lieux/:placeId : la fiche d'un lieu. */
export default function PlaceDetail() {
  const { placeId } = useParams()
  const [place, setPlace] = useState<Place | null | undefined>(undefined)

  useEffect(() => {
    if (!placeId) return
    getPlace(placeId)
      .then(setPlace)
      .catch(() => setPlace(null))
  }, [placeId])

  if (place === undefined) return <PageSkeleton />
  if (place === null) return <Navigate to="/lieux" replace />
  return <Detail place={place} />
}

function Detail({ place }: { place: Place }) {
  const session = useSession()
  const navigate = useNavigate()
  const mine = place.user_id === session.user?.id
  const { fix } = usePosition(true)
  const distance = fix ? distanceMeters(fix, place) : null
  const [confirmDelete, setConfirmDelete] = useState(false)
  const photo = usePlacePhotos(place.photo_public_id ? [place] : null)[place.id] ?? null
  const [shareOpen, setShareOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [owner, setOwner] = useState<PlaceOwner | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const iconLabel = PLACE_ICONS.find((i) => i.name === place.icon)?.label ?? 'Lieu'

  // Lieu partagé avec moi : qui me l'a partagé.
  useEffect(() => {
    if (mine) return
    getPlaceOwner(place.user_id)
      .then(setOwner)
      .catch(() => {})
  }, [mine, place.user_id])

  // « Enregistrer dans mon carnet » : une copie à moi, sans la photo.
  const saveCopy = async () => {
    setBusy(true)
    setError(null)
    try {
      // Le partage disparaît : on ouvre ma copie à la place.
      const id = await saveSharedPlace(place.id)
      navigate(`/lieux/${id}`, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError && err.details ? err.details : 'Impossible d’enregistrer ce lieu. Réessaie.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await deletePlace(place.id)
      navigate('/lieux', { replace: true })
    } catch {
      setError('Impossible de supprimer ce lieu. Réessaie.')
      setBusy(false)
    }
  }

  const back = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/lieux', { replace: true })
  }

  return (
    <main className={styles.detail} style={{ ['--c' as string]: place.color }}>
      <div className={styles.hero}>
        {photo ? (
          <img src={photo.display} alt={`Photo de ${place.name}`} />
        ) : (
          <Fanion icon={place.icon} color="#F7F2EA" size={130} className={styles.heroFanion} topper={levelTopper(place.visits_count)} />
        )}
        {photo && (
          <a className={styles.heroOriginal} href={photo.original} target="_blank" rel="noopener">
            Voir l’original
          </a>
        )}
        <button type="button" className={`${search.roundButton} ${styles.heroBack}`} onClick={back} aria-label="Retour">
          <ChevronLeftIcon />
        </button>
        {!mine && session.user && (
          <DismissShared
            variant="hero"
            placeName={place.name}
            owner={owner ? firstName(owner.display_name) : null}
            onDismiss={async () => {
              await dismissSharedPlace(place.id, session.user!.id)
              navigate('/lieux', { replace: true })
            }}
          />
        )}
      </div>

      <div className={styles.body}>
        <h1 className={styles.detailName}>{place.name}</h1>
        {!mine && owner && (
          <p className={styles.sharedBy}>
            <Avatar name={owner.display_name} color={owner.avatar_color} config={owner.avatar_config} onboarded={owner.onboarded} size="sm" />
            <span>
              Partagé par <strong>{firstName(owner.display_name)}</strong>
            </span>
          </p>
        )}
        <div className={styles.chips}>
          <span className={styles.chip}>{iconLabel}</span>
          <span className={styles.chip}>{discoveredOn(place.created_at)}</span>
          {mine && <span className={styles.chip}>{visitsLabel(place.visits_count)}</span>}
          <span className={`${styles.chip} ${styles.chipAccent}`} aria-live="polite">
            {distance !== null ? `À ${formatDistance(distance)}` : 'Distance…'}
          </span>
        </div>

        {mine && <LevelProgress visits={place.visits_count} color={place.color} />}

        {place.note && <p className={styles.note}>{place.note}</p>}

        <Link to={`/lieux/${place.id}/y-aller`} className={`${ui.primary} ${ui.full} ${styles.goBig}`}>
          {mine ? 'Y retourner' : 'Y aller'}
        </Link>

        {mine ? (
          <div className={styles.row}>
            <button type="button" className={ui.secondary} onClick={() => setShareOpen(true)}>
              Partager
            </button>
            <Link to={`/lieux/${place.id}/modifier`} className={ui.secondary}>
              Modifier
            </Link>
            <button type="button" className={ui.danger} onClick={() => setConfirmDelete(true)}>
              Supprimer
            </button>
          </div>
        ) : (
          <>
            <button type="button" className={`${ui.secondary} ${ui.full}`} disabled={busy} onClick={() => void saveCopy()}>
              {busy ? 'Enregistrement…' : 'Enregistrer dans mon carnet'}
            </button>
            <button type="button" className={styles.reportLink} onClick={() => setReportOpen(true)}>
              Signaler ce lieu
            </button>
          </>
        )}
        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}

        <PlaceEvents place={place} mine={mine} />
      </div>

      <BadgeWatcher userId={session.user?.id ?? null} />
      {!mine && (
        <Sheet open={reportOpen} title="Signaler ce lieu" onClose={() => setReportOpen(false)}>
          <ReportForm
            userId={place.user_id}
            name={owner ? firstName(owner.display_name) : 'cette personne'}
            placeId={place.id}
            onCancel={() => setReportOpen(false)}
            onDone={(blocked) => (blocked ? navigate('/lieux', { replace: true }) : setReportOpen(false))}
          />
        </Sheet>
      )}
      {mine && <SharePlaceSheet open={shareOpen} place={place} userId={session.user?.id ?? null} onClose={() => setShareOpen(false)} />}

      <Sheet open={confirmDelete} title="Supprimer ce lieu ?" onClose={() => setConfirmDelete(false)}>
        <p className={styles.confirmText}>« {place.name} » disparaîtra de ton carnet, avec sa photo et ses partages. C’est définitif.</p>
        <div className={styles.confirmActions}>
          <button type="button" className={`${ui.danger} ${ui.full}`} disabled={busy} onClick={() => void remove()}>
            {busy ? 'Suppression…' : 'Supprimer définitivement'}
          </button>
          <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={() => setConfirmDelete(false)}>
            Annuler
          </button>
        </div>
      </Sheet>
    </main>
  )
}
