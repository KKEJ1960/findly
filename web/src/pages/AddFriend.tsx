import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '../components/PageHeader'
import { Sheet } from '../components/Sheet'
import { ApiError, createFriendInvite, sendFriendRequest } from '../lib/api'
import type { SendFriendRequestResult } from '../lib/database.types'
import { toUsername } from '../lib/profile'
import { useSession } from '../session/useSession'
import ui from './ui.module.css'

/** Lien d'invitation : il ouvre /ajouter avec le pseudo prérempli (il ne crée jamais l'amitié). */
function inviteUrl(username: string, token: string): string {
  const url = new URL('/ajouter', window.location.origin)
  url.searchParams.set('u', username)
  url.searchParams.set('t', token)
  return url.href
}

function resultMessage(result: SendFriendRequestResult, username: string): { ok: boolean; text: string } {
  if ('error' in result) {
    switch (result.error) {
      case 'user_not_found':
        return { ok: false, text: `Aucun compte avec le pseudo @${username}.` }
      case 'cannot_add_self':
        return { ok: false, text: 'C’est ton propre pseudo !' }
      default:
        return { ok: false, text: `Impossible d’envoyer une demande à @${username}.` }
    }
  }
  switch (result.result) {
    case 'sent':
      return { ok: true, text: `Demande envoyée à @${username}.` }
    case 'already_sent':
      return { ok: true, text: `Tu as déjà envoyé une demande à @${username}.` }
    case 'already_friends':
      return { ok: true, text: `Vous êtes déjà potes avec @${username}.` }
    case 'accepted':
      return { ok: true, text: `@${username} t’avait déjà demandé : vous êtes maintenant potes !` }
  }
}

/** /ajouter : demande d'ami par pseudo exact, partage de mon lien, mon QR code. */
export default function AddFriend() {
  const session = useSession()
  const [params] = useSearchParams()
  const [username, setUsername] = useState(() => toUsername(params.get('u') ?? ''))
  const inviteToken = params.get('t')
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)
  const [qr, setQr] = useState<{ url: string; image: string } | null>(null)
  const [shareNote, setShareNote] = useState<string | null>(null)

  const myUsername = session.status === 'ready' ? session.profile.username : null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!username) return
    setSending(true)
    setFeedback(null)
    try {
      // Le jeton n'est utile que pour le pseudo du lien qui l'a fourni.
      const token = username === toUsername(params.get('u') ?? '') ? inviteToken : null
      setFeedback(resultMessage(await sendFriendRequest(username, token), username))
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof ApiError && err.details ? err.details : 'Envoi impossible pour le moment.',
      })
    } finally {
      setSending(false)
    }
  }

  const myInviteUrl = async () => {
    if (!myUsername) throw new Error('Choisis d’abord ton pseudo.')
    return inviteUrl(myUsername, await createFriendInvite())
  }

  const share = async () => {
    setShareNote(null)
    try {
      const url = await myInviteUrl()
      if (navigator.share) {
        await navigator.share({ title: 'Findly', text: `Ajoute-moi sur Findly : @${myUsername}`, url })
      } else {
        await navigator.clipboard.writeText(url)
        setShareNote('Lien copié.')
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return // partage annulé
      setShareNote('Partage impossible pour le moment.')
    }
  }

  const showQr = async () => {
    setShareNote(null)
    try {
      // Bibliothèque de QR code chargée seulement à l'ouverture de « Mon QR code ».
      const [url, { default: QRCode }] = await Promise.all([myInviteUrl(), import('qrcode')])
      const image = await QRCode.toDataURL(url, { margin: 2, width: 512, color: { dark: '#121110', light: '#F7F2EA' } })
      setQr({ url, image })
    } catch {
      setShareNote('QR code indisponible pour le moment.')
    }
  }

  return (
    <div className={ui.page}>
      <PageHeader title="Ajouter un pote" backTo="/amis" />
      <main className={ui.content}>
        <form className={ui.field} onSubmit={submit}>
          <label htmlFor="friend-username" className={ui.label}>
            Pseudo exact de ton pote
          </label>
          <input
            id="friend-username"
            className={ui.input}
            type="text"
            inputMode="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="@pseudo"
            value={username ? `@${username}` : ''}
            onChange={(event) => setUsername(toUsername(event.target.value))}
            aria-describedby={feedback ? 'friend-feedback' : undefined}
          />
          <button type="submit" className={`${ui.primary} ${ui.full}`} disabled={!username || sending}>
            {sending ? 'Envoi…' : 'Envoyer une demande d’ami'}
          </button>
          {feedback && (
            <p id="friend-feedback" className={feedback.ok ? ui.notice : ui.error} role="status">
              {feedback.text}
            </p>
          )}
        </form>

        <section className={ui.section} aria-labelledby="share-title">
          <h2 id="share-title" className={ui.sectionTitle}>
            Ou invite ton pote
          </h2>
          <p className={ui.muted}>Ton lien ouvre Findly avec ton pseudo prérempli : ton pote t’envoie alors une demande.</p>
          <div className={ui.actions}>
            <button type="button" className={ui.secondary} onClick={() => void share()} disabled={!myUsername}>
              Partager mon lien
            </button>
            <button type="button" className={ui.secondary} onClick={() => void showQr()} disabled={!myUsername}>
              Mon QR code
            </button>
          </div>
          {shareNote && (
            <p className={ui.muted} role="status">
              {shareNote}
            </p>
          )}
        </section>
      </main>

      <Sheet open={qr !== null} title="Mon QR code" onClose={() => setQr(null)}>
        {qr && (
          <>
            <img
              src={qr.image}
              alt={`QR code de ton lien d’invitation pour @${myUsername}`}
              width={256}
              height={256}
              className={ui.qr}
            />
            <p className={ui.muted}>Ton pote le scanne avec l’appareil photo : Findly s’ouvre avec ton pseudo.</p>
          </>
        )}
      </Sheet>
    </div>
  )
}
