import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import ui from '../styles/ui.module.css'
import styles from './Auth.module.css'

// code : confirmer l'inscription ; forgot : demander un code ; reset : code + nouveau mot de passe.
type Mode = 'signup' | 'signin' | 'code' | 'forgot' | 'reset'

const RESEND_DELAY_S = 60

const authError = (message: string) =>
  /invalid login/i.test(message)
    ? 'Email ou mot de passe incorrect.'
    : /already registered|already exists/i.test(message)
      ? 'Un compte existe déjà avec cet email : connecte-toi.'
      : /password/i.test(message)
        ? 'Mot de passe trop faible : 10 caractères au moins, avec un chiffre.'
        : /token|otp|expired/i.test(message)
          ? 'Code incorrect ou expiré.'
          : /rate|too many/i.test(message)
            ? 'Trop d’essais. Patiente une minute.'
            : 'Une erreur est survenue. Réessaie.'

/** Connexion / inscription des entreprises, avec la promesse de Findly Pro à côté. */
export default function Auth() {
  const [mode, setMode] = useState<Mode>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  // Délai avant de pouvoir redemander un code (s).
  const [wait, setWait] = useState(0)
  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const go = (next: Mode) => {
    setMode(next)
    setError(null)
    setInfo(null)
    setCode('')
  }

  const resend = async () => {
    setError(null)
    const { error: err } =
      mode === 'reset' ? await supabase.auth.resetPasswordForEmail(email.trim()) : await supabase.auth.resend({ type: 'signup', email: email.trim() })
    if (err) setError(authError(err.message))
    else {
      setInfo(`Nouveau code envoyé à ${email.trim()}. Pense à regarder dans les spams.`)
      setWait(RESEND_DELAY_S)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      if (mode === 'signup') {
        if (password.length < 10 || !/\d/.test(password)) throw new Error('password')
        const { data, error: err } = await supabase.auth.signUp({ email: email.trim(), password })
        if (err) throw err
        // Email déjà utilisé (par exemple ton compte Findly) : Supabase n'envoie rien, on le dit.
        if (data.user && data.user.identities?.length === 0) {
          go('signin')
          setInfo('Cet email a déjà un compte Findly : connecte-toi avec le même mot de passe. Ta fiche entreprise sera rattachée à ce compte.')
          return
        }
        // Email à confirmer : on demande le code reçu.
        if (!data.session) {
          go('code')
          setInfo(`Un code à 6 chiffres vient d’être envoyé à ${email.trim()}. Pense à regarder dans les spams.`)
          setWait(RESEND_DELAY_S)
        }
      } else if (mode === 'signin') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (err) {
          if (/not confirmed/i.test(err.message)) {
            await supabase.auth.resend({ type: 'signup', email: email.trim() })
            go('code')
            setInfo('Confirme d’abord ton email : un nouveau code vient de t’être envoyé.')
            setWait(RESEND_DELAY_S)
            return
          }
          throw err
        }
      } else if (mode === 'forgot') {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim())
        if (err) throw err
        go('reset')
        setInfo(`Si un compte existe pour ${email.trim()}, un code à 6 chiffres vient d’y être envoyé.`)
        setWait(RESEND_DELAY_S)
      } else if (mode === 'reset') {
        if (password.length < 10 || !/\d/.test(password)) throw new Error('password')
        const { error: err } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'recovery' })
        if (err) throw err
        const { error: e2 } = await supabase.auth.updateUser({ password, data: { password_set: true } })
        if (e2) throw e2
      } else {
        const { error: err } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'signup' })
        if (err) throw err
      }
    } catch (err) {
      setError(authError(err instanceof Error ? err.message : ''))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.page}>
      <section className={styles.pitch}>
        <p className={styles.logo}>
          <img src="/mark.svg" alt="" width={28} height={35} />
          Findly <span>Pro</span>
        </p>
        <h1 className={styles.headline}>
          Ton événement,
          <br />
          <em>chez ceux qui aiment déjà ton quartier.</em>
        </h1>
        <p className={styles.lead}>
          Sur Findly, les gens plantent des fanions sur leurs coins préférés. Ton événement apparaît chez ceux qui en ont un à côté de chez toi.
        </p>
        <ol className={styles.steps}>
          <li>
            <b>1</b>
            <span>
              <strong>Crée ton affiche</strong> en quelques minutes, avec nos modèles.
            </span>
          </li>
          <li>
            <b>2</b>
            <span>
              <strong>Choisis ta formule</strong> : dès 9 € l’événement.
            </span>
          </li>
          <li>
            <b>3</b>
            <span>
              <strong>Suis tes résultats</strong> : vues, clics, gens qui y vont.
            </span>
          </li>
        </ol>
      </section>

      <section className={styles.formCard}>
        {(mode === 'signup' || mode === 'signin') && (
          <div className={styles.tabs} role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => go('signup')}>
              Inscription
            </button>
            <button type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => go('signin')}>
              Connexion
            </button>
          </div>
        )}
        <form className={ui.stack} onSubmit={(e) => void submit(e)}>
          {mode === 'code' && <h2 className={styles.formTitle}>Vérifie ton email</h2>}
          {mode === 'forgot' && <h2 className={styles.formTitle}>Mot de passe oublié</h2>}
          {mode === 'reset' && <h2 className={styles.formTitle}>Nouveau mot de passe</h2>}
          {info && <p className={ui.success}>{info}</p>}

          {(mode === 'signup' || mode === 'signin' || mode === 'forgot') && (
            <label className={ui.field}>
              Email professionnel
              <input className={ui.input} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
          )}
          {(mode === 'code' || mode === 'reset') && (
            <label className={ui.field}>
              Code reçu par email
              <input
                className={`${ui.input} ${styles.code}`}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                required
              />
            </label>
          )}
          {(mode === 'signup' || mode === 'signin' || mode === 'reset') && (
            <label className={ui.field}>
              {mode === 'reset' ? 'Nouveau mot de passe' : 'Mot de passe'}
              <input
                className={ui.input}
                type="password"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              {mode !== 'signin' && <small>10 caractères au moins, avec un chiffre.</small>}
            </label>
          )}

          {error && (
            <p className={ui.error} role="alert">
              {error}
            </p>
          )}
          <button type="submit" className={`${ui.primary} ${ui.full}`} disabled={busy}>
            {busy
              ? '…'
              : mode === 'signup'
                ? 'Créer mon compte entreprise'
                : mode === 'signin'
                  ? 'Me connecter'
                  : mode === 'forgot'
                    ? 'Recevoir un code'
                    : mode === 'reset'
                      ? 'Changer mon mot de passe'
                      : 'Valider'}
          </button>

          {mode === 'signin' && (
            <button type="button" className={ui.ghost} onClick={() => go('forgot')}>
              Mot de passe oublié ?
            </button>
          )}
          {(mode === 'code' || mode === 'reset') && (
            <button type="button" className={ui.ghost} onClick={() => void resend()} disabled={wait > 0}>
              {wait > 0 ? `Renvoyer le code (${wait} s)` : 'Renvoyer le code'}
            </button>
          )}
          {mode !== 'signup' && mode !== 'signin' && (
            <button type="button" className={ui.ghost} onClick={() => go('signin')}>
              Retour
            </button>
          )}
        </form>
        <p className={styles.legal}>Gratuit pour créer et préparer tes événements. Tu ne paies que pour les promouvoir.</p>
      </section>
    </div>
  )
}
