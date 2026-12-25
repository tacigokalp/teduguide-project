import type { RequestHandler } from 'msw';
import { LIVE_HEADER } from '../api/live';
import { handlers } from './handlers';
import { note } from '../lib/diag';

/**
 * Test data without a service worker (B-15). The Android app (Capacitor) does not run the MSW
 * service worker, so map, room list, QR and routes got no answer there. This answers the same
 * /api requests with the same mock handlers, straight inside fetch.
 * Requests marked for the real backend (hybrid mode, X-TG-Live) still go to the network.
 */
export async function mockResponse(request: Request, list: readonly RequestHandler[] = handlers): Promise<Response | null> {
  for (const handler of list) {
    // try each handler until one really answers (a match without a response is not an answer)
    const result = await handler.run({ request: request.clone(), requestId: crypto.randomUUID() });
    if (result?.response) return result.response;
  }
  return null;
}

export function installFetchMock(target: { fetch: typeof fetch } = globalThis) {
  const realFetch = target.fetch.bind(target);
  target.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input instanceof URL ? input.href : input, init);
    const url = new URL(request.url, globalThis.location?.href ?? 'http://localhost/');
    if (!url.pathname.startsWith('/api/') || request.headers.get(LIVE_HEADER)) return realFetch(input, init);
    try {
      const res = await mockResponse(request);
      if (res) return res;
      note(`no mock answer: ${request.method} ${url.pathname}`);
    } catch (e) {
      note(`mock error on ${url.pathname}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    }
    return realFetch(input, init);
  };
}
