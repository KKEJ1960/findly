import { useCallback, useEffect, useState } from 'react'
import { Celebrate } from '../components/Celebrate'
import { ago, call, errorText, REASON_LABEL, type AdminReport } from '../lib/api'
import ui from '../styles/ui.module.css'
import styles from './Reports.module.css'

type Status = 'pending' | 'valid' | 'rejected'
const STATUSES: { id: Status; label: string }[] = [
  { id: 'pending', label: 'À traiter' },
  { id: 'valid', label: 'Validés' },
  { id: 'rejected', label: 'Rejetés' },
]

/** Photo signalée : affichée seulement à la demande, pour juger. */
function ReportedPhoto({ reportId }: { reportId: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  if (url === undefined) {
    return (
      <button
        type="button"
        className={`${ui.button} ${ui.small}`}
        onClick={() =>
          void call<{ url: string | null }>('photo_url', { reportId })
            .then((r) => setUrl(r.url))
            .catch(() => setUrl(null))
        }
      >
        Voir la photo signalée
      </button>
    )
  }
  return url ? <img src={url} alt="Photo signalée" className={styles.photo} /> : <span className={ui.muted}>Plus de photo sur ce lieu.</span>
}

type Group = { reportedId: string; name: string; username: string | null; suspended: boolean; validReporters: number; reports: AdminReport[] }

/** Signalements : valider ou rejeter chaque motif, puis suspendre si besoin. */
export default function Reports() {
  const [status, setStatus] = useState<Status>('pending')
  const [reports, setReports] = useState<AdminReport[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [party, setParty] = useState(false)

  const load = useCallback(
    (afterAction = false) => {
      call<AdminReport[]>('reports', { status })
        .then((r) => {
          // Dernier signalement traité : petite récompense.
          if (afterAction && status === 'pending' && r.length === 0) setParty(true)
          setReports(r)
          setError(null)
        })
        .catch((err) => setError(errorText(err)))
    },
    [status],
  )

  useEffect(() => {
    load()
  }, [load])

  const run = async (key: string, action: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    setNotice(null)
    try {
      await action()
      setNotice({ ok: true, text: ok })
      load(true)
      window.dispatchEvent(new Event('admin:changed'))
    } catch (err) {
      setNotice({ ok: false, text: errorText(err) })
    } finally {
      setBusy(null)
    }
  }

  const groups: Group[] = []
  for (const r of reports ?? []) {
    let g = groups.find((x) => x.reportedId === r.reported_id)
    if (!g) {
      g = { reportedId: r.reported_id, name: r.reported_name, username: r.reported_username, suspended: !!r.reported_suspended_at, validReporters: r.valid_reporters, reports: [] }
      groups.push(g)
    }
    g.reports.push(r)
  }

  return (
    <>
      <header className={ui.pageHead}>
        <div>
          <h1 className={ui.pageTitle}>Signalements</h1>
          <p className={ui.pageSub}>Un compte peut être suspendu quand 2 personnes différentes l’ont signalé pour un motif valable.</p>
        </div>
        <div className={ui.tabs} role="tablist">
          {STATUSES.map((s) => (
            <button key={s.id} type="button" role="tab" aria-selected={status === s.id} className={ui.tab} onClick={() => setStatus(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      </header>
      {party && <Celebrate text="Tout est traité !" onDone={() => setParty(false)} />}
      {error && <p className={ui.error}>{error}</p>}
      {notice && <p className={notice.ok ? ui.ok : ui.error}>{notice.text}</p>}

      {reports && groups.length === 0 && (
        <div className={ui.empty}>
          <img src="/mascotte.webp" alt="" />
          {status === 'pending' ? 'Rien à traiter : tout le monde est sage !' : 'Aucun signalement ici.'}
        </div>
      )}

      <div className={styles.groups}>
        {groups.map((g) => {
          const canSuspend = g.validReporters >= 2 && !g.suspended
          return (
            <article key={g.reportedId} className={`${ui.sticker} ${ui.pop} ${styles.group}`} style={{ ['--c' as string]: g.suspended ? 'var(--muted)' : canSuspend ? 'var(--danger)' : '#F2C94C' }}>
              <header className={styles.head}>
                <span>
                  <strong className={styles.name}>{g.name}</strong>
                  {g.username && <span className={ui.muted}> @{g.username}</span>}
                </span>
                <span className={ui.chip} style={{ ['--c' as string]: g.validReporters >= 2 ? 'var(--danger)' : 'var(--muted)' }}>
                  {g.validReporters} / 2 personnes · motif valable
                </span>
                {g.suspended && <span className={ui.chip} style={{ ['--c' as string]: 'var(--danger)' }}>suspendu</span>}
              </header>

              <ul className={styles.reports}>
                {g.reports.map((r) => (
                  <li key={r.id} className={styles.report}>
                    <div className={ui.row}>
                      <span className={ui.chip} style={{ ['--c' as string]: 'var(--accent)' }}>
                        {REASON_LABEL[r.reason]}
                      </span>
                      <span className={ui.muted}>
                        par {r.reporter_name ?? 'un compte supprimé'} · {ago(r.created_at)}
                      </span>
                    </div>
                    {r.details && <p className={styles.details}>« {r.details} »</p>}
                    {r.place_id && (
                      <div className={styles.place}>
                        <span className={ui.muted}>Lieu : {r.place_name ?? 'supprimé'}</span>
                        {r.photo_public_id && <ReportedPhoto reportId={r.id} />}
                        {r.photo_public_id && (
                          <button
                            type="button"
                            className={`${ui.danger} ${ui.small}`}
                            disabled={busy !== null}
                            onClick={() => void run(`photo-${r.id}`, () => call('remove_photo', { placeId: r.place_id }), 'Photo retirée (et supprimée chez Cloudinary).')}
                          >
                            Retirer la photo
                          </button>
                        )}
                      </div>
                    )}
                    {r.status === 'pending' && (
                      <div className={ui.row}>
                        <button
                          type="button"
                          className={`${ui.danger} ${ui.small}`}
                          disabled={busy !== null}
                          onClick={() => void run(`v-${r.id}`, () => call('review', { reportId: r.id, valid: true }), 'Signalement validé.')}
                        >
                          Motif valable
                        </button>
                        <button
                          type="button"
                          className={`${ui.button} ${ui.small}`}
                          disabled={busy !== null}
                          onClick={() => void run(`r-${r.id}`, () => call('review', { reportId: r.id, valid: false }), 'Signalement rejeté.')}
                        >
                          Rejeter
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>

              {!g.suspended && (
                <footer className={styles.foot}>
                  <input
                    className={ui.input}
                    placeholder="Motif affiché à l’utilisateur (facultatif)"
                    maxLength={300}
                    value={reasons[g.reportedId] ?? ''}
                    onChange={(e) => setReasons((x) => ({ ...x, [g.reportedId]: e.target.value }))}
                  />
                  <button
                    type="button"
                    className={ui.danger}
                    disabled={!canSuspend || busy !== null}
                    onClick={() =>
                      void run(`s-${g.reportedId}`, () => call('suspend', { userId: g.reportedId, reason: reasons[g.reportedId] ?? '' }), `${g.name} est suspendu : plus de connexion possible.`)
                    }
                  >
                    Suspendre {g.name}
                  </button>
                  {!canSuspend && <span className={ui.muted}>Il faut 2 personnes différentes avec un motif valable.</span>}
                </footer>
              )}
            </article>
          )
        })}
      </div>
    </>
  )
}
