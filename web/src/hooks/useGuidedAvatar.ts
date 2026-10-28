import { useCallback, useState } from 'react'
import { NEUTRAL_AVATAR, sanitizeAvatarConfig, type AvatarConfig } from '../lib/avatar'

/** Progression du parcours guidé : l'avatar en cours et l'étape (index, ou 'summary'). */
export type GuidedProgress = { config: AvatarConfig; step: number | 'summary' }

const storageKey = (context: string) => `findly:guided-avatar:${context}`

function load(context: string): GuidedProgress | null {
  try {
    const raw = sessionStorage.getItem(storageKey(context))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { config?: unknown; step?: unknown }
    const config = sanitizeAvatarConfig(parsed.config)
    const step = parsed.step === 'summary' || (typeof parsed.step === 'number' && parsed.step >= 0) ? parsed.step : 0
    return config ? { config, step } : null
  } catch {
    return null
  }
}

/**
 * Garde la progression du parcours guidé si on le quitte en cours de route : en
 * mémoire, et dans sessionStorage pour survivre à un rechargement de la page.
 * `context` sépare l'onboarding et /profil/avatar.
 */
export function useGuidedAvatar(context: string) {
  const [progress, setProgressState] = useState<GuidedProgress | null>(() => load(context))

  const setProgress = useCallback(
    (next: GuidedProgress | null) => {
      setProgressState(next)
      try {
        if (next) sessionStorage.setItem(storageKey(context), JSON.stringify(next))
        else sessionStorage.removeItem(storageKey(context))
      } catch {
        // Stockage indisponible (navigation privée…) : la progression reste en mémoire.
      }
    },
    [context],
  )

  /** Reprend le parcours en cours, ou en démarre un depuis la base neutre. */
  const startOrResume = useCallback((): GuidedProgress => {
    const current = progress ?? { config: NEUTRAL_AVATAR, step: 0 }
    if (!progress) setProgress(current)
    return current
  }, [progress, setProgress])

  return { progress, setProgress, startOrResume, clear: () => setProgress(null) }
}
