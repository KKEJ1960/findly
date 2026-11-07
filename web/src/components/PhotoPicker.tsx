import { useEffect, useRef, useState } from 'react'
import { PHOTO_ERROR_TEXT, PhotoError, preparePhoto } from '../lib/photos'
import ui from '../pages/ui.module.css'
import { CameraIcon, ImageIcon } from './icons'
import styles from './PhotoPicker.module.css'

type Props = {
  /** Fichier choisi (pas encore envoyé). */
  file: File | null
  onFile: (file: File | null) => void
  /** Photo déjà enregistrée (modification d'un lieu). */
  currentUrl?: string | null
  onRemoveCurrent?: () => void
}

/** Photo facultative : appareil photo ou galerie, aperçu, « Photo trop lourde (max 10 Mo) ». */
export function PhotoPicker({ file, onFile, currentUrl = null, onRemoveCurrent }: Props) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!file) {
      setPreview(null)
      return
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const pick = async (list: FileList | null) => {
    const chosen = list?.[0]
    if (!chosen) return
    setError(null)
    setBusy(true)
    try {
      onFile(await preparePhoto(chosen))
    } catch (err) {
      setError(PHOTO_ERROR_TEXT[err instanceof PhotoError ? err.code : 'unknown'])
    } finally {
      setBusy(false)
      if (cameraRef.current) cameraRef.current.value = ''
      if (galleryRef.current) galleryRef.current.value = ''
    }
  }

  const shown = preview ?? currentUrl

  return (
    <div className={styles.picker}>
      <span className={ui.label}>Photo (facultative)</span>
      {shown ? (
        <div className={styles.preview}>
          <img src={shown} alt="Photo du lieu" />
          <div className={styles.previewActions}>
            <button type="button" className={ui.secondary} onClick={() => galleryRef.current?.click()}>
              Changer
            </button>
            <button
              type="button"
              className={ui.secondary}
              onClick={() => {
                if (file) onFile(null)
                else onRemoveCurrent?.()
              }}
            >
              Retirer
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.buttons}>
          <button type="button" className={styles.choice} disabled={busy} onClick={() => cameraRef.current?.click()}>
            <CameraIcon size={26} /> Prendre une photo
          </button>
          <button type="button" className={styles.choice} disabled={busy} onClick={() => galleryRef.current?.click()}>
            <ImageIcon size={26} /> Choisir dans la galerie
          </button>
        </div>
      )}
      {busy && <p className={ui.muted}>Préparation de la photo…</p>}
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      <p className={styles.hint}>Envoyée en qualité d’origine (10 Mo max). Seuls toi et les amis à qui tu partages ce lieu la voient.</p>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void pick(e.target.files)} />
      <input ref={galleryRef} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files)} />
    </div>
  )
}
