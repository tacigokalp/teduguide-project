/** UT-UI-004: Route layer on FloorMap: one polyline per floor for a test route. */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '../i18n';
import type { Floor, Route } from '../api/types';
import { FloorMap, routeLayersByFloor } from './FloorMap';

const route: Route = {
  distanceM: 40,
  etaSec: 40,
  floorsInvolved: [0, 2],
  accessible: false,
  steps: [
    { index: 0, type: 'walk', text: '', textTr: '', distanceM: 10, floor: 0, turn: null, polyline: [[10, 20], [20, 20]] },
    { index: 1, type: 'turn', text: '', textTr: '', distanceM: 5, floor: 0, turn: 'left', polyline: [[20, 20], [20, 25]] },
    { index: 2, type: 'stairs', text: '', textTr: '', distanceM: 0, floor: 0, turn: null, polyline: [[20, 25]] },
    { index: 3, type: 'walk', text: '', textTr: '', distanceM: 25, floor: 2, turn: null, polyline: [[20, 25], [45, 25]] },
    { index: 4, type: 'arrive', text: '', textTr: '', distanceM: 0, floor: 2, turn: null, polyline: [[45, 25]] },
  ],
};

const floor = (f: number): Floor => ({ floor: f, label: String(f), svgUrl: `/floorplans/D/${f}.webp`, widthM: 110, heightM: 30, bounds: [[0, 0], [30, 110]], aligned: true });

describe('routeLayersByFloor', () => {
  it('makes one polyline per floor, joining consecutive steps', () => {
    const layers = routeLayersByFloor(route);
    expect([...layers.keys()]).toEqual([0, 2]);
    expect(layers.get(0)).toEqual([[10, 20], [20, 20], [20, 25]]);
    expect(layers.get(2)).toEqual([[20, 25], [45, 25]]);
  });
  it('is empty without a route', () => expect(routeLayersByFloor(null).size).toBe(0));
});

describe('FloorMap', () => {
  it('draws exactly one route line on each floor of the route', () => {
    for (const f of [0, 2]) {
      const { container, unmount } = render(<FloorMap floor={floor(f)} route={route} />);
      const lines = container.querySelectorAll('path.tg-route');
      expect(lines).toHaveLength(1);
      unmount();
    }
  });

  it('draws no route line on a floor the route does not use, but shows the floor picture', () => {
    const { container } = render(<FloorMap floor={floor(1)} route={route} />);
    expect(container.querySelectorAll('path.tg-route')).toHaveLength(0);
    expect(container.querySelector('img.leaflet-image-layer')?.getAttribute('src')).toBe('/floorplans/D/1.webp');
  });

  it('shows the user dot only on the user\'s floor', () => {
    const pos = { buildingCode: 'D', floor: 2, x: 30, y: 25 };
    const on = render(<FloorMap floor={floor(2)} position={pos} accuracyM={3} />);
    expect(on.container.querySelectorAll('path[fill="#22c55e"][stroke="#fff"]')).toHaveLength(1);
    on.unmount();
    const off = render(<FloorMap floor={floor(0)} position={pos} />);
    expect(off.container.querySelectorAll('path[fill="#22c55e"][stroke="#fff"]')).toHaveLength(0);
  });
});

describe('floor changes (stairs / lift badge)', () => {
  it('marks where the route leaves this floor, with direction and number of floors', async () => {
    const { floorChangesOn } = await import('./FloorMap');
    expect(floorChangesOn(route, 0)).toEqual([{ x: 20, y: 25, kind: 'stairs', delta: 2 }]);
    expect(floorChangesOn(route, 2)).toEqual([]);
  });

  it('shows the floor column with the viewed floor pressed', () => {
    const floors = [floor(0), floor(1), floor(2)];
    const { getByRole } = render(<FloorMap floor={floor(0)} route={route} floors={floors} onFloorChange={() => undefined} />);
    expect(getByRole('button', { name: 'Floor 0' })).toHaveAttribute('aria-pressed', 'true');
    expect(getByRole('button', { name: 'Floor 2' })).toHaveAttribute('aria-pressed', 'false');
  });
});
