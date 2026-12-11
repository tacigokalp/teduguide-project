/**
 * S-07 hybrid mode: live endpoints go to the real backend (marked with X-TG-Live) and the
 * backend's shapes are turned into the app's types.
 */
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import campus from '../data/campus.D.json';
import { server } from '../mocks/server';
import { API_BASE, api } from './client';
import { fromLiveHealth, fromLiveLocation, LIVE, LIVE_HEADER, parseLive, type LiveLocation } from './live';

const d232 = campus.locations.find((l) => l.code === 'D232')!;
const liveRow = (over: Partial<LiveLocation> = {}): LiveLocation => ({
  locationId: 900,
  code: 'D232',
  name: 'Class Number D232',
  type: 'classroom',
  building: 'D',
  floor: 2,
  x: 1,
  y: 2,
  accessible: true,
  ...over,
});

afterEach(() => LIVE.clear());

describe('live adapters', () => {
  it('reads the endpoint list from the env value', () => {
    expect([...parseLive(' health, search ,')]).toEqual(['health', 'search']);
    expect(parseLive(undefined).size).toBe(0);
  });

  it('a backend room we also have locally takes the local record (same id as the map and graph)', () => {
    const loc = fromLiveLocation(liveRow());
    expect(loc).toMatchObject({ locationId: d232.locationId, code: 'D232', nameTr: d232.nameTr, x: d232.x, y: d232.y });
  });

  it('a room only the backend knows gets a negative id and the app type', () => {
    const loc = fromLiveLocation(liveRow({ locationId: 7, code: 'X999', type: 'amphi', x: null, y: null }));
    expect(loc).toMatchObject({ locationId: -7, code: 'X999', type: 'amphitheatre', x: 0, y: 0 });
    expect(fromLiveLocation(liveRow({ code: 'X1', type: 'facility' })).type).toBe('other');
  });

  it('fills the health fields the backend does not send yet', () => {
    expect(fromLiveHealth({ status: 'ok', version: '0.1.0' })).toEqual({ status: 'ok', version: '0.1.0', db: 'unknown', model: 'missing' });
  });
});

describe('hybrid mode', () => {
  it('search goes to the real backend with the live header and comes back as app locations', async () => {
    LIVE.add('search');
    let header: string | null = null;
    server.use(
      http.get(`${API_BASE}/locations/search`, ({ request }) => {
        header = request.headers.get(LIVE_HEADER);
        return HttpResponse.json([liveRow()]);
      }),
    );
    const rows = await api.search('d232');
    expect(header).toBe('1');
    expect(rows[0]).toMatchObject({ code: 'D232', locationId: d232.locationId });
  });

  it('a free-text question is understood locally but its rooms come from the backend search', async () => {
    LIVE.add('search');
    let asked = '';
    server.use(
      http.get(`${API_BASE}/locations/search`, ({ request }) => {
        asked = new URL(request.url).searchParams.get('q') ?? '';
        return HttpResponse.json([liveRow()]);
      }),
    );
    const res = await api.query({ text: 'bro how do i get to d 232', lang: 'auto', accessible: false, position: null, rssi: null });
    expect(asked).toBe('D232'); // the room code found in the sentence, not the whole sentence
    expect(res.results.map((r) => r.code)).toEqual(['D232']);
    expect(res.verified).toBe(true);
  });

  it('keeps the local answer when the backend cannot be reached', async () => {
    LIVE.add('search');
    server.use(http.get(`${API_BASE}/locations/search`, () => HttpResponse.error()));
    const res = await api.query({ text: 'd232', lang: 'auto', accessible: false, position: null, rssi: null });
    expect(res.results[0]?.code).toBe('D232');
  });

  it('a negative id is fetched from the backend', async () => {
    let path = '';
    server.use(
      http.get(`${API_BASE}/locations/:id`, ({ request, params }) => {
        if (!request.headers.get(LIVE_HEADER)) return undefined;
        path = String(params.id);
        return HttpResponse.json(liveRow({ locationId: 7, code: 'X999' }));
      }),
    );
    const loc = await api.location(-7);
    expect(path).toBe('7');
    expect(loc).toMatchObject({ locationId: -7, code: 'X999' });
  });
});
