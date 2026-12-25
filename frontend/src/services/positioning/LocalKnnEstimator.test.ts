/** UT-POS-002 and PAR-POS-001 (C-12): the phone's k-NN gives the answers of the Python reference. */
import { describe, expect, it } from 'vitest';
import parity from './__fixtures__/knn-parity.json';
import { LocalKnnEstimator, type RadioMap, type WifiFix } from './LocalKnnEstimator';

const maps = parity.maps as unknown as Record<string, RadioMap>;
const cases = parity.cases as unknown as {
  map: string;
  scan: [string, number][];
  expected: WifiFix | null;
}[];

const loaded = (map: RadioMap) => {
  const e = new LocalKnnEstimator();
  e.loadRadioMap(map);
  return e;
};

describe('PAR-POS-001 same answers as Python', () => {
  it.each(Object.keys(maps))('%s', (name) => {
    const estimator = loaded(maps[name]);
    const mine = cases.filter((c) => c.map === name);
    expect(mine.length).toBeGreaterThanOrEqual(30);
    mine.forEach((c, n) => {
      const got = estimator.estimate(c.scan.map(([bssid, rssi]) => ({ bssid, rssi })));
      const where = `${name} case ${n}`;
      if (!c.expected) return expect(got, where).toBeNull();
      expect(got, where).not.toBeNull();
      expect(got!.floor, where).toBe(c.expected.floor);
      // the design allows 0.1 m; both run the same arithmetic, so ask for 1 mm
      expect(Math.hypot(got!.x - c.expected.x, got!.y - c.expected.y), where).toBeLessThanOrEqual(0.001);
      expect(got!.errorM, where).toBeCloseTo(c.expected.errorM, 3);
      expect(got!.confidence, where).toBeCloseTo(c.expected.confidence, 5);
      expect([got!.knownAps, got!.fallbackRequired], where).toEqual([c.expected.knownAps, c.expected.fallbackRequired]);
    });
  });
});

describe('loading a radio map', () => {
  const map = maps['raw-cosine'];

  it('gives no answer before a map is loaded', () => {
    const e = new LocalKnnEstimator();
    expect(e.estimate([{ bssid: map.aps[0], rssi: -50 }])).toBeNull();
    expect(e.version).toBeNull();
  });

  it.each([
    ['an unknown metric', { metric: 'chebyshev' }],
    ['an unknown feature mode', { featureMode: 'log' }],
    ['no points', { points: [] }],
    ['a point that does not match the AP list', { points: [{ f: 0, x: 0, y: 0, v: [-50] }] }],
  ])('rejects %s and keeps the old map', (_what, change) => {
    const e = loaded({ ...map, version: 'old' });
    expect(() => e.loadRadioMap({ ...map, ...change } as unknown as RadioMap)).toThrow();
    expect(e.version).toBe('old');
  });
});
