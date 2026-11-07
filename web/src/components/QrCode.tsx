import QRCode from 'qrcode'
import { useEffect, useState } from 'react'

/** QR code d'une adresse (aux couleurs de Findly), généré dans le navigateur. */
export function QrCode({ url, size = 160, label }: { url: string; size?: number; label: string }) {
  const [image, setImage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(url, { margin: 1, width: size * 2, color: { dark: '#121110', light: '#F7F2EA' } })
      .then((data) => !cancelled && setImage(data))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [url, size])

  if (!image) return <span style={{ display: 'block', width: size, height: size }} aria-hidden="true" />
  return <img src={image} alt={label} width={size} height={size} style={{ borderRadius: 12 }} />
}
