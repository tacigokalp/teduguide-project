import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Location, NavGraph } from '../../api/types';
import { renderApp } from '../../test/render';
import { checkFloor, linkFloors, shaftOf } from './GraphEditor';

const n = (id: string, floor: number, kind: 'stairs' | 'elevator' | 'door' | 'corridor', extra = {}) => ({ id, floor, x: 0, y: 0, kind, accessible: kind !== 'stairs', ...extra });

describe('graph editor helpers', () => {
  it('shaftOf strips block and floor from a ref code', () => {
    expect(shaftOf('D-2-W-STAIR')).toBe('W-STAIR');
    expect(shaftOf('D-0-LIFT')).toBe('LIFT');
  });

  it('"Link floors" joins the same shaft on consecutive floors only', () => {
    const g: NavGraph = {
      block: 'D',
      version: 1,
      nodes: [n('s0', 0, 'stairs', { refCode: 'D-0-W-STAIR' }), n('s1', 1, 'stairs', { refCode: 'D-1-W-STAIR' }), n('s3', 3, 'stairs', { refCode: 'D-3-W-STAIR' }), n('l0', 0, 'elevator', { refCode: 'D-0-LIFT' }), n('l1', 1, 'elevator', { refCode: 'D-1-LIFT' })],
      edges: [],
    };
    const out = linkFloors(g);
    expect(out.edges.map((e) => `${e.from}-${e.to}:${e.kind}:${e.accessible}`).sort()).toEqual(['l0-l1:elevator:true', 's0-s1:stairs:false']);
    expect(linkFloors(out).edges).toHaveLength(2); // running it twice adds nothing
  });

  it('checkFloor lists rooms without doors and unreachable doors', () => {
    const g: NavGraph = {
      block: 'D',
      version: 1,
      nodes: [n('d1', 2, 'door', { room: 'D201' }), n('c1', 2, 'corridor'), n('d2', 2, 'door', { room: 'D203' })],
      edges: [{ from: 'd1', to: 'c1', kind: 'walk', weightM: 2, accessible: true }],
    };
    const rooms = [{ code: 'D201', floor: 2 }, { code: 'D203', floor: 2 }, { code: 'D205', floor: 2 }] as Location[];
    expect(checkFloor(g, rooms, 2)).toEqual({ noDoor: ['D205'], unreachable: ['D203'] });
  });
});

describe('graph editor page', () => {
  it('opens with the draft graph and the tools', async () => {
    renderApp('/author/graph');
    expect(await screen.findByRole('heading', { name: 'Graph editor' })).toBeInTheDocument();
    expect(await screen.findByText(/This graph is a DRAFT/)).toBeInTheDocument();
    expect(screen.getByRole('toolbar', { name: 'Tools' })).toBeInTheDocument();
    expect(await screen.findByText(/Rooms without a door: none/)).toBeInTheDocument();
  });
});
