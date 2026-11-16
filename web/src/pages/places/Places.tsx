import { lazy, Suspense, useEffect, useId, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Avatar } from '../../components/Avatar'
import { BadgeWatcher } from '../../components/Badges'
import { DismissShared } from '../../components/DismissShared'
import { PlannedOutings } from '../../components/PlannedOutings'
import { useUnseen } from '../../realtime/unseenContext'
import { Fanion } from '../../components/Fanion'
import { Skeleton } from '../../components/Skeleton'
import { StampCard } from '../../components/StampCard'
import { useMyPlaces } from '../../hooks/useMyPlaces'
import { usePlacePhotos } from '../../hooks/usePlacePhotos'
import { usePosition } from '../../hooks/usePosition'
import { distanceMeters, formatDistance } from '../../lib/geo'
import { ApiError } from '../../lib/api'
import { markSharedSeen, seenShared } from '../../lib/fun'
import { canDownload, needsSync, syncOfflineMap } from '../../lib/offlineMap'
import { useBadges } from '../../hooks/useBadges'
import { firstName } from '../../lib/people'
import { dismissSharedPlace, listSharedWithMe, PLACES_LIMIT, saveSharedPlace, visitsLabel, type SharedPlace } from '../../lib/places'
import { useSession } from '../../session/useSession'
import ui from '../ui.module.css'
import styles from './places.module.css'

const PlacesMap = lazy(() => import('../../components/PlacesMap'))

