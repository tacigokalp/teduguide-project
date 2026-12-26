/**
 * Mock API (B-05): answers exactly like the contract in Project.md §10.4, using MSW.
 * Used by `pnpm dev` (until Area A's backend is live) and by the tests.
 * Extra endpoints this frontend needs, to propose at the API-contract meeting (S-02):
 *   GET /buildings/{code}/nav-graph         walking graph for the phone (NavGraphCache, B-13)
 *   GET /buildings/{code}/floors/{f}/features rooms of one floor (contract says /floors/{id}/features)
 *   GET /admin/people                        list for the admin screen
 */
import { delay, http, HttpResponse } from 'msw';
import { API_BASE } from '../api/client';
import type { Location, PositionRequest, QueryRequest, RouteRequest } from '../api/types';
import { addAudit, createDb, floors, query, route, RouteError, search, withOccupants, type MockDb } from './db';

const err = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message, details: {} } }, { status });

let db: MockDb = createDb();
export const resetMockDb = () => {
  db = createDb();
};

function requireAdmin(request: Request) {
  const auth = request.headers.get('Authorization') ?? '';
  const token = auth.replace(/^Bearer /, '');
  return db.tokens.has(token) ? db.tokens.get(token)!.user : null;
}

const B = API_BASE;
const LATENCY = import.meta.env.MODE === 'test' ? 0 : 150;

