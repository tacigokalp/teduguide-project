/**
 * C-12: two-stage k-NN on the phone (Project.md §13 C12, LLD §3.4.3).
 *
 * A copy of backend/app/positioning/knn.py, which is the reference: the rules are
 * written there, and the parity test (LocalKnnEstimator.test.ts) keeps both equal.
 * Change a rule in Python first, then here, then run tools/make_parity_fixture.py.
 *
 * Nothing here touches the network: the scan never leaves the phone.
 */

/** The radio map in the client format (LLD §3.4.1). */
export interface RadioMap {
  version?: string;
  building?: string;
  featureMode: 'raw' | 'rank';
  metric: 'euclidean' | 'manhattan' | 'cosine';
  missingDbm: number;
  floorK: number;
  posK: number;
  tauDb: number;
  minKnownAps: number;
  aps: string[];
  points: { f: number; x: number; y: number; v: number[] }[];
}

export interface ScanResult {
  bssid: string;
  rssi: number;
}

export interface WifiFix {
  floor: number;
  x: number;
  y: number;
  confidence: number;
  errorM: number;
  knownAps: number;
  /** true when the app should ask for a QR code or a manual position instead */
  fallbackRequired: boolean;
}

export const CLIP_DBM = -90;
export const MISSING_DBM = -100;
export const MIN_ERROR_M = 1.5;
export const FULL_CONFIDENCE_APS = 6;
export const MIN_CONFIDENCE = 0.25;
const EPS = 1e-6;

/** Replace signal strengths by ranks: weakest heard = 1, equal values share the lower rank, not heard = 0. */
function toRanks(row: number[], missing: number): number[] {
  const heard = row.filter((v) => v > missing);
  return row.map((v) => (v > missing ? heard.filter((other) => other < v).length + 1 : 0));
}

function distance(a: number[], b: number[], metric: RadioMap['metric']): number {
  let sum = 0;
  if (metric === 'manhattan') {
    for (let i = 0; i < a.length; i++) sum += Math.abs(b[i] - a[i]);
    return sum;
  }
  if (metric === 'euclidean') {
    for (let i = 0; i < a.length; i++) sum += (b[i] - a[i]) ** 2;
    return Math.sqrt(sum);
  }
  // cosine, on "signal above missing" so that not-heard APs do not dominate the angle
  const base = a.some((v) => v < 0) ? MISSING_DBM : 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - base;
    const y = b[i] - base;
    sum += x * y;
    aa += x * x;
    bb += y * y;
  }
  const norm = Math.sqrt(aa) * Math.sqrt(bb);
  return 1 - sum / (norm === 0 ? 1 : norm);
}

export class LocalKnnEstimator {
  private map: RadioMap | null = null;
  private slots = new Map<string, number>();
  private features: number[][] = [];

  loadRadioMap(map: RadioMap): void {
    if (!['euclidean', 'manhattan', 'cosine'].includes(map.metric)) throw new Error(`Unknown metric: ${map.metric}`);
    if (!['raw', 'rank'].includes(map.featureMode)) throw new Error(`Unknown featureMode: ${map.featureMode}`);
    if (!map.points.length || map.points.some((p) => p.v.length !== map.aps.length)) {
      throw new Error('Radio map points do not match its AP list');
    }
    this.map = map;
    this.slots = new Map(map.aps.map((bssid, i) => [bssid.toLowerCase(), i]));
    this.features = map.points.map((p) => this.toFeatures(p.v));
  }

  get version(): string | null {
    return this.map?.version ?? null;
  }

  /** null if no radio map is loaded or fewer than minKnownAps of its APs are heard. */
  estimate(scan: ScanResult[]): WifiFix | null {
    const map = this.map;
    if (!map) return null;

    const vector = new Array<number>(map.aps.length).fill(map.missingDbm);
    for (const { bssid, rssi } of scan) {
      const slot = this.slots.get(bssid.toLowerCase());
      if (slot !== undefined && rssi >= CLIP_DBM && rssi > vector[slot]) vector[slot] = rssi;
    }
    const known = vector.filter((v) => v > map.missingDbm).length;
    if (known < map.minKnownAps) return null;

    const query = this.toFeatures(vector);
    const d = this.features.map((f) => distance(query, f, map.metric));
    // Array.sort is stable: equal distances keep the order of the points in the map
    const order = d.map((_, i) => i).sort((i, j) => d[i] - d[j]);

    const votes = new Map<number, number>();
    for (const i of order.slice(0, map.floorK)) {
      const f = map.points[i].f;
      votes.set(f, (votes.get(f) ?? 0) + 1 / (d[i] + EPS));
    }
    // largest total wins; equal totals: the lower floor
    const floor = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];

    const near = order.filter((i) => map.points[i].f === floor).slice(0, map.posK);
    const raw = near.map((i) => 1 / (d[i] + EPS));
    const total = raw.reduce((s, w) => s + w, 0);
    const weights = raw.map((w) => w / total);
    const x = near.reduce((s, i, k) => s + weights[k] * map.points[i].x, 0);
    const y = near.reduce((s, i, k) => s + weights[k] * map.points[i].y, 0);
    const spread = Math.sqrt(
      near.reduce((s, i, k) => s + weights[k] * ((map.points[i].x - x) ** 2 + (map.points[i].y - y) ** 2), 0),
    );
    const meanDistance = near.reduce((s, i) => s + d[i], 0) / near.length;
    const confidence = Math.exp(-meanDistance / map.tauDb) * Math.min(1, known / FULL_CONFIDENCE_APS);

    return {
      floor,
      x,
      y,
      confidence,
      errorM: Math.max(spread, MIN_ERROR_M),
      knownAps: known,
      fallbackRequired: confidence < MIN_CONFIDENCE,
    };
  }

  private toFeatures(row: number[]): number[] {
    return this.map?.featureMode === 'rank' ? toRanks(row, this.map.missingDbm) : row;
  }
}
