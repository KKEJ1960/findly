import { useEffect, useState } from 'react'
import type { Tab } from '../App'
import { Gauge } from '../components/charts'
import { call, errorText, type CloudinaryUsage, type Overview } from '../lib/api'
import { formatBytes, formatNumber, planRatios, PLANS, WARN_RATIO, type Plan } from '../lib/plans'
import ui from '../styles/ui.module.css'
import styles from './Plans.module.css'

function verdict(ratio: number): { text: string; color: string } {
  if (ratio >= WARN_RATIO) return { text: 'Il est temps de passer au payant', color: 'var(--danger)' }
  if (ratio >= 0.5) return { text: 'À surveiller', color: '#F2C94C' }
  return { text: 'Tranquille', color: 'var(--success)' }
}

/** Offres gratuites : où en est-on de chaque limite ? */
export default function Plans({ onGo }: { onGo: (tab: Tab) => void }) {
  const [data, setData] = useState<{ overview: Overview; cloudinary: CloudinaryUsage } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    call<{ overview: Overview; cloudinary: CloudinaryUsage }>('overview')
      .then(setData)
      .catch((err) => setError(errorText(err)))
  }, [])

  const used = (p: Plan): number | null => {
    if (!data) return null
    const o = data.overview
    if (p.id === 'db') return o.db_bytes
    if (p.id === 'mau') return o.active_30d
    if (p.id === 'routes') return o.routes_today
    return data.cloudinary?.creditsUsed ?? null
  }
  const ratios = data ? planRatios(data.overview, data.cloudinary) : {}

  return (
    <>
      <header className={ui.pageHead}>
        <div>
          <h1 className={ui.pageTitle}>Offres gratuites</h1>
          <p className={ui.pageSub}>Quand une jauge passe le trait des 80 %, prépare le passage à l’offre payante.</p>
        </div>
      </header>
      {error && <p className={ui.error}>{error}</p>}

      <div className={styles.list}>
        {PLANS.map((p) => {
          const value = used(p)
          const limit = p.id === 'cloudinary' && data?.cloudinary?.creditsLimit ? data.cloudinary.creditsLimit : p.limit
          const ratio = ratios[p.id] ?? 0
          const v = verdict(ratio)
          const fmt = (n: number) => (p.unit === 'octets' ? formatBytes(n) : formatNumber(n))
          return (
            <article key={p.id} className={`${ui.sticker} ${ui.pop} ${styles.plan}`} style={{ ['--c' as string]: v.color }}>
              <div className={styles.head}>
                <span className={ui.chip}>{p.service}</span>
                <span className={styles.verdict} style={{ color: v.color }}>
                  {value === null ? 'Pas de donnée' : v.text}
                </span>
              </div>
              <h2 className={styles.title}>{p.label}</h2>
              <Gauge ratio={ratio} />
              <p className={styles.numbers}>
                <strong>{value === null ? '—' : fmt(value)}</strong> sur {fmt(limit)} {p.period}
                {value !== null && <span> · {Math.round(ratio * 100)} %</span>}
              </p>
              <p className={styles.hint}>{p.hint}</p>
              <a className={styles.link} href={p.url} target="_blank" rel="noreferrer">
                Voir les offres {p.service} ›
              </a>
            </article>
          )
        })}

        <article className={`${ui.sticker} ${styles.plan}`}>
          <div className={styles.head}>
            <span className={ui.chip}>Vercel · Cloudinary</span>
          </div>
          <h2 className={styles.title}>À vérifier sur leur site</h2>
          <p className={styles.hint}>
            La bande passante de Vercel (site Findly et admin) et le détail Cloudinary ne sont visibles que dans leurs tableaux de bord.
            {data?.cloudinary?.storageBytes != null && ` Photos chez Cloudinary : ${formatBytes(data.cloudinary.storageBytes)}.`}
          </p>
          <div className={ui.row}>
            <a className={`${ui.button} ${ui.small}`} href="https://vercel.com/dashboard" target="_blank" rel="noreferrer">
              Vercel
            </a>
            <a className={`${ui.button} ${ui.small}`} href="https://console.cloudinary.com/" target="_blank" rel="noreferrer">
              Cloudinary
            </a>
            <a className={`${ui.button} ${ui.small}`} href="https://supabase.com/dashboard/project/_/settings/billing/usage" target="_blank" rel="noreferrer">
              Supabase
            </a>
          </div>
        </article>

        <article className={`${ui.sticker} ${styles.plan}`} style={{ ['--c' as string]: 'var(--accent)' }}>
          <h2 className={styles.title}>Un quota sature avant de passer au payant ?</h2>
          <p className={styles.hint}>Coupe temporairement les photos ou les itinéraires : l’appli reste utilisable et l’explique aux utilisateurs.</p>
          <button type="button" className={`${ui.primary} ${ui.small}`} onClick={() => onGo('tools')}>
            Ouvrir Dépannage
          </button>
        </article>
      </div>
    </>
  )
}