export const handlers = [
  http.get(`${B}/health`, () => HttpResponse.json({ status: 'ok', version: 'mock', db: 'mock', model: 'missing' })),

  http.post(`${B}/query`, async ({ request }) => {
    await delay(LATENCY);
    const body = (await request.json()) as QueryRequest;
    if (!body?.text?.trim()) return err(422, 'VALIDATION_ERROR', 'text is required');
    return HttpResponse.json(query(db, body));
  }),

  http.get(`${B}/locations/search`, ({ request }) => {
    const url = new URL(request.url);
    const q = url.searchParams.get('q') ?? '';
    const type = url.searchParams.get('type');
    const limit = Number(url.searchParams.get('limit') ?? 10);
    let res = search(db, q, 50).locations;
    if (type) res = res.filter((l) => l.type === type);
    return HttpResponse.json(res.slice(0, limit));
  }),

  http.get(`${B}/locations/:id`, ({ params }) => {
    const loc = db.locations.get(Number(params.id));
    return loc ? HttpResponse.json(withOccupants(db, loc)) : err(404, 'LOCATION_NOT_FOUND', 'Not found');
  }),

  http.get(`${B}/people/:id`, ({ params }) => {
    const p = db.people.get(Number(params.id));
    return p ? HttpResponse.json(p) : err(404, 'PERSON_NOT_FOUND', 'Not found');
  }),

  http.get(`${B}/buildings`, () => HttpResponse.json([{ code: 'D', name: 'D Block' }])),
  http.get(`${B}/buildings/:code/floors`, ({ params }) =>
    params.code === 'D' ? HttpResponse.json(floors) : HttpResponse.json([]),
  ),
  http.get(`${B}/buildings/:code/floors/:floor/features`, ({ params }) =>
    HttpResponse.json(
      [...db.locations.values()].filter((l) => l.building === params.code && l.floor === Number(params.floor)),
    ),
  ),
  http.get(`${B}/buildings/:code/nav-graph`, ({ params }) =>
    params.code === 'D' ? HttpResponse.json(db.graph) : err(404, 'GRAPH_NOT_FOUND', 'No graph for this building'),
  ),

  http.post(`${B}/route`, async ({ request }) => {
    await delay(LATENCY);
    const body = (await request.json()) as RouteRequest;
    try {
      return HttpResponse.json(route(db, body.from, body.to.locationId, body.accessible));
    } catch (e) {
      if (e instanceof RouteError) return err(e.status, e.code, e.message);
      throw e;
    }
  }),

  http.post(`${B}/position`, async ({ request }) => {
    const body = (await request.json()) as PositionRequest;
    if (body.method === 'qr' && body.qrPayload) {
      // tg:v1:<building>:<floor>:<code>   or   D-0-D032 (URL form ?at=)
      const m = body.qrPayload.match(/^(?:tg:v1:)?([A-Z]+)[:-](-?\d+)[:-]([\w-]+)$/i);
      if (!m) return err(422, 'BAD_QR', 'Unknown QR code');
      const [, b, f, code] = m;
      const loc = [...db.locations.values()].find((l) => l.code.toUpperCase() === code.toUpperCase());
      const node = db.graph.nodes.find((n) => n.refCode?.toUpperCase() === code.toUpperCase() || n.refCode?.toUpperCase() === `${b}-${f}-${code}`.toUpperCase());
      const door = loc ? db.graph.nodes.find((n) => n.kind === 'door' && n.room === loc.code) : null;
      const p = door ?? node ?? (loc ? { x: loc.x, y: loc.y } : null);
      if (!p) return err(404, 'QR_UNKNOWN_PLACE', 'This QR code points to an unknown place');
      return HttpResponse.json({
        position: { buildingCode: b.toUpperCase(), floor: Number(f), x: p.x, y: p.y },
        confidence: 0.95,
        method: 'qr',
        errorEstimateM: 1.5,
        fallbackRequired: false,
      });
    }
    if (body.method === 'manual' && body.manual) {
      if ('locationId' in body.manual) {
        const loc = db.locations.get(body.manual.locationId);
        if (!loc) return err(404, 'LOCATION_NOT_FOUND', 'Not found');
        const door = db.graph.nodes.find((n) => n.kind === 'door' && n.room === loc.code);
        return HttpResponse.json({
          position: { buildingCode: loc.building, floor: loc.floor, x: door?.x ?? loc.x, y: door?.y ?? loc.y },
          confidence: 1,
          method: 'manual',
          errorEstimateM: 2,
          fallbackRequired: false,
        });
      }
      return HttpResponse.json({ position: body.manual, confidence: 1, method: 'manual', errorEstimateM: 3, fallbackRequired: false });
    }
    return HttpResponse.json(
      { position: { buildingCode: 'D', floor: 0, x: 0, y: 0 }, confidence: 0, method: 'wifi', errorEstimateM: 99, fallbackRequired: true },
    );
  }),

  // ---------- admin ----------
  http.post(`${B}/admin/login`, async ({ request }) => {
    const { username, password } = (await request.json()) as { username: string; password: string };
    if (db.admins[username] !== password) return err(401, 'INVALID_CREDENTIALS', 'Wrong username or password');
    const access = `mock-access-${crypto.randomUUID()}`;
    const refresh = `mock-refresh-${crypto.randomUUID()}`;
    db.tokens.set(access, { user: username, refresh });
    return HttpResponse.json({ accessToken: access, refreshToken: refresh, expiresIn: 900 });
  }),
  http.post(`${B}/admin/refresh`, async ({ request }) => {
    const { refreshToken } = (await request.json()) as { refreshToken: string };
    const entry = [...db.tokens.entries()].find(([, v]) => v.refresh === refreshToken);
    if (!entry) return err(401, 'INVALID_REFRESH', 'Please log in again');
    db.tokens.delete(entry[0]);
    const access = `mock-access-${crypto.randomUUID()}`;
    const refresh = `mock-refresh-${crypto.randomUUID()}`;
    db.tokens.set(access, { user: entry[1].user, refresh });
    return HttpResponse.json({ accessToken: access, refreshToken: refresh, expiresIn: 900 });
  }),
  http.get(`${B}/admin/locations`, ({ request }) =>
    requireAdmin(request) ? HttpResponse.json([...db.locations.values()]) : err(401, 'UNAUTHORIZED', 'Login required'),
  ),
  http.get(`${B}/admin/people`, ({ request }) =>
    requireAdmin(request) ? HttpResponse.json([...db.people.values()]) : err(401, 'UNAUTHORIZED', 'Login required'),
  ),
  http.post(`${B}/admin/locations`, async ({ request }) => {
    const user = requireAdmin(request);
    if (!user) return err(401, 'UNAUTHORIZED', 'Login required');
    const body = (await request.json()) as Partial<Location>;
    if (!body.code || !body.name) return err(422, 'VALIDATION_ERROR', 'code and name are required');
    const loc: Location = {
      locationId: db.nextId++,
      code: body.code,
      name: body.name,
      nameTr: body.nameTr ?? body.name,
      type: body.type ?? 'other',
      building: body.building ?? 'D',
      floor: body.floor ?? 0,
      x: body.x ?? 0,
      y: body.y ?? 0,
      accessible: body.accessible ?? null,
      openingHours: null,
    };
    db.locations.set(loc.locationId, loc);
    addAudit(db, { adminId: user, action: 'create', table: 'locations', recordId: loc.locationId, diff: { after: loc } });
    return HttpResponse.json(loc, { status: 201 });
  }),
  http.put(`${B}/admin/locations/:id`, async ({ request, params }) => {
    const user = requireAdmin(request);
    if (!user) return err(401, 'UNAUTHORIZED', 'Login required');
    const id = Number(params.id);
    const before = db.locations.get(id);
    if (!before) return err(404, 'LOCATION_NOT_FOUND', 'Not found');
    const patch = (await request.json()) as Partial<Location>;
    const after = { ...before, ...patch, locationId: id };
    db.locations.set(id, after);
    addAudit(db, { adminId: user, action: 'update', table: 'locations', recordId: id, diff: { before, after } });
    return HttpResponse.json(after);
  }),
  http.delete(`${B}/admin/locations/:id`, ({ request, params }) => {
    const user = requireAdmin(request);
    if (!user) return err(401, 'UNAUTHORIZED', 'Login required');
    const id = Number(params.id);
    if (!db.locations.delete(id)) return err(404, 'LOCATION_NOT_FOUND', 'Not found');
    addAudit(db, { adminId: user, action: 'delete', table: 'locations', recordId: id });
    return new HttpResponse(null, { status: 204 });
  }),
  http.put(`${B}/admin/people/:id`, async ({ request, params }) => {
    const user = requireAdmin(request);
    if (!user) return err(401, 'UNAUTHORIZED', 'Login required');
    const id = Number(params.id);
    const before = db.people.get(id);
    if (!before) return err(404, 'PERSON_NOT_FOUND', 'Not found');
    const after = { ...before, ...((await request.json()) as object), personId: id };
    db.people.set(id, after);
    addAudit(db, { adminId: user, action: 'update', table: 'people', recordId: id, diff: { before, after } });
    return HttpResponse.json(after);
  }),
  http.put(`${B}/admin/hours/:id`, async ({ request, params }) => {
    const user = requireAdmin(request);
    if (!user) return err(401, 'UNAUTHORIZED', 'Login required');
    const id = Number(params.id);
    const loc = db.locations.get(id);
    if (!loc) return err(404, 'LOCATION_NOT_FOUND', 'Not found');
    const after = { ...loc, openingHours: (await request.json()) as Record<string, string> };
    db.locations.set(id, after);
    addAudit(db, { adminId: user, action: 'update', table: 'opening_hours', recordId: id, diff: { after: after.openingHours } });
    return HttpResponse.json(after);
  }),
  http.post(`${B}/admin/fingerprints/import`, async ({ request }) => {
    const user = requireAdmin(request);
    if (!user) return err(401, 'UNAUTHORIZED', 'Login required');
    const fd = await request.formData();
    const file = fd.get('file');
    const text = file && typeof file !== 'string' ? await file.text() : '';
    const rows = Math.max(0, text.trim().split('\n').length - 1);
    addAudit(db, { adminId: user, action: 'import', table: 'fingerprint_samples', recordId: null, diff: { rows } });
    return HttpResponse.json({ rows });
  }),
  http.post(`${B}/admin/recalibrate`, ({ request }) => {
    const user = requireAdmin(request);
    if (!user) return err(401, 'UNAUTHORIZED', 'Login required');
    addAudit(db, { adminId: user, action: 'recalibrate', table: 'model', recordId: null });
    return HttpResponse.json({ status: 'mock: no model in the mock API' });
  }),
  http.get(`${B}/admin/audit`, ({ request }) =>
    requireAdmin(request) ? HttpResponse.json(db.audit) : err(401, 'UNAUTHORIZED', 'Login required'),
  ),
];
