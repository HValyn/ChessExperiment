import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  server: { host: true }, // listen on the LAN too (see docs/DEV.md)
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Chess Trainer',
        short_name: 'Chess',
        description: 'Offline chess training: play, analyse, review your Chess.com games.',
        theme_color: '#262421',
        background_color: '#262421',
        display: 'standalone',
        start_url: '.',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        // Precache the app shell, Stockfish (~1.8 MB wasm), Maia models (3 x 1.2 MB) and openings.
        globPatterns: ['**/*.{js,css,html,svg,wasm,txt,json,bin}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // Chess.com API calls are cross-origin and are not cached: sync is online-only by design.
      },
    }),
  ],
});
