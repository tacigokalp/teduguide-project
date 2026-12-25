/**
 * C-12: the GP map position on the phone, the method the app uses.
 *
 * A copy of backend/app/positioning/gp.py, which is the reference: the rules are written
 * there, and the parity test (LocalGpEstimator.test.ts) keeps both equal. Change a rule in
 * Python first, then here, then run tools/make_parity_fixture.py.
 *
 * Loading computes the predicted signal on every walkable cell (done once); estimating
 * is then cheap. Nothing here touches the network: the scan never leaves the phone.
 */
import {
  CLIP_DBM,
  FULL_CONFIDENCE_APS,
  MIN_CONFIDENCE,
  MIN_ERROR_M,
  type ScanResult,
  type WifiFix,
} from './LocalKnnEstimator';

export interface GpRadioMap {
  method: 'gp';
  version?: string;
  building?: string;
  missingDbm: number;
  minKnownAps: number;
  lengthM: number;
  sigmaF: number;
  sigmaN: number;
  sigmaScan: number;
  temperature: number;
  aps: string[];
  floorAps: number[];
  floors: { f: number; aps: number[]; cells: number[][]; points: { x: number; y: number; v: number[] }[] }[];
}

interface Floor {
  f: number;
  cells: number[][];
  predicted: Float64Array[]; // per cell: the signal of every AP
  variance: Float64Array; // per cell
  aps: number[];
}

/** Lower triangle L with L * L' = a (a is symmetric and positive definite). */
function cholesky(a: number[][]): number[][] {
  const l = a.map((row) => row.map(() => 0));
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j <= i; j++) {
      let s = a[i][j];
      for (let k = 0; k < j; k++) s -= l[i][k] * l[j][k];
      l[i][j] = i === j ? Math.sqrt(s) : s / l[j][j];
    }
  }
  return l;
}

/** x with L * L' * x = b */
function solve(l: number[][], b: number[]): number[] {
  const x = b.slice();
  for (let i = 0; i < x.length; i++) {
    for (let k = 0; k < i; k++) x[i] -= l[i][k] * x[k];
    x[i] /= l[i][i];
  }
  for (let i = x.length - 1; i >= 0; i--) {
    for (let k = i + 1; k < x.length; k++) x[i] -= l[k][i] * x[k];
    x[i] /= l[i][i];
  }
  return x;
}

function prepare(map: GpRadioMap, floor: GpRadioMap['floors'][number]): Floor {
  const kernel = (a: number[], x: number, y: number) =>
    map.sigmaF ** 2 * Math.exp(-Math.hypot(a[0] - x, a[1] - y) / map.lengthM);
  const { points } = floor;
  const noisy = points.map((p, i) =>
    points.map((q, j) => kernel([p.x, p.y], q.x, q.y) + (i === j ? map.sigmaN ** 2 : 0)),
  );
  const l = cholesky(noisy);
  const n = map.aps.length;
  const mean = new Float64Array(n);
  for (const p of points) for (let a = 0; a < n; a++) mean[a] += p.v[a] / points.length;

  const predicted: Float64Array[] = [];
  const variance = new Float64Array(floor.cells.length);
  floor.cells.forEach((cell, c) => {
    const k = points.map((p) => kernel(cell, p.x, p.y));
    const w = solve(l, k);
    const row = Float64Array.from(mean);
    points.forEach((p, i) => {
      for (let a = 0; a < n; a++) row[a] += w[i] * (p.v[a] - mean[a]);
    });
    predicted.push(row);
    variance[c] = map.sigmaF ** 2 - w.reduce((s, wi, i) => s + wi * k[i], 0) + map.sigmaScan ** 2;
  });
  return { f: floor.f, cells: floor.cells, predicted, variance, aps: floor.aps };
}

export class LocalGpEstimator {
  private map: GpRadioMap | null = null;
  private slots = new Map<string, number>();
  private floors: Floor[] = [];

  loadRadioMap(map: GpRadioMap): void {
    if (map.method !== 'gp') throw new Error(`Not a GP radio map: ${String(map.method)}`);
    const broken = map.floors.some(
      (f) => !f.cells.length || !f.points.length || f.points.some((p) => p.v.length !== map.aps.length),
    );
    if (!map.floors.length || broken) throw new Error('Radio map floors are incomplete');
    const floors = [...map.floors].sort((a, b) => a.f - b.f).map((f) => prepare(map, f));
    this.map = map;
    this.slots = new Map(map.aps.map((bssid, i) => [bssid.toLowerCase(), i]));
    this.floors = floors;
  }

  get version(): string | null {
    return this.map?.version ?? null;
  }

  /** null if no radio map is loaded or fewer than minKnownAps of its APs are heard. */
  estimate(scan: ScanResult[]): WifiFix | null {
    const map = this.map;
    if (!map) return null;

    const query = new Array<number>(map.aps.length).fill(map.missingDbm);
    for (const { bssid, rssi } of scan) {
      const slot = this.slots.get(bssid.toLowerCase());
      if (slot !== undefined && rssi >= CLIP_DBM && rssi > query[slot]) query[slot] = rssi;
    }
    const known = map.floorAps.filter((a) => query[a] > map.missingDbm).length;
    if (known < map.minKnownAps) return null;

    const logLikelihood = (floor: Floor, aps: number[]) =>
      floor.predicted.map((row, c) => {
        let square = 0;
        for (const a of aps) square += (row[a] - query[a]) ** 2;
        const v = floor.variance[c];
        return ((-0.5 * square) / v - 0.5 * aps.length * Math.log(v)) / map.temperature;
      });

    const all = this.floors.map((f) => logLikelihood(f, map.floorAps));
    const top = all.reduce((m, ll) => ll.reduce((mm, v) => Math.max(mm, v), m), -Infinity);
    const mass = all.map((ll) => ll.reduce((s, v) => s + Math.exp(v - top), 0));
    // floors are sorted, so equal totals keep the lower floor
    const best = mass.reduce((b, m, i) => (m > mass[b] ? i : b), 0);
    const probability = mass[best] / mass.reduce((s, m) => s + m, 0);

    const floor = this.floors[best];
    const here = logLikelihood(floor, floor.aps);
    const peak = here.reduce((m, v) => Math.max(m, v), -Infinity);
    const raw = here.map((v) => Math.exp(v - peak));
    const total = raw.reduce((s, w) => s + w, 0);
    const x = raw.reduce((s, w, c) => s + (w / total) * floor.cells[c][0], 0);
    const y = raw.reduce((s, w, c) => s + (w / total) * floor.cells[c][1], 0);
    const spread = Math.sqrt(
      raw.reduce((s, w, c) => s + (w / total) * ((floor.cells[c][0] - x) ** 2 + (floor.cells[c][1] - y) ** 2), 0),
    );
    const confidence = probability * Math.min(1, known / FULL_CONFIDENCE_APS);

    return {
      floor: floor.f,
      x,
      y,
      confidence,
      errorM: Math.max(spread, MIN_ERROR_M),
      knownAps: known,
      fallbackRequired: confidence < MIN_CONFIDENCE,
    };
  }
}
