/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  /** "1" = use the mock API (MSW) instead of a real backend */
  readonly VITE_USE_MOCK?: string;
  /** S-07 hybrid mode: endpoints already served by the real backend, e.g. "health,search" (src/api/live.ts) */
  readonly VITE_LIVE_ENDPOINTS?: string;
}
