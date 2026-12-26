/** S-10 / S-12: talking to the real backend's POST /route and POST /query (shapes from backend/app). */
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '../mocks/server';
import { API_BASE, backendLocationId, toBackendRoute } from './client';
import { fromLiveQuery, toLiveQuery, type LiveQueryResponse } from './live';

const D032 = 40; // app ids (campus.D.json)
const D232 = 86;

function backendSearch(rows: { locationId: number; code: string }[]) {
  const seen: string[] = [];
  server.use(
    http.get(`${API_BASE}/locations/search`, ({ request }) => {
      seen.push(new URL(request.url).searchParams.get('q') ?? '');
      return HttpResponse.json(rows.map((r) => ({ ...r, name: r.code, type: 'classroom', building: 'D', floor: 0, x: 1, y: 1, accessible: true })));
    }),
  );
  return seen;
}

describe('POST /route on the backend (S-10)', () => {
  it('finds the database id by room code, and only asks once', async () => {
    const seen = backendSearch([
      { locationId: 5, code: 'D2320' }, // a similar code must not be taken
      { locationId: 77, code: 'D232' },
    ]);
    expect(await backendLocationId(D232)).toBe(77);
    expect(await backendLocationId(D232)).toBe(77);
    expect(seen).toEqual(['D232']);
  });

  it('uses a negative id (a room only the backend knows) directly', async () => {
    expect(await backendLocationId(-12)).toBe(12);
  });

  it('sends exactly the fields the backend accepts', async () => {
    backendSearch([
      { locationId: 3, code: 'D032' },
      { locationId: 77, code: 'D232' },
    ]);
    const fromRoom = await toBackendRoute({ from: { locationId: D032 }, to: { locationId: D232 }, accessible: true });
    expect(fromRoom).toEqual({ from: { locationId: 3 }, to: { locationId: 77 }, accessible: true });

    const where = { buildingCode: 'D', floor: 0, x: 40.5, y: 9, accuracyM: 3 } as never; // extra field from a fix
    const fromPoint = await toBackendRoute({ from: where, to: { locationId: D232 }, accessible: false });
    expect(fromPoint.from).toEqual({ buildingCode: 'D', floor: 0, x: 40.5, y: 9 });
  });

  it('says clearly when a room is not in the database', async () => {
    backendSearch([]);
    await expect(backendLocationId(41)).rejects.toMatchObject({ code: 'LOCATION_NOT_FOUND' });
  });
});

describe('POST /query on the backend (S-12)', () => {
  it('sends the position as origin, without rssi', () => {
    const body = toLiveQuery({ text: 'd232 nerede', lang: 'auto', accessible: false, position: { buildingCode: 'D', floor: 0, x: 1, y: 2 }, rssi: [] });
    expect(body).toEqual({ text: 'd232 nerede', lang: 'auto', accessible: false, origin: { buildingCode: 'D', floor: 0, x: 1, y: 2 } });
    expect(toLiveQuery({ text: 'x', lang: 'en', accessible: true, position: null, rssi: null }).origin).toBeNull();
  });

  it('turns the answer into the app shape', () => {
    const raw: LiveQueryResponse = {
      intent: 'navigate',
      parsedBy: 'cache',
      verified: true,
      answer: { text: 'D232 is on floor 2.', textTr: 'D232 2. kattadır.' },
      results: [{ locationId: 77, code: 'D232', name: 'Classroom', floor: 2 }],
      clarification: null,
      route: null,
    };
    const res = fromLiveQuery(raw, 120);
    expect(res.results[0]).toMatchObject({ locationId: D232, code: 'D232', floor: 2 }); // the map's own record
    expect(res).toMatchObject({ parsedBy: 'llm', latencyMs: 120, entities: { room: 'D232' }, answer: raw.answer });
  });

  it('offers the codes when the backend asks "which one?"', () => {
    const raw: LiveQueryResponse = {
      intent: 'locate',
      parsedBy: 'rules',
      verified: false,
      answer: { text: 'Which one?', textTr: 'Hangisi?' },
      results: [],
      clarification: { question: 'Which one?', questionTr: 'Hangisi?', options: [{ locationId: 1, code: 'D104', name: 'Lab', floor: 1 }, { locationId: 2, code: 'D105', name: 'Lab', floor: 1 }] },
      route: null,
    };
    expect(fromLiveQuery(raw, 5).clarification).toEqual({ question: 'Which one?', options: ['D104', 'D105'] });
  });
});
