import { useState } from 'react'
import { canDownload, offlineMeta, syncOfflineMap } from '../lib/offlineMap'
import { formatBytes } from '../lib/photos'
import { listMyPlaces } from '../lib/places'
import { timeAgo } from '../lib/time'
import ui from '../pages/ui.module.css'
import styles from './OfflineMapSettings.module.css'

/** Paramètres : carte disponible hors connexion autour de mes fanions. */
export function OfflineMapSettings({ userId }: { userId: string | null }) {
  const [meta, setMeta] = useState(() => (userId ? offlineMeta(userId) : null))
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const update = async () => {
    if (!userId) return
    if (!canDownload()) {
      setError('Connecte-toi à Internet (et coupe l’économie de données) pour télécharger la carte.')
      return
    }
    setError(null)
    setProgress(0)
    try {
      const places = await listMyPlaces(userId)
      setMeta(await syncOfflineMap(userId, places, (done, total) => setProgress(done / total)))
    } catch {
      setError('Le téléchargement a échoué. Réessaie avec une meilleure connexion.')
    } finally {
      setProgress(null)
    }
  }

  return (
    <div className={styles.block}>
      <span className={styles.title}>Carte hors connexion</span>
      <span className={styles.text}>
        {meta && meta.placeIds.length > 0
          ? `Autour de ${meta.placeIds.length} fanion${meta.placeIds.length > 1 ? 's' : ''} · ${formatBytes(meta.bytes)} · mise à jour ${timeAgo(new Date(meta.at).toISOString())}`
          : 'La carte autour de tes fanions se télécharge toute seule, pour te guider même sans réseau.'}
      </span>
      {progress !== null ? (
        <span className={styles.bar} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      ) : (
        <button type="button" className={ui.secondary} onClick={() => void update()}>
          Mettre à jour maintenant
        </button>
      )}
      {error && <span className={styles.error}>{error}</span>}
    </div>
  )
}
