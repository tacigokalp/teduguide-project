/**
 * Small fetch-based API client (B-05 / Project.md §12 B7).
 * - base URL from VITE_API_URL (default: same origin /api/v1)
 * - 8 s timeout, one retry for GET
 * - errors become ApiError with the contract's error code
 * - admin token kept IN MEMORY only (never localStorage), refreshed once on 401
 */
import type {
  AdminTokens,
  ApiErrorBody,
  AuditEntry,
  Building,
  Floor,
  Health,
  Location,
  NavGraph,
  Person,
  PositionRequest,
  PositionResponse,
  QueryRequest,
  QueryResponse,
  Route,
  RouteRequest,
} from './types';
import { findRoomCode } from '../lib/text';
import { fromLiveHealth, fromLiveLocation, fromLiveQuery, LIVE, LIVE_HEADER, localCode, toLiveQuery, type LiveLocation, type LiveQueryResponse } from './live';

// `||`, not `??`: CI passes VITE_API_URL as an empty string when the variable is not set (Android APK build)
export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/$/, '') || '/api/v1';
const TIMEOUT_MS = 8000;

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// ---- admin token, memory only ----
let tokens: AdminTokens | null = null;
export const adminSession = {
  get isLoggedIn() {
    return tokens !== null;
  },
  set(t: AdminTokens | null) {
    tokens = t;
  },
};

async function rawRequest<T>(method: string, path: string, body?: unknown, auth = false, live = false): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const headers: Record<string, string> = { Accept: 'application/json' };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  if (auth && tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;
  if (live) headers[LIVE_HEADER] = '1'; // hybrid mode: the mock worker lets this through to the real backend
  try {
    const res = await fetch(`${API_BASE}${path}`, { method, headers, body: payload, signal: ctrl.signal });
    if (res.status === 204) return undefined as T;
    const json = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      const err = (json as ApiErrorBody | null)?.error;
      throw new ApiError(res.status, err?.code ?? `HTTP_${res.status}`, err?.message ?? res.statusText, err?.details);
    }
    if (json === null) {
      throw new ApiError(res.status, 'INVALID_RESPONSE', 'Unexpected response from the server.');
    }
    return json as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const aborted = e instanceof DOMException && e.name === 'AbortError';
    throw new ApiError(0, aborted ? 'TIMEOUT' : 'NETWORK', aborted ? 'The server took too long to answer.' : 'No connection to the server.');
  } finally {
    clearTimeout(timer);
  }
}

async function request<T>(method: string, path: string, body?: unknown, auth = false, live = false): Promise<T> {
  try {
    return await rawRequest<T>(method, path, body, auth, live);
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    // one retry for GET on network/timeout/5xx
    if (method === 'GET' && (e.status === 0 || e.status >= 500)) return rawRequest<T>(method, path, body, auth, live);
    // admin: refresh the access token once on 401
    if (auth && e.status === 401 && tokens) {
      try {
        tokens = await rawRequest<AdminTokens>('POST', '/admin/refresh', { refreshToken: tokens.refreshToken });
      } catch {
        tokens = null;
        throw e;
      }
      return rawRequest<T>(method, path, body, auth);
    }
    throw e;
  }
}

const q = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : '';
};

function liveSearch(text: string, opts: { type?: string; building?: string; limit?: number }) {
  return request<LiveLocation[]>('GET', `/locations/search${q({ q: text, ...opts })}`, undefined, false, true).then((rows) =>
    rows.map(fromLiveLocation),
  );
}

// ---- S-10: POST /route on the real backend ----
// The app's location ids are its own (campus data); the backend has database ids. Rooms are
// matched by their code (D232), looked up once with the backend's search and then remembered.
const backendIds = new Map<string, number>();

export async function backendLocationId(locationId: number): Promise<number> {
  if (locationId < 0) return -locationId; // a room only the backend knows (see fromLiveLocation)
  const code = localCode(locationId);
  if (!code) throw new ApiError(404, 'LOCATION_NOT_FOUND', 'This room is not on the map.');
  const key = code.toUpperCase();
  const known = backendIds.get(key);
  if (known !== undefined) return known;
  const rows = await request<LiveLocation[]>('GET', `/locations/search${q({ q: code, limit: 10 })}`, undefined, false, true);
  const hit = rows.find((r) => r.code.toUpperCase() === key);
  if (!hit) throw new ApiError(404, 'LOCATION_NOT_FOUND', `${code} is not in the database yet.`);
  backendIds.set(key, hit.locationId);
  return hit.locationId;
}

