/** C-14 wiring: steps move the dot, only while navigating. */
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { indexGraph } from '../nav/graph';
import { NavGraphCache, QrAnchorProvider } from '../services/positioning';
import { MotionTracker } from '../services/positioning/MotionTracker';
import { NavigationProvider, useNavigation } from './NavigationProvider';
import { SettingsProvider } from './settings';

afterEach(() => vi.restoreAllMocks());

describe('NavigationProvider dead reckoning', () => {
  it('moves the dot with each step while navigating, and stops the sensors afterwards', async () => {
    let step!: (headingRad: number, steps: number) => void;
    const stop = vi.fn();
    vi.spyOn(MotionTracker, 'available').mockReturnValue(true);
    const start = vi.spyOn(MotionTracker, 'start').mockImplementation((onStep) => {
      step = onStep;
      return stop;
    });
    const dest = { locationId: 'x', code: 'D032', building: 'D', floor: 0, x: 60, y: 20 } as never;
    vi.spyOn(api, 'route').mockResolvedValue({
      totalDistanceM: 50,
      steps: [{ type: 'walk', floor: 0, polyline: [[10, 20], [60, 20]] }],
    } as never);
    let nav!: ReturnType<typeof useNavigation>;
    function Probe() {
      nav = useNavigation();
      return null;
    }
    render(
      <SettingsProvider>
        <NavigationProvider>
          <Probe />
        </NavigationProvider>
      </SettingsProvider>,
    );
    act(() => nav.setManualPosition({ buildingCode: 'D', floor: 0, x: 10, y: 20 }));
    await act(async () => {
      await nav.goTo(dest);
    });
    expect(start).not.toHaveBeenCalled(); // a route alone does not use the sensors
    act(() => nav.start());
    const before = nav.position!;
    act(() => step(0, 2));
    expect(nav.position!.x).toBeGreaterThan(before.x + 0.5);
    act(() => nav.reset());
    expect(stop).toHaveBeenCalled();
  });

  it('keeps the dot on the corridor when walking on from a scanned sticker', async () => {
    let step!: (headingRad: number, steps: number) => void;
    vi.spyOn(MotionTracker, 'available').mockReturnValue(true);
    vi.spyOn(MotionTracker, 'start').mockImplementation((onStep) => {
      step = onStep;
      return vi.fn();
    });
    vi.spyOn(NavGraphCache, 'get').mockResolvedValue(
      indexGraph({
        nodes: [
          { id: 'a', floor: 0, x: 0, y: 20 },
          { id: 'b', floor: 0, x: 60, y: 20 },
        ],
        edges: [{ from: 'a', to: 'b', lengthM: 60 }],
      } as never),
    );
    vi.spyOn(QrAnchorProvider.prototype, 'scan').mockResolvedValue({
      position: { buildingCode: 'D', floor: 0, x: 10, y: 22 },
      accuracyM: 1.5,
      method: 'qr',
    });
    vi.spyOn(api, 'route').mockResolvedValue({
      totalDistanceM: 50,
      steps: [{ type: 'walk', floor: 0, polyline: [[10, 20], [60, 20]] }],
    } as never);
    let nav!: ReturnType<typeof useNavigation>;
    function Probe() {
      nav = useNavigation();
      return null;
    }
    render(
      <SettingsProvider>
        <NavigationProvider>
          <Probe />
        </NavigationProvider>
      </SettingsProvider>,
    );
    await act(async () => {
      await nav.scanQr('any');
    });
    expect(nav.position!.y).toBe(22); // the sticker itself is not moved
    await act(async () => {
      await nav.goTo({ locationId: 'x', code: 'D032' } as never);
    });
    act(() => nav.start());
    act(() => step(0, 1));
    expect(nav.position!.y).toBe(20);
  });
});
