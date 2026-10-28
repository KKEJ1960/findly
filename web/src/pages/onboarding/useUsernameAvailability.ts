import { useEffect, useState } from 'react'
import { isUsernameAvailable } from '../../lib/api'
import { suggestUsername, usernameError } from '../../lib/profile'

export type Availability =
  | { status: 'invalid'; message: string }
  | { status: 'checking' }
  | { status: 'available' }
  | { status: 'taken'; suggestion: string }
  | { status: 'error' }

const DEBOUNCE_MS = 400

/**
 * Vérifie en direct qu'un pseudo est libre, 400 ms après la dernière frappe.
 * Incrémenter `revision` force une nouvelle vérification du même pseudo
 * (ex. après un conflit au moment de l'enregistrement).
 */
export function useUsernameAvailability(username: string, revision = 0): Availability {
  const [result, setResult] = useState<{ key: string; availability: Availability } | null>(null)
  const formatError = usernameError(username)
  const key = `${revision}:${username}`

  useEffect(() => {
    if (formatError) return
    let cancelled = false
    const timer = setTimeout(async () => {
      let availability: Availability
      try {
        availability = (await isUsernameAvailable(username))
          ? { status: 'available' }
          : { status: 'taken', suggestion: suggestUsername(username) }
      } catch {
        availability = { status: 'error' }
      }
      if (!cancelled) setResult({ key, availability })
    }, DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [key, username, formatError])

  if (formatError) return { status: 'invalid', message: formatError }
  // Résultat d'une saisie précédente : on attend celui du pseudo actuel.
  if (!result || result.key !== key) return { status: 'checking' }
  return result.availability
}
