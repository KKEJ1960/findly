// Pages chargées en différé (morceaux séparés, mis en cache par le service worker),
// avec un skeleton pendant le chargement.
//
// Une fois le code d'une page chargé (préchargement au repos, ou première visite), elle
// s'affiche directement, sans passer par <Suspense> : React retarde volontairement
// (~300 ms) l'apparition d'un contenu « suspendu », même quand il est déjà prêt.
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react'
import { PageSkeleton } from './components/PageSkeleton'
import { registerPreload } from './preload'

type Entry = { ready: ComponentType | null; Lazy: LazyExoticComponent<ComponentType> }

function entry(factory: () => Promise<{ default: ComponentType }>): Entry {
  const e: Entry = {
    ready: null,
    Lazy: lazy(() => load()),
  }
  const load = () =>
    factory().then((module) => {
      e.ready = module.default
      return module
    })
  registerPreload(load)
  return e
}

function Deferred({ page }: { page: Entry }) {
  const { ready: Ready, Lazy } = page
  if (Ready) return <Ready />
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Lazy />
    </Suspense>
  )
}

// Dans l'ordre du préchargement : les plus utilisées d'abord.
const places = entry(() => import('./pages/places/Places'))
const placeDetail = entry(() => import('./pages/places/PlaceDetail'))
const placeGuide = entry(() => import('./pages/places/PlaceGuide'))
const plantFlag = entry(() => import('./pages/places/PlantFlag'))
const settings = entry(() => import('./pages/Settings'))
const badges = entry(() => import('./pages/places/BadgesPage'))
const friendSettings = entry(() => import('./pages/FriendSettings'))
const profileAvatar = entry(() => import('./pages/ProfileAvatar'))
const credits = entry(() => import('./pages/Credits'))
const sortir = entry(() => import('./pages/sortir/Sortir'))
const eventDetail = entry(() => import('./pages/sortir/EventDetail'))
const eventGuide = entry(() => import('./pages/sortir/EventGuide'))

export const PlacesPage = () => <Deferred page={places} />
export const PlaceDetailPage = () => <Deferred page={placeDetail} />
export const PlaceGuidePage = () => <Deferred page={placeGuide} />
export const PlantFlagPage = () => <Deferred page={plantFlag} />
export const SettingsPage = () => <Deferred page={settings} />
export const BadgesPage = () => <Deferred page={badges} />
export const FriendSettingsPage = () => <Deferred page={friendSettings} />
export const ProfileAvatarPage = () => <Deferred page={profileAvatar} />
export const CreditsPage = () => <Deferred page={credits} />
export const SortirPage = () => <Deferred page={sortir} />
export const EventDetailPage = () => <Deferred page={eventDetail} />
export const EventGuidePage = () => <Deferred page={eventGuide} />
