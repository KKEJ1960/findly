import { Navigate, Outlet, useLocation } from 'react-router'
import { AppFrame } from '../components/AppFrame'
import { IncomingSearchBanner } from '../components/IncomingSearchBanner'
import { InstallBanner } from '../components/InstallBanner'
import { NoticeBanner } from '../components/NoticeBanner'
import { SuspendedScreen } from '../components/SuspendedScreen'
import { ONBOARDING_ENABLED } from '../config'
import { useSession } from './useSession'

const ONBOARDING_PATH = '/bienvenue'

/**
 * Pages accessibles sans onboarding terminé : /connexion (compte existant) et
 * /installer-ios (proposée pendant l'onboarding). Plus d'accès invité aux
 * demandes : seuls les comptes complets peuvent être cherchés.
 */
function isOpenPath(pathname: string): boolean {
  return pathname === '/connexion' || pathname === '/installer-ios'
}

/**
 * - onboarded = false → /bienvenue (sauf pages ouvertes ci-dessus) ;
 * - onboarded = true et /bienvenue → /.
 */
export function OnboardingGate() {
  const session = useSession()
  const { pathname } = useLocation()

  if (!ONBOARDING_ENABLED) return <Outlet />

  // Pendant le chargement du profil, ne rien afficher plutôt qu'un écran qui serait aussitôt quitté.
  if (session.status === 'loading') return null
  if (session.status !== 'ready') {
    return (
      <AppFrame withNav={false}>
        <Outlet />
      </AppFrame>
    )
  }

  // Compte suspendu par l'administration (après des signalements validés).
  if (session.profile.suspended_at) {
    return (
      <AppFrame withNav={false}>
        <SuspendedScreen reason={session.profile.suspended_reason ?? null} />
      </AppFrame>
    )
  }

  const onOnboarding = pathname === ONBOARDING_PATH
  if (!session.profile.onboarded && !onOnboarding && !isOpenPath(pathname)) {
    return <Navigate to={ONBOARDING_PATH} replace />
  }
  if (session.profile.onboarded && onOnboarding) {
    return <Navigate to="/" replace />
  }
  // Barre latérale (tablette, ordinateur) sur les pages de l'app ; écran partagé pour l'onboarding et la connexion.
  const withNav = session.profile.onboarded && !onOnboarding && pathname !== '/connexion'
  return (
    <AppFrame withNav={withNav}>
      {session.profile.onboarded && <NoticeBanner />}
      {session.profile.onboarded && <InstallBanner />}
      {session.profile.onboarded && <IncomingSearchBanner />}
      <Outlet />
    </AppFrame>
  )
}
