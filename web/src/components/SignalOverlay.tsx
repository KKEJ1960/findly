import { useEffect, useState } from 'react'
import type { SignalKind } from '../lib/sessionChannel'
import { ring } from '../lib/sound'
import styles from './SignalOverlay.module.css'

const FLASH_MS = 10_000
const RING_MS = 5_000

type Props = {
  signal: { kind: SignalKind; at: number } | null
  name: string
  /** Réglages de la personne qui REÇOIT (user_settings). */
  flashEnabled: boolean
  soundEnabled: boolean
}

/**
 * Chez l'ami : « Fais flasher son écran » (plein écran orange / crème qui clignote 10 s,
 * couleur fixe si les animations sont réduites) et « Fais sonner son téléphone » (5 s).
 */
export function SignalOverlay({ signal, name, flashEnabled, soundEnabled }: Props) {
  const [visible, setVisible] = useState<SignalKind | null>(null)

  useEffect(() => {
    if (!signal) return
    const show = signal.kind === 'flash' ? flashEnabled : true
    if (signal.kind === 'ring' && soundEnabled) ring(RING_MS)
    if (signal.kind === 'flash' && soundEnabled) ring(1200)
    if (!show) return
    setVisible(signal.kind)
    const timer = setTimeout(() => setVisible(null), signal.kind === 'flash' ? FLASH_MS : RING_MS)
    return () => clearTimeout(timer)
  }, [signal, flashEnabled, soundEnabled])

  if (!visible) return null
  if (visible === 'flash') {
    return (
      <button type="button" className={styles.flash} onClick={() => setVisible(null)} aria-label="Arrêter le flash">
        <span className={styles.flashText}>{name} te cherche ici !</span>
      </button>
    )
  }
  return (
    <button type="button" className={styles.ring} onClick={() => setVisible(null)}>
      <span className={styles.ringIcon} aria-hidden="true">
        🔔
      </span>
      <span>{soundEnabled ? `${name} fait sonner ton téléphone` : `${name} essaie de te faire sonner (son désactivé dans tes réglages)`}</span>
    </button>
  )
}
