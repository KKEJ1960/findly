import type { User } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ensureSession, resetSession } from '../lib/auth'
import type { ProfileRow } from '../lib/database.types'
import { supabase } from '../lib/supabase'
import { SessionContext, type SessionState, type SessionValue } from './SessionContext'

const LOADING: SessionState = { status: 'loading', user: null, profile: null, error: null }

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err))
}

async function fetchProfile(userId: string): Promise<ProfileRow> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single()
  if (error) throw new Error(`Lecture du profil impossible : ${error.message}`)
  return data
}

/**
 * Garantit qu'un utilisateur est connecté (compte anonyme créé au premier
 * lancement) et charge son profil. Expose le tout via useSession().
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>(LOADING)
  const currentUserId = useRef<string | null>(null)

  const load = useCallback(async (user: User) => {
    currentUserId.current = user.id
    try {
      const profile = await fetchProfile(user.id)
      if (currentUserId.current === user.id) setState({ status: 'ready', user, profile, error: null })
    } catch (err) {
      if (currentUserId.current === user.id) setState({ status: 'error', user, profile: null, error: toError(err) })
    }
  }, [])

  const start = useCallback(async () => {
    try {
      await load(await ensureSession())
    } catch (err) {
      setState({ status: 'error', user: null, profile: null, error: toError(err) })
    }
  }, [load])

  useEffect(() => {
    void start()

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Pas d'appel Supabase directement dans ce callback (risque de blocage) : on diffère.
      setTimeout(() => {
        if (event === 'SIGNED_OUT') {
          // Après une déconnexion ou une suppression de compte : nouveau compte anonyme.
          currentUserId.current = null
          resetSession()
          setState(LOADING)
          void start()
        } else if (session && session.user.id !== currentUserId.current) {
          void load(session.user)
        } else if (session && (event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED')) {
          // Même compte, mis à jour (email lié, mot de passe ajouté…) : on garde le nouvel objet user.
          setState((prev) => (prev.status === 'ready' ? { ...prev, user: session.user } : prev))
        }
      }, 0)
    })
    return () => data.subscription.unsubscribe()
  }, [load, start])

  const refreshProfile = useCallback(async () => {
    if (state.user) await load(state.user)
  }, [load, state.user])

  const value = useMemo<SessionValue>(() => ({ ...state, refreshProfile }), [state, refreshProfile])

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}
