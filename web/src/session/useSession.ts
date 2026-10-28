import { useContext } from 'react'
import { SessionContext, type SessionValue } from './SessionContext'

/** Utilisateur connecté (anonyme ou email) et son profil. À utiliser sous <SessionProvider>. */
export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession() doit être utilisé à l’intérieur de <SessionProvider>.')
  return value
}
