/**
 * UT-UI-005: Navigation reducer table.
 * For EVERY (status, action) pair: the reducer must end in the status the state diagram
 * says, or ignore the action (same object back) when the diagram has no such edge.
 * Run: pnpm vitest run src/state/navigation.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  initialNavigationState,
  navigationReducer,
  type NavigationAction,
  type NavigationState,
  type NavStatus,
  type Route,
} from './navigation';

const step = (index: number, type: Route['steps'][number]['type'], text: string, floor: number): Route['steps'][number] => ({
  index,
  type,
  text,
  textTr: text,
  distanceM: 0,
  floor,
  turn: null,
  polyline: [[0, 0]],
});
const route: Route = {
  distanceM: 42,
  etaSec: 70,
  floorsInvolved: [0, 2],
  accessible: false,
  steps: [step(0, 'walk', 'Walk 18 m', 0), step(1, 'stairs', 'Take the stairs up 2 floors', 0), step(2, 'arrive', 'You have arrived at D232', 2)],
};
const error = { code: 'ROUTE_NOT_FOUND', message: 'No route' };

const ALL_STATUSES: NavStatus[] = ['IDLE', 'PROCESSING', 'ROUTE_READY', 'NAVIGATING', 'ARRIVED', 'REROUTING', 'ERROR'];

const ACTIONS: Record<NavigationAction['type'], NavigationAction> = {
  SUBMIT_QUERY: { type: 'SUBMIT_QUERY', text: 'where is D232' },
  ROUTE_RECEIVED: { type: 'ROUTE_RECEIVED', route },
  REQUEST_FAILED: { type: 'REQUEST_FAILED', error },
  RETRY: { type: 'RETRY' },
  START_NAVIGATION: { type: 'START_NAVIGATION' },
  NEXT_STEP: { type: 'NEXT_STEP' },
  OFF_ROUTE: { type: 'OFF_ROUTE' },
  ARRIVE: { type: 'ARRIVE' },
  RESET: { type: 'RESET' },
};

/** A realistic state for each status (route present where it would be). */
function stateIn(status: NavStatus): NavigationState {
  const withRoute = ['ROUTE_READY', 'NAVIGATING', 'REROUTING', 'ARRIVED'].includes(status);
  return {
    status,
    query: status === 'IDLE' ? null : 'where is D232',
    route: withRoute ? route : null,
    stepIndex: 0,
    error: status === 'ERROR' ? error : null,
  };
}

// Expected next status. A missing entry = the action must be ignored.
const EXPECTED: Record<NavStatus, Partial<Record<NavigationAction['type'], NavStatus>>> = {
  IDLE: { SUBMIT_QUERY: 'PROCESSING', RESET: 'IDLE' },
  PROCESSING: { SUBMIT_QUERY: 'PROCESSING', ROUTE_RECEIVED: 'ROUTE_READY', REQUEST_FAILED: 'ERROR', RESET: 'IDLE' },
  ROUTE_READY: { SUBMIT_QUERY: 'PROCESSING', START_NAVIGATION: 'NAVIGATING', RESET: 'IDLE' },
  NAVIGATING: {
    SUBMIT_QUERY: 'PROCESSING',
    NEXT_STEP: 'NAVIGATING',
    OFF_ROUTE: 'REROUTING',
    ARRIVE: 'ARRIVED',
    RESET: 'IDLE',
  },
  REROUTING: {
    SUBMIT_QUERY: 'PROCESSING',
    ROUTE_RECEIVED: 'NAVIGATING',
    REQUEST_FAILED: 'NAVIGATING',
    ARRIVE: 'ARRIVED',
    RESET: 'IDLE',
  },
  ARRIVED: { SUBMIT_QUERY: 'PROCESSING', RESET: 'IDLE' },
  ERROR: { SUBMIT_QUERY: 'PROCESSING', RETRY: 'PROCESSING', RESET: 'IDLE' },
};

describe('navigationReducer: full transition table', () => {
  for (const status of ALL_STATUSES) {
    for (const [type, action] of Object.entries(ACTIONS)) {
      const expected = EXPECTED[status][type as NavigationAction['type']];
      it(`${status} + ${type} -> ${expected ?? '(ignored)'}`, () => {
        const before = stateIn(status);
        const after = navigationReducer(before, action);
        if (expected === undefined) {
          expect(after).toBe(before);
        } else {
          expect(after.status).toBe(expected);
        }
      });
    }
  }
});

describe('navigationReducer: details', () => {
  it('a new query clears the old route and error', () => {
    const s = navigationReducer(stateIn('ARRIVED'), ACTIONS.SUBMIT_QUERY);
    expect(s).toEqual({ ...initialNavigationState, status: 'PROCESSING', query: 'where is D232' });
  });

  it('NEXT_STEP walks through the steps; reaching the final "arrive" step means ARRIVED', () => {
    let s = stateIn('NAVIGATING');
    s = navigationReducer(s, ACTIONS.NEXT_STEP);
    expect([s.status, s.stepIndex]).toEqual(['NAVIGATING', 1]);
    s = navigationReducer(s, ACTIONS.NEXT_STEP);
    expect([s.status, s.stepIndex]).toEqual(['ARRIVED', 2]);
  });

  it('a new route after rerouting starts again at step 0', () => {
    const s = navigationReducer({ ...stateIn('REROUTING'), stepIndex: 2 }, ACTIONS.ROUTE_RECEIVED);
    expect([s.status, s.stepIndex]).toEqual(['NAVIGATING', 0]);
  });

  it('a failed reroute keeps the old route and shows the error', () => {
    const before = { ...stateIn('REROUTING'), stepIndex: 1 };
    const s = navigationReducer(before, ACTIONS.REQUEST_FAILED);
    expect([s.status, s.stepIndex, s.route, s.error]).toEqual(['NAVIGATING', 1, route, error]);
  });

  it('RETRY keeps the query and clears the error', () => {
    const s = navigationReducer(stateIn('ERROR'), ACTIONS.RETRY);
    expect([s.status, s.query, s.error]).toEqual(['PROCESSING', 'where is D232', null]);
  });

  it('RETRY with no query is ignored', () => {
    const before = { ...stateIn('ERROR'), query: null };
    expect(navigationReducer(before, ACTIONS.RETRY)).toBe(before);
  });

  it('RESET always gives the initial state', () => {
    for (const status of ALL_STATUSES) {
      expect(navigationReducer(stateIn(status), ACTIONS.RESET)).toEqual(initialNavigationState);
    }
  });
});
