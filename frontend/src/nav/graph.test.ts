/** Route logic used by the mock API and the phone (same rules as Area A's A8/A9). */
import { describe, expect, it } from 'vitest';
import nav from '../data/nav.D.json';
import type { NavGraph } from '../api/types';
import { doorNodeFor, indexGraph, projectOnPolyline, routeFromPath, shortestPath } from './graph';

const g = indexGraph(nav as NavGraph);

describe('draft D-block graph', () => {
  it('finds D032 (ground floor) -> D232 (floor 2) over two floors', () => {
    const a = doorNodeFor(g, 'D032')!;
    const b = doorNodeFor(g, 'D232')!;
    const path = shortestPath(g, a.id, b.id)!;
    expect(path).not.toBeNull();
    const route = routeFromPath(g, path, 'D232');
    expect(route.floorsInvolved).toEqual([0, 1, 2]);
    expect(route.steps.some((s) => s.type === 'stairs')).toBe(true);
    expect(route.steps.at(-1)!.type).toBe('arrive');
    expect(route.distanceM).toBeGreaterThan(50);
    expect(route.steps.map((s) => s.index)).toEqual(route.steps.map((_, i) => i));
    // no tiny "walk 1 m" steps (A9: pieces < 2 m are merged)
    expect(route.steps.filter((s) => (s.type === 'walk' || s.type === 'turn') && s.distanceM < 2)).toEqual([]);
  });

  it('step-free mode never uses stairs (takes the lift)', () => {
    const path = shortestPath(g, doorNodeFor(g, 'D032')!.id, doorNodeFor(g, 'D232')!.id, true)!;
    const route = routeFromPath(g, path, 'D232', true);
    expect(route.steps.some((s) => s.type === 'stairs')).toBe(false);
    expect(route.steps.some((s) => s.type === 'elevator')).toBe(true);
    expect(route.accessible).toBe(true);
  });

  it('start = goal gives just the arrive step', () => {
    const d = doorNodeFor(g, 'D232')!;
    const route = routeFromPath(g, shortestPath(g, d.id, d.id)!, 'D232');
    expect(route.steps.map((s) => s.type)).toEqual(['walk', 'arrive'].slice(-1));
  });
});

describe('turn-by-turn on a hand-made L-shaped corridor', () => {
  const L = indexGraph({
    block: 'T',
    version: 1,
    nodes: [
      { id: 'a', floor: 0, x: 0, y: 0, kind: 'door', accessible: true, room: 'T001' },
      { id: 'b', floor: 0, x: 10, y: 0, kind: 'corridor', accessible: true },
      { id: 'c', floor: 0, x: 20, y: 0, kind: 'corridor', accessible: true },
      { id: 'd', floor: 0, x: 20, y: 8, kind: 'door', accessible: true, room: 'T002' },
    ],
    edges: [
      { from: 'a', to: 'b', kind: 'walk', weightM: 10, accessible: true },
      { from: 'b', to: 'c', kind: 'walk', weightM: 10, accessible: true },
      { from: 'c', to: 'd', kind: 'walk', weightM: 8, accessible: true },
    ],
  });
  it('merges the straight part and announces a left turn', () => {
    const r = routeFromPath(L, shortestPath(L, 'a', 'd')!, 'T002');
    expect(r.steps.map((s) => [s.type, s.turn, Math.round(s.distanceM)])).toEqual([
      ['walk', null, 20],
      ['turn', 'left', 8],
      ['arrive', null, 0],
    ]);
    expect(r.steps[1].text).toBe('Turn left and walk 8 m');
    expect(r.etaSec).toBe(Math.round(28 / 1.2));
  });
});

describe('projectOnPolyline', () => {
  it('measures distance and progress along a line', () => {
    const p = projectOnPolyline({ x: 5, y: 3 }, [
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
    expect(p).toMatchObject({ x: 5, y: 0, distance: 3, along: 5, length: 20 });
  });
});