type Sort = 'recent' | 'near' | 'visits'
const SORTS: { value: Sort; label: string }[] = [
  { value: 'near', label: 'Plus proches' },
  { value: 'recent', label: 'Plus récents' },
  { value: 'visits', label: 'Plus visités' },
]

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/** /lieux : mes fanions, en carnet (tampons) ou sur la carte. */
export default function Places() {
  const session = useSession()
  const userId = session.user?.id ?? null
  const me = session.status === 'ready' ? session.profile : null
  const { places, error, offline, reload } = useMyPlaces(userId)
  const unseen = useUnseen()

  // Carte hors connexion : en arrière-plan, quand des fanions ne sont pas encore couverts
  // (ou une fois par semaine), si l'appareil est en ligne et hors mode économie de données.
  useEffect(() => {
    if (!userId || !places || places.length === 0 || offline || !canDownload() || !needsSync(userId, places)) return
    const controller = new AbortController()
    const timer = setTimeout(() => void syncOfflineMap(userId, places, undefined, controller.signal).catch(() => {}), 4000)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [userId, places, offline])
  const [shared, setShared] = useState<SharedPlace[] | null>(null)
  const [savedMessage, setSavedMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  // Lieux partagés pas encore vus : ruban « Nouveau ! » (une fois), puis marqués comme vus.
  const [newShared, setNewShared] = useState<string[]>([])
  useEffect(() => {
    if (!userId) return
    listSharedWithMe(userId)
      .then((list) => {
        const seen = new Set(seenShared(userId))
        setNewShared(list.filter((s) => !seen.has(s.place.id)).map((s) => s.place.id))
        setShared(list)
      })
      .catch(() => setShared([]))
  }, [userId])
  // Marqués comme vus après quelques secondes à l'écran (le ruban a eu le temps de s'afficher).
  useEffect(() => {
    if (!userId || newShared.length === 0) return
    const timer = setTimeout(() => markSharedSeen(userId, newShared), 3000)
    return () => clearTimeout(timer)
  }, [userId, newShared])
  const { badges } = useBadges(userId)
  const wonBadges = badges?.filter((b) => b.unlocked).length ?? 0

  // « Enregistrer dans mon carnet » : une copie à moi (sans la photo), puis le partage disparaît.
  const saveCopy = async (item: SharedPlace) => {
    setSaving(item.place.id)
    setSaveError(null)
    setSavedMessage(null)
    try {
      await saveSharedPlace(item.place.id)
      unseen.seen(`/lieux/${item.place.id}`)
      setShared((list) => (list ?? []).filter((s) => s.place.id !== item.place.id))
      setSavedMessage(`« ${item.place.name} » est maintenant dans ton carnet !`)
      await reload()
    } catch (err) {
      // Déjà enregistré (autre appareil, double appui) : on le retire de la liste.
      if (err instanceof ApiError && err.code === 'place_not_found') {
        setShared((list) => (list ?? []).filter((s) => s.place.id !== item.place.id))
        await reload()
      } else setSaveError(err instanceof ApiError && err.details ? err.details : 'Impossible d’enregistrer ce lieu. Réessaie.')
    } finally {
      setSaving(null)
    }
  }
  const [params, setParams] = useSearchParams()
  const view = params.get('vue') === 'carte' ? 'carte' : 'carnet'
  const [sort, setSort] = useState<Sort>('recent')
  const [query, setQuery] = useState('')
  const searchId = useId()
  const navigate = useNavigate()
  // Miniatures (URL signées) de mes lieux et des lieux partagés avec moi.
  const photos = usePlacePhotos(useMemo(() => [...(places ?? []), ...(shared ?? []).map((s) => s.place)], [places, shared]))
  const [picked, setPicked] = useState<string | null>(null)
  const pickedPlace = places?.find((p) => p.id === picked) ?? null

  // Ma position seulement quand elle sert (tri par distance ou carte) ; jamais enregistrée.
  const { fix, status } = usePosition(view === 'carte' || sort === 'near')

  const shown = useMemo(() => {
    if (!places) return null
    const q = normalize(query.trim())
    const list = places
      .filter((p) => !q || normalize(p.name).includes(q))
      .map((p) => ({ place: p, distance: fix ? distanceMeters(fix, p) : null }))
    if (sort === 'near' && fix) list.sort((a, b) => a.distance! - b.distance!)
    else if (sort === 'visits') list.sort((a, b) => b.place.visits_count - a.place.visits_count)
    return list
  }, [places, query, sort, fix])

  const setView = (next: 'carnet' | 'carte') => setParams(next === 'carte' ? { vue: 'carte' } : {}, { replace: true })
  const full = (places?.length ?? 0) >= PLACES_LIMIT

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>Mes lieux</h1>
        {places && places.length > 0 && (
          <span className={styles.count}>
            {places.length} fanion{places.length > 1 ? 's' : ''}
          </span>
        )}
      </header>

      <Link to="/trophees" className={styles.badgesLink}>
        <span className={styles.badgesMedal} aria-hidden="true">
          ★
        </span>
        <span className={styles.badgesText}>
          <strong>Mes trophées</strong>
          <span>{badges ? `${wonBadges} badges sur ${badges.length} · stats` : '…'}</span>
        </span>
        <span aria-hidden="true">›</span>
      </Link>

      {full ? (
        <p className={ui.notice}>Tu as planté {PLACES_LIMIT} fanions, le maximum. Supprimes-en un pour en planter un nouveau.</p>
      ) : (
        <Link to="/lieux/planter" className={styles.plantCta}>
          <span className={styles.plantCtaIcon}>
            <Fanion icon="flag" color="#FF5A1F" size={34} />
          </span>
          <span className={styles.plantCtaText}>
            <span className={styles.plantCtaTitle}>Planter un fanion</span>
            <span className={styles.plantCtaSub}>Marque cet endroit pour le retrouver</span>
          </span>
        </Link>
      )}

      {offline && (
        <p className={styles.offline} role="status">
          Hors connexion : tes lieux et la carte autour de tes fanions restent disponibles.
        </p>
      )}
      {error && (
        <p className={ui.error} role="alert">
          Impossible de charger tes lieux.
        </p>
      )}

      {userId && <PlannedOutings userId={userId} />}

      <div className={styles.segmented} role="tablist" aria-label="Affichage">
        <button type="button" role="tab" aria-selected={view === 'carnet'} className={styles.segment} onClick={() => setView('carnet')}>
          Carnet
        </button>
        <button type="button" role="tab" aria-selected={view === 'carte'} className={styles.segment} onClick={() => setView('carte')}>
          Carte
        </button>
      </div>

      {view === 'carnet' ? (
        <>
          {places && places.length > 1 && (
            <div className={styles.toolbar}>
              <label htmlFor={searchId} className="sr-only">
                Chercher un lieu
              </label>
              <input
                id={searchId}
                type="search"
                className={ui.input}
                placeholder="Chercher un lieu"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
              />
              <div className={styles.sorts} role="radiogroup" aria-label="Trier">
                {SORTS.map((s) => (
                  <button key={s.value} type="button" role="radio" aria-checked={sort === s.value} className={styles.sort} onClick={() => setSort(s.value)}>
                    {s.label}
                  </button>
                ))}
              </div>
              {sort === 'near' && !fix && (
                <p className={ui.muted}>
                  {status === 'denied' ? 'Autorise la localisation pour trier par distance.' : 'Recherche de ta position…'}
                </p>
              )}
            </div>
          )}

          {shown === null ? (
            <ul className={styles.stamps} aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <li key={i}>
                  <Skeleton height={190} />
                </li>
              ))}
            </ul>
          ) : places!.length === 0 ? (
            <div className={styles.emptyState}>
              <Fanion icon="star" color="#3EE0B0" size={72} />
              <h2 className={styles.emptyTitle}>Ton carnet est vide</h2>
              <p>Plante un fanion là où tu es : ton banc préféré, un resto, l’endroit où tu t’es garé…</p>
            </div>
          ) : shown.length === 0 ? (
            <p className={ui.empty}>Aucun lieu ne correspond à « {query} ».</p>
          ) : (
            <ul className={styles.stamps}>
              {shown.map(({ place, distance }) => (
                <li key={place.id}>
                  <StampCard place={place} distance={distance} thumbnail={photos[place.id]?.thumb} />
                </li>
              ))}
            </ul>
          )}

          {savedMessage && (
            <p className={styles.savedToast} role="status">
              {savedMessage}
            </p>
          )}

          {shared && shared.length > 0 && (
            <section aria-labelledby="shared-title">
              <h2 id="shared-title" className={styles.sectionTitle}>
                Partagés avec moi
              </h2>
              {saveError && (
                <p className={ui.error} role="alert">
                  {saveError}
                </p>
              )}
              <ul className={styles.stamps} style={{ marginTop: 12 }}>
                {shared.map((item) => (
                  <li key={item.place.id} className={styles.sharedItem}>
                    <DismissShared
                      placeName={item.place.name}
                      owner={item.owner ? firstName(item.owner.display_name) : null}
                      onDismiss={async () => {
                        if (!userId) return
                        await dismissSharedPlace(item.place.id, userId)
                        unseen.seen(`/lieux/${item.place.id}`)
                        setShared((list) => (list ?? []).filter((s) => s.place.id !== item.place.id))
                      }}
                    />
                    <StampCard
                      place={item.place}
                      thumbnail={photos[item.place.id]?.thumb}
                      ribbon={newShared.includes(item.place.id) || unseen.has(`/lieux/${item.place.id}`) ? 'Nouveau !' : null}
                      distance={fix ? distanceMeters(fix, item.place) : null}
                      owner={
                        item.owner ? (
                          <>
                            <Avatar
                              name={item.owner.display_name}
                              color={item.owner.avatar_color}
                              config={item.owner.avatar_config}
                              onboarded={item.owner.onboarded}
                              size="sm"
                            />
                            de {firstName(item.owner.display_name)}
                          </>
                        ) : (
                          'Partagé avec toi'
                        )
                      }
                    />
                    <div className={styles.sharedActions}>
                      <Link to={`/lieux/${item.place.id}/y-aller`} className={ui.small}>
                        Y aller
                      </Link>
                      <button type="button" className={ui.secondary} disabled={saving !== null} onClick={() => void saveCopy(item)}>
                        {saving === item.place.id ? '…' : 'Enregistrer'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <div className={styles.mapCard}>
          {places !== null && places.length === 0 && <p className={styles.mapHint}>Plante ton premier fanion pour le voir ici.</p>}
          {status === 'denied' && <p className={styles.mapHint}>Localisation refusée : tes fanions restent visibles.</p>}
          <Suspense fallback={null}>
            <PlacesMap
              me={fix}
              meAvatar={me ? { name: me.display_name, color: me.avatar_color, config: me.avatar_config } : null}
              places={places ?? []}
              onPick={setPicked}
              fog
              fitKey={`${places?.length ?? -1}|${!!fix}`}
            />
          </Suspense>
          {pickedPlace && (
            <div className={styles.mapPreview} style={{ ['--c' as string]: pickedPlace.color }}>
              <span className={styles.mapPreviewArt}>
                {photos[pickedPlace.id] ? <img src={photos[pickedPlace.id]!.thumb} alt="" /> : <Fanion icon={pickedPlace.icon} color="#F7F2EA" size={34} />}
              </span>
              <span className={styles.mapPreviewText}>
                <strong>{pickedPlace.name}</strong>
                <span>{fix ? `À ${formatDistance(distanceMeters(fix, pickedPlace))}` : visitsLabel(pickedPlace.visits_count)}</span>
              </span>
              <button type="button" className={ui.small} onClick={() => navigate(`/lieux/${pickedPlace.id}`)}>
                Voir
              </button>
              <button type="button" className={styles.mapPreviewClose} onClick={() => setPicked(null)} aria-label="Fermer">
                ×
              </button>
            </div>
          )}
        </div>
      )}
      <BadgeWatcher userId={userId} />
    </div>
  )
}