/** RouteRequest in the backend's exact shape: it refuses unknown fields (extra="forbid"). */
export async function toBackendRoute(body: RouteRequest): Promise<RouteRequest> {
  const from =
    'locationId' in body.from
      ? { locationId: await backendLocationId(body.from.locationId) }
      : { buildingCode: body.from.buildingCode, floor: body.from.floor, x: body.from.x, y: body.from.y };
  return { from, to: { locationId: await backendLocationId(body.to.locationId) }, accessible: body.accessible };
}

export const api = {
  health: () =>
    LIVE.has('health')
      ? request<Parameters<typeof fromLiveHealth>[0]>('GET', '/health', undefined, false, true).then(fromLiveHealth)
      : request<Health>('GET', '/health'),
  query: async (body: QueryRequest) => {
    if (LIVE.has('query')) {
      const t0 = performance.now();
      const raw = await request<LiveQueryResponse>('POST', '/query', toLiveQuery(body), false, true);
      return fromLiveQuery(raw, Math.round(performance.now() - t0));
    }
    const res = await request<QueryResponse>('POST', '/query', body);
    // Until the backend has POST /query (S-11): understand the sentence locally, but take the
    // rooms from the backend's real search (S-07).
    if (LIVE.has('search')) {
      const text = findRoomCode(body.text) ?? body.text; // a code in the sentence, else the student's own words
      const live = await liveSearch(text, { limit: 10 }).catch(() => null);
      if (live) return { ...res, results: live, verified: live.length > 0 || (res.people?.length ?? 0) > 0 };
    }
    return res;
  },
  search: (text: string, opts: { type?: string; building?: string; limit?: number } = {}) =>
    LIVE.has('search') ? liveSearch(text, opts) : request<Location[]>('GET', `/locations/search${q({ q: text, ...opts })}`),
  location: (id: number) =>
    id < 0 // a room only the backend knows (see fromLiveLocation)
      ? request<LiveLocation>('GET', `/locations/${Math.abs(id)}`, undefined, false, true).then(fromLiveLocation)
      : request<Location>('GET', `/locations/${id}`),
  person: (id: number) => request<Person>('GET', `/people/${id}`),
  buildings: () => request<Building[]>('GET', '/buildings'),
  floors: (code: string) => request<Floor[]>('GET', `/buildings/${code}/floors`),
  floorFeatures: (code: string, floor: number) => request<Location[]>('GET', `/buildings/${code}/floors/${floor}/features`),
  // A-15: same shape as NavGraph (the backend serves data/nav/D.json, with an ETag). Its refCode is still null,
  // so the QR lookup keeps using the built-in map (localQrPosition).
  navGraph: (code: string) => request<NavGraph>('GET', `/buildings/${code}/nav-graph`, undefined, false, LIVE.has('nav-graph')),
  route: async (body: RouteRequest) =>
    LIVE.has('route')
      ? request<Route>('POST', '/route', await toBackendRoute(body), false, true)
      : request<Route>('POST', '/route', body),
  position: (body: PositionRequest) => request<PositionResponse>('POST', '/position', body),

  admin: {
    login: async (username: string, password: string) => {
      const t = await rawRequest<AdminTokens>('POST', '/admin/login', { username, password });
      tokens = t;
      return t;
    },
    logout: () => {
      tokens = null;
    },
    locations: () => request<Location[]>('GET', '/admin/locations', undefined, true),
    createLocation: (l: Partial<Location>) => request<Location>('POST', '/admin/locations', l, true),
    updateLocation: (id: number, l: Partial<Location>) => request<Location>('PUT', `/admin/locations/${id}`, l, true),
    deleteLocation: (id: number) => request<void>('DELETE', `/admin/locations/${id}`, undefined, true),
    updatePerson: (id: number, p: Partial<Person>) => request<Person>('PUT', `/admin/people/${id}`, p, true),
    people: () => request<Person[]>('GET', '/admin/people', undefined, true),
    updateHours: (locationId: number, hours: Record<string, string>) =>
      request<Location>('PUT', `/admin/hours/${locationId}`, hours, true),
    importFingerprints: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return request<{ rows: number }>('POST', '/admin/fingerprints/import', fd, true);
    },
    recalibrate: () => request<{ status: string; accuracyM?: number }>('POST', '/admin/recalibrate', undefined, true),
    audit: () => request<AuditEntry[]>('GET', '/admin/audit', undefined, true),
  },
};
