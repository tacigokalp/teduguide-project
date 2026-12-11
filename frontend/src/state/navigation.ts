/**
 * B-07: The app's navigation state machine (Project.md §12 B8, LLD Figure 4).
 *
 * The app is always in exactly ONE status, and only the actions listed in TRANSITIONS
 * can move it to another one. Anything else is ignored (the same state object is
 * returned, so React does not re-render).
 *
 *   IDLE ──SUBMIT_QUERY──► PROCESSING ──ROUTE_RECEIVED──► ROUTE_READY ──START_NAVIGATION──► NAVIGATING
 *                              │                                                         │   ▲   │
 *                        REQUEST_FAILED                                           OFF_ROUTE │ ROUTE_RECEIVED
 *                              ▼                                                         ▼   │   │
 *                            ERROR ──RETRY──► PROCESSING                            REROUTING ─┘   │
 *                                                                     NEXT_STEP on last step / ARRIVE
 *                                                                                                 ▼
 *                                                                                              ARRIVED
 * SUBMIT_QUERY works from every status ("new query issued" back-edge in the LLD),
 * and RESET always returns to IDLE.
 *
 * This file is pure TypeScript (no React), so it can be tested with a simple table.
 * Use it with:  const [state, dispatch] = useReducer(navigationReducer, initialNavigationState)
 */

export type NavStatus =
  | 'IDLE'
  | 'PROCESSING'
  | 'ROUTE_READY'
  | 'NAVIGATING'
  | 'ARRIVED'
  | 'REROUTING'
  | 'ERROR';

export type { Route, RouteStep } from '../api/types';
import type { Route } from '../api/types';

export interface NavError {
  code: string; // e.g. ROUTE_NOT_FOUND, NO_ACCESSIBLE_ROUTE, NETWORK
  message: string;
}

export interface NavigationState {
  status: NavStatus;
  query: string | null; // last text the user asked for (used by RETRY)
  route: Route | null;
  stepIndex: number; // current step while NAVIGATING / REROUTING
  error: NavError | null; // set in ERROR, or a warning when a reroute failed
}

export type NavigationAction =
  | { type: 'SUBMIT_QUERY'; text: string }
  | { type: 'ROUTE_RECEIVED'; route: Route }
  | { type: 'REQUEST_FAILED'; error: NavError }
  | { type: 'RETRY' }
  | { type: 'START_NAVIGATION' }
  | { type: 'NEXT_STEP' }
  | { type: 'OFF_ROUTE' }
  | { type: 'ARRIVE' }
  | { type: 'RESET' };

export type ActionType = NavigationAction['type'];

export const initialNavigationState: NavigationState = {
  status: 'IDLE',
  query: null,
  route: null,
  stepIndex: 0,
  error: null,
};

/**
 * Which action is allowed in which status, and where it leads.
 * This table IS the state diagram; the table test checks every cell of it.
 */
export const TRANSITIONS: Record<NavStatus, Partial<Record<ActionType, NavStatus>>> = {
  IDLE: { SUBMIT_QUERY: 'PROCESSING', RESET: 'IDLE' },
  PROCESSING: {
    SUBMIT_QUERY: 'PROCESSING',
    ROUTE_RECEIVED: 'ROUTE_READY',
    REQUEST_FAILED: 'ERROR',
    RESET: 'IDLE',
  },
  ROUTE_READY: { SUBMIT_QUERY: 'PROCESSING', START_NAVIGATION: 'NAVIGATING', RESET: 'IDLE' },
  NAVIGATING: {
    SUBMIT_QUERY: 'PROCESSING',
    NEXT_STEP: 'NAVIGATING', // becomes ARRIVED on the last step (see reducer)
    OFF_ROUTE: 'REROUTING',
    ARRIVE: 'ARRIVED',
    RESET: 'IDLE',
  },
  REROUTING: {
    SUBMIT_QUERY: 'PROCESSING',
    ROUTE_RECEIVED: 'NAVIGATING',
    REQUEST_FAILED: 'NAVIGATING', // keep guiding with the old route and show a warning
    ARRIVE: 'ARRIVED',
    RESET: 'IDLE',
  },
  ARRIVED: { SUBMIT_QUERY: 'PROCESSING', RESET: 'IDLE' },
  ERROR: { SUBMIT_QUERY: 'PROCESSING', RETRY: 'PROCESSING', RESET: 'IDLE' },
};

export function navigationReducer(state: NavigationState, action: NavigationAction): NavigationState {
  const next = TRANSITIONS[state.status][action.type];
  if (next === undefined) return state; // not allowed here: ignore
  if (action.type === 'RETRY' && !state.query) return state; // nothing to retry

  switch (action.type) {
    case 'SUBMIT_QUERY':
      return { ...initialNavigationState, status: next, query: action.text };
    case 'RETRY':
      return { ...state, status: next, error: null };
    case 'ROUTE_RECEIVED':
      return { ...state, status: next, route: action.route, stepIndex: 0, error: null };
    case 'REQUEST_FAILED':
      return { ...state, status: next, error: action.error };
    case 'START_NAVIGATION':
      return { ...state, status: next, stepIndex: 0 };
    case 'NEXT_STEP': {
      // The last step of a route is "You have arrived": moving onto it means we are there.
      const last = (state.route?.steps.length ?? 1) - 1;
      if (state.stepIndex + 1 >= last) return { ...state, status: 'ARRIVED', stepIndex: last };
      return { ...state, stepIndex: state.stepIndex + 1 };
    }
    case 'OFF_ROUTE':
    case 'ARRIVE':
      return { ...state, status: next };
    case 'RESET':
      return initialNavigationState;
  }
}
