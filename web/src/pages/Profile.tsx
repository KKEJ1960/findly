import { useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Avatar } from '../components/Avatar'
import { updateBio } from '../lib/api'
import { BIO_MAX } from '../lib/profile'
import { useSession } from '../session/useSession'
import styles from './Profile.module.css'
import ui from './ui.module.css'

/** /profil : avatar, prénom, @pseudo et bio (modifiable). La maquette viendra ensuite. */
export default function Profile() {
  const session = useSession()
  const bioId = useId()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (session.status !== 'ready') {
    return (
      <div className={`${ui.page} ${ui.tabPage}`}>
        <p className={`${ui.content} ${ui.muted}`}>Chargement…</p>
      </div>
    )
  }
  const { user, profile, refreshProfile } = session

  const startEdit = () => {
    setDraft(profile.bio ?? '')
    setError(null)
    setEditing(true)
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await updateBio(user.id, draft)
      await refreshProfile()
      setEditing(false)
    } catch {
      setError('Bio non enregistrée, réessaie.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`${ui.page} ${ui.tabPage}`}>
      <main className={ui.content}>
        <div className={styles.identity}>
          <Avatar
            name={profile.display_name}
            color={profile.avatar_color}
            config={profile.avatar_config}
            onboarded={profile.onboarded}
            size="xl"
            me
          />
          <h1 className={styles.name}>{profile.display_name}</h1>
          {profile.username && <p className={styles.username}>@{profile.username}</p>}
          {!editing && (profile.bio ? <p className={styles.bio}>{profile.bio}</p> : <p className={ui.muted}>Pas encore de bio.</p>)}
        </div>

        {editing ? (
          <form className={ui.field} onSubmit={save}>
            <label htmlFor={bioId} className={ui.label}>
              Bio
            </label>
            <textarea
              id={bioId}
              className={`${ui.input} ${styles.textarea}`}
              maxLength={BIO_MAX}
              rows={3}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-describedby={`${bioId}-count`}
            />
            <p id={`${bioId}-count`} className={styles.counter}>
              {draft.length}/{BIO_MAX}
            </p>
            {error && (
              <p className={ui.error} role="alert">
                {error}
              </p>
            )}
            <div className={ui.actions}>
              <button type="submit" className={ui.small} disabled={saving}>
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
              <button type="button" className={ui.secondary} onClick={() => setEditing(false)} disabled={saving}>
                Annuler
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className={ui.secondary} onClick={startEdit}>
            {profile.bio ? 'Modifier ma bio' : 'Ajouter une bio'}
          </button>
        )}

        <Link to="/trophees" className={styles.trophies}>
          <span className={styles.trophiesMedal} aria-hidden="true">
            ★
          </span>
          <span className={styles.trophiesText}>
            <strong>Mes trophées</strong>
            <span>Badges, records et statistiques</span>
          </span>
          <span aria-hidden="true">›</span>
        </Link>
        <Link to="/profil/avatar" className={ui.secondary}>
          Modifier mon avatar
        </Link>
        <Link to="/parametres" className={ui.secondary}>
          Réglages
        </Link>
      </main>
    </div>
  )
}
