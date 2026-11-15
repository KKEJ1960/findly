import { useState } from 'react'
import { Link } from 'react-router'
import { AppHeader } from '../components/AppHeader'
import { Fanion } from '../components/Fanion'
import { FindCTA } from '../components/FindCTA'
import { FriendPickerSheet } from '../components/FriendPickerSheet'
import { FriendsPanel } from '../components/FriendsPanel'
import { FriendsRow } from '../components/FriendsRow'
import { Illustration } from '../components/Illustration'
import { RequestsBanner } from '../components/RequestsBanner'
import { Skeleton } from '../components/Skeleton'
import { useHomeData } from '../hooks/useHomeData'
import { useTonightCount } from '../hooks/useTonightCount'
import type { Friend } from '../lib/api'
import { hasChosenName } from '../lib/people'
import { useSession } from '../session/useSession'
import styles from './Home.module.css'

export default function Home() {
  const session = useSession()
  const { friends, requestCount, openSearch, error } = useHomeData(session.user?.id ?? null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [confirmFriend, setConfirmFriend] = useState<Friend | null>(null)
  const tonight = useTonightCount(session.status === 'ready')

  const openPicker = (friend: Friend | null) => {
    setConfirmFriend(friend)
    setSheetOpen(true)
  }

  return (
    <div className={styles.page}>
      <AppHeader />

      <main className={styles.main}>
        <div className={styles.top}>
          <section className={styles.hero}>
            <div className={styles.heroText}>
              {session.status === 'ready' ? (
                <h1 className={styles.greeting}>
                  {hasChosenName(session.profile.display_name) ? `Salut ${session.profile.display_name}` : 'Salut !'}
                </h1>
              ) : (
                <Skeleton width="70%" height={34} />
              )}
              <p className={styles.tagline}>Les bons potes ne se trouvent pas par hasard… ils se cherchent !</p>
            </div>
            <Illustration name="hero" className={styles.heroImage} width={128} height={128} />
          </section>

          {session.status === 'error' && (
            <p className={styles.error} role="alert">
              Connexion impossible : {session.error.message}
            </p>
          )}
          {error && (
            <p className={styles.error} role="alert">
              Certaines informations n’ont pas pu être chargées.
            </p>
          )}

          <RequestsBanner count={requestCount} />

          {friends === null ? (
            <Skeleton height={84} className={styles.ctaSkeleton} />
          ) : (
            <FindCTA openSearch={openSearch} hasFriends={friends.length > 0} onStart={() => openPicker(null)} />
          )}

          <Link to="/sortir" className={`${styles.plant} ${styles.outing}`}>
            <span className={styles.outingEmoji} aria-hidden="true">
              🎉
            </span>
            <span className={styles.plantText}>
              <span className={styles.plantTitle}>Sortir</span>
              <span className={styles.plantSub}>
                {tonight !== null && tonight > 0
                  ? `${tonight >= 100 ? '100+' : tonight} sortie${tonight > 1 ? 's' : ''} aujourd’hui près de toi`
                  : 'Concerts, marchés, expos… autour de toi'}
              </span>
            </span>
            <span className={styles.plantArrow} aria-hidden="true">
              ›
            </span>
          </Link>

          <Link to="/lieux/planter" className={styles.plant}>
            <Fanion icon="flag" color="#3EE0B0" size={30} />
            <span className={styles.plantText}>
              <span className={styles.plantTitle}>Planter un fanion</span>
              <span className={styles.plantSub}>Marque un lieu pour y revenir</span>
            </span>
            <span className={styles.plantArrow} aria-hidden="true">
              ›
            </span>
          </Link>
        </div>

        <div className={styles.mobileOnly}>
          <FriendsRow friends={friends} onPick={(friend) => openPicker(friend)} />
        </div>
        {/* Ordinateur : liste complète à droite. */}
        <FriendsPanel friends={friends} onPick={(friend) => openPicker(friend)} className={styles.desktopOnly} />
      </main>

      <FriendPickerSheet
        open={sheetOpen}
        friends={friends ?? []}
        confirmFriend={confirmFriend}
        onClose={() => setSheetOpen(false)}
      />
    </div>
  )
}
