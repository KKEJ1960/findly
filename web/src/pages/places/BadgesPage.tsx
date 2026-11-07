import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Avatar } from '../../components/Avatar'
import { BadgeMedal } from '../../components/Badges'
import { Fanion } from '../../components/Fanion'
import { PageHeader } from '../../components/PageHeader'
import { Skeleton } from '../../components/Skeleton'
import { useBadges } from '../../hooks/useBadges'
import { BADGE_GROUPS, levelTopper } from '../../lib/fun'
import { formatDistance } from '../../lib/geo'
import { firstName } from '../../lib/people'
import { distanceFunFact, formatSeconds, visitStreak } from '../../lib/stats'
import { useSession } from '../../session/useSession'
import ui from '../ui.module.css'
import styles from './badges.module.css'

const STAT_ICONS = {
  // Deux silhouettes qui se rejoignent.
  found: '<circle cx="8" cy="8" r="3"/><circle cx="16" cy="8" r="3"/><path d="M3 20c0-3 2.2-5 5-5s5 2 5 5M11 20c0-3 2.2-5 5-5s5 2 5 5"/>',
  // Éclair.
  speed: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
  // Itinéraire.
  route: '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H16a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h7.5"/>',
  // Flamme.
  streak: '<path d="M12 22c4 0 7-2.7 7-6.5 0-3.6-2.7-5.8-4.1-8.5-.5 2-1.6 3-2.9 3.5.3-3.3-1.3-6.3-4-8.5.3 3.2-4 6.1-4 11 .1 4.3 3.4 9 8 9Z"/>',
} as const

/** Une statistique : pastille colorée avec son icône, chiffre, libellé (et un indice quand c'est vide). */
function Stat({ icon, color, value, label, hint, empty = false }: { icon: keyof typeof STAT_ICONS; color: string; value: ReactNode; label: string; hint?: string | null; empty?: boolean }) {
  return (
    <div className={`${styles.stat} ${empty ? styles.statEmpty : ''}`} style={{ ['--c' as string]: color }}>
      <span className={styles.statIcon} aria-hidden="true">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          dangerouslySetInnerHTML={{ __html: STAT_ICONS[icon] }}
        />
      </span>
      <span className={styles.statBody}>
        <span className={styles.statValue}>{value}</span>
        <span className={styles.statLabel}>{label}</span>
        {hint && <span className={styles.statHint}>{hint}</span>}
      </span>
    </div>
  )
}

