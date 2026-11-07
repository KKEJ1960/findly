import { useEffect, useState, type ReactNode } from 'react'
import type { Tab } from '../App'
import { BarChart } from '../components/charts'
import { StatArt, type StatArtName } from '../components/StatArt'
import { call, errorText, logout, type CloudinaryUsage, type DailyRow, type Overview } from '../lib/api'
import { formatBytes, formatNumber, planRatios, PLANS, WARN_RATIO } from '../lib/plans'
import ui from '../styles/ui.module.css'
import styles from './Dashboard.module.css'

type Series = 'new_users' | 'searches' | 'founds' | 'places'
const SERIES: { id: Series; label: string; color: string }[] = [
  { id: 'new_users', label: 'Inscriptions', color: '#8FB8FF' },
  { id: 'searches', label: 'Recherches', color: '#FF5A1F' },
  { id: 'founds', label: 'Retrouvailles', color: '#3EE0B0' },
  { id: 'places', label: 'Lieux plantés', color: '#F2C94C' },
]

/** Chiffre clé : carte sobre, la petite illustration cartoon sert d'accent. */
function Big({ value, label, hint, color, art }: { value: ReactNode; label: string; hint?: string; color: string; art?: StatArtName }) {
  return (
    <div className={`${ui.sticker} ${ui.pop} ${styles.big}`}>
      <span className={styles.bigTop}>
        <span className={styles.label}>{label}</span>
        {art && (
          <span className={styles.art} style={{ ['--c' as string]: color }}>
            <StatArt name={art} size={34} />
          </span>
        )}
      </span>
      <span className={styles.value}>{value}</span>
      {hint && <span className={styles.hint}>{hint}</span>}
    </div>
  )
}

export default function Dashboard({ onGo }: { onGo: (tab: Tab) => void }) {
  const [data, setData] = useState<{ overview: Overview; cloudinary: CloudinaryUsage } | null>(null)
  const [daily, setDaily] = useState<DailyRow[] | null>(null)
  const [series, setSeries] = useState<Series>('searches')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([call<{ overview: Overview; cloudinary: CloudinaryUsage }>('overview'), call<DailyRow[]>('daily', { days: 30 })])
      .then(([o, d]) => {
        setData(o)
        setDaily(d)
      })
      .catch((err) => setError(errorText(err)))
  }, [])

  const o = data?.overview
  const ratios = o ? planRatios(o, data!.cloudinary) : {}
  const hot = PLANS.filter((p) => (ratios[p.id] ?? 0) >= WARN_RATIO)
  // « Météo » de l'appli : ce qui demande ton attention.
  const todo = (o && o.reports_pending > 0 ? 1 : 0) + hot.length
  const current = SERIES.find((s) => s.id === series)!
  const [today] = useState(() => new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }))

  return (
    <>
      <header className={ui.pageHead}>
        <div>
          <h1 className={ui.pageTitle}>Salut le boss 👋</h1>
          <p className={ui.pageSub}>
            Findly, {today}
            {o && (
              <span className={styles.weather} style={{ ['--c' as string]: todo === 0 ? 'var(--success)' : '#F2C94C' }}>
                {todo === 0 ? '☀ Tout roule' : `⛅ ${todo} chose${todo > 1 ? 's' : ''} à regarder`}
              </span>
            )}
          </p>
        </div>
        <button type="button" className={`${ui.button} ${ui.small} ${ui.mobileLogout}`} onClick={logout}>
          Se déconnecter
        </button>
      </header>

      {error && <p className={ui.error}>{error}</p>}

      {/* Ce qui demande ton attention. */}
      {o && (o.reports_pending > 0 || hot.length > 0) && (
        <div className={styles.alerts}>
          {o.reports_pending > 0 && (
            <button type="button" className={`${ui.sticker} ${styles.alert}`} style={{ ['--c' as string]: 'var(--danger)' }} onClick={() => onGo('reports')}>
              <strong>
                {o.reports_pending} signalement{o.reports_pending > 1 ? 's' : ''} à traiter
              </strong>
              <span>Ouvrir ›</span>
            </button>
          )}
          {hot.map((p) => (
            <button key={p.id} type="button" className={`${ui.sticker} ${styles.alert}`} style={{ ['--c' as string]: '#F2C94C' }} onClick={() => onGo('plans')}>
              <strong>
                {p.service} : {Math.round((ratios[p.id] ?? 0) * 100)} % — {p.label}
              </strong>
              <span>Voir ›</span>
            </button>
          ))}
        </div>
      )}

      {!o ? (
        !error && <p className={ui.muted}>Chargement…</p>
      ) : (
        <>
          <div className={ui.grid}>
            <Big value={formatNumber(o.users_members)} label="comptes Findly" hint={`+${o.new_7d} cette semaine`} color="#FF5A1F" art="found" />
            <Big value={formatNumber(o.active_7d)} label="actifs sur 7 jours" hint={`${o.active_1d} aujourd’hui · ${o.active_30d} sur 30 j`} color="#8FB8FF" art="streak" />
            <Big value={formatNumber(o.found_total)} label="retrouvailles" hint={`${o.searches_30d} recherches sur 30 j · ${o.searches_open} en cours`} color="#F2C94C" art="speed" />
            <Big value={`${formatNumber(o.guided_km)} km`} label="parcourus en guidage" hint={`${formatNumber(o.places)} lieux · ${formatNumber(o.photos)} photos`} color="#3EE0B0" art="route" />
          </div>

          <section className={ui.section}>
            <div className={ui.row} style={{ justifyContent: 'space-between' }}>
              <h2 className={ui.sectionTitle}>30 derniers jours</h2>
              <div className={ui.tabs} role="tablist">
                {SERIES.map((s) => (
                  <button key={s.id} type="button" role="tab" aria-selected={series === s.id} className={ui.tab} onClick={() => setSeries(s.id)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            <div className={ui.sticker} style={{ ['--c' as string]: current.color }}>
              {daily && (
                <BarChart
                  values={daily.map((d) => Number(d[series]))}
                  labels={daily.map((d) => new Date(d.day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))}
                  color={current.color}
                />
              )}
            </div>
          </section>

          <section className={ui.section}>
            <h2 className={ui.sectionTitle}>En détail</h2>
            <div className={styles.facts}>
              {[
                ['Comptes invités (anonymes)', formatNumber(o.users_anonymous)],
                ['Comptes suspendus', formatNumber(o.users_suspended)],
                ['Amitiés', formatNumber(o.friendships)],
                ['Lieux partagés', formatNumber(o.shares)],
                ['Téléphones avec notifications', formatNumber(o.push_devices)],
                ['Itinéraires aujourd’hui', formatNumber(o.routes_today)],
                ['Itinéraires ce mois-ci', formatNumber(o.routes_month)],
                ['Photos envoyées ce mois-ci', formatNumber(o.photo_uploads_month)],
                ['Taille de la base', formatBytes(o.db_bytes)],
              ].map(([k, v]) => (
                <div key={k} className={styles.fact}>
                  <span>{k}</span>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </>
  )
}
