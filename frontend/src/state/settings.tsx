/**
 * User settings kept on this device (KVKK notice: "Your choices on this device").
 * consent: 'unknown' until the Consent screen is answered; 'granted' allows QR camera / WiFi;
 * 'manual' = manual position only (no camera, no WiFi).
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type Consent = 'unknown' | 'granted' | 'manual';

export type MapView = 'simple' | '3d';
export const MAP_VIEWS: MapView[] = ['simple', '3d'];

export type MapTheme = 'blueprint' | 'light' | 'neon' | 'slate';
export const MAP_THEMES: MapTheme[] = ['blueprint', 'light', 'neon', 'slate'];

export interface Settings {
  consent: Consent;
  stepFree: boolean;
  voice: boolean;
  haptics: boolean;
  mapTheme: MapTheme;
  /** simple = the 491 prototype's map (default), 3d = extruded walls */
  mapView: MapView;
}

const KEY = 'tg.settings';
export const DEFAULT_SETTINGS: Settings = { consent: 'unknown', stepFree: false, voice: false, haptics: true, mapTheme: 'blueprint', mapView: 'simple' };

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
      if (!MAP_VIEWS.includes(s.mapView)) s.mapView = 'simple'; // the old "plan" view was removed
      return s;
    }
  } catch {
    // storage blocked or broken: use defaults
  }
  return DEFAULT_SETTINGS;
}

interface Ctx {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
}

export const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children, initial }: { children: ReactNode; initial?: Partial<Settings> }) {
  const [settings, setSettings] = useState<Settings>(() => ({ ...load(), ...initial }));
  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      // step-free users usually want spoken instructions too (Project.md B11)
      if (patch.stepFree === true && s.stepFree === false && patch.voice === undefined) next.voice = true;
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);
  const value = useMemo(() => ({ settings, update }), [settings, update]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside <SettingsProvider>');
  return ctx;
}

/** Settings if there is a provider (the map is also used alone in tests), else null. */
export function useOptionalSettings() {
  return useContext(SettingsContext);
}
