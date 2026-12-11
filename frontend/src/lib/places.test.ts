/** Type-ahead suggestions, nearest place of a kind, arrival side (Google-Maps-style features). */
import { describe, expect, it } from 'vitest';
import type { Route } from '../api/types';
import { arrivalSide, byCode, nearestOfType, suggestions, walkingMetres } from './places';

describe('suggestions while typing', () => {
  it('a room code prefix lists the matching rooms first', () => {
    const s = suggestions('d22');
    expect(s[0]).toMatchObject({ kind: 'place' });
    expect(s.map((x) => (x.kind === 'place' ? x.loc.code : '')).slice(0, 4)).toEqual(expect.arrayContaining(['D224', 'D226', 'D228']));
  });
  it('a full code with a space finds that room', () => {
    const s = suggestions('d 232');
    expect(s[0]).toMatchObject({ kind: 'place', loc: { code: 'D232' } });
  });
  it('finds people by name without Turkish letters', () => {
    expect(suggestions('capin').some((x) => x.kind === 'person' && x.person.name.includes('Çapın'))).toBe(true);
  });
  it('never suggests technical rooms', () => {
    expect(suggestions('electrical').length).toBe(0);
  });
});

describe('nearest place of a kind', () => {
  it('from D032 the nearest restroom is on the ground floor', () => {
    const d032 = byCode('D032')!;
    const r = nearestOfType(['wc'], { buildingCode: 'D', floor: 0, x: d032.x, y: d032.y })!;
    expect(r.loc.floor).toBe(0);
    expect(r.metres).toBeGreaterThan(5);
  });
  it('picks the library entrance on your own floor when you stand next to it', () => {
    const d = byCode('D4-7')!; // terrace, floor 4
    expect(nearestOfType(['library'], { buildingCode: 'D', floor: 4, x: d.x, y: d.y })!.loc.floor).toBe(4);
  });
  it('without a position it still answers (the one on the lowest floor)', () => {
    expect(nearestOfType(['wc'], null)!.metres).toBeNull();
  });
  it('walking distance across floors costs more than on the same floor', () => {
    const from = { buildingCode: 'D', floor: 0, x: byCode('D032')!.x, y: byCode('D032')!.y };
    expect(walkingMetres(from, byCode('D232')!)!).toBeGreaterThan(walkingMetres(from, byCode('D030')!)!);
  });
});

describe('arrival side', () => {
  const r = (pts: [number, number][]): Route => ({
    distanceM: 10,
    etaSec: 10,
    floorsInvolved: [2],
    accessible: false,
    steps: [{ index: 0, type: 'walk', text: '', textTr: '', distanceM: 10, floor: 2, turn: null, polyline: pts }],
  });
  it('walking east, a room to the north is on the left', () => {
    expect(arrivalSide(r([[0, 0], [10, 0]]), { x: 10, y: 3, floor: 2 })).toBe('left');
  });
  it('walking east, a room to the south is on the right', () => {
    expect(arrivalSide(r([[0, 0], [10, 0]]), { x: 10, y: -3, floor: 2 })).toBe('right');
  });
  it('judges from the corridor, not from the short step into the door', () => {
    // corridor east, then 1.5 m north into the door; the room is further north = left
    expect(arrivalSide(r([[0, 0], [10, 0], [10, 1.5]]), { x: 10, y: 5, floor: 2 })).toBe('left');
    expect(arrivalSide(r([[0, 0], [10, 0], [10, 1.5], [10, 1.5]]), { x: 10, y: 5, floor: 2 })).toBe('left'); // repeated last point
  });
  it('straight ahead', () => {
    expect(arrivalSide(r([[0, 0], [10, 0]]), { x: 14, y: 0.5, floor: 2 })).toBe('ahead');
  });
});
