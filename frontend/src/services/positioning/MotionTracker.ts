/**
 * C-14: steps and heading from the phone (Android app only, MotionPlugin.java).
 * On the website nothing is registered and `available()` is false.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface MotionPlugin {
  start(): Promise<void>;
  stop(): Promise<void>;
  addListener(event: 'step', listener: (step: { azimuth: number; count: number }) => void): Promise<PluginListenerHandle>;
}

const Motion = registerPlugin<MotionPlugin>('Motion');

/** D block: walking "right" on the plan (+x) is 136 degrees on the compass (measured, S-04). */
export const PLAN_X_AZIMUTH_DEG = 136;

/** Compass degrees (clockwise from north) -> angle on the floor plan (radians, counter-clockwise from +x). */
export const planHeading = (azimuthDeg: number) => ((PLAN_X_AZIMUTH_DEG - azimuthDeg) * Math.PI) / 180;

export const MotionTracker = {
  available: () => Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('Motion'),

  /** Start counting; returns the function that stops it. A phone without the sensors never calls back. */
  start(onStep: (headingRad: number, steps: number) => void): () => void {
    let stopped = false;
    const handle = Motion.addListener('step', (s) => {
      if (!stopped) onStep(planHeading(s.azimuth), s.count);
    });
    void Motion.start().catch(() => undefined);
    return () => {
      stopped = true;
      void handle.then((h) => h.remove());
      void Motion.stop().catch(() => undefined);
    };
  },
};
