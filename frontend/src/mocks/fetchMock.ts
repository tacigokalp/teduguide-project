import { getResponse } from 'msw';
import { handlers } from './handlers';
import { liveHandler } from './live';

/**
 * Test data without a service worker (B-15). The Android app (Capacitor) does not run the MSW
 * service worker, so map, room list, QR and routes got no answer there. This answers the same
 * /api requests with the same mock handlers, straight inside fetch.
 * Requests marked for the real backend (hybrid mode) still go to the network.
 */
export function installFetchMock(target: { fetch: typeof fetch } = globalThis) {
  const realFetch = target.fetch.bind(target);
  const all = [liveHandler, ...handlers];
  target.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input instanceof URL ? input.href : input, init);
    const url = new URL(request.url, globalThis.location?.href ?? 'http://localhost/');
    if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
    const res = await getResponse(all, request.clone());
    if (!res || res.headers.get('x-msw-intention') === 'passthrough') return realFetch(request);
    return res;
  };
}
