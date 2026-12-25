/**
 * B-13: Positioning on the phone (Project.md §8 and §12 B10/B15, §13 C12).
 *
 * Every way of knowing the user's position is a *provider* with the same interface
 * (Strategy pattern), so the rest of the app does not care where a fix came from:
 *   ManualProvider     user picks a room or taps the map        (all devices, baseline)
 *   QrAnchorProvider   QR sticker "tg:v1:D:0:D032" or ?at=D-0-D032 (all devices with a camera)
 *   WifiProvider       Android app only, via Area C's Capacitor plugin (C12)
 *   SimulatedProvider  replays a walk along a route (demo safety net + tests)
 * MapMatcher snaps fixes onto the corridors; NavGraphCache keeps the walking graph on the phone.
 */
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { api } from '../../api/client';
import type { NavGraph, Position, Route } from '../../api/types';
import type { Fix } from '../../state/liveNavigation';
import { indexGraph, nearestEdgePoint, type Indexed } from '../../nav/graph';
import campus from '../../data/campus.D.json';
import navD from '../../data/nav.D.json';

export type FixListener = (fix: Fix) => void;

export interface PositioningProvider {
  readonly method: Fix['method'];
  start(onFix: FixListener): void;
  stop(): void;
}

// ---------------- QR payloads ----------------
export interface QrTarget {
  building: string;
  floor: number;
  code: string;
}

/** Accepts "tg:v1:D:0:D032", "D-0-D032" and URLs like "https://tedu-guide.vercel.app/?at=D-0-D032". */
export function parseQrPayload(raw: string): QrTarget | null {
  let s = raw.trim();
  try {
    const u = new URL(s);
    const at = u.searchParams.get('at');
    if (at) s = at;
  } catch {
    // not a URL
  }
  const m = s.match(/^(?:tg:v1:)?([A-Za-z]{1,2})[:-](-?\d)[:-]([\w-]+)$/);
  if (!m) return null;
  return { building: m[1].toUpperCase(), floor: Number(m[2]), code: m[3].toUpperCase() };
}

export const qrPayloadFor = (t: QrTarget) => `tg:v1:${t.building}:${t.floor}:${t.code}`;

/**
 * B-13: a sticker the app knows itself needs no server. Rooms resolve to their door on the
 * walking map; fixed points (entrances, stairs, lifts) to their node, e.g. "tg:v1:D:0:S-ENTRANCE"
 * -> node D-0-S-ENTRANCE (the main entrance). Anything else goes to POST /position.
 */
export function localQrPosition(t: QrTarget): Position | null {
  if (t.building !== 'D') return null;
  const nodes = navD.nodes as { x: number; y: number; floor: number; kind: string; room: string | null; refCode?: string | null }[];
  const anchor = nodes.find((n) => n.refCode?.toUpperCase() === `D-${t.floor}-${t.code}`);
  const room = campus.locations.find((l) => l.code.toUpperCase() === t.code && l.floor === t.floor);
  const door = room ? nodes.find((n) => n.kind === 'door' && n.room === room.code) : undefined;
  const p = anchor ?? door ?? room;
  return p ? { buildingCode: 'D', floor: t.floor, x: p.x, y: p.y } : null;
}

// ---------------- providers ----------------
export class ManualProvider implements PositioningProvider {
  readonly method = 'manual' as const;
  private listener: FixListener | null = null;
  start(onFix: FixListener) {
    this.listener = onFix;
  }
  stop() {
    this.listener = null;
  }
  /** Called by the manual position screen. */
  set(position: Position, accuracyM = 2) {
    this.listener?.({ position, accuracyM, method: 'manual' });
  }
}

export class QrAnchorProvider implements PositioningProvider {
  readonly method = 'qr' as const;
  private listener: FixListener | null = null;
  start(onFix: FixListener) {
    this.listener = onFix;
  }
  stop() {
    this.listener = null;
  }
  /** Resolve a scanned payload through the server (POST /position, method "qr").
   *  The fix is returned, and also sent to the listener if this provider was started. */
  async scan(payload: string): Promise<Fix> {
    const target = parseQrPayload(payload);
    if (!target) throw new Error('Not a TEDU Guide QR code');
    const here = localQrPosition(target);
    let fix: Fix;
    if (here) fix = { position: here, accuracyM: 1.5, method: 'qr' };
    else {
      const res = await api.position({ method: 'qr', qrPayload: qrPayloadFor(target), rssi: null, manual: null });
      fix = { position: res.position, accuracyM: res.errorEstimateM, method: 'qr' };
    }
    this.listener?.(fix);
    return fix;
  }
}

/**
 * Replays a walk along a route: one fix every `intervalMs`, moving `speed` m per fix,
 * with optional random noise (to test smoothing). Used for the demo and E2E-NAV-003.
 */
