/**
 * C-08: one door to "where am I?" (Project.md §13 C8, LLD §3.4.2).
 *
 * Every provider sits behind the PositionProvider interface. The manager uses the first
 * available one in the order: the user's preference, WiFi, QR, manual. When a provider
 * reports an error it moves on to the next one and marks the last position "approximate".
 *
 * Two ways to listen:
 *   onFix (constructor)  every fix, unfiltered: live navigation counts repeated fixes
 *                        (floor change and off-route need two that agree)
 *   subscribe()          for drawing: only when the dot moved >= 0.5 m, or the floor, the
 *                        method or "approximate" changed; at most 5 times a second
 */
import type { Location, Position } from '../../api/types';
import type { Fix } from '../../state/liveNavigation';
import type { FixListener, PositioningProvider } from '.';

export type ProviderId = Fix['method'];

export interface PositionProvider {
  readonly id: ProviderId;
  isAvailable(): boolean;
  start(onFix: FixListener, onError: () => void): void;
  stop(): void;
}

export type CurrentPosition = Fix & { approximate: boolean };
export type PositionListener = (current: CurrentPosition) => void;

export const FALLBACK_ORDER: ProviderId[] = ['wifi', 'qr', 'manual'];
export const MIN_MOVE_M = 0.5;
export const MIN_NOTIFY_GAP_MS = 200;

/** Wrap one of the existing providers. `make` is called on every start. */
export function asProvider(
  id: ProviderId,
  make: (onError: () => void) => PositioningProvider,
  isAvailable: () => boolean = () => true,
): PositionProvider {
  let inner: PositioningProvider | null = null;
  return {
    id,
    isAvailable,
    start(onFix, onError) {
      inner = make(onError);
      inner.start(onFix);
    },
    stop() {
      inner?.stop();
      inner = null;
    },
  };
}

export class PositionManager {
  private providers: Map<ProviderId, PositionProvider>;
  private running: PositionProvider | null = null;
  private generation = 0; // fixes and errors of an earlier run are ignored
  private failed = new Set<ProviderId>();
  private preferred: ProviderId | null = null;
  private current: CurrentPosition | null = null;
  private listeners = new Set<PositionListener>();
  private shown: CurrentPosition | null = null;
  private shownAt = -Infinity;
  private later: ReturnType<typeof setTimeout> | null = null;

  constructor(
    providers: PositionProvider[],
    private onFix: FixListener = () => undefined,
  ) {
    this.providers = new Map(providers.map((p) => [p.id, p]));
  }

  /** The provider that is running now. */
  get active(): ProviderId | null {
    return this.running?.id ?? null;
  }

  /** Start the best available provider; providers that failed before get a new chance. */
  start() {
    this.failed.clear();
    this.startBest();
  }

  stop() {
    this.halt();
    if (this.later) clearTimeout(this.later);
    this.later = null;
  }

  setPreferred(id: ProviderId | null) {
    this.preferred = id;
    this.start();
  }

  /** Switch to one provider now (the user tapped the map, or stopped a demo walk). */
  use(id: ProviderId) {
    const provider = this.providers.get(id);
    if (!provider || this.running === provider) return;
    this.run(provider);
  }

  /** Run a provider that is not in the list, e.g. a simulated walk along a route. */
  run(provider: PositionProvider) {
    this.halt();
    this.running = provider;
    const generation = this.generation;
    provider.start(
      (fix) => {
        if (generation === this.generation) this.accept(fix);
      },
      () => {
        if (generation === this.generation) this.fail(provider.id);
      },
    );
  }

  /** A single fix that does not come from the running provider (a scanned QR sticker). */
  accept(fix: Fix) {
    this.current = { ...fix, approximate: false };
    this.onFix(fix);
    this.notify();
  }

  selectPoint(position: Position, accuracyM = 2) {
    this.use('manual');
    this.accept({ position, accuracyM, method: 'manual' });
  }

  selectRoom(room: Location) {
    this.selectPoint({ buildingCode: room.building, floor: room.floor, x: room.x, y: room.y });
  }

  getCurrent(): CurrentPosition | null {
    return this.current;
  }

  subscribe(listener: PositionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private halt() {
    this.generation += 1;
    this.running?.stop();
    this.running = null;
  }

  private startBest() {
    const order = this.preferred ? [this.preferred, ...FALLBACK_ORDER] : FALLBACK_ORDER;
    const next = order
      .map((id) => this.providers.get(id))
      .find((p) => p && !this.failed.has(p.id) && p.isAvailable());
    if (next) this.run(next);
    else this.halt();
  }

  private fail(id: ProviderId) {
    this.failed.add(id);
    if (this.current) {
      this.current = { ...this.current, approximate: true };
      this.notify();
    }
    this.startBest();
  }

  private changed(a: CurrentPosition, b: CurrentPosition) {
    return (
      a.method !== b.method ||
      a.approximate !== b.approximate ||
      a.position.floor !== b.position.floor ||
      a.position.buildingCode !== b.position.buildingCode ||
      Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y) >= MIN_MOVE_M
    );
  }

  private notify() {
    if (this.later || !this.current) return; // a pending call will deliver the newest one
    if (this.shown && !this.changed(this.shown, this.current)) return;
    const wait = this.shownAt + MIN_NOTIFY_GAP_MS - Date.now();
    if (wait > 0) {
      this.later = setTimeout(() => {
        this.later = null;
        this.notify();
      }, wait);
      return;
    }
    this.shown = this.current;
    this.shownAt = Date.now();
    for (const listener of this.listeners) listener(this.current);
  }
}
