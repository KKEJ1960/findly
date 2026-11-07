import { useEffect, useState } from 'react'
import type { AppConfigRow } from '../lib/database.types'
import { supabase } from '../lib/supabase'
import { CloseIcon } from './icons'
import styles from './NoticeBanner.module.css'

const dismissedKey = 'findly:notice-dismissed'

/** Message d'information envoyé depuis l'administration (maintenance, nouveauté…). */
export function NoticeBanner() {
  const [config, setConfig] = useState<Pick<AppConfigRow, 'notice_message' | 'notice_level' | 'updated_at'> | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(() => {
    try {
      return localStorage.getItem(dismissedKey)
    } catch {
      return null
    }
  })

  useEffect(() => {
    let alive = true
    const load = () =>
      supabase
        .from('app_config')
        .select('notice_message, notice_level, updated_at')
        .maybeSingle()
        .then(({ data }) => {
          if (alive && data) setConfig(data)
        })
    void load()
    const timer = setInterval(() => void load(), 10 * 60_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  if (!config?.notice_message || dismissed === config.updated_at) return null
  return (
    <div className={`${styles.banner} ${config.notice_level === 'warning' ? styles.warning : ''}`} role="status">
      <span className={styles.text}>{config.notice_message}</span>
      <button
        type="button"
        className={styles.close}
        aria-label="Masquer le message"
        onClick={() => {
          setDismissed(config.updated_at)
          try {
            localStorage.setItem(dismissedKey, config.updated_at)
          } catch {
            // ignoré
          }
        }}
      >
        <CloseIcon size={18} />
      </button>
    </div>
  )
}
