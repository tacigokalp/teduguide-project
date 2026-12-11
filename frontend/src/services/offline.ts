/**
 * B-17: Short offline support (FR-10, 30-90 s without network, e.g. in a stairwell).
 * The service worker (vite-plugin-pwa, see vite.config.ts) caches the app and the floor plans;
 * this file keeps the last route in IndexedDB and tells the UI when the network is gone.
 */
import { del, get, set } from 'idb-keyval';
import { useEffect, useState } from 'react';
import type { Location, Route } from '../api/types';

const KEY = 'tg.lastRoute';

export interface SavedRoute {
  route: Route;
  destination: Location;
  savedAt: string;
}

export async function saveLastRoute(route: Route, destination: Location) {
  try {
    await set(KEY, { route, destination, savedAt: new Date().toISOString() } satisfies SavedRoute);
  } catch {
    // IndexedDB unavailable (private mode): offline fallback just will not exist
  }
}

export async function loadLastRoute(): Promise<SavedRoute | null> {
  try {
    return ((await get(KEY)) as SavedRoute | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function clearLastRoute() {
  try {
    await del(KEY);
  } catch {
    // ignore
  }
}

export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
