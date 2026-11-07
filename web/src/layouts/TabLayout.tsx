import { Outlet } from 'react-router'
import { BottomNav } from '../components/BottomNav'

/** Écrans principaux (Accueil, Amis, Lieux, Profil) : contenu + barre du bas. */
export function TabLayout() {
  return (
    <>
      <Outlet />
      <BottomNav />
    </>
  )
}
