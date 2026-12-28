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
} from '../services/positioning';
import { asProvider, PositionManager } from '../services/positioning/PositionManager';
import { MotionTracker } from '../services/positioning/MotionTracker';
import { PositionFilter } from '../services/positioning/PositionFilter';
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
  /** The room the user picked as the start (room list), shown as the route's start. null for WiFi, QR or a map tap. */
  startRoom: string | null;
  /** Ask for a route to `loc`. Returns false if we do not know where the user is yet. */
  goTo: (loc: Location) => Promise<boolean>;
  start: () => void;
  next: () => void;
  arrive: () => void;
  reset: () => void;
  retry: () => void;
  useLastRoute: () => Promise<boolean>;
  setManualPosition: (p: Position, roomCode?: string) => void;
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
  const [startRoom, setStartRoom] = useState<string | null>(null);

  const graph = useRef<Indexed | null>(null);
  const tracker = useRef<TrackerState>(initialTracker);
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

  // C-14: one estimate that steps move and fixes correct
  const [filter] = useState(() => new PositionFilter());

  const show = useCallback(
    (fix: Fix) => {
      // a scanned sticker is shown where it is; once the user walks on, keep the dot on the corridors
      const raw = fix.method === 'qr' && !fix.fromSteps;
      const snapped = raw ? { position: fix.position } : snapToGraph(graph.current, fix.position);
      latest.current.position = snapped.position; // visible to goTo() right away, before the next render
      setPosition(snapped.position);
      setPositionSource(fix.method);
      setAccuracyM(fix.accuracyM);
      const { state: s, destination: dest } = latest.current;
      // a new WiFi fix before navigating means the user is somewhere else now: forget the picked room
      if (fix.method === 'wifi' && s.status !== 'NAVIGATING' && s.status !== 'REROUTING') setStartRoom(null);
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

  const onFix = useCallback(
    // a simulated walk is shown as it is
    (fix: Fix) => show(fix.method === 'simulated' ? fix : filter.update(fix)),
    [filter, show],
  );

  // C-14: between fixes, move the dot by steps + compass. Sensors run only while navigating.
  const navigating = state.status === 'NAVIGATING' || state.status === 'REROUTING';
  const lastMethod = useRef(positionSource);
  lastMethod.current = positionSource;
  useEffect(() => {
    if (!navigating || !MotionTracker.available()) return;
    return MotionTracker.start((heading, steps) => {
      const method = lastMethod.current;
      if (!method || method === 'simulated') return;
      const position = filter.predict(heading, steps);
      if (position) show({ position, accuracyM: filter.accuracyM, method, fromSteps: true });
    });
  }, [navigating, filter, show]);

  // C-08: WiFi (Android app, with consent), then QR, then manual (see PositionManager)
  const consent = useRef(settings.consent);
  consent.current = settings.consent;
  const onFixRef = useRef(onFix);
  onFixRef.current = onFix;
  const isNavigating = useRef(false);
  isNavigating.current = state.status === 'NAVIGATING' || state.status === 'REROUTING';
  const [positioning] = useState(() => {
    const manual = new ManualProvider();
    const canUseWifi = () => consent.current === 'granted' && WifiProvider.available();
    return new PositionManager(
      [
        asProvider(
          'wifi',
          (onError) => new WifiProvider(onError, () => isNavigating.current),
          canUseWifi,
        ),
        // never scanned itself: scanQr() below hands the fix over, so it arrives once
        // it is only the stand-in for a failed WiFi: without WiFi (website) we start on manual
        asProvider('qr', () => new QrAnchorProvider(), canUseWifi),
        asProvider('manual', () => manual),
      ],
      (fix) => onFixRef.current(fix),
    );
  });

  useEffect(() => {
    positioning.start();
    return () => positioning.stop();
  }, [settings.consent, positioning]);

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
      startRoom,
      goTo,
      start: () => {
        tracker.current = initialTracker;
        dispatch({ type: 'START_NAVIGATION' });
      },
      next: () => dispatch({ type: 'NEXT_STEP' }),
      arrive: () => dispatch({ type: 'ARRIVE' }),
      reset: () => {
        if (positioning.active === 'simulated') positioning.use('manual');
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
      setManualPosition: (p, roomCode) => {
        setStartRoom(roomCode ?? null);
        positioning.selectPoint(p);
      },
      scanQr: async (payload) => {
        // a QR scan is one fix, not a running provider: deliver it directly
        setStartRoom(null);
        positioning.accept(await qr.current.scan(payload));
      },
      simulateWalk: (opts) => {
        const r = latest.current.state.route;
        if (r) positioning.run(asProvider('simulated', () => new SimulatedProvider(r, building, opts)));
      },
      stopTracking: () => positioning.use('manual'),
    }),
    [state, destination, position, positionSource, accuracyM, startRoom, goTo, requestRoute, positioning, building],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNavigation() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useNavigation must be used inside <NavigationProvider>');
  return ctx;
}
