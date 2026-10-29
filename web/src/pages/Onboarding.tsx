import type { User } from '@supabase/supabase-js'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { AvatarCreatorDialog } from '../components/AvatarCreatorDialog'
import { GuidedAvatarDialog } from '../components/GuidedAvatarDialog'
import { ChevronLeftIcon } from '../components/icons'
import { useGuidedAvatar } from '../hooks/useGuidedAvatar'
import { accountStage } from '../lib/account'
import { ApiError, completeOnboarding, updateAvatarConfig } from '../lib/api'
import { randomAvatarConfig, sanitizeAvatarConfig, type AvatarConfig } from '../lib/avatar'
import type { ProfileRow } from '../lib/database.types'
import { toUsername } from '../lib/profile'
import { useSession } from '../session/useSession'
import { AccountStep } from './onboarding/AccountStep'
import { AvatarChoiceStep } from './onboarding/AvatarChoiceStep'
import { AvatarReadyStep } from './onboarding/AvatarReadyStep'
import { NameStep } from './onboarding/NameStep'
import { NotificationsStep } from './onboarding/NotificationsStep'
import styles from './onboarding/Onboarding.module.css'
import { WelcomeStep } from './onboarding/WelcomeStep'

// 0 Bienvenue · 1 Ton compte · 2 Ton avatar · 3 Ton identité · 4 Finitions
const STEPS = 5
const WELCOME = 0
const ACCOUNT = 1
const AVATAR = 2
const IDENTITY = 3
const FINISH = 4

/** Brouillon gardé dans l'appareil pour reprendre là où on s'était arrêté. */
type Draft = { started: boolean; name: string; username: string; usernameEdited: boolean; bio: string; identityDone: boolean }
const EMPTY_DRAFT: Draft = { started: false, name: '', username: '', usernameEdited: false, bio: '', identityDone: false }
const draftKey = (userId: string) => `findly:onboarding:${userId}`

function loadDraft(userId: string | undefined): Draft {
  if (!userId) return EMPTY_DRAFT
  try {
    return { ...EMPTY_DRAFT, ...(JSON.parse(localStorage.getItem(draftKey(userId)) ?? '{}') as Partial<Draft>) }
  } catch {
    return EMPTY_DRAFT
  }
}

/** Étape où reprendre, d'après l'état réel du compte (serveur) et le brouillon. */
function resumeStep(user: User | null, profile: ProfileRow | null, draft: Draft): number {
  if (!user) return WELCOME
  const stage = accountStage(user)
  if (stage === 'anonymous') return draft.started ? ACCOUNT : WELCOME
  if (stage !== 'ready') return ACCOUNT
  if (!profile?.avatar_config) return AVATAR
  return draft.identityDone ? FINISH : IDENTITY
}

