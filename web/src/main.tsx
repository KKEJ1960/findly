import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { initPwaUpdates } from './lib/pwaUpdate'
import { router } from './router'
import { RealtimeProvider } from './realtime/RealtimeProvider'
import { SessionProvider } from './session/SessionProvider'
import './styles/tokens.css'
import './styles/global.css'

initPwaUpdates()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider>
      <RealtimeProvider>
        <RouterProvider router={router} />
      </RealtimeProvider>
    </SessionProvider>
  </StrictMode>,
)
