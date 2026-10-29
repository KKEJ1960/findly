import { useCallback, useEffect, useState } from 'react'

export type CompassStatus = 'needs-permission' | 'active' | 'denied' | 'unsupported' | 'waiting'

type IOSOrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number }
type OrientationCtor = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> }

/**
 * Cap du téléphone (0 = nord). iPhone : webkitCompassHeading, après
 * DeviceOrientationEvent.requestPermission() au toucher d'un bouton.
 * Android : événement deviceorientationabsolute (alpha), sans permission.
 */
export function useCompass() {
  const Ctor = typeof window !== 'undefined' ? (window.DeviceOrientationEvent as OrientationCtor | undefined) : undefined
  const needsPermission = typeof Ctor?.requestPermission === 'function'
  const [status, setStatus] = useState<CompassStatus>(!Ctor ? 'unsupported' : needsPermission ? 'needs-permission' : 'waiting')
  const [heading, setHeading] = useState<number | null>(null)

  useEffect(() => {
    if (status !== 'waiting' && status !== 'active') return
    const onOrientation = (event: Event) => {
      const e = event as IOSOrientationEvent
      if (typeof e.webkitCompassHeading === 'number') setHeading(e.webkitCompassHeading)
      else if (e.absolute && typeof e.alpha === 'number') setHeading((360 - e.alpha) % 360)
      else return
      setStatus('active')
    }
    window.addEventListener('deviceorientationabsolute', onOrientation)
    window.addEventListener('deviceorientation', onOrientation)
    // Aucun cap après 3 s (ordinateur, capteur absent) : boussole indisponible.
    const timer = setTimeout(() => setStatus((s) => (s === 'waiting' ? 'unsupported' : s)), 3000)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('deviceorientationabsolute', onOrientation)
      window.removeEventListener('deviceorientation', onOrientation)
    }
  }, [status])

  /** À appeler depuis un toucher (« Activer la boussole »). */
  const enable = useCallback(async () => {
    if (!Ctor?.requestPermission) return
    try {
      setStatus((await Ctor.requestPermission()) === 'granted' ? 'waiting' : 'denied')
    } catch {
      setStatus('denied')
    }
  }, [Ctor])

  return { status, heading, enable }
}
