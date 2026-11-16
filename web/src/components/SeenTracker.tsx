import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { useUnseen } from '../realtime/unseenContext'

/** J'ouvre une page : ses nouveautés deviennent vues (même si elles arrivent juste après le chargement). */
export function SeenTracker() {
  const { pathname } = useLocation()
  const { has, seen } = useUnseen()
  const pending = has(pathname)
  useEffect(() => {
    if (pending) seen(pathname)
  }, [pending, pathname, seen])
  return null
}
