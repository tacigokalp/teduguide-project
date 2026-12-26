/** A-15 / B-13: the walking map comes from GET /buildings/{code}/nav-graph (the API contract), not /graph. */
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import navD from '../data/nav.D.json';
import { server } from '../mocks/server';
import { API_BASE, api } from './client';
import { parseLive } from './live';

describe('walking map endpoint', () => {
  it('asks the contract path /buildings/D/nav-graph', async () => {
    const seen: string[] = [];
    server.use(
      http.get(`${API_BASE}/buildings/:code/nav-graph`, ({ request }) => {
        seen.push(new URL(request.url).pathname);
        return HttpResponse.json(navD);
      }),
    );
    const g = await api.navGraph('D');
    expect(seen).toEqual(['/api/v1/buildings/D/nav-graph']);
    expect(g.nodes).toHaveLength(navD.nodes.length);
    expect(g.edges).toHaveLength(navD.edges.length);
  });

  it('can be switched to the real backend with VITE_LIVE_ENDPOINTS=nav-graph', () => {
    expect(parseLive('health,nav-graph').has('nav-graph')).toBe(true);
  });
});
