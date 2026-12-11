/**
 * NavigationContext (Project.md §12 B8): one place that holds the navigation state machine
 * (navigation.ts), the destination, the user's position, and the live-navigation loop (B-14).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '../api/client';
import type { Location, Position, Route } from '../api/types';
import type { Indexed } from '../nav/graph';
import {
  ManualProvider,
  NavGraphCache,
  QrAnchorProvider,
  SimulatedProvider,
  snapToGraph,
  WifiProvider,
  type PositioningProvider,
} from '../services/positioning';
import { loadLastRoute, saveLastRoute } from '../services/offline';
import { initialTracker, track, type Fix, type TrackerState } from './liveNavigation';
import { initialNavigationState, navigationReducer, type NavigationState } from './navigation';
import { useSettings } from './settings';

export type PositionSource = Fix['method'];

interface NavContext {
  state: NavigationState;
  destination: Location | null;
  position: Position | null;
  positionSource: PositionSource | null;
  accuracyM: number | null;
  /** Ask for a route to `loc`. Returns false if we do not know where the user is yet. */
  goTo: (loc: Location) => Promise<boolean>;
  start: () => void;
  next: () => void;
  arrive: () => void;
  reset: () => void;
  retry: () => void;
  useLastRoute: () => Promise<boolean>;
  setManualPosition: (p: Position) => void;
  scanQr: (payload: string) => Promise<void>;
  simulateWalk: (opts?: { intervalMs?: number; noiseM?: number }) => void;
  stopTracking: () => void;
}

const Ctx = createContext<NavContext | null>(null);

export function NavigationProvider({ children, building = 'D' }: { children: ReactNode; building?: string }) {
  const { settings } = useSettings();
  const [state, dispatch] = useReducer(navigationReducer, initialNavigationState);
  const [destination, setDestination] = useState<Location | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [positionSource, setPositionSource] = useState<PositionSource | null>(null);
  const [accuracyM, setAccuracyM] = useState<number | null>(null);

  const graph = useRef<Indexed | null>(null);
  const tracker = useRef<TrackerState>(initialTracker);
  const provider = useRef<PositioningProvider | null>(null);
  const manual = useRef(new ManualProvider());
  const qr = useRef(new QrAnchorProvider());
  const latest = useRef({ state, destination, position, stepFree: settings.stepFree });
  latest.current = { state, destination, position, stepFree: settings.stepFree };

  useEffect(() => {
    void NavGraphCache.get(building).then((g) => {
      graph.current = g;
    });
  }, [building]);

  const requestRoute = useCallback(async (from: Position, dest: Location) => {
    try {
      const r: Route = await api.route({ from, to: { locationId: dest.locationId }, accessible: latest.current.stepFree });
      dispatch({ type: 'ROUTE_RECEIVED', route: r });
      void saveLastRoute(r, dest);
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', String(e));
      dispatch({ type: 'REQUEST_FAILED', error: { code: err.code, message: err.message } });
    }
  }, []);

  const onFix = useCallback(
    (fix: Fix) => {
      const snapped = fix.method === 'qr' ? { position: fix.position } : snapToGraph(graph.current, fix.position);
      latest.current.position = snapped.position; // visible to goTo() right away, before the next render
      setPosition(snapped.position);
      setPositionSource(fix.method);
      setAccuracyM(fix.accuracyM);
      const { state: s, destination: dest } = latest.current;
      if ((s.status === 'NAVIGATING' || s.status === 'REROUTING') && s.route) {
        const res = track(tracker.current, { ...fix, position: snapped.position }, s.route, s.stepIndex);
        tracker.current = res.tracker;
        for (const ev of res.events) {
          if (ev === 'OFF_ROUTE' && dest && s.status === 'NAVIGATING') {
            dispatch({ type: 'OFF_ROUTE' });
            void requestRoute(snapped.position, dest);
          } else if (ev !== 'OFF_ROUTE') dispatch({ type: ev });
        }
      }
    },
    [requestRoute],
  );

  const switchProvider = useCallback(
    (p: PositioningProvider) => {
      provider.current?.stop();
      provider.current = p;
      p.start(onFix);
    },
    [onFix],
  );

  // Default provider: WiFi in the Android app (with consent), otherwise manual.
  useEffect(() => {
    if (settings.consent === 'granted' && WifiProvider.available()) {
      switchProvider(new WifiProvider(() => switchProvider(manual.current)));
    } else {
      switchProvider(manual.current);
    }
    return () => provider.current?.stop();
  }, [settings.consent, switchProvider]);

  const goTo = useCallback(
    async (loc: Location) => {
      setDestination(loc);
      dispatch({ type: 'SUBMIT_QUERY', text: loc.code });
      const from = latest.current.position;
      if (!from) return false;
      await requestRoute(from, loc);
      return true;
    },
    [requestRoute],
  );

  const value = useMemo<NavContext>(
    () => ({
      state,
      destination,
      position,
      positionSource,
      accuracyM,
      goTo,
      start: () => {
        tracker.current = initialTracker;
        dispatch({ type: 'START_NAVIGATION' });
      },
      next: () => dispatch({ type: 'NEXT_STEP' }),
      arrive: () => dispatch({ type: 'ARRIVE' }),
      reset: () => {
        if (provider.current instanceof SimulatedProvider) switchProvider(manual.current);
        setDestination(null);
        dispatch({ type: 'RESET' });
      },
      retry: () => {
        const { position: p, destination: d } = latest.current;
        dispatch({ type: 'RETRY' });
        if (p && d) void requestRoute(p, d);
      },
      useLastRoute: async () => {
        const saved = await loadLastRoute();
        if (!saved) return false;
        setDestination(saved.destination);
        dispatch({ type: 'SUBMIT_QUERY', text: saved.destination.code });
        dispatch({ type: 'ROUTE_RECEIVED', route: saved.route });
        return true;
      },
      setManualPosition: (p) => {
        if (provider.current !== manual.current) switchProvider(manual.current);
        manual.current.set(p);
      },
      scanQr: async (payload) => {
        // a QR scan is one fix, not a running provider: deliver it directly
        onFix(await qr.current.scan(payload));
      },
      simulateWalk: (opts) => {
        const r = latest.current.state.route;
        if (r) switchProvider(new SimulatedProvider(r, building, opts));
      },
      stopTracking: () => switchProvider(manual.current),
    }),
    [state, destination, position, positionSource, accuracyM, goTo, requestRoute, switchProvider, onFix, building],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNavigation() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useNavigation must be used inside <NavigationProvider>');
  return ctx;
}
