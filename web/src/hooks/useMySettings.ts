import { useCallback, useEffect, useRef, useState } from 'react'
import { getMySettings, updateMySettings } from '../lib/api'
import type { UserSettingsRow, UserSettingsUpdate } from '../lib/database.types'

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

/**
 * Mes réglages (user_settings). `update` enregistre immédiatement (affichage
 * optimiste, retour en arrière si l'enregistrement échoue). Lu aussi par l'écran
 * du dernier mètre pour les effets (flash, son, bips).
 */
export function useMySettings(userId: string | null) {
  const [settings, setSettings] = useState<UserSettingsRow | null>(null)
  const [loadError, setLoadError] = useState<Error | null>(null)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const pending = useRef(0)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    getMySettings(userId)
      .then((row) => !cancelled && setSettings(row))
      .catch((err: unknown) => !cancelled && setLoadError(err instanceof Error ? err : new Error(String(err))))
    return () => {
      cancelled = true
    }
  }, [userId])

  const update = useCallback(
    async (patch: UserSettingsUpdate) => {
      if (!userId || !settings) return
      const previous = settings
      setSettings({ ...settings, ...patch })
      setStatus('saving')
      const id = ++pending.current
      try {
        const saved = await updateMySettings(userId, patch)
        if (id === pending.current) {
          setSettings(saved)
          setStatus('saved')
        }
      } catch {
        if (id === pending.current) {
          setSettings(previous)
          setStatus('error')
        }
      }
    },
    [userId, settings],
  )

  return { settings, loadError, status, update }
}

/** Le mode fantôme est-il actif ? ('infinity' = jusqu'à ce que je le coupe). */
export function ghostActive(ghostUntil: string | null, now = Date.now()): boolean {
  if (!ghostUntil) return false
  if (ghostUntil === 'infinity') return true
  return new Date(ghostUntil).getTime() > now
}
