import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '../components/PageHeader'
import { OfflineMapSettings } from '../components/OfflineMapSettings'
import { PushSettings } from '../components/PushSettings'
import { Sheet } from '../components/Sheet'
import { Switch } from '../components/Switch'
import { ghostActive, useMySettings, type SaveStatus } from '../hooks/useMySettings'
import type { FriendRequestsFrom, SessionMinutes } from '../lib/database.types'
import { formatBytes, getPhotoUsage } from '../lib/photos'
import { countMyPlaces, deleteAllMyPlaces } from '../lib/places'
import { useSession } from '../session/useSession'
import styles from './Settings.module.css'
import ui from './ui.module.css'

const GHOST_DURATIONS = [
  { label: '1 h', hours: 1 },
  { label: '3 h', hours: 3 },
  { label: '8 h', hours: 8 },
  { label: 'Jusqu’à ce que je le coupe', hours: null },
] as const

const REQUEST_MODES: { value: FriendRequestsFrom; label: string; hint: string }[] = [
  { value: 'pseudo', label: 'Avec mon pseudo', hint: 'Toute personne qui connaît ton pseudo exact' },
  { value: 'lien', label: 'Avec mon lien seulement', hint: 'Il faut ton lien d’invitation ou ton QR code' },
  { value: 'personne', label: 'Personne', hint: 'Tu ne reçois plus de demande d’ami' },
]

const SESSION_DURATIONS: SessionMinutes[] = [5, 15, 30, 60]

const GUARANTEES = [
  'Tu es toujours prévenu quand quelqu’un te cherche',
  'Un partage dure 1 h maximum',
  'Ta position reste floue tant que ton pote est loin',
  'Si tu vois un ami, il te voit aussi',
  'Tu peux arrêter à tout moment',
  'Les positions de tes recherches ne sont jamais enregistrées',
  'Tes lieux sont privés : toi seul les vois, sauf si tu les partages avec un ami',
  'Tu peux supprimer tes lieux et tes photos à tout moment',
]

