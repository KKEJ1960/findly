import type { User } from '@supabase/supabase-js'
import { createContext } from 'react'
import type { ProfileRow } from '../lib/database.types'

export type SessionState =
  | { status: 'loading'; user: null; profile: null; error: null }
  | { status: 'ready'; user: User; profile: ProfileRow; error: null }
  | { status: 'error'; user: User | null; profile: null; error: Error }

export type SessionValue = SessionState & {
  /** Relit le profil (après un changement de nom, par exemple). */
  refreshProfile: () => Promise<void>
}

export const SessionContext = createContext<SessionValue | null>(null)
