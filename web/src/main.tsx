import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { initPwaUpdates } from './lib/pwaUpdate'
import { initStaleVersionReload } from './lib/chunkReload'
import { router } from './router'
import { RealtimeProvider } from './realtime/RealtimeProvider'
import { UnseenProvider } from './realtime/UnseenProvider'
import { SessionProvider } from './session/SessionProvider'
import './styles/tokens.css'
import './styles/global.css'

initPwaUpdates()
initStaleVersionReload()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider>
      <RealtimeProvider>
        <UnseenProvider>
          <RouterProvider router={router} />
        </UnseenProvider>
      </RealtimeProvider>
    </SessionProvider>
  </StrictMode>,
)
