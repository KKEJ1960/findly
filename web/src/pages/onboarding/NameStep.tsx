import { useId, type FormEvent, type Ref } from 'react'
import { CheckIcon } from '../../components/icons'
import { BIO_MAX, DISPLAY_NAME_MAX, displayNameError, toUsername, USERNAME_MAX } from '../../lib/profile'
import styles from './Onboarding.module.css'
import { useUsernameAvailability } from './useUsernameAvailability'

type Props = {
  headingRef: Ref<HTMLHeadingElement>
  name: string
  username: string
  /** Bio facultative (150 caractères max). */
  bio: string
  onBioChange: (bio: string) => void
  /** Incrémenté après un conflit d'enregistrement : force une nouvelle vérification. */
  revision: number
  /** Message affiché après un conflit au moment de l'enregistrement. */
  conflictMessage: string | null
  /** Le parent fait suivre le pseudo tant qu'il n'a pas été modifié à la main. */
  onNameChange: (name: string) => void
  /** Modification manuelle du pseudo (saisie ou suggestion), déjà filtrée. */
  onUsernameChange: (username: string) => void
  onContinue: () => void
}

export function NameStep(props: Props) {
  const { headingRef, name, username, revision, conflictMessage } = props
  const nameId = useId()
  const usernameId = useId()
  const nameErrorId = `${nameId}-error`
  const usernameStatusId = `${usernameId}-status`
  const usernameHintId = `${usernameId}-hint`
  const bioId = useId()

  const nameError = name.length > 0 ? displayNameError(name) : null
  const availability = useUsernameAvailability(username, revision)
  const canContinue =
    displayNameError(name) === null && (availability.status === 'available' || availability.status === 'error')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (canContinue) props.onContinue()
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <div className={styles.body}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
          Ton identité
        </h1>
        <p className={styles.lead}>Comment tes potes t’appellent ?</p>

        {conflictMessage && (
          <p className={styles.alert} role="alert">
            {conflictMessage}
          </p>
        )}

        <div className={styles.field}>
          <label htmlFor={nameId} className={styles.label}>
            Prénom
          </label>
          <input
            id={nameId}
            className={styles.input}
            type="text"
            autoComplete="given-name"
            autoCapitalize="words"
            enterKeyHint="next"
            maxLength={DISPLAY_NAME_MAX}
            required
            aria-required="true"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? nameErrorId : undefined}
            value={name}
            onChange={(event) => props.onNameChange(event.target.value)}
          />
          {nameError && (
            <p id={nameErrorId} className={styles.error}>
              {nameError}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label htmlFor={usernameId} className={styles.label}>
            Pseudo
          </label>
          <div className={styles.prefixed}>
            <span className={styles.prefix} aria-hidden="true">
              @
            </span>
            <input
              id={usernameId}
              className={`${styles.input} ${styles.inputPrefixed}`}
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              maxLength={USERNAME_MAX}
              required
              aria-required="true"
              aria-invalid={availability.status === 'taken' || (username && availability.status === 'invalid') ? true : undefined}
              aria-describedby={`${usernameHintId} ${usernameStatusId}`}
              value={username}
              onChange={(event) => props.onUsernameChange(toUsername(event.target.value))}
            />
          </div>
          <p id={usernameHintId} className={styles.hint}>
            3 à 20 caractères : lettres, chiffres ou _
          </p>
          <div id={usernameStatusId} className={styles.status} aria-live="polite">
            {availability.status === 'checking' && <span className={styles.muted}>Vérification…</span>}
            {availability.status === 'available' && (
              <span className={styles.success}>
                <CheckIcon size={18} /> Disponible
              </span>
            )}
            {availability.status === 'taken' && (
              <span className={styles.error}>
                Déjà pris.{' '}
                <button
                  type="button"
                  className={styles.suggestion}
                  onClick={() => props.onUsernameChange(availability.suggestion)}
                >
                  Essayer @{availability.suggestion}
                </button>
              </span>
            )}
            {availability.status === 'invalid' && username.length > 0 && (
              <span className={styles.error}>{availability.message}</span>
            )}
            {availability.status === 'error' && (
              <span className={styles.muted}>Vérification impossible pour l’instant, on réessaiera à la fin.</span>
            )}
          </div>
        </div>

        <div className={styles.field}>
          <label htmlFor={bioId} className={styles.label}>
            Bio <span className={styles.optional}>(facultative)</span>
          </label>
          <textarea
            id={bioId}
            className={`${styles.input} ${styles.textarea}`}
            maxLength={BIO_MAX}
            rows={3}
            value={props.bio}
            onChange={(event) => props.onBioChange(event.target.value)}
            aria-describedby={`${bioId}-count`}
            placeholder="Fan de concerts, toujours en retard…"
          />
          <p id={`${bioId}-count`} className={styles.counter}>
            {props.bio.length}/{BIO_MAX}
          </p>
        </div>
      </div>

      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={!canContinue}>
          Continuer
        </button>
      </div>
    </form>
  )
}
