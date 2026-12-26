/** B-14 live navigation rules: smoothing, floor hysteresis, step advance, off-route, arrive. */
import { describe, expect, it } from 'vitest';
import type { Route } from '../api/types';
import { initialTracker, smooth, track, type Fix } from './liveNavigation';

const route: Route = {
  distanceM: 30,
  etaSec: 25,
  floorsInvolved: [0],
  accessible: false,
  steps: [
    { index: 0, type: 'walk', text: 'Walk 20 m', textTr: '', distanceM: 20, floor: 0, turn: null, polyline: [[0, 0], [20, 0]] },
    { index: 1, type: 'turn', text: 'Turn left and walk 10 m', textTr: '', distanceM: 10, floor: 0, turn: 'left', polyline: [[20, 0], [20, 10]] },
    { index: 2, type: 'arrive', text: 'Arrived', textTr: '', distanceM: 0, floor: 0, turn: null, polyline: [[20, 10]] },
  ],
};
const fix = (x: number, y: number, floor = 0): Fix => ({ position: { buildingCode: 'D', floor, x, y }, accuracyM: 3, method: 'simulated' });

describe('smooth', () => {
  it('uses the median of the last 3 fixes (one wild jump is ignored)', () => {
    let t = initialTracker;
    for (const x of [5, 6, 40]) t = smooth(t, fix(x, 0).position);
    expect(t.smoothed!.x).toBe(6);
  });

  it('changes floor only after 2 fixes agree', () => {
    let t = smooth(initialTracker, fix(0, 0, 0).position);
    t = smooth(t, fix(0, 0, 1).position);
    expect(t.floor).toBe(0);
    t = smooth(t, fix(0, 0, 1).position);
    expect(t.floor).toBe(1);
  });
});

describe('track', () => {
  it('goes to the next step when < 3 m from the end of the step', () => {
    expect(track(initialTracker, fix(10, 0), route, 0).events).toEqual([]);
    expect(track(initialTracker, fix(18, 0), route, 0).events).toEqual(['NEXT_STEP']);
  });

  it('reports ARRIVE near the destination', () => {
    expect(track(initialTracker, fix(20, 8), route, 1).events).toEqual(['ARRIVE']);
  });

  it('reports OFF_ROUTE only after 2 fixes more than 6 m away', () => {
    let r = track(initialTracker, fix(5, 0), route, 0);
    r = track(r.tracker, fix(5, 9), route, 0);
    r = track(r.tracker, fix(5, 9), route, 0);
    expect(r.events).toEqual([]); // median still close after the first far fix
    r = track(r.tracker, fix(5, 9), route, 0);
    expect(r.events).toEqual(['OFF_ROUTE']);
  });

  it('never reroutes because of steps alone (compass drift)', () => {
    let r = track(initialTracker, fix(5, 0), route, 0);
    for (let i = 0; i < 6; i++) {
      r = track(r.tracker, { ...fix(5, 9), fromSteps: true }, route, 0);
      expect(r.events).toEqual([]);
    }
  });

  it('reroutes when a scanned sticker is off the route and the next step agrees', () => {
    const qr = { ...fix(5, 9), method: 'qr' as const };
    let r = track(initialTracker, fix(5, 0), route, 0);
    r = track(r.tracker, { ...fix(5, 0), fromSteps: true }, route, 0);
    r = track(r.tracker, qr, route, 0);
    expect(r.events).toEqual([]);
    r = track(r.tracker, { ...qr, fromSteps: true }, route, 0);
    expect(r.events).toEqual(['OFF_ROUTE']);
  });
});
