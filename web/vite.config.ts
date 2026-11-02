import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Visible dans Paramètres : pour vérifier la version installée sur un téléphone.
const buildDate = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
}).format(new Date())
const commit = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7)

// https://vite.dev/config/
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(commit ? `${buildDate} · ${commit}` : buildDate),
  },
  plugins: [
    react(),
    VitePWA({
      // Service worker écrit à la main (src/sw.ts) : on y ajoutera la réception des push.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      // « prompt » : une nouvelle version ne recharge jamais la page d'elle-même
      // (un rechargement couperait un partage de position en cours).
      registerType: 'prompt',
      injectRegister: 'auto',
      includeAssets: ['apple-touch-icon-180x180.png', 'favicon-64x64.png'],
      manifest: {
        name: 'Findly',
        short_name: 'Findly',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#121110',
        background_color: '#121110',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,png,svg,webp,woff2}'],
      },
      devOptions: {
        // Service worker actif aussi avec `npm run dev`, pour tester l'installation et les push.
        enabled: true,
        type: 'module',
        navigateFallback: 'index.html',
      },
    }),
  ],
  css: {
    modules: {
      localsConvention: 'camelCaseOnly',
    },
  },
})
