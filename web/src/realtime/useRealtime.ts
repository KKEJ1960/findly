import { useContext } from 'react'
import { RealtimeContext, type RealtimeValue } from './RealtimeContext'

/** Données temps réel partagées (un seul canal, ouvert par RealtimeProvider). */
export function useRealtime(): RealtimeValue {
  const value = useContext(RealtimeContext)
  if (!value) throw new Error('useRealtime() doit être utilisé à l’intérieur de <RealtimeProvider>.')
  return value
}
