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
import { useNow } from '../hooks/useNow'
import { useOutingTeaser } from '../hooks/useOutingTeaser'
import { useUnseen } from '../realtime/unseenContext'
import type { Friend } from '../lib/api'
import { hasChosenName } from '../lib/people'
import { useSession } from '../session/useSession'
import styles from './Home.module.css'

export default function Home() {
  const session = useSession()
  const { friends, requestCount, openSearch, error } = useHomeData(session.user?.id ?? null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [confirmFriend, setConfirmFriend] = useState<Friend | null>(null)
  const outings = useOutingTeaser(session.status === 'ready')
  // Nouveautés Sortir (invitations, sorties près de mes fanions) pas encore ouvertes.
  const freshOutings = useUnseen().countUnder('/sortir')
  const today = new Date(useNow(60_000))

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
            <Skeleton height={188} className={styles.ctaSkeleton} />
          ) : (
            <FindCTA
              openSearch={openSearch}
              hasFriends={friends.length > 0}
              onStart={() => openPicker(null)}
              me={session.status === 'ready' ? session.profile : null}
              friends={friends}
            />
          )}

          <Link to="/sortir" className={`${styles.plant} ${styles.outing}`}>
            <span className={styles.outingStub} aria-hidden="true">
              <span>{today.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')}</span>
              <span>{today.getDate()}</span>
            </span>
            <span className={styles.plantText}>
              <span className={styles.plantTitle}>{outings ? 'Ça bouge à tes fanions' : 'Sortir'}</span>
              <span className={styles.plantSub}>
                {freshOutings > 0
                  ? `${freshOutings} nouveauté${freshOutings > 1 ? 's' : ''} à voir`
                  : outings
                    ? `${outings} rendez-vous cette semaine`
                    : 'Ce qui se passe à tes coins préférés'}
              </span>
            </span>
            {/* Une pastille seulement pour du nouveau : le nombre de rendez-vous est déjà écrit dans le texte. */}
            {freshOutings > 0 && (
              <span className={`${styles.outingCount} ${styles.outingFresh}`} aria-label={`${freshOutings} nouveautés`}>
                {freshOutings > 9 ? '9+' : freshOutings}
              </span>
            )}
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
