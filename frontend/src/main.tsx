import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import './styles/index.css';
import './i18n';
import { Capacitor } from '@capacitor/core';
import { App } from './App';
import { note, watchErrors } from './lib/diag';

/**
 * Mock API (MSW) is used in `--mode mock` builds, when VITE_USE_MOCK=1, or in `pnpm dev` when no VITE_API_URL is set.
 * Once Area A's backend is live, set VITE_API_URL=https://<render-url>/api/v1 and the mock is off.
 */
const useMock =
  import.meta.env.MODE === 'mock' || import.meta.env.VITE_USE_MOCK === '1' || (import.meta.env.DEV && !import.meta.env.VITE_API_URL);

async function start() {
  watchErrors();
  note(`start: mock=${useMock} native=${Capacitor.isNativePlatform()}`);
  if (useMock) {
    // The Android app has no service worker for MSW, so the test data is answered inside fetch there (B-15).
    let workerStarted = false;
    if (!Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
      try {
        const { worker } = await import('./mocks/browser');
        await worker.start({ onUnhandledRequest: 'bypass', quiet: true });
        workerStarted = true;
      } catch (e) {
        console.warn('[TEDU Guide] mock service worker could not start, using the fetch mock', e);
      }
    }
    if (!workerStarted) {
      const { installFetchMock } = await import('./mocks/fetchMock');
      installFetchMock();
      note('fetch mock installed');
    }
  } else if ('serviceWorker' in navigator && import.meta.env.PROD && !Capacitor.isNativePlatform()) {
    // offline support (B-17): only on the website (the Android app already has its files on the phone),
    // and never together with the mock worker
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({ immediate: true });
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
