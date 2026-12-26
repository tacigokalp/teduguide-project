/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * B-17 offline (FR-10): the service worker precaches the app, keeps floor plans
 * (StaleWhileRevalidate) and answers /route and /query from cache when the network
 * does not answer within 3 s (NetworkFirst). /admin is never cached.
 * In mock mode (`vite build --mode mock`) the PWA worker is off, because the mock API uses its own worker.
 */
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    VitePWA({
      disable: mode === 'test' || mode === 'mock',
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['floorplans/**/*.webp'],
      manifest: {
        name: 'TEDU Guide',
        short_name: 'TEDU Guide',
        description: 'Indoor navigation for TED University',
        theme_color: '#080b12',
        background_color: '#080b12',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        navigateFallbackDenylist: [/^\/admin/, /^\/api/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/floorplans/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'floorplans' },
          },
          {
            urlPattern: ({ url }) => /\/api\/v1\/admin/.test(url.pathname),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ url }) => /\/api\/v1\/(buildings|locations|people)/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'campus-data' },
          },
          {
            urlPattern: ({ url }) => /\/api\/v1\/(route|query)$/.test(url.pathname),
            handler: 'NetworkFirst',
            method: 'POST',
            options: { cacheName: 'routes', networkTimeoutSeconds: 3 },
          },
        ],
      },
    }),
  ],
  server: { port: 5173 },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    exclude: ['e2e/**', 'node_modules/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/main.tsx', 'src/mocks/browser.ts', 'src/vite-env.d.ts'],
      reporter: ['text-summary', 'json-summary'],
    },
  },
}));
