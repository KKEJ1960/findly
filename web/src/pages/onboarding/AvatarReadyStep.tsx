import type { Ref } from 'react'
import { Avatar } from '../../components/Avatar'
import type { AvatarConfig } from '../../lib/avatar'
import styles from './Onboarding.module.css'

type Props = {
  headingRef: Ref<HTMLHeadingElement>
  avatar: AvatarConfig
  color: string
  saving: boolean
  error: string | null
  onCustomize: () => void
  onContinue: () => void
}

/** Étape « Ton avatar », une fois choisi : aperçu, « Personnaliser », « Continuer ». */
export function AvatarReadyStep({ headingRef, avatar, color, saving, error, onCustomize, onContinue }: Props) {
  return (
    <>
      <div className={styles.body}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
          Ton avatar
        </h1>
        <div className={styles.avatarBlock}>
          <Avatar name="?" color={color} config={avatar} onboarded size="xl" />
          <button type="button" className={styles.customize} onClick={onCustomize}>
            Personnaliser mon avatar
          </button>
        </div>
        {error && (
          <p className={styles.alert} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={onContinue} disabled={saving}>
          {saving ? 'Enregistrement…' : 'Continuer'}
        </button>
      </div>
    </>
  )
}
