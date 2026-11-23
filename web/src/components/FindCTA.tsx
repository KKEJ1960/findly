import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { Friend, OpenSearch } from '../lib/api'
import { firstName } from '../lib/people'
import { Avatar } from './Avatar'
import styles from './FindCTA.module.css'

type Person = { display_name: string; avatar_color: string; avatar_config?: unknown; onboarded: boolean }

type Props = {
  openSearch: OpenSearch | null
  hasFriends: boolean
  onStart: () => void
  /** Mon profil (mon avatar sur la carte). */
  me?: Person | null
  /** Mes potes : l'un d'eux m'attend de l'autre côté de la carte. */
  friends?: Friend[] | null
}

/**
 * Action principale de l'accueil, dessinée comme une mini carte : moi d'un côté, un pote de
 * l'autre, un chemin qui se rejoint au milieu. On comprend Findly sans lire.
 * Recherche en cours → la reprendre ; aucun pote → en ajouter un ; sinon → lancer une recherche.
 */
export function FindCTA({ openSearch, hasFriends, onStart, me = null, friends = null }: Props) {
  const searched = openSearch ? (friends?.find((f) => f.id === openSearch.friend.id) ?? null) : null
  const buddy: Person | null = openSearch ? (searched ?? { display_name: openSearch.friend.display_name, avatar_color: '#3EE0B0', onboarded: false }) : (friends?.[0] ?? null)

  const card = (title: string, subtitle: string, live = false): ReactNode => (
    <>
      <MiniMap me={me} buddy={hasFriends || openSearch ? buddy : null} live={live} />
      <span className={styles.band}>
        <span className={styles.text}>
          <span className={styles.title}>{title}</span>
          <span className={styles.subtitle}>
            {live && <span className={styles.liveDot} aria-hidden="true" />}
            {subtitle}
          </span>
        </span>
        <span className={styles.go} aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h13M13 6l6 6-6 6" />
          </svg>
        </span>
      </span>
    </>
  )

  if (openSearch) {
    return (
      <Link to={`/recherche/${openSearch.session.id}`} className={styles.cta}>
        {card(`Reprendre avec ${firstName(openSearch.friend.display_name)}`, 'Ta recherche est en cours', true)}
      </Link>
    )
  }

  if (!hasFriends) {
    return (
      <Link to="/ajouter" className={styles.cta}>
        {card('Ajoute ton premier pote', 'Il faut être deux pour se retrouver')}
      </Link>
    )
  }

  return (
    <button type="button" className={styles.cta} onClick={onStart}>
      {card('Retrouver quelqu’un', 'Choisis un pote et lance la recherche')}
    </button>
  )
}

/** La carte dessinée : quelques rues, un bout de fleuve, un parc ; deux potes et leurs chemins. */
function MiniMap({ me, buddy, live }: { me: Person | null; buddy: Person | null; live: boolean }) {
  return (
    <span className={styles.map} aria-hidden="true">
      <svg className={styles.streets} viewBox="0 0 100 100" preserveAspectRatio="none">
        <path className={styles.park} d="M60 64 L84 58 L88 110 L64 110 Z" />
        <path className={styles.river} d="M-5 96 C 20 82, 38 104, 60 92 S 92 76, 110 84" />
        <g className={styles.road}>
          <path d="M-5 16 L110 30" />
          <path d="M-5 72 L110 58" />
          <path d="M34 -5 L28 110" />
          <path d="M70 -5 L76 110" />
        </g>
        <g className={styles.lane}>
          <path d="M-5 44 L60 48" />
          <path d="M10 -5 L14 70" />
          <path d="M50 -5 L46 70" />
          <path d="M86 -5 L94 60" />
          <path d="M56 6 L110 10" />
        </g>
        {/* Les deux chemins, qui avancent vers le point de rendez-vous. */}
        <path className={styles.trail} d="M16 58 C 28 58, 34 36, 50 38" />
        <path className={`${styles.trail} ${styles.trailBack}`} d="M84 38 C 74 38, 64 32, 50 38" />
      </svg>

      <span className={styles.meet} style={{ left: '50%', top: '38%' }}>
        <span className={styles.meetPulse} />
        <span className={styles.meetDot} />
      </span>

      <span className={`${styles.person} ${styles.mePerson}`} style={{ left: '16%', top: '58%' }}>
        <span className={styles.halo} />
        {me ? (
          <Avatar name={me.display_name} color={me.avatar_color} config={me.avatar_config} onboarded={me.onboarded} size="sm" me />
        ) : (
          <span className={styles.unknown}>?</span>
        )}
      </span>

      <span className={`${styles.person} ${live ? styles.livePerson : ''}`} style={{ left: '84%', top: '38%' }}>
        {buddy ? (
          <Avatar name={buddy.display_name} color={buddy.avatar_color} config={buddy.avatar_config} onboarded={buddy.onboarded} size="sm" />
        ) : (
          <span className={styles.unknown}>?</span>
        )}
      </span>
    </span>
  )
}
