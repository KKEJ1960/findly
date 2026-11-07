import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { formatDistance } from '../lib/geo'
import { discoveredOn, visitsLabel, type Place } from '../lib/places'
import styles from '../pages/places/places.module.css'
import { levelTopper, placeLevel } from '../lib/fun'
import { PlaceIcon } from './PlaceIcon'

type Props = {
  place: Place
  /** Distance actuelle (m), si ma position est connue. */
  distance?: number | null
  /** Miniature de la photo (URL signée), si elle existe. */
  thumbnail?: string | null
  /** Lieu partagé : qui l'a partagé (à la place des visites). */
  owner?: ReactNode
  /** Ruban « Nouveau ! » (lieu partagé pas encore vu). */
  ribbon?: string | null
}

/** Un lieu du carnet, façon tampon de passeport. */
export function StampCard({ place, distance = null, thumbnail = null, owner, ribbon = null }: Props) {
  return (
    <Link to={`/lieux/${place.id}`} className={`${styles.stamp} ${ribbon ? styles.isNew : ''}`} style={{ ['--c' as string]: place.color }}>
      {ribbon && <span className={styles.ribbon}>{ribbon}</span>}
      <span className={styles.stampArt}>
        {thumbnail ? <img src={thumbnail} alt="" loading="lazy" decoding="async" /> : <PlaceIcon name={place.icon} size={48} />}
        {!owner && place.visits_count > 0 && (
          <span className={`${styles.seal} ${levelTopper(place.visits_count) ? styles.sealGold : ''}`} title={placeLevel(place.visits_count).label}>
            {levelTopper(place.visits_count) === 'crown' ? '♛ ' : levelTopper(place.visits_count) === 'star' ? '★ ' : ''}×{place.visits_count}
          </span>
        )}
      </span>
      <span className={styles.stampName}>{place.name}</span>
      {owner ? (
        <span className={styles.stampOwner}>{owner}</span>
      ) : (
        <span className={styles.stampMeta}>
          {discoveredOn(place.created_at)}
          <br />
          {visitsLabel(place.visits_count)}
          {distance !== null && <span className={styles.stampDistance}> · {formatDistance(distance)}</span>}
        </span>
      )}
    </Link>
  )
}
