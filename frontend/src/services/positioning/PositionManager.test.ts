/** UT-POS-001 (C-08): provider order wifi -> qr -> manual, with fake providers. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Route } from '../../api/types';
import type { Fix } from '../../state/liveNavigation';
import { ManualProvider, SimulatedProvider, type FixListener } from '.';
import { asProvider, PositionManager, type PositionProvider, type ProviderId } from './PositionManager';

const fix = (x: number, y = 0, floor = 0, method: Fix['method'] = 'wifi'): Fix => ({
  position: { buildingCode: 'D', floor, x, y },
  accuracyM: 2,
  method,
});

function fake(id: ProviderId, available = true) {
  const f = {
    id,
    available,
    running: false,
    starts: 0,
    send: (() => undefined) as FixListener,
    error: () => {},
    isAvailable: () => f.available,
    start(onFix: FixListener, onError: () => void) {
      f.running = true;
      f.starts += 1;
      f.send = onFix;
      f.error = onError;
    },
    stop() {
      f.running = false;
    },
  };
  return f satisfies PositionProvider;
}

function setup() {
  const wifi = fake('wifi');
  const qr = fake('qr');
  const manual = fake('manual');
  const every: Fix[] = [];
  const shown = vi.fn();
  const manager = new PositionManager([manual, qr, wifi], (f) => every.push(f));
  manager.subscribe(shown);
  return { wifi, qr, manual, every, shown, manager };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('UT-POS-001 fallback order', () => {
  it('uses WiFi first, then QR, then manual, whatever the list order', () => {
    const { wifi, qr, manual, manager } = setup();
    manager.start();
    expect(manager.active).toBe('wifi');
    wifi.error();
    expect(manager.active).toBe('qr');
    expect(wifi.running).toBe(false);
    qr.error();
    expect(manager.active).toBe('manual');
    manual.error();
    expect(manager.active).toBeNull();
  });

  it('skips providers that are not available', () => {
    const { wifi, qr, manager } = setup();
    wifi.available = false;
    qr.available = false;
    manager.start();
    expect(manager.active).toBe('manual');
    expect(wifi.starts).toBe(0);
  });

  it('takes the preferred provider first and still falls back in order', () => {
    const { manual, manager } = setup();
    manager.setPreferred('manual');
    expect(manager.active).toBe('manual');
    manual.error();
    expect(manager.active).toBe('wifi');
  });

  it('gives a failed provider a new chance on start()', () => {
    const { wifi, manager } = setup();
    manager.start();
    wifi.error();
    manager.start();
    expect(manager.active).toBe('wifi');
  });

  it('falls back when a provider fails inside start()', () => {
    const qr = fake('qr');
    const broken: PositionProvider = {
      id: 'wifi',
      isAvailable: () => true,
      start: (_onFix, onError) => onError(),
      stop: () => {},
    };
    const manager = new PositionManager([broken, qr]);
    manager.start();
    expect(manager.active).toBe('qr');
    expect(qr.running).toBe(true);
  });

  it('ignores fixes and errors that arrive after a provider was stopped', () => {
    const { wifi, qr, every, manager } = setup();
    manager.start();
    const late = wifi.send;
    const lateError = wifi.error;
    manager.use('manual');
    late(fix(9));
    lateError();
    expect(every).toEqual([]);
    expect(manager.active).toBe('manual');
    expect(qr.starts).toBe(0);
  });
});

describe('what listeners hear', () => {
  const xs = (shown: ReturnType<typeof vi.fn>) => shown.mock.calls.map((c) => c[0].position.x);

  it('passes every fix to onFix but draws only real moves', () => {
    const { wifi, every, shown, manager } = setup();
    manager.start();
    for (const x of [0, 0, 0.3, 0.5]) {
      wifi.send(fix(x));
      vi.advanceTimersByTime(1000);
    }
    expect(every).toHaveLength(4);
    expect(xs(shown)).toEqual([0, 0.5]);
    expect(manager.getCurrent()?.position.x).toBe(0.5);
  });

  it('draws a floor change or a new method even without movement', () => {
    const { wifi, shown, manager } = setup();
    manager.start();
    wifi.send(fix(0));
    vi.advanceTimersByTime(1000);
    wifi.send(fix(0, 0, 1));
    vi.advanceTimersByTime(1000);
    manager.accept(fix(0, 0, 1, 'qr'));
    expect(shown).toHaveBeenCalledTimes(3);
  });

  it('notifies at most five times a second and never loses the newest position', () => {
    const { wifi, shown, manager } = setup();
    manager.start();
    for (let x = 1; x <= 10; x++) {
      wifi.send(fix(x));
      vi.advanceTimersByTime(50);
    }
    vi.advanceTimersByTime(500);
    expect(shown.mock.calls.length).toBeLessThanOrEqual(4); // 0.5 s of fixes
    expect(xs(shown).at(-1)).toBe(10);
  });

  it('marks the last position approximate after an error, until the next fix', () => {
    const { wifi, shown, manager } = setup();
    manager.start();
    wifi.send(fix(1));
    vi.advanceTimersByTime(1000);
    wifi.error();
    expect(shown.mock.calls.at(-1)?.[0].approximate).toBe(true);
    vi.advanceTimersByTime(1000);
    manager.selectPoint(fix(1).position);
    expect(shown.mock.calls.at(-1)?.[0]).toMatchObject({ approximate: false, method: 'manual' });
  });

  it('stops after unsubscribe and after stop()', () => {
    const { wifi, manager } = setup();
    const listener = vi.fn();
    const off = manager.subscribe(listener);
    manager.start();
    off();
    wifi.send(fix(1));
    expect(listener).not.toHaveBeenCalled();
    manager.stop();
    expect(wifi.running).toBe(false);
  });
});

describe('with the real providers', () => {
  it('selectRoom puts the dot on the room by hand', () => {
    const every: Fix[] = [];
    const manual = new ManualProvider();
    const manager = new PositionManager([asProvider('manual', () => manual)], (f) => every.push(f));
    manager.selectRoom({ locationId: 1, code: 'D1', name: 'D1', type: 'classroom', building: 'D', floor: 1, x: 3, y: 4, accessible: true });
    expect(every).toEqual([{ position: { buildingCode: 'D', floor: 1, x: 3, y: 4 }, accuracyM: 2, method: 'manual' }]);
  });

  it('a simulated walk moves the dot along the route', () => {
    const route = {
      steps: [{ floor: 0, polyline: [[0, 0], [6, 0]] }],
    } as unknown as Route;
    const manager = new PositionManager([]);
    const shown: number[] = [];
    manager.subscribe((c) => shown.push(c.position.x));
    manager.run(asProvider('simulated', () => new SimulatedProvider(route, 'D', { intervalMs: 300, stepM: 2 })));
    vi.advanceTimersByTime(3000);
    expect(shown).toEqual([0, 2, 4, 6]);
  });
});
