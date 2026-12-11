import { http, passthrough } from 'msw';
import { LIVE_HEADER } from '../api/live';

/**
 * Hybrid mode (S-07): requests marked with the X-TG-Live header go to the real backend,
 * everything else is answered by the mock handlers after this one. See src/api/live.ts.
 */
export const liveHandler = http.all('*', ({ request }) => (request.headers.get(LIVE_HEADER) ? passthrough() : undefined));
