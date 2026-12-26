/** UT-POS-003: PositionFilter predict/update. */
import { describe, expect, it } from 'vitest';
import type { Fix } from '../../state/liveNavigation';
import { planHeading } from './MotionTracker';
import { MANUAL_SIGMA_M, PositionFilter, QR_SIGMA_M, SIGMA_PER_STEP_M, STEP_M } from './PositionFilter';

const fix = (x: number, y: number, method: Fix['method'] = 'wifi', accuracyM = 3, floor = 0): Fix => ({
  position: { buildingCode: 'D', floor, x, y },
  accuracyM,
  method,
});

describe('PositionFilter', () => {
  it('has nothing to move before the first fix', () => {
    expect(new PositionFilter().predict(0)).toBeNull();
  });

  it('moves one step length and grows sigma with every step', () => {
    const f = new PositionFilter();
    f.update(fix(10, 10, 'manual'));
    const p = f.predict(Math.PI / 2)!;
    expect(p.x).toBeCloseTo(10);
    expect(p.y).toBeCloseTo(10 + STEP_M);
    f.predict(0, 2);
    expect(f.accuracyM).toBeCloseTo(MANUAL_SIGMA_M + 3 * SIGMA_PER_STEP_M);
  });

  it('blends a WiFi fix with a gain that depends on both uncertainties', () => {
    const f = new PositionFilter();
    f.update(fix(0, 0, 'manual')); // sigma 3
    const out = f.update(fix(10, 0, 'wifi', 3)); // equal uncertainty -> half way
    expect(out.position.x).toBeCloseTo(5);
    expect(f.accuracyM).toBeCloseTo(Math.sqrt(4.5));
  });

  it('keeps the gain between 0.2 and 0.9', () => {
    const low = new PositionFilter();
    low.update(fix(0, 0, 'qr'));
    expect(low.update(fix(10, 0, 'wifi', 100)).position.x).toBeCloseTo(2);
    const high = new PositionFilter();
    high.update(fix(0, 0, 'manual'));
    expect(high.update(fix(10, 0, 'wifi', 0.1)).position.x).toBeCloseTo(9);
  });

  it('replaces the estimate after a QR scan, a picked point or a floor change', () => {
    const f = new PositionFilter();
    f.update(fix(0, 0));
    expect(f.update(fix(8, 1, 'qr')).position.x).toBe(8);
    expect(f.accuracyM).toBe(QR_SIGMA_M);
    expect(f.update(fix(20, 2, 'wifi', 3, 1)).position).toMatchObject({ x: 20, floor: 1 });
  });
});

describe('planHeading', () => {
  it('turns compass degrees into an angle on the D block plan', () => {
    expect(planHeading(136)).toBeCloseTo(0); // right
    expect(planHeading(46)).toBeCloseTo(Math.PI / 2); // up
  });
});
