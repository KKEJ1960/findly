import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { OtpInput } from '../components/OtpInput'
import { PageHeader } from '../components/PageHeader'
import { PasswordField } from '../components/PasswordField'
import {
  isValidEmail,
  OTP_LENGTH,
  PASSWORD_MIN,
  sendPasswordResetCode,
  signInWithPassword,
  toAccountError,
  updatePassword,
  verifyPasswordResetCode,
} from '../lib/account'
import ui from './ui.module.css'

type Phase = 'login' | 'reset-email' | 'reset-code' | 'reset-password'
const RESEND_DELAY_S = 60

/**
 * /connexion : email + mot de passe, ou « Mot de passe oublié ? » (code par email
 * puis nouveau mot de passe). Un compte non onboardé reprend ensuite son
 * onboarding à la bonne étape (OnboardingGate).
 */
export default function Login() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [phase, setPhase] = useState<Phase>('login')
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resendIn, setResendIn] = useState(0)
  const emailId = useId()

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
      setError(toAccountError(err).message)
    } finally {
      setBusy(false)
    }
  }

  const emailField = (
    <div className={ui.field}>
      <label htmlFor={emailId} className={ui.label}>
        Email
      </label>
      <input
        id={emailId}
        className={ui.input}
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
  )
  const errorBlock = error && (
    <p className={ui.error} role="alert">
      {error}
    </p>
  )

  const login = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      await signInWithPassword(email, password)
      navigate('/', { replace: true })
    })
  }

  const sendCode = (event?: FormEvent) => {
    event?.preventDefault()
    if (!isValidEmail(email)) return setError('Cette adresse email n’est pas valide.')
    void run(async () => {
      await sendPasswordResetCode(email)
      setCode('')
      setResendIn(RESEND_DELAY_S)
      setPhase('reset-code')
    })
  }

  const checkCode = (value = code) => {
    if (value.length !== OTP_LENGTH || busy) return
    void run(async () => {
      await verifyPasswordResetCode(email, value)
      setPhase('reset-password')
    })
  }

  const savePassword = (event: FormEvent) => {
    event.preventDefault()
    if (password.length < PASSWORD_MIN) return
    void run(async () => {
      await updatePassword(password)
      navigate('/', { replace: true })
    })
  }

  return (
    <div className={ui.page}>
      <PageHeader title={phase === 'login' ? 'Connexion' : 'Mot de passe oublié'} backTo="/bienvenue" />
      <main className={ui.content}>
        {phase === 'login' && (
          <form className={ui.section} onSubmit={login} noValidate>
            {emailField}
            <PasswordField value={password} onChange={setPassword} autoComplete="current-password" />
            {errorBlock}
            <button type="submit" className={`${ui.primary} ${ui.full}`} disabled={busy || !email || !password}>
              {busy ? 'Connexion…' : 'Se connecter'}
            </button>
            <button
              type="button"
              className={ui.secondary}
              onClick={() => {
                setError(null)
                setPassword('')
                setPhase('reset-email')
              }}
            >
              Mot de passe oublié ?
            </button>
            <p className={ui.muted}>
              Pas encore de compte ? <Link to="/bienvenue">Crée-le en quelques étapes</Link>
            </p>
          </form>
        )}

        {phase === 'reset-email' && (
          <form className={ui.section} onSubmit={sendCode} noValidate>
            <p className={ui.muted}>Indique ton email : si un compte existe, tu recevras un code à 6 chiffres.</p>
            {emailField}
            {errorBlock}
            <button type="submit" className={`${ui.primary} ${ui.full}`} disabled={busy || !email}>
              {busy ? 'Envoi…' : 'Recevoir un code'}
            </button>
            <button type="button" className={ui.secondary} onClick={() => setPhase('login')}>
              Retour à la connexion
            </button>
          </form>
        )}

        {phase === 'reset-code' && (
          <form
            className={ui.section}
            onSubmit={(event) => {
              event.preventDefault()
              checkCode()
            }}
            noValidate
          >
            <p className={ui.muted}>
              Si un compte existe pour <strong>{email}</strong>, un code vient de lui être envoyé.
            </p>
            <OtpInput value={code} onChange={setCode} onComplete={(value) => checkCode(value)} error={error} disabled={busy} />
            <button type="submit" className={`${ui.primary} ${ui.full}`} disabled={busy || code.length !== OTP_LENGTH}>
              {busy ? 'Vérification…' : 'Valider le code'}
            </button>
            <button type="button" className={ui.secondary} onClick={() => sendCode()} disabled={busy || resendIn > 0}>
              {resendIn > 0 ? `Renvoyer le code dans ${resendIn} s` : 'Renvoyer le code'}
            </button>
          </form>
        )}

        {phase === 'reset-password' && (
          <form className={ui.section} onSubmit={savePassword} noValidate>
            <input type="email" autoComplete="username" value={email} readOnly hidden />
            <PasswordField
              label="Nouveau mot de passe"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              showStrength
              error={error}
            />
            <button type="submit" className={`${ui.primary} ${ui.full}`} disabled={busy || password.length < PASSWORD_MIN}>
              {busy ? 'Enregistrement…' : 'Enregistrer et me connecter'}
            </button>
          </form>
        )}
      </main>
    </div>
  )
}