/** /trophees : mes statistiques et ma collection de badges. */
export default function TrophiesPage() {
  const session = useSession()
  const { badges, data } = useBadges(session.user?.id ?? null)
  const won = badges?.filter((b) => b.unlocked).length ?? 0

  // ---------------------------------------------------------------- Statistiques
  const places = data?.places ?? []
  const hq = places.reduce<(typeof places)[number] | null>((top, p) => (p.visits_count > 0 && (!top || p.visits_count > top.visits_count) ? p : top), null)
  const [now] = useState(() => new Date())
  const monthVisits = (data?.visits ?? []).filter((v) => {
    const d = new Date(v.visited_at)
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
  })
  const byPlace = new Map<string, number>()
  for (const v of monthVisits) byPlace.set(v.place_id, (byPlace.get(v.place_id) ?? 0) + 1)
  const monthTop = [...byPlace.entries()].sort((a, b) => b[1] - a[1])[0]
  const monthPlace = monthTop ? places.find((p) => p.id === monthTop[0]) : undefined
  const streak = visitStreak(data?.visits ?? [])
  const bestFriend = (data?.friends ?? []).reduce<NonNullable<typeof data>['friends'][number] | null>(
    (top, f) => ((f.foundCount ?? 0) > 0 && (!top || (f.foundCount ?? 0) > (top.foundCount ?? 0)) ? f : top),
    null,
  )
  const stats = data?.stats
  const monthName = now.toLocaleDateString('fr-FR', { month: 'long' })

  return (
    <div className={ui.page}>
      <PageHeader title="Mes trophées" backTo="/profil" />
      <main className={`${ui.content} ${styles.content}`}>
        {!data || !stats ? (
          <Skeleton height={220} />
        ) : (
          <>
            {/* Les lieux phares : mon QG et le lieu du mois. */}
            <div className={styles.spots}>
              {hq ? (
                <Link to={`/lieux/${hq.id}`} className={styles.spot} style={{ ['--c' as string]: hq.color }}>
                  <Fanion icon={hq.icon} color={hq.color} size={40} topper={levelTopper(hq.visits_count)} />
                  <span className={styles.spotText}>
                    <span className={styles.spotKicker}>Ton QG</span>
                    <strong>{hq.name}</strong>
                    <span>
                      {hq.visits_count} visite{hq.visits_count > 1 ? 's' : ''}
                    </span>
                  </span>
                </Link>
              ) : (
                <div className={`${styles.spot} ${styles.spotEmpty}`}>
                  <span className={styles.spotText}>
                    <span className={styles.spotKicker}>Ton QG</span>
                    <span>Reviens à un de tes fanions pour élire ton QG.</span>
                  </span>
                </div>
              )}
              {monthPlace && monthTop && monthPlace.id !== hq?.id && (
                <Link to={`/lieux/${monthPlace.id}`} className={styles.spot} style={{ ['--c' as string]: monthPlace.color }}>
                  <Fanion icon={monthPlace.icon} color={monthPlace.color} size={40} />
                  <span className={styles.spotText}>
                    <span className={styles.spotKicker}>Lieu de {monthName}</span>
                    <strong>{monthPlace.name}</strong>
                    <span>
                      {monthTop[1]} visite{monthTop[1] > 1 ? 's' : ''} ce mois-ci
                    </span>
                  </span>
                </Link>
              )}
            </div>

            <div className={styles.stats}>
              <Stat
                icon="found"
                color="#FF5A1F"
                value={stats.found_total || '—'}
                label={stats.found_total > 1 ? 'retrouvailles' : 'retrouvaille'}
                hint={stats.found_total ? null : 'Lance une recherche avec un pote'}
                empty={!stats.found_total}
              />
              <Stat
                icon="speed"
                color="#F2C94C"
                value={stats.best_found_seconds !== null ? formatSeconds(stats.best_found_seconds) : '—'}
                label="record de vitesse"
                hint={stats.best_found_seconds !== null ? 'pour vous retrouver' : 'Retrouve un pote pour l’établir'}
                empty={stats.best_found_seconds === null}
              />
              <Stat
                icon="route"
                color="#3EE0B0"
                value={stats.guided_meters < 30 ? '—' : stats.guided_meters < 1000 ? `${Math.round(stats.guided_meters)} m` : formatDistance(stats.guided_meters)}
                label="en guidage"
                hint={stats.guided_meters < 30 ? 'Appuie sur « Démarrer » pour compter' : distanceFunFact(stats.guided_meters)}
                empty={stats.guided_meters < 30}
              />
              <Stat
                icon="streak"
                color="#8FB8FF"
                value={streak || '—'}
                label={streak > 1 ? 'jours d’affilée' : 'jour d’affilée'}
                hint={streak > 0 ? 'avec une visite' : 'Visite un fanion aujourd’hui'}
                empty={!streak}
              />
            </div>

            {bestFriend && (
              <div className={styles.friend}>
                <Avatar
                  name={bestFriend.display_name}
                  color={bestFriend.avatar_color}
                  config={bestFriend.avatar_config}
                  onboarded={bestFriend.onboarded}
                  size="md"
                />
                <span>
                  <span className={styles.spotKicker}>Ton binôme</span>
                  <strong>{firstName(bestFriend.display_name)}</strong>
                  <span className={styles.statHint}> · {bestFriend.foundCount} retrouvailles</span>
                </span>
              </div>
            )}
          </>
        )}

        {badges && (
          <div className={styles.summary}>
            <strong>
              {won} / {badges.length}
            </strong>
            <span>badges gagnés</span>
            <span className={styles.bar} aria-hidden="true">
              <span style={{ width: `${(won / Math.max(1, badges.length)) * 100}%` }} />
            </span>
          </div>
        )}

        {badges === null ? (
          <Skeleton height={340} />
        ) : (
          BADGE_GROUPS.map((group) => {
            const list = badges.filter((b) => b.group === group.id).sort((a, b) => Number(b.unlocked) - Number(a.unlocked))
            return (
              <section key={group.id} className={styles.group} aria-labelledby={`group-${group.id}`}>
                <h2 id={`group-${group.id}`} className={styles.groupTitle}>
                  {group.title}
                  <span>
                    {list.filter((b) => b.unlocked).length}/{list.length}
                  </span>
                </h2>
                <ul className={styles.grid}>
                  {list.map((b) => (
                    <li key={b.id} className={`${styles.card} ${b.unlocked ? styles.won : ''}`} style={{ ['--c' as string]: b.color }}>
                      <BadgeMedal badge={b} size={60} />
                      <span className={styles.title}>{b.title}</span>
                      <span className={styles.description}>{b.description}</span>
                      {!b.unlocked && b.progress.goal > 1 && (
                        <span className={styles.progress} aria-label={`${b.progress.value} sur ${b.progress.goal}`}>
                          <span className={styles.bar}>
                            <span style={{ width: `${(b.progress.value / b.progress.goal) * 100}%` }} />
                          </span>
                          {b.progress.value}/{b.progress.goal}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })
        )}
      </main>
    </div>
  )
}