export class SimulatedProvider implements PositioningProvider {
  readonly method = 'simulated' as const;
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(
    private route: Route,
    private building = 'D',
    private opts: { intervalMs?: number; stepM?: number; noiseM?: number; random?: () => number } = {},
  ) {}

  /** All points of the walk, in order (exported for tests). */
  static walkPoints(route: Route, stepM = 1.5): { floor: number; x: number; y: number }[] {
    const pts: { floor: number; x: number; y: number }[] = [];
    for (const s of route.steps) {
      const line = s.polyline;
      if (line.length === 1) {
        pts.push({ floor: s.floor, x: line[0][0], y: line[0][1] });
        continue;
      }
      for (let k = 1; k < line.length; k++) {
        const [ax, ay] = line[k - 1];
        const [bx, by] = line[k];
        const len = Math.hypot(bx - ax, by - ay);
        const n = Math.max(1, Math.ceil(len / stepM));
        for (let i = 0; i <= n; i++) pts.push({ floor: s.floor, x: ax + ((bx - ax) * i) / n, y: ay + ((by - ay) * i) / n });
      }
    }
    // after stairs/lift the next walking step starts on the new floor; repeat that point so the
    // floor change is confirmed by two fixes (see liveNavigation.smooth)
    const out: typeof pts = [];
    for (const p of pts) {
      const prev = out[out.length - 1];
      if (prev && prev.floor !== p.floor) out.push(p);
      out.push(p);
    }
    return out;
  }

  start(onFix: FixListener) {
    const pts = SimulatedProvider.walkPoints(this.route, this.opts.stepM ?? 1.5);
    const rnd = this.opts.random ?? Math.random;
    const noise = this.opts.noiseM ?? 0;
    let i = 0;
    this.timer = setInterval(() => {
      if (i >= pts.length) return this.stop();
      const p = pts[i++];
      onFix({
        position: { buildingCode: this.building, floor: p.floor, x: p.x + (rnd() - 0.5) * 2 * noise, y: p.y + (rnd() - 0.5) * 2 * noise },
        accuracyM: Math.max(1, noise),
        method: 'simulated',
      });
    }, this.opts.intervalMs ?? 1000);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

/** Shape of Area C's Capacitor plugin (C9/C12). Only available inside the Android app. */
interface WifiScannerPlugin {
  scan(): Promise<{ results: { bssid: string; rssi: number }[] }>;
}

export function wifiPlugin(): WifiScannerPlugin | null {
  const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: Record<string, unknown> } }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return (cap.Plugins?.WifiScanner as WifiScannerPlugin | undefined) ?? null;
}

/** Android app only: scan every ~3 s and ask the server where we are (POST /position, method "wifi"). */
export class WifiProvider implements PositioningProvider {
  readonly method = 'wifi' as const;
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(
    private onFallback: () => void,
    private intervalMs = 3000,
  ) {}
  static available() {
    return wifiPlugin() !== null;
  }
  start(onFix: FixListener) {
    const plugin = wifiPlugin();
    if (!plugin) return this.onFallback();
    const tick = async () => {
      try {
        const { results } = await plugin.scan();
        const res = await api.position({ method: 'wifi', rssi: results, qrPayload: null, manual: null });
        if (res.fallbackRequired) return this.onFallback();
        onFix({ position: res.position, accuracyM: res.errorEstimateM, method: 'wifi' });
      } catch {
        this.onFallback();
      }
    };
    void tick();
    this.timer = setInterval(() => void tick(), this.intervalMs);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

// ---------------- graph cache + map matching ----------------
const GRAPH_KEY = (b: string) => `tg.graph.${b}`;

/** Downloads the walking graph once and keeps it on the phone (IndexedDB), so map matching works offline. */
export const NavGraphCache = {
  async get(building: string): Promise<Indexed | null> {
    try {
      const fresh = await api.navGraph(building);
      await idbSet(GRAPH_KEY(building), fresh).catch(() => undefined);
      return indexGraph(fresh);
    } catch {
      const cached = (await idbGet(GRAPH_KEY(building)).catch(() => undefined)) as NavGraph | undefined;
      return cached ? indexGraph(cached) : null;
    }
  },
};

export const SNAP_MAX_M = 4;

/** Put the dot on the nearest corridor if it is within 4 m; otherwise leave it where it is. */
export function snapToGraph(g: Indexed | null, p: Position, maxM = SNAP_MAX_M): { position: Position; snapped: boolean } {
  if (!g) return { position: p, snapped: false };
  const e = nearestEdgePoint(g, p.floor, p.x, p.y);
  if (!e || e.distance > maxM) return { position: p, snapped: false };
  return { position: { ...p, x: Math.round(e.x * 100) / 100, y: Math.round(e.y * 100) / 100 }, snapped: true };
}
