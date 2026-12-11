/**
 * Which way the phone points (compass), for the direction arrow on the "you" dot.
 * Android Chrome: 'deviceorientationabsolute' (no permission needed).
 * iPhone Safari: 'deviceorientation' with webkitCompassHeading, after requestPermission() on a tap.
 */
import { useEffect, useState } from 'react';

/** Measured on campus (S-04, 02.12.2026): "up" on the D-block plans points to about 46° (north-east). */
export const PLAN_UP_BEARING = 46;

type OrientationEventIOS = DeviceOrientationEvent & { webkitCompassHeading?: number };
type OrientationCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };

export function headingSupported(): boolean {
  return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window && 'ontouchstart' in window;
}

/** Must be called from a tap on iPhone; elsewhere it resolves true at once. */
export async function requestHeadingPermission(): Promise<boolean> {
  const ctor = (typeof DeviceOrientationEvent !== 'undefined' ? DeviceOrientationEvent : undefined) as unknown as OrientationCtor | undefined;
  if (typeof ctor?.requestPermission !== 'function') return true;
  try {
    return (await ctor.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

/** Heading in degrees clockwise from north, or null (off, unsupported or not known yet). */
export function useHeading(enabled: boolean): number | null {
  const [heading, setHeading] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) {
      setHeading(null);
      return;
    }
    const onEvent = (e: Event) => {
      const o = e as OrientationEventIOS;
      const h = typeof o.webkitCompassHeading === 'number' ? o.webkitCompassHeading : o.absolute && o.alpha !== null ? (360 - o.alpha) % 360 : null;
      if (h === null) return;
      setHeading((prev) => (prev === null || Math.abs(((h - prev + 540) % 360) - 180) > 3 ? h : prev));
    };
    window.addEventListener('deviceorientationabsolute', onEvent);
    window.addEventListener('deviceorientation', onEvent);
    return () => {
      window.removeEventListener('deviceorientationabsolute', onEvent);
      window.removeEventListener('deviceorientation', onEvent);
    };
  }, [enabled]);
  return heading;
}
