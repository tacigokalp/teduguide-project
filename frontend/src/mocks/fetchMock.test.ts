import { describe, expect, it, vi } from 'vitest';
import { installFetchMock } from './fetchMock';

describe('installFetchMock (Android app test data, B-15)', () => {
  const setup = () => {
    const real = vi.fn(async () => new Response('real'));
    const target = { fetch: real as unknown as typeof fetch };
    installFetchMock(target);
    return { target, real };
  };

  it('answers /api requests from the mock handlers without a service worker', async () => {
    const { target, real } = setup();
    const res = await target.fetch(`${location.origin}/api/v1/locations/search?q=D032`);
    expect(res.ok).toBe(true);
    const body = await res.json();
    expect(JSON.stringify(body)).toContain('D032');
    expect(real).not.toHaveBeenCalled();
  });

  it('answers POST /position so the QR and room-list fixes work', async () => {
    const { target } = setup();
    const res = await target.fetch(`${location.origin}/api/v1/position`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'qr', qrPayload: 'D-0-S-ENTRANCE', rssi: null, manual: null }),
    });
    const body = await res.json();
    expect(body).not.toBeNull();
  });

  it('leaves other files (floor plans, data) to the real fetch', async () => {
    const { target, real } = setup();
    await target.fetch(`${location.origin}/floorplans/D/0.webp`);
    expect(real).toHaveBeenCalledTimes(1);
  });
});

describe('mockResponse', () => {
  it('skips a handler that matches but gives no answer (the bug seen on the phone)', async () => {
    const { http, HttpResponse } = await import('msw');
    const list = [http.all('*', () => undefined), http.get('*/api/v1/ping', () => HttpResponse.json({ ok: true }))];
    const { mockResponse } = await import('./fetchMock');
    const res = await mockResponse(new Request(`${location.origin}/api/v1/ping`), list);
    expect(await res?.json()).toEqual({ ok: true });
  });
});
