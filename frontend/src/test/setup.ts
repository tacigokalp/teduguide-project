import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { resetMockDb } from '../mocks/handlers';
import { server } from '../mocks/server';

// Leaflet draws lines with SVG only if the browser has createSVGRect (jsdom does not).
(SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
// Leaflet needs a map with a size; jsdom has no layout, so give every element a fixed size.
Object.defineProperties(HTMLElement.prototype, {
  clientWidth: { configurable: true, get: () => 400 },
  clientHeight: { configurable: true, get: () => 300 },
});

// The mock API answers every request in tests, like `pnpm dev` does in the browser.
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  cleanup(); // needed because vitest globals are off
  server.resetHandlers();
  resetMockDb();
  try {
    localStorage.clear();
  } catch {
    // ignore
  }
});
afterAll(() => server.close());
