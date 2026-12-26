/**
 * S-07: talk to Area A's REAL backend for the endpoints it already has, keep the mock for the rest.
 *
 * Which endpoints are live is set with VITE_LIVE_ENDPOINTS (comma list), e.g. "health,search".
 * Live calls carry the X-TG-Live header; in hybrid mode (mock worker running) the worker lets those
 * through to the real server (see mocks/browser.ts) and answers everything else itself.
 * When Area A adds an endpoint, just add its name to VITE_LIVE_ENDPOINTS.
 *
 * The backend's shapes (docs/api-contract.md, backend/app/schemas/campus.py) differ a little from
 * the app's types, so live answers go through the small adapters below.
 */
import campus from '../data/campus.D.json';
import type { Health, Location, LocationType, QueryRequest, QueryResponse } from './types';

/** 'query' = the backend's POST /query (S-11), 'route' = POST /route (A-13, S-10). */
export type LiveEndpoint = 'health' | 'search' | 'query' | 'route' | 'nav-graph';
export const LIVE_HEADER = 'X-TG-Live';

export function parseLive(value: string | undefined): Set<LiveEndpoint> {
  return new Set(
    (value ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean) as LiveEndpoint[],
  );
}

export const LIVE = parseLive(import.meta.env.VITE_LIVE_ENDPOINTS as string | undefined);

/** backend/app/schemas/campus.py LocationOut */
export interface LiveLocation {
  locationId: number;
  code: string;
  name: string;
  type: string;
  building: string;
  floor: number;
  x: number | null;
  y: number | null;
  accessible: boolean;
}

/** The database only knows 8 location types (models.py); the app knows more. */
const LIVE_TYPE: Record<string, LocationType> = { amphi: 'amphitheatre', facility: 'other' };

const localByCode = new Map(campus.locations.map((l) => [l.code.toUpperCase(), l]));
const localById = new Map(campus.locations.map((l) => [l.locationId, l]));

/** The room code for one of the app's location ids (local ids are positive), or null. */
export function localCode(locationId: number): string | null {
  return localById.get(locationId)?.code ?? null;
}

/**
 * A room from the backend -> the app's Location.
 * Rooms we also have locally (same code, i.e. the real D-block seed, tools/export_seed.py) take the
 * local record: same id as the map and the walking graph, plus the Turkish name and exact type.
 * A room only the backend knows gets a NEGATIVE id, so it can never be confused with a local one;
 * api.location() fetches those from the backend.
 */
export function fromLiveLocation(raw: LiveLocation): Location {
  const local = localByCode.get(raw.code.toUpperCase());
  if (local) {
    return {
      locationId: local.locationId,
      code: local.code,
      name: local.name,
      nameTr: local.nameTr,
      type: local.type as LocationType,
      building: local.building,
      floor: local.floor,
      x: local.x,
      y: local.y,
      accessible: raw.accessible,
      openingHours: null,
    };
  }
  return {
    locationId: -raw.locationId,
    code: raw.code,
    name: raw.name,
    type: LIVE_TYPE[raw.type] ?? ((raw.type as LocationType) || 'other'),
    building: raw.building,
    floor: raw.floor,
    x: raw.x ?? 0,
    y: raw.y ?? 0,
    accessible: raw.accessible,
    openingHours: null,
  };
}

/** backend/app/nlp/validation.py ResultItem: one place in a /query answer. */
export interface LiveResult {
  locationId: number;
  code: string;
  name: string;
  floor: number;
}

/** backend/app/nlp/composer.py QueryResponse (S-11). */
export interface LiveQueryResponse {
  intent: QueryResponse['intent'];
  parsedBy: string;
  verified: boolean;
  answer: { text: string; textTr: string };
  results: LiveResult[];
  clarification: { question: string; questionTr: string; options: LiveResult[] } | null;
  route: QueryResponse['route'];
}

/** POST /query on the backend takes `origin` (where the user is) instead of `position`, and no rssi. */
export function toLiveQuery(body: QueryRequest) {
  const p = body.position;
  return {
    text: body.text,
    lang: body.lang,
    accessible: body.accessible,
    origin: p ? { buildingCode: p.buildingCode, floor: p.floor, x: p.x, y: p.y } : null,
  };
}

const fromLiveResult = (r: LiveResult): Location =>
  fromLiveLocation({ ...r, type: 'other', building: 'D', x: null, y: null, accessible: true });

/** The backend's /query answer -> the app's QueryResponse (S-12). */
export function fromLiveQuery(raw: LiveQueryResponse, latencyMs: number): QueryResponse {
  const results = raw.results.map(fromLiveResult);
  const parsedBy: QueryResponse['parsedBy'] = raw.parsedBy === 'fastpath' || raw.parsedBy === 'rules' ? raw.parsedBy : 'llm';
  return {
    intent: raw.intent,
    entities: { room: results.length === 1 ? results[0].code : null, person: null, facilityType: null, floor: null },
    parsedBy,
    verified: raw.verified,
    answer: raw.answer,
    results,
    clarification: raw.clarification ? { question: raw.clarification.question, options: raw.clarification.options.map((o) => o.code) } : null,
    route: raw.route,
    latencyMs,
  };
}

/** GET /health: the backend answers {status, version}; db/model come later (A-07). */
export function fromLiveHealth(raw: Partial<Health> & { status: string; version: string }): Health {
  return { status: 'ok', version: raw.version, db: raw.db ?? 'unknown', model: raw.model ?? 'missing' };
}
