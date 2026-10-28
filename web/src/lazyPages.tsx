// Pages rarement ouvertes : chargées en différé (morceaux séparés, mis en cache
// par le service worker), avec un skeleton pendant le chargement.
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react'
import { PageSkeleton } from './components/PageSkeleton'

const Settings = lazy(() => import('./pages/Settings'))
const FriendSettings = lazy(() => import('./pages/FriendSettings'))
const ProfileAvatar = lazy(() => import('./pages/ProfileAvatar'))
const Credits = lazy(() => import('./pages/Credits'))

function Deferred({ page: Page }: { page: LazyExoticComponent<ComponentType> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Page />
    </Suspense>
  )
}

export const SettingsPage = () => <Deferred page={Settings} />
export const FriendSettingsPage = () => <Deferred page={FriendSettings} />
export const ProfileAvatarPage = () => <Deferred page={ProfileAvatar} />
export const CreditsPage = () => <Deferred page={Credits} />
