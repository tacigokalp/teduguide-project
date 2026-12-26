/**
 * B-14: Live navigation logic (Project.md §12 B10), pure functions so it can be unit tested.
 *
 * For every new position fix:
 *   1. smooth: median of the last 3 fixes; a floor change is accepted only after 2 fixes agree
 *   2. project the smoothed point onto the current step's line
 *   3. < ADVANCE_M from the end of the step            -> NEXT_STEP
 *      < ARRIVE_M from the destination                   -> ARRIVE
 *      > OFF_ROUTE_M from the route for 2 fixes in a row -> OFF_ROUTE (the app asks /route again)
 *
 * Step counting drifts with the compass, so steps alone never start an OFF_ROUTE: one of the two
 * fixes has to be a measured one (WiFi, QR or manual).
 */
import type { Position, Route } from '../api/types';
import { projectOnPolyline } from '../nav/graph';

export const ADVANCE_M = 3;
export const ARRIVE_M = 4;
export const OFF_ROUTE_M = 6;

export interface Fix {
  position: Position;
  accuracyM: number;
  method: 'wifi' | 'qr' | 'manual' | 'simulated';
  /** Moved by the step counter since the last measured fix (C-14). */
  fromSteps?: boolean;
}

export interface TrackerState {
  recent: Position[]; // last 3 accepted fixes on the current floor
  floor: number | null;
  pendingFloor: { floor: number; count: number } | null;
  offRouteCount: number;
  smoothed: Position | null;
}

export const initialTracker: TrackerState = { recent: [], floor: null, pendingFloor: null, offRouteCount: 0, smoothed: null };

export type TrackEvent = 'NEXT_STEP' | 'ARRIVE' | 'OFF_ROUTE';

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Step 1: smoothing and floor hysteresis. */
export function smooth(t: TrackerState, p: Position): TrackerState {
  if (t.floor === null || p.floor === t.floor) {
    const recent = [...(t.floor === null ? [] : t.recent), p].slice(-3);
    return {
      ...t,
      floor: p.floor,
      pendingFloor: null,
      recent,
      smoothed: { ...p, x: median(recent.map((r) => r.x)), y: median(recent.map((r) => r.y)) },
    };
  }
  // different floor: wait for a second fix that agrees
  const count = t.pendingFloor?.floor === p.floor ? t.pendingFloor.count + 1 : 1;
  if (count >= 2) return { ...t, floor: p.floor, pendingFloor: null, recent: [p], smoothed: p };
  return { ...t, pendingFloor: { floor: p.floor, count } };
}

/** Steps 2-3: decide what the new fix means for the route. */
export function track(t0: TrackerState, fix: Fix, route: Route, stepIndex: number): { tracker: TrackerState; events: TrackEvent[] } {
  // a scanned sticker or a picked point is exact: do not average it with older points
  const exact = !fix.fromSteps && (fix.method === 'qr' || fix.method === 'manual');
  const t = smooth(exact ? { ...t0, recent: [] } : t0, fix.position);
  const p = t.smoothed;
  const events: TrackEvent[] = [];
  if (!p) return { tracker: t, events };

  const last = route.steps[route.steps.length - 1];
  const dest = last.polyline[last.polyline.length - 1];
  if (p.floor === last.floor && Math.hypot(p.x - dest[0], p.y - dest[1]) < ARRIVE_M) {
    return { tracker: { ...t, offRouteCount: 0 }, events: ['ARRIVE'] };
  }

  // distance to the route on this floor (all walking steps of this floor)
  const sameFloor = route.steps.filter((s) => s.floor === p.floor && s.polyline.length > 1);
  if (sameFloor.length) {
    const d = Math.min(...sameFloor.map((s) => projectOnPolyline(p, s.polyline).distance));
    const counts = !fix.fromSteps || t.offRouteCount > 0;
    const off = d > OFF_ROUTE_M && counts ? t.offRouteCount + 1 : 0;
    if (off >= 2) return { tracker: { ...t, offRouteCount: 0 }, events: ['OFF_ROUTE'] };
    t.offRouteCount = off;
  }

  const step = route.steps[stepIndex];
  if (step && step.type !== 'arrive') {
    if (step.floor !== p.floor) {
      // already on the next floor after stairs/lift: catch up
      if (step.type === 'stairs' || step.type === 'elevator') events.push('NEXT_STEP');
    } else if (step.polyline.length > 1) {
      const pr = projectOnPolyline(p, step.polyline);
      if (pr.length - pr.along < ADVANCE_M && pr.distance <= OFF_ROUTE_M) events.push('NEXT_STEP');
    } else if (Math.hypot(p.x - step.polyline[0][0], p.y - step.polyline[0][1]) < ADVANCE_M) {
      events.push('NEXT_STEP');
    }
  }
  return { tracker: t, events };
}
