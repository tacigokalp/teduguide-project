/**
 * Small helpers on the app's own D-block data (src/data, the same rooms the map shows):
 * type-ahead suggestions, "nearest restroom / café / …", and the arrival side (left / right).
 */
import type { Location, LocationType, Person, Position, Route } from '../api/types';
import campus from '../data/campus.D.json';
import navD from '../data/nav.D.json';
import type { NavGraph } from '../api/types';
import { dist, doorNodeFor, indexGraph, nearestNode, shortestPath, type Indexed } from '../nav/graph';
import { foldTr, normalizeRoomCode } from './text';

export const LOCATIONS: Location[] = campus.locations.map((l) => ({
  locationId: l.locationId,
  code: l.code,
  name: l.name,
  nameTr: l.nameTr,
  type: l.type as LocationType,
  building: l.building,
  floor: l.floor,
  x: l.x,
  y: l.y,
  accessible: l.accessible,
}));
export const PEOPLE: Person[] = campus.people.map((p) => ({ ...p }));
export const byCode = (code: string) => LOCATIONS.find((l) => l.code.toUpperCase() === code.toUpperCase()) ?? null;

// ---------------------------------------------------------------- suggestions while typing
export type Suggestion = { kind: 'place'; loc: Location } | { kind: 'person'; person: Person };

const HIDDEN: LocationType[] = ['technical', 'storage', 'reserved'];

export function suggestions(text: string, max = 6): Suggestion[] {
  const q = foldTr(text).trim();
  if (!q) return [];
  const compact = q.replace(/[\s.-]/g, '');
  const code = normalizeRoomCode(text);
  const scored: { s: Suggestion; score: number }[] = [];
  for (const loc of LOCATIONS) {
    if (HIDDEN.includes(loc.type)) continue;
    const c = loc.code.toLowerCase().replace(/[\s.-]/g, '');
    const words = foldTr(`${loc.name} ${loc.nameTr ?? ''}`).split(/\s+/);
    let score = 0;
    if (code && loc.code.toUpperCase() === code) score = 100;
    else if (c.startsWith(compact)) score = 80 - c.length;
    else if (words.some((w) => w.startsWith(q))) score = 40;
    else if (q.length >= 3 && foldTr(loc.name).includes(q)) score = 20;
    if (score) scored.push({ s: { kind: 'place', loc }, score });
  }
  for (const p of PEOPLE) {
    const words = foldTr(p.name).split(/\s+/);
    if (words.some((w) => w.startsWith(q))) scored.push({ s: { kind: 'person', person: p }, score: 60 });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.s);
}

// ---------------------------------------------------------------- nearest place of a kind
export const NEARBY: { key: string; types: LocationType[] }[] = [
  { key: 'wc', types: ['wc'] },
  { key: 'cafe', types: ['cafe', 'kitchenette'] },
  { key: 'library', types: ['library'] },
  { key: 'study', types: ['study', 'library'] },
  { key: 'prayer', types: ['prayer'] },
];

let graph: Indexed | null = null;
const g = () => (graph ??= indexGraph(navD as NavGraph));

/** Walking metres from a position to a room's door (floors cost 8 m each), or null if no way. */
export function walkingMetres(from: Position, loc: Location): number | null {
  const gi = g();
  const start = nearestNode(gi, from.floor, from.x, from.y, 15);
  const door = doorNodeFor(gi, loc.code) ?? nearestNode(gi, loc.floor, loc.x, loc.y, 15);
  if (!start || !door) return null;
  const path = shortestPath(gi, start.id, door.id);
  if (!path) return null;
  let m = dist(from, start);
  for (let i = 1; i < path.length; i++) {
    const a = gi.nodes.get(path[i - 1])!;
    const b = gi.nodes.get(path[i])!;
    m += a.floor === b.floor ? dist(a, b) : 8 * Math.abs(a.floor - b.floor);
  }
  return m;
}

/** The nearest place of these types: by walking distance from you, else the one on the lowest floor. */
export function nearestOfType(types: LocationType[], from: Position | null): { loc: Location; metres: number | null } | null {
  const candidates = LOCATIONS.filter((l) => types.includes(l.type));
  if (!candidates.length) return null;
  if (!from) {
    const loc = [...candidates].sort((a, b) => Math.abs(a.floor) - Math.abs(b.floor) || a.code.localeCompare(b.code))[0];
    return { loc, metres: null };
  }
  let best: { loc: Location; metres: number | null } | null = null;
  for (const loc of candidates) {
    const m = walkingMetres(from, loc);
    if (m !== null && (!best || best.metres === null || m < best.metres)) best = { loc, metres: m };
  }
  return best;
}

// ---------------------------------------------------------------- arrival side
/** Is the destination on your left, right or straight ahead when you reach the end of the route? */
export function arrivalSide(route: Route | null | undefined, dest: { x: number; y: number; floor: number } | null): 'left' | 'right' | 'ahead' | null {
  if (!route || !dest) return null;
  const pts: [number, number][] = [];
  for (const p of route.steps.filter((s) => s.floor === dest.floor).flatMap((s) => s.polyline)) {
    const q = pts[pts.length - 1];
    if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05) pts.push(p); // the arrive step repeats the last point
  }
  if (pts.length < 2) return null;
  // the last short bit is the step from the corridor into the door: judge from the corridor
  let last = pts.length - 1;
  if (last >= 2 && Math.hypot(pts[last][0] - pts[last - 1][0], pts[last][1] - pts[last - 1][1]) < 3.5) last -= 1;
  const end = pts[last];
  let prev: [number, number] | undefined;
  for (let i = last - 1; i >= 0; i--) {
    if (Math.hypot(pts[i][0] - end[0], pts[i][1] - end[1]) > 0.5) {
      prev = pts[i];
      break;
    }
  }
  if (!prev) return null;
  const ax = end[0] - prev[0];
  const ay = end[1] - prev[1];
  const bx = dest.x - end[0];
  const by = dest.y - end[1];
  if (Math.hypot(bx, by) < 0.4) return 'ahead';
  const cross = ax * by - ay * bx; // y points up: positive = counter-clockwise = left
  const dot = ax * bx + ay * by;
  const angle = Math.abs((Math.atan2(cross, dot) * 180) / Math.PI);
  if (angle < 30) return 'ahead';
  return cross > 0 ? 'left' : 'right';
}
