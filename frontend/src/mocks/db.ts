/**
 * In-memory "database" behind the mock API (B-05).
 * Uses the REAL D-block rooms from the official PDFs (src/data/campus.D.json, made by
 * tools/build_web_data.py) and the DRAFT walking graph (src/data/nav.D.json, tools/draft_graph.py).
 * It mimics Area A's behaviour so screens can be built before the backend exists.
 */
import campus from '../data/campus.D.json';
import navD from '../data/nav.D.json';
import type {
  AuditEntry,
  Floor,
  Location,
  LocationType,
  NavGraph,
  Person,
  QueryRequest,
  QueryResponse,
  Route,
} from '../api/types';
import { findRoomCode, foldTr } from '../lib/text';
import { doorNodeFor, indexGraph, nearestNode, routeFromPath, shortestPath, type Indexed } from '../nav/graph';

type CampusLocation = (typeof campus.locations)[number];

function toLocation(l: CampusLocation): Location {
  return {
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
    openingHours: null,
  };
}

export interface MockDb {
  locations: Map<number, Location>;
  people: Map<number, Person>;
  graph: NavGraph;
  index: Indexed;
  audit: AuditEntry[];
  nextId: number;
  admins: Record<string, string>;
  tokens: Map<string, { user: string; refresh: string }>;
}

export function createDb(): MockDb {
  const locations = new Map(campus.locations.map((l) => [l.locationId, toLocation(l)]));
  const people = new Map<number, Person>(campus.people.map((p) => [p.personId, { ...p }]));
  const graph = structuredClone(navD) as NavGraph;
  return {
    locations,
    people,
    graph,
    index: indexGraph(graph),
    audit: [],
    nextId: Math.max(...locations.keys()) + 1,
    admins: { admin: 'admin123' }, // mock only
    tokens: new Map(),
  };
}

export const floors: Floor[] = campus.floors.map((f) => {
  const [[yMin, xMin], [yMax, xMax]] = f.bounds as [[number, number], [number, number]];
  return {
    floor: f.floor,
    label: f.label,
    svgUrl: f.imageUrl,
    widthM: Math.round((xMax - xMin) * 10) / 10,
    heightM: Math.round((yMax - yMin) * 10) / 10,
    bounds: [
      [yMin, xMin],
      [yMax, xMax],
    ],
    aligned: f.aligned,
  };
});

function occupantsOf(db: MockDb, loc: Location) {
  return [...db.people.values()]
    .filter((p) => p.locationId === loc.locationId)
    .map((p) => ({ personId: p.personId, name: p.name, title: p.title }));
}

export function withOccupants(db: MockDb, loc: Location): Location {
  return { ...loc, occupants: occupantsOf(db, loc) };
}

const FILLER = /\b(where is|where's|find|take me to|show me|how do i get to|go to|nerede|nerde|nasil giderim|git|goster|bul|odasi|hocanin|hoca|prof|dr)\b/g;

function searchText(db: MockDb, loc: Location) {
  const occ = occupantsOf(db, loc)
    .map((o) => o.name)
    .join(' ');
  return foldTr(`${loc.code} ${loc.name} ${loc.nameTr ?? ''} ${loc.type} ${occ}`);
}

/** Search like Area A's A6: exact code first, then whole-word matches (never substrings like "ar" in "library"). */
export function search(db: MockDb, text: string, limit = 10): { locations: Location[]; people: Person[] } {
  const code = findRoomCode(text);
  if (code) {
    const hit = [...db.locations.values()].find((l) => l.code.toUpperCase() === code);
    if (hit) return { locations: [{ ...withOccupants(db, hit), score: 1 }], people: [] };
  }
  const q = foldTr(text).replace(FILLER, ' ').split(/\s+/).filter((w) => w.length > 1);
  if (!q.length) return { locations: [], people: [] };
  const scored: { loc: Location; score: number }[] = [];
  for (const loc of db.locations.values()) {
    const words = searchText(db, loc).split(' ');
    const hits = q.filter((w) => words.some((x) => x === w || (w.length >= 4 && x.startsWith(w)))).length;
    if (hits) scored.push({ loc, score: hits / q.length });
  }
  scored.sort((a, b) => b.score - a.score || a.loc.code.localeCompare(b.loc.code));
  const people = [...db.people.values()].filter((p) => {
    const words = foldTr(`${p.name} ${p.department ?? ''}`).split(' ');
    return q.some((w) => words.includes(w));
  });
  return {
    locations: scored.slice(0, limit).map((s) => ({ ...withOccupants(db, s.loc), score: Math.round(s.score * 100) / 100 })),
    people,
  };
}

export function query(db: MockDb, req: QueryRequest): QueryResponse {
  const t0 = performance.now();
  const code = findRoomCode(req.text);
  const { locations, people } = search(db, req.text);
  const folded = foldTr(req.text);
  const intent: QueryResponse['intent'] = /\b(kacta|hours|open|acik)\b/.test(folded)
    ? 'query_hours'
    : people.length && !locations.length
      ? 'find_person'
      : /\b(take me|git|route|nasil)\b/.test(folded)
        ? 'navigate'
        : locations.length || people.length
          ? 'locate'
          : 'unknown';
  const clarification =
    locations.length > 1 && (locations[0].score ?? 0) === (locations[1].score ?? 0) && !code
      ? { question: 'Which one do you mean?', options: locations.slice(0, 3).map((l) => l.code) }
      : null;
  return {
    intent,
    entities: { room: code ?? locations[0]?.code ?? null, person: people[0]?.name ?? null, facilityType: null, floor: null },
    parsedBy: code ? 'fastpath' : 'rules',
    verified: locations.length > 0 || people.length > 0,
    results: locations,
    people,
    clarification,
    route: null,
    latencyMs: Math.round(performance.now() - t0),
  };
}

export class RouteError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function route(
  db: MockDb,
  from: { buildingCode: string; floor: number; x: number; y: number } | { locationId: number },
  toId: number,
  accessible: boolean,
): Route {
  const dest = db.locations.get(toId);
  if (!dest) throw new RouteError(404, 'LOCATION_NOT_FOUND', 'Destination not found');
  const goal = doorNodeFor(db.index, dest.code);
  if (!goal) throw new RouteError(404, 'ROUTE_NOT_FOUND', `No walking graph for ${dest.code} yet`);
  let start;
  if ('locationId' in from) {
    const src = db.locations.get(from.locationId);
    start = src ? doorNodeFor(db.index, src.code) : null;
  } else {
    start = nearestNode(db.index, from.floor, from.x, from.y, 10);
    if (!start) throw new RouteError(422, 'POSITION_OFF_GRAPH', 'Your position is too far from any corridor');
  }
  if (!start) throw new RouteError(404, 'ROUTE_NOT_FOUND', 'Start not on the walking graph');
  const path = shortestPath(db.index, start.id, goal.id, accessible);
  if (!path) {
    if (accessible && shortestPath(db.index, start.id, goal.id, false)) {
      throw new RouteError(409, 'NO_ACCESSIBLE_ROUTE', 'There is no step-free route to this place');
    }
    throw new RouteError(404, 'ROUTE_NOT_FOUND', 'No route found');
  }
  return routeFromPath(db.index, path, dest.code, accessible);
}

export function addAudit(db: MockDb, a: Omit<AuditEntry, 'id' | 'performedAt'>) {
  db.audit.unshift({ ...a, id: db.audit.length + 1, performedAt: new Date().toISOString() });
}
