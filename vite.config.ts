import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'brand/*.png'],
      manifest: {
        name: 'RANGE',
        short_name: 'RANGE',
        description: 'Personal operating system. Consume art without range.',
        theme_color: '#0B0B0C',
        background_color: '#0B0B0C',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Lets Instagram, TikTok, Pinterest and YouTube share links straight to RANGE on Android, and the gallery share
        // a screen recording. public/share-sw.js receives both.
        share_target: {
          action: '/share', method: 'POST', enctype: 'multipart/form-data',
          params: { title: 'share_title', text: 'share_text', url: 'share_url', files: [{ name: 'media', accept: ['video/*', 'audio/*', '.mp4', '.mov', '.webm', '.m4a', '.mp3'] }] },
        },
        shortcuts: [
          { name: 'Capture', url: '/#/capture', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Today', url: '/#/today', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Money', url: '/#/money', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,webp,woff2,svg}'],
        // Shows reminders that arrive with RANGE closed, and takes in what other apps share.
        importScripts: ['/push-sw.js', '/share-sw.js'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
})
