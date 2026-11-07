// Pages rarement ouvertes : chargées en différé (morceaux séparés, mis en cache
// par le service worker), avec un skeleton pendant le chargement.
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react'
import { PageSkeleton } from './components/PageSkeleton'

const Settings = lazy(() => import('./pages/Settings'))
const FriendSettings = lazy(() => import('./pages/FriendSettings'))
const ProfileAvatar = lazy(() => import('./pages/ProfileAvatar'))
const Credits = lazy(() => import('./pages/Credits'))
const Places = lazy(() => import('./pages/places/Places'))
const PlantFlag = lazy(() => import('./pages/places/PlantFlag'))
const PlaceDetail = lazy(() => import('./pages/places/PlaceDetail'))
const PlaceGuide = lazy(() => import('./pages/places/PlaceGuide'))
const Badges = lazy(() => import('./pages/places/BadgesPage'))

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
export const PlacesPage = () => <Deferred page={Places} />
export const PlantFlagPage = () => <Deferred page={PlantFlag} />
export const PlaceDetailPage = () => <Deferred page={PlaceDetail} />
export const PlaceGuidePage = () => <Deferred page={PlaceGuide} />
export const BadgesPage = () => <Deferred page={Badges} />
