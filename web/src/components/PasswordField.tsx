import { useId, useState } from 'react'
import { passwordStrength } from '../lib/account'
import styles from './PasswordField.module.css'

type Props = {
  value: string
  onChange: (value: string) => void
  label?: string
  /** 'new-password' : le trousseau (iCloud, Google…) propose d'en générer un. */
  autoComplete: 'new-password' | 'current-password'
  /** Affiche l'indicateur de solidité (création de mot de passe). */
  showStrength?: boolean
  error?: string | null
}

/** Mot de passe avec bouton afficher/masquer et, à la création, indicateur de solidité. */
export function PasswordField({ value, onChange, label = 'Mot de passe', autoComplete, showStrength = false, error }: Props) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const strength = passwordStrength(value)
  const describedBy = [showStrength ? `${id}-strength` : null, error ? `${id}-error` : null].filter(Boolean).join(' ')

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.wrap}>
        <input
          id={id}
          className={styles.input}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
        />
        <button
          type="button"
          className={styles.toggle}
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
        >
          {visible ? 'Masquer' : 'Afficher'}
        </button>
      </div>
      {showStrength && (
        <div id={`${id}-strength`} className={styles.strength} aria-live="polite">
          <span className={styles.bars} aria-hidden="true">
            {[1, 2, 3].map((n) => (
              <span key={n} className={`${styles.bar} ${value && strength.score >= n ? styles[`level${strength.score}`] : ''}`} />
            ))}
          </span>
          <span className={styles.strengthLabel}>{value ? strength.label : '8 caractères minimum'}</span>
        </div>
      )}
      {error && (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
