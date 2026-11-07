import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Findly Admin : application séparée, installable (PWA), réservée à l'administrateur.
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon-180x180.png', 'favicon-64x64.png', 'mascotte.webp'],
      manifest: {
        name: 'Findly Admin',
        short_name: 'Findly Admin',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#121110',
        background_color: '#121110',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,webp,svg}'],
        // Les réponses de l'API d'administration ne sont jamais mises en cache.
        navigateFallbackDenylist: [/^\/functions\//],
      },
    }),
  ],
  css: { modules: { localsConvention: 'camelCaseOnly' } },
})
