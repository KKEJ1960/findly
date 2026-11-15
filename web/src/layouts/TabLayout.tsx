import { useEffect } from 'react'
import { Outlet } from 'react-router'
import { BottomNav } from '../components/BottomNav'
import { preloadTabs } from '../preload'

/** Écrans principaux (Accueil, Amis, Lieux, Profil) : contenu + barre du bas. */
export function TabLayout() {
  useEffect(preloadTabs, [])
  return (
    <>
      <Outlet />
      <BottomNav />
    </>
  )
}
