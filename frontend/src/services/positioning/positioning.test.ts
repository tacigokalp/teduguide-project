/** UT-POS-004 (MapMatcher), QR payloads, simulated walk. */
import { describe, expect, it, vi } from 'vitest';
import type { NavGraph, Route } from '../../api/types';
import { indexGraph } from '../../nav/graph';
import { localQrPosition, parseQrPayload, QrAnchorProvider, SimulatedProvider, snapToGraph } from '.';

// six-node test graph: a corridor along y=0 and a branch up at x=10
const six = indexGraph({
  block: 'T',
  version: 1,
  nodes: [
    { id: 'n1', floor: 0, x: 0, y: 0, kind: 'corridor', accessible: true },
    { id: 'n2', floor: 0, x: 10, y: 0, kind: 'junction', accessible: true },
    { id: 'n3', floor: 0, x: 20, y: 0, kind: 'corridor', accessible: true },
    { id: 'n4', floor: 0, x: 10, y: 10, kind: 'corridor', accessible: true },
    { id: 'n5', floor: 0, x: 10, y: 20, kind: 'door', accessible: true, room: 'T005' },
    { id: 'n6', floor: 1, x: 10, y: 0, kind: 'corridor', accessible: true },
  ],
  edges: [
    { from: 'n1', to: 'n2', kind: 'walk', weightM: 10, accessible: true },
    { from: 'n2', to: 'n3', kind: 'walk', weightM: 10, accessible: true },
    { from: 'n2', to: 'n4', kind: 'walk', weightM: 10, accessible: true },
    { from: 'n4', to: 'n5', kind: 'walk', weightM: 10, accessible: true },
  ],
} satisfies NavGraph);

describe('UT-POS-004 MapMatcher.snap on a 6-node graph', () => {
  const at = (x: number, y: number, floor = 0) => ({ buildingCode: 'T', floor, x, y });

  it('snaps a point within 4 m onto the nearest corridor', () => {
    expect(snapToGraph(six, at(4, 3))).toEqual({ position: at(4, 0), snapped: true });
    expect(snapToGraph(six, at(12.5, 15))).toEqual({ position: at(10, 15), snapped: true });
  });

  it('leaves a point more than 4 m away where it is', () => {
    expect(snapToGraph(six, at(4, 4.5))).toEqual({ position: at(4, 4.5), snapped: false });
  });

  it('only snaps to corridors of the same floor', () => {
    expect(snapToGraph(six, at(10, 1, 1)).snapped).toBe(false); // floor 1 has a node but no edge
  });

  it('does nothing without a graph', () => {
    expect(snapToGraph(null, at(1, 1)).snapped).toBe(false);
  });
});

describe('QR payloads', () => {
  it.each([
    ['tg:v1:D:0:D032', { building: 'D', floor: 0, code: 'D032' }],
    ['D-2-D232', { building: 'D', floor: 2, code: 'D232' }],
    ['https://tedu-guide.vercel.app/?at=D-0-D032', { building: 'D', floor: 0, code: 'D032' }],
    ['tg:v1:D:-1:DB014', { building: 'D', floor: -1, code: 'DB014' }],
    ['hello world', null],
  ])('%s', (raw, expected) => expect(parseQrPayload(raw)).toEqual(expected));

  it.each([
    ['tg:v1:D:0:S-ENTRANCE', { floor: 0, x: 40.54, y: 4.78 }], // main entrance node
    ['https://tedu-guide.vercel.app/?at=D-0-S-ENTRANCE', { floor: 0, x: 40.54, y: 4.78 }],
    ['tg:v1:D:-1:LIFT', { floor: -1, x: 34.68, y: 20.49 }],
  ])('a known sticker (%s) resolves on the phone, no server needed', (raw, where) => {
    expect(localQrPosition(parseQrPayload(raw)!)).toMatchObject({ buildingCode: 'D', ...where });
  });

  it('a room sticker puts you at its door', () => {
    const p = localQrPosition({ building: 'D', floor: 2, code: 'D232' })!;
    expect(p.floor).toBe(2);
    expect(localQrPosition({ building: 'D', floor: 2, code: 'NOPE' })).toBeNull();
  });

  it('QrAnchorProvider resolves a sticker through POST /position', async () => {
    const p = new QrAnchorProvider();
    const onFix = vi.fn();
    p.start(onFix);
    const fix = await p.scan('tg:v1:D:2:D232');
    expect(fix.position).toMatchObject({ buildingCode: 'D', floor: 2 });
    expect(fix.method).toBe('qr');
    expect(onFix).toHaveBeenCalledWith(fix);
  });
});

describe('SimulatedProvider', () => {
  const route: Route = {
    distanceM: 20,
    etaSec: 17,
    floorsInvolved: [0, 1],
    accessible: false,
    steps: [
      { index: 0, type: 'walk', text: '', textTr: '', distanceM: 6, floor: 0, turn: null, polyline: [[0, 0], [6, 0]] },
      { index: 1, type: 'stairs', text: '', textTr: '', distanceM: 0, floor: 0, turn: null, polyline: [[6, 0]] },
      { index: 2, type: 'walk', text: '', textTr: '', distanceM: 3, floor: 1, turn: null, polyline: [[6, 0], [9, 0]] },
      { index: 3, type: 'arrive', text: '', textTr: '', distanceM: 0, floor: 1, turn: null, polyline: [[9, 0]] },
    ],
  };

  it('walks along every step and repeats the first point after a floor change', () => {
    const pts = SimulatedProvider.walkPoints(route, 3);
    expect(pts[0]).toEqual({ floor: 0, x: 0, y: 0 });
    expect(pts.at(-1)).toEqual({ floor: 1, x: 9, y: 0 });
    const firstUp = pts.findIndex((p) => p.floor === 1);
    expect(pts[firstUp + 1]).toEqual(pts[firstUp]);
  });

  it('emits fixes on a timer and stops at the end', () => {
    vi.useFakeTimers();
    const onFix = vi.fn();
    const sim = new SimulatedProvider(route, 'D', { intervalMs: 100, stepM: 3 });
    sim.start(onFix);
    vi.advanceTimersByTime(5000);
    expect(onFix.mock.calls.length).toBe(SimulatedProvider.walkPoints(route, 3).length);
    expect(onFix.mock.calls[0][0]).toMatchObject({ method: 'simulated', position: { floor: 0, x: 0, y: 0 } });
    vi.useRealTimers();
  });
});
