import type { CapacitorConfig } from '@capacitor/cli';

/**
 * B-15: the Android app (Project.md §12 B15, §8).
 * The same React code as the website, wrapped by Capacitor so a native plugin can scan WiFi.
 * Build: `npm run build:android` (test data) or `npm run build:android:live` (needs VITE_API_URL).
 */
const config: CapacitorConfig = {
  appId: 'edu.tedu.guide',
  appName: 'TEDU Guide',
  webDir: 'dist-app',
  android: {
    // the page is served from https://localhost inside the app; the backend must allow that origin (CORS)
    allowMixedContent: false,
  },
};

export default config;
