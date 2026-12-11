import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { handlers } from './handlers';
import { liveHandler } from './live';

// floor shapes for the maps are static files next to the app; tests get an empty floor
const floorFiles = http.get('*/floorplans/:block/:file', () => HttpResponse.json({ rects: [], rooms: {} }));

export const server = setupServer(liveHandler, floorFiles, ...handlers);
