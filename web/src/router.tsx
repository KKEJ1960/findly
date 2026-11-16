import { createBrowserRouter, Navigate } from 'react-router'
import { RouteError } from './components/RouteError'
import { UpdateManager } from './components/UpdateManager'
import { TabLayout } from './layouts/TabLayout'
import { SeenTracker } from './components/SeenTracker'
import {
  BadgesPage,
  CreditsPage,
  FriendSettingsPage,
  PlaceDetailPage,
  PlaceGuidePage,
  PlacesPage,
  PlantFlagPage,
  ProfileAvatarPage,
  SettingsPage,
  SortirPage,
  EventDetailPage,
  EventGuidePage,
} from './lazyPages'
import AddFriend from './pages/AddFriend'
import Found from './pages/Found'
import FriendRequests from './pages/FriendRequests'
import Friends from './pages/Friends'
import Home from './pages/Home'
import InstallIOS from './pages/InstallIOS'
import Login from './pages/Login'
import Onboarding from './pages/Onboarding'
import Profile from './pages/Profile'
import Request from './pages/Request'
import Requests from './pages/Requests'
import Search from './pages/Search'
import { OnboardingGate } from './session/OnboardingGate'

// Les notifications push (Edge Function send-push) ouvrent `/demande/:sessionId`,
// `/recherche/:sessionId`, `/amis`, `/amis/demandes`, `/lieux/:placeId` et `/sortir/:eventId` : ces chemins doivent rester stables.
// Le lien d'invitation ouvre `/ajouter?u=<pseudo>&t=<jeton>`.
export const router = createBrowserRouter([
  {
    element: (
      <>
        <UpdateManager />
        <OnboardingGate />
        <SeenTracker />
      </>
    ),
    // Écran d'erreur Findly pour toute erreur de rendu (coupe aussi les partages de position).
    errorElement: <RouteError />,
    children: [
      {
        element: <TabLayout />,
        children: [
          { path: '/', element: <Home /> },
          { path: '/amis', element: <Friends /> },
          { path: '/lieux', element: <PlacesPage /> },
          { path: '/profil', element: <Profile /> },
        ],
      },
      { path: '/bienvenue', element: <Onboarding /> },
      { path: '/connexion', element: <Login /> },
      { path: '/amis/demandes', element: <FriendRequests /> },
      { path: '/ajouter', element: <AddFriend /> },
      { path: '/demandes', element: <Requests /> },
      { path: '/demande/:sessionId', element: <Request /> },
      { path: '/recherche/:sessionId', element: <Search /> },
      { path: '/retrouve/:sessionId', element: <Found /> },
      { path: '/parametres', element: <SettingsPage /> },
      { path: '/parametres/amis', element: <FriendSettingsPage /> },
      { path: '/profil/avatar', element: <ProfileAvatarPage /> },
      { path: '/credits', element: <CreditsPage /> },
      { path: '/lieux/planter', element: <PlantFlagPage /> },
      { path: '/trophees', element: <BadgesPage /> },
      { path: '/lieux/badges', element: <Navigate to="/trophees" replace /> },
      { path: '/lieux/:placeId', element: <PlaceDetailPage /> },
      { path: '/lieux/:placeId/modifier', element: <PlantFlagPage /> },
      { path: '/lieux/:placeId/y-aller', element: <PlaceGuidePage /> },
      { path: '/sortir', element: <SortirPage /> },
      { path: '/sortir/:eventId', element: <EventDetailPage /> },
      { path: '/sortir/:eventId/y-aller', element: <EventGuidePage /> },
      { path: '/installer-ios', element: <InstallIOS /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])
