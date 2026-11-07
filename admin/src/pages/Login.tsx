import { useState, type FormEvent } from 'react'
import { errorText, login } from '../lib/api'
import ui from '../styles/ui.module.css'
import styles from './Login.module.css'

/** Connexion : un seul identifiant possible (défini côté serveur). Aucune création de compte. */
export default function Login() {
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(name.trim(), password)
    } catch (err) {
      setError(errorText(err))
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className={styles.page}>
      <form className={`${ui.stickerFun} ${ui.pop} ${styles.card}`} style={{ ['--c' as string]: '#FF5A1F' }} onSubmit={(e) => void submit(e)}>
        <img src="/mascotte.webp" alt="" className={styles.mascot} width={120} height={120} />
        <h1 className={styles.title}>
          Findly <span className={styles.tag}>admin</span>
        </h1>
        <p className={styles.sub}>Espace réservé à l’administrateur.</p>

        <label>
          <span className={ui.label}>Identifiant</span>
          <input className={ui.input} value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoCapitalize="none" required />
        </label>
        <label>
          <span className={ui.label}>Mot de passe</span>
          <span className={styles.passwordRow}>
            <input
              className={ui.input}
              type={show ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            <button type="button" className={`${ui.button} ${ui.small}`} onClick={() => setShow((s) => !s)} aria-pressed={show}>
              {show ? 'Cacher' : 'Voir'}
            </button>
          </span>
        </label>
        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}
        <button type="submit" className={ui.primary} disabled={busy || !name || !password}>
          {busy ? 'Vérification…' : 'Se connecter'}
        </button>
      </form>
    </main>
  )
}
