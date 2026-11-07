import { Fragment, useEffect, useMemo, useState } from 'react'
import { Initial } from '../components/charts'
import { ago, call, errorText, type AdminUser } from '../lib/api'
import ui from '../styles/ui.module.css'
import styles from './Users.module.css'

const PAGE = 30

type SortKey = 'reports' | 'name' | 'created' | 'seen' | 'friends' | 'places' | 'found'
const COLUMNS: { key: SortKey; label: string; num?: boolean; mobile?: boolean }[] = [
  { key: 'name', label: 'Compte', mobile: true },
  { key: 'created', label: 'Inscrit' },
  { key: 'seen', label: 'Vu' },
  { key: 'friends', label: 'Potes', num: true },
  { key: 'places', label: 'Lieux', num: true },
  { key: 'found', label: 'Retrouv.', num: true },
  { key: 'reports', label: 'Signal.', num: true, mobile: true },
]

const sortValue = (u: AdminUser, key: SortKey): number | string => {
  switch (key) {
    case 'name':
      return u.display_name.toLowerCase()
    case 'created':
      return u.created_at
    case 'seen':
      return u.last_sign_in_at ?? ''
    case 'friends':
      return u.friends
    case 'places':
      return u.places
    case 'found':
      return u.found_total
    case 'reports':
      return u.reports_pending * 100 + u.reports_valid
  }
}

/** Fiche d'un compte (ligne dépliée) : détails et actions. */
function UserDetail({ user, onChanged }: { user: AdminUser; onChanged: () => void }) {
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

  return (
    <div className={styles.detail}>
      <dl className={styles.facts}>
        <div>
          <dt>Email</dt>
          <dd>{user.email ?? '—'}</dd>
        </div>
        <div>
          <dt>Inscrit le</dt>
          <dd>{new Date(user.created_at).toLocaleDateString('fr-FR')}</dd>
        </div>
        <div>
          <dt>Dernière connexion</dt>
          <dd>{ago(user.last_sign_in_at)}</dd>
        </div>
        <div>
          <dt>Potes · lieux · retrouvailles</dt>
          <dd>
            {user.friends} · {user.places} · {user.found_total}
          </dd>
        </div>
        <div>
          <dt>Signalements</dt>
          <dd>
            {user.reports_pending} en attente · {user.reports_valid} validé{user.reports_valid > 1 ? 's' : ''}
          </dd>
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
        {user.suspended_at && (
          <button
            type="button"
            className={`${ui.success} ${ui.small}`}
            disabled={busy !== null}
            onClick={() => void run('unsuspend', () => call('unsuspend', { userId: user.id }), 'Compte réactivé.')}
          >
            Réactiver le compte
          </button>
        )}
      </div>

      {!user.suspended_at && (
        <div className={styles.block}>
          <span className={ui.label}>Suspendre (2 signalements validés, de 2 personnes différentes)</span>
          <div className={styles.inline}>
            <input className={ui.input} placeholder="Motif affiché à l’utilisateur (facultatif)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            <button
              type="button"
              className={ui.danger}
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
        <div className={styles.inline}>
          <input className={ui.input} value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} placeholder={user.display_name} />
          <button
            type="button"
            className={ui.danger}
            disabled={busy !== null || confirmDelete.trim() !== user.display_name.trim()}
            onClick={() => void run('delete', () => call('delete_user', { userId: user.id }), 'Compte supprimé, avec ses lieux et ses photos.')}
          >
            Supprimer
          </button>
        </div>
      </div>

      {message && <p className={message.ok ? ui.ok : ui.error}>{message.text}</p>}
    </div>
  )
}

/** Comptes : tableau triable, fiche dépliable, actions. */
export default function Users() {
  const [query, setQuery] = useState('')
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [total, setTotal] = useState(0)
  const [limit, setLimit] = useState(PAGE)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [guests, setGuests] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'reports', desc: true })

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

  const sorted = useMemo(() => {
    if (!users) return null
    return [...users].sort((a, b) => {
      const x = sortValue(a, sort.key)
      const y = sortValue(b, sort.key)
      const c = x < y ? -1 : x > y ? 1 : 0
      return sort.desc ? -c : c
    })
  }, [users, sort])

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== 'name' }))

  return (
    <>
      <header className={ui.pageHead}>
        <div>
          <h1 className={ui.pageTitle}>Comptes</h1>
          <p className={ui.pageSub}>
            {users ? `${total} ${guests ? 'comptes et invités' : `vrai${total > 1 ? 's' : ''} compte${total > 1 ? 's' : ''}`}` : 'Chargement…'}
          </p>
        </div>
      </header>

      <div className={styles.toolbar}>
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
        </label>
      </div>
      {guests && <p className={styles.note}>Invités : comptes anonymes d’avant l’inscription, supprimés après 7 jours d’inactivité.</p>}
      {error && <p className={ui.error}>{error}</p>}

      {sorted && sorted.length === 0 ? (
        <div className={ui.empty} style={{ marginTop: 16 }}>
          <img src="/mascotte.webp" alt="" />
          Aucun compte ne correspond. La mascotte a bien cherché !
        </div>
      ) : (
        <table className={`${ui.table} ${styles.table}`}>
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} className={`${c.num ? ui.num : ''} ${c.mobile ? '' : styles.desktop}`} aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
                  <button type="button" className={styles.sort} onClick={() => toggleSort(c.key)}>
                    {c.label}
                    {sort.key === c.key && <span aria-hidden="true">{sort.desc ? ' ↓' : ' ↑'}</span>}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(sorted ?? []).map((u) => {
              const isOpen = open === u.id
              return (
                <Fragment key={u.id}>
                  <tr className={`${styles.row} ${isOpen ? styles.rowOpen : ''}`} onClick={() => setOpen(isOpen ? null : u.id)} aria-expanded={isOpen}>
                    <td>
                      <span className={styles.who}>
                        <Initial name={u.display_name} color={u.avatar_color} size={34} />
                        <span>
                          <strong>{u.display_name}</strong>
                          <span className={styles.handle}>
                            {u.username ? `@${u.username}` : u.is_anonymous ? 'invité' : 'inscription en cours'}
                          </span>
                        </span>
                        {u.suspended_at && (
                          <span className={ui.chip} style={{ ['--c' as string]: 'var(--danger)' }}>
                            suspendu
                          </span>
                        )}
                      </span>
                    </td>
                    <td className={styles.desktop}>{new Date(u.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</td>
                    <td className={styles.desktop}>{ago(u.last_sign_in_at)}</td>
                    <td className={`${ui.num} ${styles.desktop}`}>{u.friends}</td>
                    <td className={`${ui.num} ${styles.desktop}`}>{u.places}</td>
                    <td className={`${ui.num} ${styles.desktop}`}>{u.found_total}</td>
                    <td className={ui.num}>
                      {u.reports_pending + u.reports_valid > 0 ? (
                        <span className={ui.chip} style={{ ['--c' as string]: u.reports_valid > 0 ? 'var(--danger)' : '#F2C94C' }}>
                          {u.reports_pending + u.reports_valid}
                        </span>
                      ) : (
                        <span className={ui.muted}>—</span>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className={styles.detailRow}>
                      <td colSpan={COLUMNS.length}>
                        <UserDetail user={u} onChanged={() => setVersion((v) => v + 1)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      )}
      {users && users.length < total && (
        <button type="button" className={ui.button} style={{ marginTop: 14 }} onClick={() => setLimit((l) => l + PAGE)}>
          Voir plus
        </button>
      )}
    </>
  )
}
