/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  /** "1" = use the mock API (MSW) instead of a real backend */
  readonly VITE_USE_MOCK?: string;
}
