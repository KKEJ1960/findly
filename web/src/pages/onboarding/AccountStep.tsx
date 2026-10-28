import type { User } from '@supabase/supabase-js'
import { useEffect, useId, useState, type FormEvent, type Ref } from 'react'
import { Link } from 'react-router'
import { OtpInput } from '../../components/OtpInput'
import { PasswordField } from '../../components/PasswordField'
import {
  accountStage,
  isValidEmail,
  OTP_LENGTH,
  PASSWORD_MIN,
  resendEmailCode,
  setPassword,
  startEmailLink,
  toAccountError,
  verifyEmailCode,
} from '../../lib/account'
import styles from './Onboarding.module.css'

const RESEND_DELAY_S = 60

type Phase = 'email' | 'code' | 'password'

type Props = {
  headingRef: Ref<HTMLHeadingElement>
  user: User
  onDone: () => void
}

/** Étape « Ton compte » : email → code à 6 chiffres → mot de passe. Reprend là où on s'était arrêté. */
export function AccountStep({ headingRef, user, onDone }: Props) {
  const stage = accountStage(user)
  const [phase, setPhase] = useState<Phase>(
    stage === 'email_pending' ? 'code' : stage === 'password_needed' ? 'password' : 'email',
  )
  const [email, setEmail] = useState(user.new_email ?? user.email ?? '')
  const [code, setCode] = useState('')
  const [password, setPasswordValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ code: string; message: string } | null>(null)
  const [resendIn, setResendIn] = useState(phase === 'code' ? RESEND_DELAY_S : 0)
  const emailId = useId()

  // Compte à rebours avant « Renvoyer le code ».
  useEffect(() => {
    if (resendIn <= 0) return
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendIn])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      const e = toAccountError(err)
      setError({ code: e.code, message: e.message })
    } finally {
      setBusy(false)
    }
  }

  const submitEmail = (event: FormEvent) => {
    event.preventDefault()
    if (!isValidEmail(email)) return setError({ code: 'invalid', message: 'Cette adresse email n’est pas valide.' })
    void run(async () => {
      await startEmailLink(email)
      setCode('')
      setResendIn(RESEND_DELAY_S)
      setPhase('code')
    })
  }

  const submitCode = (value = code) => {
    if (value.length !== OTP_LENGTH || busy) return
    void run(async () => {
      await verifyEmailCode(email, value)
      setPhase('password')
    })
  }

  const resend = () =>
    void run(async () => {
      await resendEmailCode(email)
      setResendIn(RESEND_DELAY_S)
    })

  const submitPassword = (event: FormEvent) => {
    event.preventDefault()
    if (password.length < PASSWORD_MIN) return
    void run(async () => {
      await setPassword(password)
      onDone()
    })
  }

  const errorBlock = error && (
    <p className={styles.alert} role="alert">
      {error.message}{' '}
      {error.code === 'email_exists' && (
        <Link to={`/connexion?email=${encodeURIComponent(email.trim())}`} className={styles.inlineLink}>
          Se connecter
        </Link>
      )}
    </p>
  )

  if (phase === 'email') {
    return (
      <form className={styles.form} onSubmit={submitEmail} noValidate>
        <div className={styles.body}>
          <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
            Ton compte
          </h1>
          <p className={styles.lead}>Pour retrouver tes potes et ton avatar sur n’importe quel téléphone.</p>
          <div className={styles.field}>
            <label htmlFor={emailId} className={styles.label}>
              Email
            </label>
            <input
              id={emailId}
              className={styles.input}
              type="email"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          {errorBlock}
        </div>
        <div className={styles.actions}>
          <button type="submit" className={styles.primary} disabled={busy || !email.trim()}>
            {busy ? 'Envoi…' : 'Recevoir un code'}
          </button>
          <Link to="/connexion" className={styles.link}>
            J’ai déjà un compte
          </Link>
        </div>
      </form>
    )
  }

  if (phase === 'code') {
    return (
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          submitCode()
        }}
        noValidate
      >
        <div className={styles.body}>
          <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
            Vérifie ton email
          </h1>
          <p className={styles.lead}>
            On a envoyé un code à 6 chiffres à <strong>{email}</strong>.
          </p>
          <OtpInput
            value={code}
            onChange={setCode}
            onComplete={(value) => submitCode(value)}
            error={error && error.code !== 'email_exists' ? error.message : null}
            disabled={busy}
          />
          <div className={styles.inlineActions}>
            <button type="button" className={styles.link} onClick={resend} disabled={busy || resendIn > 0}>
              {resendIn > 0 ? `Renvoyer le code dans ${resendIn} s` : 'Renvoyer le code'}
            </button>
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                setError(null)
                setPhase('email')
              }}
            >
              Changer d’email
            </button>
          </div>
        </div>
        <div className={styles.actions}>
          <button type="submit" className={styles.primary} disabled={busy || code.length !== OTP_LENGTH}>
            {busy ? 'Vérification…' : 'Valider le code'}
          </button>
        </div>
      </form>
    )
  }

  return (
    <form className={styles.form} onSubmit={submitPassword} noValidate>
      <div className={styles.body}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
          Ton mot de passe
        </h1>
        <p className={styles.lead}>Email confirmé ✓ Choisis un mot de passe pour te connecter sur un autre appareil.</p>
        {/* Champ email caché : aide le trousseau à associer le mot de passe au bon compte. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <PasswordField
          value={password}
          onChange={setPasswordValue}
          autoComplete="new-password"
          showStrength
          error={error?.message ?? null}
        />
      </div>
      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={busy || password.length < PASSWORD_MIN}>
          {busy ? 'Enregistrement…' : 'Continuer'}
        </button>
      </div>
    </form>
  )
}
