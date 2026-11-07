import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Avatar } from '../../components/Avatar'
import { BadgeMedal } from '../../components/Badges'
import { Fanion } from '../../components/Fanion'
import { PageHeader } from '../../components/PageHeader'
import { Skeleton } from '../../components/Skeleton'
import { StatArt, type StatArtName } from '../../components/StatArt'
import { useBadges } from '../../hooks/useBadges'
import { BADGE_GROUPS, levelTopper } from '../../lib/fun'
import { formatDistance } from '../../lib/geo'
import { firstName } from '../../lib/people'
import { distanceFunFact, formatSeconds, visitStreak } from '../../lib/stats'
import { useSession } from '../../session/useSession'
import ui from '../ui.module.css'
import styles from './badges.module.css'

/** Une statistique façon autocollant : illustration cartoon, gros chiffre, libellé (et un indice quand c'est vide). */
function Stat({ art, color, value, label, hint, empty = false }: { art: StatArtName; color: string; value: ReactNode; label: string; hint?: string | null; empty?: boolean }) {
  return (
    <div className={`${styles.stat} ${empty ? styles.statEmpty : ''}`} style={{ ['--c' as string]: color }}>
      <span className={styles.statArt}>
        <StatArt name={art} size={52} muted={empty} />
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
                art="found"
                color="#FF5A1F"
                value={stats.found_total || '—'}
                label={stats.found_total > 1 ? 'retrouvailles' : 'retrouvaille'}
                hint={stats.found_total ? null : 'Lance une recherche avec un pote'}
                empty={!stats.found_total}
              />
              <Stat
                art="speed"
                color="#F2C94C"
                value={stats.best_found_seconds !== null ? formatSeconds(stats.best_found_seconds) : '—'}
                label="record de vitesse"
                hint={stats.best_found_seconds !== null ? 'pour vous retrouver' : 'Retrouve un pote pour l’établir'}
                empty={stats.best_found_seconds === null}
              />
              <Stat
                art="route"
                color="#3EE0B0"
                value={stats.guided_meters < 30 ? '—' : stats.guided_meters < 1000 ? `${Math.round(stats.guided_meters)} m` : formatDistance(stats.guided_meters)}
                label="en guidage"
                hint={stats.guided_meters < 30 ? 'Appuie sur « Démarrer » pour compter' : distanceFunFact(stats.guided_meters)}
                empty={stats.guided_meters < 30}
              />
              <Stat
                art="streak"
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