/** /bienvenue : 5 étapes sur la même page, reprises là où l'utilisateur s'était arrêté. */
export default function Onboarding() {
  const session = useSession()
  const navigate = useNavigate()
  const user = session.user
  const profile = session.status === 'ready' ? session.profile : null

  const [draft, setDraft] = useState<Draft>(() => loadDraft(user?.id))
  const [step, setStep] = useState(() => resumeStep(user, profile, draft))
  const [direction, setDirection] = useState<'next' | 'back'>('next')

  const [revision, setRevision] = useState(0)
  const [conflictMessage, setConflictMessage] = useState<string | null>(null)
  const [finishing, setFinishing] = useState(false)
  const [finishError, setFinishError] = useState<string | null>(null)

  // Avatar : déjà enregistré (reprise) ou à choisir avec les deux cartes.
  const savedAvatar = sanitizeAvatarConfig(profile?.avatar_config)
  const [avatarMode, setAvatarMode] = useState<'random' | 'guided' | null>(savedAvatar ? 'random' : null)
  const [avatar, setAvatar] = useState<AvatarConfig>(() => savedAvatar ?? randomAvatarConfig())
  const [avatarSaving, setAvatarSaving] = useState(false)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [creatorOpen, setCreatorOpen] = useState(false)
  const guided = useGuidedAvatar('onboarding')
  const [guidedOpen, setGuidedOpen] = useState(false)
  // Fond choisi dans le créateur, enregistré avec l'avatar.
  const [chosenColor, setChosenColor] = useState<string | null>(null)
  const avatarColor = chosenColor ?? profile?.avatar_color ?? 'var(--surface-2)'

  // Brouillon enregistré à chaque changement.
  useEffect(() => {
    if (!user) return
    try {
      localStorage.setItem(draftKey(user.id), JSON.stringify(draft))
    } catch {
      // Stockage indisponible : la reprise se fera depuis l'état du compte seulement.
    }
  }, [draft, user])
  const updateDraft = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))

  // Le titre de chaque étape reçoit le focus : les lecteurs d'écran annoncent le changement.
  const headingRef = useRef<HTMLHeadingElement>(null)
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    headingRef.current?.focus()
  }, [step, avatarMode])

  const goTo = (target: number) => {
    setDirection(target > step ? 'next' : 'back')
    setStep(target)
  }

  // Retour : depuis l'aperçu de l'avatar, on revient aux deux cartes ; on ne revient
  // jamais sur « Ton compte » une fois le compte créé.
  const goBack = () => {
    if (step === AVATAR && avatarMode !== null) {
      setDirection('back')
      setAvatarMode(null)
    } else if (step === AVATAR && user && accountStage(user) === 'ready') {
      goTo(WELCOME)
    } else {
      goTo(step - 1)
    }
  }

  const saveAvatarAndContinue = async () => {
    if (!user) return
    setAvatarSaving(true)
    setAvatarError(null)
    try {
      await updateAvatarConfig(user.id, avatar, chosenColor ?? undefined)
      await session.refreshProfile()
      goTo(IDENTITY)
    } catch {
      setAvatarError('Avatar non enregistré. Vérifie ta connexion et réessaie.')
    } finally {
      setAvatarSaving(false)
    }
  }

  const finish = async (destination: string) => {
    setFinishing(true)
    setFinishError(null)
    try {
      await completeOnboarding(draft.name.trim(), draft.username, draft.bio)
      if (user) localStorage.removeItem(draftKey(user.id))
      await session.refreshProfile()
      navigate(destination, { replace: true })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'username_taken') {
        // Conflit de dernière seconde : retour au pseudo, avec une nouvelle vérification.
        setConflictMessage(`@${draft.username} vient d’être pris par quelqu’un d’autre. Choisis-en un autre.`)
        setRevision((r) => r + 1)
        updateDraft({ identityDone: false })
        goTo(IDENTITY)
      } else if (err instanceof ApiError && err.code === 'avatar_required') {
        goTo(AVATAR)
      } else if (err instanceof ApiError && err.code === 'email_not_confirmed') {
        goTo(ACCOUNT)
      } else {
        setFinishError(
          err instanceof ApiError && err.details ? err.details : 'Enregistrement impossible. Vérifie ta connexion et réessaie.',
        )
      }
    } finally {
      setFinishing(false)
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        {step > WELCOME && step !== ACCOUNT ? (
          <button type="button" className={styles.back} onClick={goBack} aria-label="Étape précédente">
            <ChevronLeftIcon />
          </button>
        ) : (
          <span className={styles.backPlaceholder} />
        )}
        <ol className={styles.dots} aria-label={`Étape ${step + 1} sur ${STEPS}`}>
          {Array.from({ length: STEPS }, (_, i) => (
            <li key={i} className={`${styles.dot} ${i === step ? styles.dotActive : ''}`} aria-hidden="true" />
          ))}
        </ol>
        <span className={styles.backPlaceholder} />
      </div>

      <div
        key={`${step}-${avatarMode ?? 'choix'}`}
        className={`${styles.step} ${direction === 'next' ? styles.slideNext : styles.slideBack}`}
      >
        {step === WELCOME && (
          <WelcomeStep
            headingRef={headingRef}
            onNext={() => {
              updateDraft({ started: true })
              goTo(user && accountStage(user) === 'ready' ? resumeStep(user, profile, { ...draft, started: true }) : ACCOUNT)
            }}
          />
        )}

        {step === ACCOUNT && user && <AccountStep headingRef={headingRef} user={user} onDone={() => goTo(AVATAR)} />}

        {step === AVATAR && avatarMode === null && (
          <AvatarChoiceStep
            headingRef={headingRef}
            resumeStep={typeof guided.progress?.step === 'number' ? guided.progress.step + 1 : null}
            resumeAtSummary={guided.progress?.step === 'summary'}
            onSurprise={() => {
              setAvatar(randomAvatarConfig())
              setDirection('next')
              setAvatarMode('random')
            }}
            onGuided={() => {
              guided.startOrResume()
              setGuidedOpen(true)
            }}
          />
        )}
        {step === AVATAR && avatarMode !== null && (
          <AvatarReadyStep
            headingRef={headingRef}
            avatar={avatar}
            color={avatarColor}
            saving={avatarSaving}
            error={avatarError}
            onCustomize={() => setCreatorOpen(true)}
            onContinue={() => void saveAvatarAndContinue()}
          />
        )}

        {step === IDENTITY && (
          <NameStep
            headingRef={headingRef}
            name={draft.name}
            username={draft.username}
            bio={draft.bio}
            revision={revision}
            conflictMessage={conflictMessage}
            onNameChange={(value) =>
              updateDraft(draft.usernameEdited ? { name: value } : { name: value, username: toUsername(value) })
            }
            onUsernameChange={(value) => {
              updateDraft({ username: value, usernameEdited: true })
              setConflictMessage(null)
            }}
            onBioChange={(value) => updateDraft({ bio: value })}
            onContinue={() => {
              updateDraft({ identityDone: true })
              goTo(FINISH)
            }}
          />
        )}

        {step === FINISH && (
          <NotificationsStep
            headingRef={headingRef}
            onFinish={(destination) => void finish(destination)}
            finishing={finishing}
            finishError={finishError}
          />
        )}
      </div>

      <AvatarCreatorDialog
        open={creatorOpen}
        initial={avatar}
        color={avatarColor}
        onSave={(config, color) => {
          setAvatar(config)
          setChosenColor(color)
        }}
        onClose={() => setCreatorOpen(false)}
      />

      <GuidedAvatarDialog
        open={guidedOpen}
        progress={guided.progress}
        color={avatarColor}
        onProgress={guided.setProgress}
        onDone={(config) => {
          setAvatar(config)
          guided.clear()
          setGuidedOpen(false)
          setDirection('next')
          setAvatarMode('guided')
        }}
        onQuit={() => setGuidedOpen(false)}
      />
    </div>
  )
}