/** Mes lieux : compteurs et suppression de tout. */
function MyPlacesSection({ userId }: { userId: string | null }) {
  const [counts, setCounts] = useState<{ places: number; photos: number } | null>(null)
  const [space, setSpace] = useState<number | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) return
    countMyPlaces(userId)
      .then((c) => {
        setCounts(c)
        // Espace occupé par MES photos chez Cloudinary (seulement s'il y en a).
        if (c.photos > 0)
          getPhotoUsage()
            .then((u) => setSpace(u.bytes))
            .catch(() => {})
        else setSpace(0)
      })
      .catch(() => setError('Impossible de compter tes lieux.'))
  }, [userId])

  const removeAll = async () => {
    if (!userId) return
    setBusy(true)
    setError(null)
    try {
      await deleteAllMyPlaces(userId)
      setCounts({ places: 0, photos: 0 })
      setSpace(0)
      setConfirm(false)
    } catch {
      setError('Impossible de supprimer tes lieux. Réessaie.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Mes lieux">
      <div className={styles.stats}>
        <span>
          <strong>{counts ? counts.places : '…'}</strong> lieu{counts && counts.places > 1 ? 'x' : ''}
        </span>
        <span>
          <strong>{counts ? counts.photos : '…'}</strong> photo{counts && counts.photos > 1 ? 's' : ''}
        </span>
        {counts !== null && counts.photos > 0 && (
          <span>
            <strong>{space === null ? '…' : formatBytes(space)}</strong> utilisés
          </span>
        )}
      </div>
      <Link to="/lieux" className={styles.linkRow}>
        Voir mon carnet <span aria-hidden="true">›</span>
      </Link>
      <OfflineMapSettings userId={userId} />
      {counts !== null && counts.places > 0 && (
        <button type="button" className={styles.dangerRow} onClick={() => setConfirm(true)}>
          Supprimer tous mes lieux
        </button>
      )}
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      <Sheet open={confirm} title="Supprimer tous tes lieux ?" onClose={() => setConfirm(false)}>
        <p className={styles.sheetText}>
          Tes {counts?.places ?? 0} lieux, leurs photos et leurs partages seront supprimés. C’est définitif.
        </p>
        <div className={styles.sheetActions}>
          <button type="button" className={`${ui.danger} ${ui.full}`} disabled={busy} onClick={() => void removeAll()}>
            {busy ? 'Suppression…' : 'Tout supprimer'}
          </button>
          <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={() => setConfirm(false)}>
            Annuler
          </button>
        </div>
      </Sheet>
    </Section>
  )
}

function remaining(ghostUntil: string, now: number): string {
  if (ghostUntil === 'infinity') return 'jusqu’à ce que tu le coupes'
  const minutes = Math.max(1, Math.ceil((new Date(ghostUntil).getTime() - now) / 60_000))
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `encore ${h ? `${h} h ` : ''}${h && m < 10 ? `0${m}` : m} min`
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `section-${title.replace(/\W+/g, '-')}`
  return (
    <section className={ui.section} aria-labelledby={id}>
      <h2 id={id} className={ui.sectionTitle}>
        {title}
      </h2>
      <div className={ui.card}>{children}</div>
    </section>
  )
}

const STATUS_TEXT: Record<SaveStatus, string> = {
  idle: '',
  saving: 'Enregistrement…',
  saved: 'Enregistré ✓',
  error: 'Non enregistré, réessaie',
}

/** /parametres : tous les réglages de recherche, enregistrés à chaque changement. */
export default function Settings() {
  const session = useSession()
  const { settings, loadError, status, update } = useMySettings(session.user?.id ?? null)
  const [ghostHours, setGhostHours] = useState<number | null>(1)
  const [now, setNow] = useState(() => Date.now())

  // Rafraîchit le temps restant du mode fantôme.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  if (!settings) {
    return (
      <div className={ui.page}>
        <PageHeader title="Réglages" backTo="/profil" />
        <main className={ui.content}>
          <p className={loadError ? ui.error : ui.muted}>{loadError ? 'Impossible de charger tes réglages.' : 'Chargement…'}</p>
        </main>
      </div>
    )
  }

  const ghostOn = ghostActive(settings.ghost_until, now)
  const setGhost = (on: boolean) => {
    if (!on) return void update({ ghost_until: null })
    const until = ghostHours === null ? 'infinity' : new Date(Date.now() + ghostHours * 3_600_000).toISOString()
    setNow(Date.now())
    void update({ ghost_until: until })
  }

  return (
    <div className={ui.page}>
      <PageHeader title="Réglages" backTo="/profil" />
      <p className={`${styles.status} ${status === 'error' ? styles.statusError : ''}`} role="status" aria-live="polite">
        {STATUS_TEXT[status]}
      </p>

      <main className={ui.content}>
        <Section title="Qui peut me chercher">
          <div className={`${styles.ghost} ${ghostOn ? styles.ghostOn : ''}`}>
            <Switch
              label="Mode fantôme"
              hint={
                ghostOn && settings.ghost_until
                  ? `Personne ne peut te chercher, ${remaining(settings.ghost_until, now)}`
                  : 'Personne ne peut te chercher pendant ce temps'
              }
              checked={ghostOn}
              onChange={setGhost}
            />
            {!ghostOn && (
              <div className={ui.choices} role="group" aria-label="Durée du mode fantôme">
                {GHOST_DURATIONS.map((d) => (
                  <button
                    key={d.label}
                    type="button"
                    className={ui.choice}
                    aria-pressed={ghostHours === d.hours}
                    onClick={() => setGhostHours(d.hours)}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <Switch
            label="Mes nouveaux potes peuvent me chercher sans demander"
            hint="Case pré-cochée quand tu acceptes une demande ; modifiable pour chaque pote"
            checked={settings.default_allow_auto_search}
            onChange={(v) => void update({ default_allow_auto_search: v })}
          />
          <Link to="/parametres/amis" className={styles.linkRow}>
            Réglages par ami <span aria-hidden="true">›</span>
          </Link>
        </Section>

        <Section title="Demandes d’ami">
          <div role="radiogroup" aria-label="Qui peut m’envoyer une demande d’ami" className={styles.radios}>
            {REQUEST_MODES.map((mode) => (
              <button
                key={mode.value}
                type="button"
                role="radio"
                aria-checked={settings.friend_requests_from === mode.value}
                className={styles.radio}
                onClick={() => void update({ friend_requests_from: mode.value })}
              >
                <span className={styles.radioDot} aria-hidden="true" />
                <span>
                  <span className={styles.radioLabel}>{mode.label}</span>
                  <span className={styles.radioHint}>{mode.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </Section>

        <Section title="Pendant une recherche">
          <div className={styles.block}>
            <span className={ui.label} id="session-minutes">
              Durée du partage quand j’accepte
            </span>
            <div className={ui.choices} role="radiogroup" aria-labelledby="session-minutes">
              {SESSION_DURATIONS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  role="radio"
                  aria-checked={settings.session_minutes === minutes}
                  className={ui.choice}
                  onClick={() => void update({ session_minutes: minutes })}
                >
                  {minutes === 60 ? '1 h' : `${minutes} min`}
                </button>
              ))}
            </div>
          </div>
          <Switch label="Flash" hint="Au dernier mètre" checked={settings.flash_enabled} onChange={(v) => void update({ flash_enabled: v })} />
          <Switch label="Son" checked={settings.sound_enabled} onChange={(v) => void update({ sound_enabled: v })} />
          <Switch
            label="Bips de proximité"
            checked={settings.beeps_enabled}
            onChange={(v) => void update({ beeps_enabled: v })}
          />
        </Section>

        <Section title="Notifications">
          <PushSettings />
          <Switch
            label="Demandes d’ami"
            checked={settings.notify_friend_requests}
            onChange={(v) => void update({ notify_friend_requests: v })}
          />
          <Switch
            label="Demandes de recherche"
            hint="Si un pote peut te chercher sans demander, tu es prévenu quand même"
            checked={settings.notify_searches}
            onChange={(v) => void update({ notify_searches: v })}
          />
          <Switch
            label="Acceptations"
            hint="Quand on accepte ta demande d’ami ou ta recherche"
            checked={settings.notify_accepted}
            onChange={(v) => void update({ notify_accepted: v })}
          />
          {settings.notify_events !== undefined && (
            <Switch
              label="Sorties près de mes lieux"
              hint="Un concert, un marché… à côté d’un de tes fanions : au plus 3 par jour, jamais la nuit"
              checked={settings.notify_events}
              onChange={(v) => void update({ notify_events: v })}
            />
          )}
        </Section>

        <MyPlacesSection userId={session.user?.id ?? null} />

        <Section title="Confidentialité">
          <Switch
            label="Montrer nos retrouvailles"
            hint="Tes potes voient combien de fois vous vous êtes retrouvés"
            checked={settings.show_found_count}
            onChange={(v) => void update({ show_found_count: v })}
          />
        </Section>

        <Link to="/credits" className={styles.linkRow}>
          Crédits <span aria-hidden="true">›</span>
        </Link>

        <aside className={styles.guarantees} aria-labelledby="guarantees-title">
          <h2 id="guarantees-title" className={styles.guaranteesTitle}>
            Ce que Findly garantit toujours
          </h2>
          <ul>
            {GUARANTEES.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </aside>

        <p className={styles.version}>Version {__APP_VERSION__}</p>
      </main>
    </div>
  )
}
