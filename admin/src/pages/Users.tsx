import { useEffect, useState } from 'react'
import { Initial } from '../components/charts'
import { ago, call, errorText, type AdminUser } from '../lib/api'
import ui from '../styles/ui.module.css'
import styles from './Users.module.css'

const PAGE = 30

function UserCard({ user, onChanged }: { user: AdminUser; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState('')
  const [reason, setReason] = useState('')

  const run = async (key: string, action: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    setMessage(null)
    try {
      await action()
      setMessage({ ok: true, text: ok })
      onChanged()
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) })
    } finally {
      setBusy(null)
    }
  }

  const color = user.suspended_at ? 'var(--danger)' : user.reports_pending > 0 ? '#F2C94C' : 'var(--border)'
  return (
    <li className={`${ui.sticker} ${styles.card}`} style={{ ['--c' as string]: color }}>
      <button type="button" className={styles.summary} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Initial name={user.display_name} color={user.avatar_color} />
        <span className={styles.who}>
          <strong>{user.display_name}</strong>
          <span>{user.username ? `@${user.username}` : user.is_anonymous ? 'invité (anonyme)' : 'inscription en cours'}</span>
        </span>
        <span className={styles.chips}>
          {user.suspended_at && (
            <span className={ui.chip} style={{ ['--c' as string]: 'var(--danger)' }}>
              suspendu
            </span>
          )}
          {user.reports_pending > 0 && (
            <span className={ui.chip} style={{ ['--c' as string]: '#F2C94C' }}>
              {user.reports_pending} signalement{user.reports_pending > 1 ? 's' : ''}
            </span>
          )}
          {user.reports_valid > 0 && (
            <span className={ui.chip} style={{ ['--c' as string]: 'var(--danger)' }}>
              {user.reports_valid} validé{user.reports_valid > 1 ? 's' : ''}
            </span>
          )}
        </span>
      </button>

      {open && (
        <div className={styles.detail}>
          <dl className={styles.facts}>
            <div>
              <dt>Email</dt>
              <dd>{user.email ?? '—'}</dd>
            </div>
            <div>
              <dt>Inscrit</dt>
              <dd>{new Date(user.created_at).toLocaleDateString('fr-FR')}</dd>
            </div>
            <div>
              <dt>Dernière connexion</dt>
              <dd>{ago(user.last_sign_in_at)}</dd>
            </div>
            <div>
              <dt>Potes</dt>
              <dd>{user.friends}</dd>
            </div>
            <div>
              <dt>Lieux</dt>
              <dd>{user.places}</dd>
            </div>
            <div>
              <dt>Retrouvailles</dt>
              <dd>{user.found_total}</dd>
            </div>
          </dl>
          <p className={styles.privacy}>Ses positions et l’emplacement de ses lieux ne sont jamais visibles ici.</p>

          <div className={ui.row}>
            <button
              type="button"
              className={`${ui.button} ${ui.small}`}
              disabled={busy !== null}
              onClick={() => void run('limits', () => call('reset_limits', { userId: user.id }), 'Limites remises à zéro (itinéraires, photos, demandes).')}
            >
              Remettre ses limites à zéro
            </button>
            {user.suspended_at ? (
              <button
                type="button"
                className={`${ui.success} ${ui.small}`}
                disabled={busy !== null}
                onClick={() => void run('unsuspend', () => call('unsuspend', { userId: user.id }), 'Compte réactivé.')}
              >
                Réactiver le compte
              </button>
            ) : null}
          </div>

          {!user.suspended_at && (
            <div className={styles.block}>
              <span className={ui.label}>Suspendre (2 signalements validés minimum, de 2 personnes)</span>
              <div className={ui.row}>
                <input className={ui.input} placeholder="Motif affiché à l’utilisateur (facultatif)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
                <button
                  type="button"
                  className={`${ui.danger} ${ui.small}`}
                  disabled={busy !== null || user.reports_valid < 2}
                  onClick={() => void run('suspend', () => call('suspend', { userId: user.id, reason }), 'Compte suspendu : il ne peut plus se connecter.')}
                >
                  Suspendre
                </button>
              </div>
              {user.reports_valid < 2 && <span className={ui.muted}>Valide d’abord les signalements dans l’onglet Signalements.</span>}
            </div>
          )}

          <div className={styles.block}>
            <span className={ui.label}>Supprimer définitivement (tape « {user.display_name} » pour confirmer)</span>
            <div className={ui.row}>
              <input className={ui.input} value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} placeholder={user.display_name} />
              <button
                type="button"
                className={`${ui.danger} ${ui.small}`}
                disabled={busy !== null || confirmDelete.trim() !== user.display_name.trim()}
                onClick={() => void run('delete', () => call('delete_user', { userId: user.id }), 'Compte supprimé, avec ses lieux et ses photos.')}
              >
                Supprimer
              </button>
            </div>
          </div>

          {message && <p className={message.ok ? ui.ok : ui.error}>{message.text}</p>}
        </div>
      )}
    </li>
  )
}

/** Comptes : recherche, fiche, actions. */
export default function Users() {
  const [query, setQuery] = useState('')
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [total, setTotal] = useState(0)
  const [limit, setLimit] = useState(PAGE)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [guests, setGuests] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => {
      call<AdminUser[]>('users', { query, limit, includeGuests: guests })
        .then((list) => {
          setUsers(list)
          setTotal(list[0]?.total_count ?? 0)
          setError(null)
        })
        .catch((err) => setError(errorText(err)))
    }, 300)
    return () => clearTimeout(timer)
  }, [query, limit, version, guests])

  return (
    <>
      <header className={ui.pageHead}>
        <div>
          <h1 className={ui.pageTitle}>Comptes</h1>
          <p className={ui.pageSub}>
            {users ? `${total} ${guests ? 'comptes et invités' : `vrai${total > 1 ? 's' : ''} compte${total > 1 ? 's' : ''}`}` : 'Chargement…'} · les plus signalés en premier
          </p>
        </div>
      </header>
      <input
        className={ui.input}
        type="search"
        placeholder="Chercher un prénom, un pseudo ou un email"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setLimit(PAGE)
        }}
        autoComplete="off"
      />
      <label className={styles.guests}>
        <input
          type="checkbox"
          checked={guests}
          onChange={(e) => {
            setGuests(e.target.checked)
            setLimit(PAGE)
          }}
        />
        Afficher aussi les invités
        <span className={ui.muted}> (comptes anonymes d’avant l’inscription, supprimés après 7 jours d’inactivité)</span>
      </label>
      {error && <p className={ui.error}>{error}</p>}
      {users && users.length === 0 && (
        <div className={ui.empty} style={{ marginTop: 16 }}>
          <img src="/mascotte.webp" alt="" />
          Aucun compte ne correspond.
        </div>
      )}
      <ul className={styles.list}>
        {users?.map((u) => (
          <UserCard key={u.id} user={u} onChanged={() => setVersion((v) => v + 1)} />
        ))}
      </ul>
      {users && users.length < total && (
        <button type="button" className={ui.button} onClick={() => setLimit((l) => l + PAGE)}>
          Voir plus
        </button>
      )}
    </>
  )
}
