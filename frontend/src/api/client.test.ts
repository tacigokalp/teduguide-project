import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '../mocks/server';
import { API_BASE, adminSession, api, ApiError } from './client';

describe('API client', () => {
  it('turns the contract error shape into an ApiError', async () => {
    const err = await api.location(999999).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, code: 'LOCATION_NOT_FOUND' });
  });

  it('throws INVALID_RESPONSE instead of silently returning null on non-JSON 200', async () => {
    server.use(http.get(`${API_BASE}/health`, () => new HttpResponse('<html>fallback</html>', { status: 200 })));
    await expect(api.health()).rejects.toMatchObject({ status: 200, code: 'INVALID_RESPONSE' });
  });

  it('retries a GET once after a network error', async () => {
    let calls = 0;
    server.use(
      http.get(`${API_BASE}/health`, () => {
        calls += 1;
        return calls === 1 ? HttpResponse.error() : HttpResponse.json({ status: 'ok', version: 't', db: 'ok', model: 'missing' });
      }),
    );
    await expect(api.health()).resolves.toMatchObject({ status: 'ok' });
    expect(calls).toBe(2);
  });

  it('does not retry a POST', async () => {
    let calls = 0;
    server.use(http.post(`${API_BASE}/query`, () => (calls++, HttpResponse.error())));
    await expect(api.query({ text: 'x', lang: 'auto', accessible: false, position: null, rssi: null })).rejects.toMatchObject({ code: 'NETWORK' });
    expect(calls).toBe(1);
  });

  it('refreshes the admin token once on 401 and repeats the request', async () => {
    await api.admin.login('admin', 'admin123');
    let first = true;
    server.use(
      http.get(`${API_BASE}/admin/audit`, () => {
        if (first) {
          first = false;
          return HttpResponse.json({ error: { code: 'TOKEN_EXPIRED', message: 'expired' } }, { status: 401 });
        }
        return HttpResponse.json([]);
      }),
    );
    await expect(api.admin.audit()).resolves.toEqual([]);
    expect(adminSession.isLoggedIn).toBe(true);
    api.admin.logout();
  });

  it('logs out when the refresh token is refused', async () => {
    await api.admin.login('admin', 'admin123');
    server.use(
      http.get(`${API_BASE}/admin/audit`, () => HttpResponse.json({ error: { code: 'TOKEN_EXPIRED', message: 'x' } }, { status: 401 })),
      http.post(`${API_BASE}/admin/refresh`, () => HttpResponse.json({ error: { code: 'INVALID_REFRESH', message: 'x' } }, { status: 401 })),
    );
    await expect(api.admin.audit()).rejects.toMatchObject({ status: 401 });
    expect(adminSession.isLoggedIn).toBe(false);
  });
});

describe('mock API rules (same as the contract)', () => {
  it('step-free route avoids stairs; position far from corridors is refused', async () => {
    const [d232] = await api.search('D232');
    const r = await api.route({ from: { buildingCode: 'D', floor: 0, x: 15.7, y: 18 }, to: { locationId: d232.locationId }, accessible: true });
    expect(r.steps.some((s) => s.type === 'stairs')).toBe(false);
    await expect(api.route({ from: { buildingCode: 'D', floor: 0, x: 200, y: 200 }, to: { locationId: d232.locationId }, accessible: false })).rejects.toMatchObject({
      status: 422,
      code: 'POSITION_OFF_GRAPH',
    });
  });

  it('unknown QR codes are refused', async () => {
    await expect(api.position({ method: 'qr', qrPayload: 'tg:v1:D:0:NOPE1', rssi: null, manual: null })).rejects.toMatchObject({ status: 404 });
  });

  it('WiFi in the browser always asks for a fallback (browsers cannot scan WiFi)', async () => {
    const r = await api.position({ method: 'wifi', rssi: [], qrPayload: null, manual: null });
    expect(r.fallbackRequired).toBe(true);
  });

  it('admin endpoints need a token', async () => {
    api.admin.logout();
    await expect(api.admin.locations()).rejects.toMatchObject({ status: 401 });
  });
});
