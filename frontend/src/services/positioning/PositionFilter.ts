/**
 * C-14: keeps one position estimate between absolute fixes (LLD "Fusion").
 *
 * predict(): a step moves the point and makes it less certain.
 * update():  a WiFi fix pulls the point towards itself, more strongly the less certain we are.
 *            A scanned QR sticker or a point the user picked replaces the estimate.
 * The point is not snapped to corridors here; the caller does that for what it shows.
 */
import type { Position } from '../../api/types';
import type { Fix } from '../../state/liveNavigation';

export const STEP_M = 0.68; // step length used in test-app
export const SIGMA_PER_STEP_M = 0.15;
export const MIN_GAIN = 0.2;
export const MAX_GAIN = 0.9;
export const QR_SIGMA_M = 1.5;
export const MANUAL_SIGMA_M = 3;

export class PositionFilter {
  private position: Position | null = null;
  private sigma = 0;

  /** headingRad: on the floor plan, 0 = +x (right), counter-clockwise. Null before the first fix. */
  predict(headingRad: number, steps = 1): Fix['position'] | null {
    if (!this.position) return null;
    const d = STEP_M * steps;
    this.position = {
      ...this.position,
      x: this.position.x + Math.cos(headingRad) * d,
      y: this.position.y + Math.sin(headingRad) * d,
    };
    this.sigma += SIGMA_PER_STEP_M * steps;
    return this.position;
  }

  update(fix: Fix): Fix {
    const old = this.position;
    const sameFloor = old && old.floor === fix.position.floor && old.buildingCode === fix.position.buildingCode;
    if (fix.method !== 'wifi' || !old || !sameFloor) {
      this.position = fix.position;
      this.sigma = fix.method === 'qr' ? QR_SIGMA_M : fix.method === 'manual' ? MANUAL_SIGMA_M : fix.accuracyM;
      return fix;
    }
    const s2 = this.sigma ** 2;
    const gain = Math.min(MAX_GAIN, Math.max(MIN_GAIN, s2 / (s2 + fix.accuracyM ** 2)));
    this.position = {
      ...old,
      x: old.x + gain * (fix.position.x - old.x),
      y: old.y + gain * (fix.position.y - old.y),
    };
    this.sigma = Math.sqrt((1 - gain) * s2);
    return { ...fix, position: this.position, accuracyM: Math.max(1, this.sigma) };
  }

  get accuracyM(): number {
    return this.sigma;
  }
}
