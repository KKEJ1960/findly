import { useState } from 'react'
import { useNavigate } from 'react-router'
import { AvatarCreator } from '../components/AvatarCreator'
import { GuidedAvatarDialog } from '../components/GuidedAvatarDialog'
import { PageHeader } from '../components/PageHeader'
import { Sheet } from '../components/Sheet'
import { useGuidedAvatar } from '../hooks/useGuidedAvatar'
import { updateAvatarConfig } from '../lib/api'
import { NEUTRAL_AVATAR, randomAvatarConfig, sanitizeAvatarConfig, type AvatarConfig } from '../lib/avatar'
import { useSession } from '../session/useSession'
import styles from './ProfileAvatar.module.css'
import ui from './ui.module.css'

/** /profil/avatar : modifier son avatar, ou le recréer de zéro avec le parcours guidé. */
export default function ProfileAvatar() {
  const session = useSession()
  const navigate = useNavigate()
  const guided = useGuidedAvatar('profile')
  const [guidedOpen, setGuidedOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (session.status !== 'ready') {
    return (
      <div className={ui.page}>
        <PageHeader title="Mon avatar" backTo="/profil" />
        <p className={`${ui.content} ${ui.muted}`}>Chargement…</p>
      </div>
    )
  }

  const { user, profile, refreshProfile } = session
  const initial = sanitizeAvatarConfig(profile.avatar_config) ?? randomAvatarConfig()

  const save = async (config: AvatarConfig, color?: string) => {
    setSaving(true)
    setError(null)
    try {
      await updateAvatarConfig(user.id, config, color)
      await refreshProfile()
      navigate('/profil', { replace: true })
    } catch {
      setError('Avatar non enregistré, réessaie.')
      setSaving(false)
    }
  }

  const resumeLabel =
    guided.progress?.step === 'summary'
      ? 'Reprendre au récapitulatif'
      : typeof guided.progress?.step === 'number'
        ? `Reprendre à l’étape ${guided.progress.step + 1} sur 9`
        : null

  return (
    <div className={`${ui.page} ${ui.fullHeight}`}>
      <PageHeader
        title="Mon avatar"
        backTo="/profil"
        actions={
          <button type="button" className={styles.restartButton} onClick={() => setConfirmOpen(true)}>
            Recommencer
          </button>
        }
      />
      {resumeLabel && (
        <div className={styles.restart}>
          <button type="button" className={ui.secondary} onClick={() => setGuidedOpen(true)}>
            {resumeLabel}
          </button>
        </div>
      )}
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      <AvatarCreator
        initial={initial}
        color={profile.avatar_color}
        saveLabel="Enregistrer"
        saving={saving}
        onSave={(config, color) => void save(config, color)}
        onCancel={() => navigate('/profil')}
      />

      <Sheet open={confirmOpen} title="Recommencer de zéro ?" onClose={() => setConfirmOpen(false)}>
        <p className={ui.muted}>
          Tu repars d’une base neutre, étape par étape. Ton avatar actuel ne sera remplacé qu’à la fin, quand tu
          valideras « C’est moi ! ».
        </p>
        <div className={ui.actions}>
          <button
            type="button"
            className={ui.danger}
            onClick={() => {
              guided.setProgress({ config: NEUTRAL_AVATAR, step: 0 })
              setConfirmOpen(false)
              setGuidedOpen(true)
            }}
          >
            Recommencer
          </button>
          <button type="button" className={ui.secondary} onClick={() => setConfirmOpen(false)}>
            Annuler
          </button>
        </div>
      </Sheet>

      <GuidedAvatarDialog
        open={guidedOpen}
        progress={guided.progress}
        color={profile.avatar_color}
        onProgress={guided.setProgress}
        onDone={(config) => {
          guided.clear()
          setGuidedOpen(false)
          void save(config)
        }}
        onQuit={() => setGuidedOpen(false)}
      />
    </div>
  )
}
