/** PAR-POS-001 (C-12): the phone's GP position gives the answers of the Python reference. */
import { describe, expect, it } from 'vitest';
import parity from './__fixtures__/gp-parity.json';
import { LocalGpEstimator, type GpRadioMap } from './LocalGpEstimator';
import type { WifiFix } from './LocalKnnEstimator';

const map = parity.map as unknown as GpRadioMap;
const cases = parity.cases as unknown as { scan: [string, number][]; expected: WifiFix | null }[];
const ask = (e: LocalGpEstimator, scan: [string, number][]) =>
  e.estimate(scan.map(([bssid, rssi]) => ({ bssid, rssi })));

describe('PAR-POS-001 GP map: same answers as Python', () => {
  it('floor, position, confidence on all 200 scans', () => {
    const estimator = new LocalGpEstimator();
    estimator.loadRadioMap(map);
    expect(cases).toHaveLength(200);
    cases.forEach((c, n) => {
      const got = ask(estimator, c.scan);
      const where = `case ${n}`;
      if (!c.expected) return expect(got, where).toBeNull();
      expect(got, where).not.toBeNull();
      expect(got!.floor, where).toBe(c.expected.floor);
      expect(Math.hypot(got!.x - c.expected.x, got!.y - c.expected.y), where).toBeLessThanOrEqual(0.001);
      expect(got!.errorM, where).toBeCloseTo(c.expected.errorM, 3);
      expect(got!.confidence, where).toBeCloseTo(c.expected.confidence, 5);
      expect([got!.knownAps, got!.fallbackRequired], where).toEqual([c.expected.knownAps, c.expected.fallbackRequired]);
    });
  });

  it('gives no answer before a map is loaded, and keeps the old map when a new one is broken', () => {
    const e = new LocalGpEstimator();
    expect(ask(e, cases[0].scan)).toBeNull();
    expect(e.version).toBeNull();
    e.loadRadioMap({ ...map, version: 'old' });
    for (const change of [{ method: 'knn' }, { floors: [] }, { aps: [...map.aps, 'ff:ff'] }]) {
      expect(() => e.loadRadioMap({ ...map, ...change } as unknown as GpRadioMap)).toThrow();
    }
    expect(e.version).toBe('old');
  });
});

describe('the error estimate', () => {
  it('is never smaller than 1.5 m, even with a single possible cell', () => {
    const e = new LocalGpEstimator();
    e.loadRadioMap({ ...map, floors: map.floors.map((f) => ({ ...f, cells: f.cells.slice(0, 1) })) });
    const answered = cases.map((c) => ask(e, c.scan)).filter((fix) => fix !== null);
    expect(answered.length).toBeGreaterThan(100);
    expect(new Set(answered.map((fix) => fix.errorM))).toEqual(new Set([1.5]));
  });
});
