import { useId, useRef, useState } from 'react'
import { OTP_LENGTH } from '../lib/account'
import styles from './OtpInput.module.css'

type Props = {
  value: string
  onChange: (code: string) => void
  /** Appelé dès que les 6 chiffres sont saisis (ou collés). */
  onComplete?: (code: string) => void
  label?: string
  /** Message d'erreur relié au champ (aria-describedby). */
  error?: string | null
  disabled?: boolean
}

/**
 * Code à 6 chiffres affiché en 6 cases. Un seul vrai champ (invisible) reçoit la
 * saisie : le collage, le remplissage automatique (autocomplete="one-time-code")
 * et les lecteurs d'écran fonctionnent naturellement.
 */
export function OtpInput({ value, onChange, onComplete, label = 'Code à 6 chiffres', error, disabled }: Props) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)

  const update = (raw: string) => {
    const code = raw.replace(/\D/g, '').slice(0, OTP_LENGTH)
    onChange(code)
    if (code.length === OTP_LENGTH) onComplete?.(code)
  }

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.boxes}>
        {Array.from({ length: OTP_LENGTH }, (_, i) => (
          <span
            key={i}
            className={`${styles.box} ${focused && i === Math.min(value.length, OTP_LENGTH - 1) ? styles.active : ''} ${error ? styles.invalid : ''}`}
            aria-hidden="true"
          >
            {value[i] ?? ''}
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          className={styles.input}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={OTP_LENGTH}
          value={value}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => update(event.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
      </div>
      {error && (
        <p id={`${id}-error`} className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
