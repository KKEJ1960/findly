import { useCallback, useEffect, useState } from 'react'
import { ago, call, errorText, type AppConfig, type OpenSearch } from '../lib/api'
import ui from '../styles/ui.module.css'
import styles from './Tools.module.css'

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={styles.toggle}>
      <span>
        <span className={styles.toggleLabel}>{label}</span>
        <span className={ui.muted}>{hint}</span>
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className={styles.knob} aria-hidden="true" />
    </label>
  )
}

/** Dépannage : régler les problèmes de production sans toucher au code. */
export default function Tools() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [draft, setDraft] = useState({ message: '', level: 'info' as 'info' | 'warning' })
  const [searches, setSearches] = useState<OpenSearch[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(() => {
    call<AppConfig>('config')
      .then((c) => {
        setConfig(c)
        setDraft({ message: c.notice_message ?? '', level: c.notice_level })
      })
      .catch((err) => setNotice({ ok: false, text: errorText(err) }))
    call<OpenSearch[]>('searches')
      .then(setSearches)
      .catch(() => setSearches([]))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const save = async (patch: Partial<{ noticeMessage: string | null; noticeLevel: string; photosEnabled: boolean; routesEnabled: boolean }>, ok: string) => {
    if (!config) return
    setBusy('config')
    setNotice(null)
    try {
      const next = await call<AppConfig>('set_config', {
        noticeMessage: config.notice_message,
        noticeLevel: config.notice_level,
        photosEnabled: config.photos_enabled,
        routesEnabled: config.routes_enabled,
        ...patch,
      })
      setConfig(next)
      setNotice({ ok: true, text: ok })
    } catch (err) {
      setNotice({ ok: false, text: errorText(err) })
    } finally {
      setBusy(null)
    }
  }

  const endSearch = async (id: string) => {
    setBusy(id)
    try {
      await call('end_search', { sessionId: id })
      setNotice({ ok: true, text: 'Recherche terminée : plus aucune position n’est partagée.' })
      load()
    } catch (err) {
      setNotice({ ok: false, text: errorText(err) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <header className={ui.pageHead}>
        <div>
          <h1 className={ui.pageTitle}>Dépannage</h1>
          <p className={ui.pageSub}>Pour régler un souci en production sans retoucher au code.</p>
        </div>
      </header>
      {notice && <p className={notice.ok ? ui.ok : ui.error}>{notice.text}</p>}

      <div className={styles.cols}>
        <section className={`${ui.sticker} ${styles.card}`} style={{ ['--c' as string]: '#8FB8FF' }}>
          <h2 className={ui.sectionTitle}>Message dans l’appli</h2>
          <p className={ui.muted}>Affiché en haut de Findly pour tout le monde (maintenance, nouveauté…). Chacun peut le masquer.</p>
          <textarea
            className={ui.input}
            rows={3}
            maxLength={200}
            value={draft.message}
            placeholder="Ex. : Les itinéraires reviennent ce soir, merci de votre patience !"
            onChange={(e) => setDraft((d) => ({ ...d, message: e.target.value }))}
          />
          <div className={ui.tabs} role="radiogroup" aria-label="Ton du message">
            {(['info', 'warning'] as const).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={draft.level === l} aria-selected={draft.level === l} className={ui.tab} onClick={() => setDraft((d) => ({ ...d, level: l }))}>
                {l === 'info' ? 'Information' : 'Attention'}
              </button>
            ))}
          </div>
          <div className={ui.row}>
            <button
              type="button"
              className={`${ui.primary} ${ui.small}`}
              disabled={!config || busy !== null || !draft.message.trim()}
              onClick={() => void save({ noticeMessage: draft.message, noticeLevel: draft.level }, 'Message publié dans Findly.')}
            >
              Publier
            </button>
            <button
              type="button"
              className={`${ui.button} ${ui.small}`}
              disabled={!config?.notice_message || busy !== null}
              onClick={() => {
                setDraft((d) => ({ ...d, message: '' }))
                void save({ noticeMessage: null }, 'Message retiré.')
              }}
            >
              Retirer le message
            </button>
          </div>
        </section>

        <section className={`${ui.sticker} ${styles.card}`} style={{ ['--c' as string]: '#F2C94C' }}>
          <h2 className={ui.sectionTitle}>Fonctions temporairement coupées</h2>
          <p className={ui.muted}>Si un quota gratuit est presque atteint : l’appli continue de marcher et explique la coupure.</p>
          <Toggle
            label="Photos des lieux"
            hint="Envoi de nouvelles photos (Cloudinary). Les photos existantes restent visibles."
            checked={config?.photos_enabled ?? true}
            disabled={!config || busy !== null}
            onChange={(v) => void save({ photosEnabled: v }, v ? 'Photos réactivées.' : 'Envoi de photos coupé.')}
          />
          <Toggle
            label="Itinéraires"
            hint="Calculs d’itinéraires et noms de lieux (openrouteservice). « Autre appli » reste proposé."
            checked={config?.routes_enabled ?? true}
            disabled={!config || busy !== null}
            onChange={(v) => void save({ routesEnabled: v }, v ? 'Itinéraires réactivés.' : 'Itinéraires coupés.')}
          />
        </section>
      </div>

      <section className={ui.section}>
        <h2 className={ui.sectionTitle}>Recherches en cours</h2>
        <p className={ui.muted}>Une recherche bloquée (un ami ne peut plus en lancer une autre) ? Termine-la ici. Elles s’arrêtent aussi toutes seules à l’heure prévue.</p>
        {searches && searches.length === 0 && <div className={ui.empty}>Aucune recherche en cours.</div>}
        <ul className={styles.searches}>
          {searches?.map((s) => (
            <li key={s.id} className={`${ui.sticker} ${styles.search}`} style={{ ['--c' as string]: s.status === 'active' ? 'var(--success)' : 'var(--border)' }}>
              <span>
                <strong>
                  {s.requester_name} → {s.target_name}
                </strong>
                <span className={ui.muted}>
                  {' '}
                  · {s.status === 'active' ? 'en cours' : 'en attente'} · lancée {ago(s.created_at)} · fin {new Date(s.expires_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </span>
              <button type="button" className={`${ui.danger} ${ui.small}`} disabled={busy !== null} onClick={() => void endSearch(s.id)}>
                Terminer
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
