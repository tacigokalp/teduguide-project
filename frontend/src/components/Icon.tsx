/** Line icons from the 491 prototype (24×24, stroke). Decorative: always aria-hidden. */
import type { ReactNode } from 'react';

export type IconName =
  | 'search' | 'mic' | 'map' | 'wave' | 'access' | 'layers' | 'pin' | 'home' | 'nav' | 'back' | 'x' | 'clock'
  | 'arrow-r' | 'stairs' | 'sparkle' | 'volume' | 'stop' | 'user' | 'building' | 'check' | 'mail' | 'door'
  | 'book' | 'star' | 'compass' | 'target' | 'elev' | 'wifi' | 'settings' | 'qr' | 'turn-l' | 'turn-r' | 'up' | 'flag' | 'share';

const P = (d: string) => <path d={d} />;

const ICONS: Record<IconName, ReactNode> = {
  search: <><circle cx="11" cy="11" r="7" />{P('m20 20-3.5-3.5')}</>,
  mic: <><rect x="9" y="3" width="6" height="12" rx="3" />{P('M5 11a7 7 0 0 0 14 0M12 18v3')}</>,
  map: <>{P('M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2')}{P('M9 4v14M15 6v14')}</>,
  wave: <>{P('M6 9v6M10 6v12M14 4v16M18 9v6')}</>,
  access: <><circle cx="12" cy="4" r="1.6" />{P('M8 8h8l-2 4h-1l1 8M9 8l1 4M9 20l3-8')}</>,
  layers: <>{P('m12 3 9 5-9 5-9-5 9-5z')}{P('m3 13 9 5 9-5M3 17l9 5 9-5')}</>,
  pin: <>{P('M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z')}<circle cx="12" cy="9" r="2.5" /></>,
  home: <>{P('m3 11 9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z')}</>,
  nav: <>{P('M12 2 4 22l8-4 8 4z')}</>,
  back: <>{P('M15 6 9 12l6 6')}</>,
  x: <>{P('m6 6 12 12M18 6 6 18')}</>,
  clock: <><circle cx="12" cy="12" r="9" />{P('M12 7v5l3 2')}</>,
  'arrow-r': <>{P('M5 12h14M13 6l6 6-6 6')}</>,
  stairs: <>{P('M3 21h4v-4h4v-4h4V9h4V5h3')}</>,
  sparkle: <>{P('M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6')}</>,
  volume: <>{P('M4 9v6h4l5 4V5L8 9H4z')}{P('M17 8a5 5 0 0 1 0 8')}</>,
  stop: <><rect x="6" y="6" width="12" height="12" rx="1" /></>,
  user: <><circle cx="12" cy="8" r="4" />{P('M4 21a8 8 0 0 1 16 0')}</>,
  building: <><rect x="4" y="3" width="16" height="18" rx="1" />{P('M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2')}</>,
  check: <>{P('m5 12 5 5L20 7')}</>,
  mail: <><rect x="2" y="4" width="20" height="16" rx="2" />{P('m2 7 10 7 10-7')}</>,
  door: <><rect x="4" y="3" width="16" height="18" rx="1" />{P('M14 12h.01')}</>,
  book: <>{P('M4 3h13a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4')}{P('M4 3v18M8 7h8M8 11h6')}</>,
  star: <>{P('M12 2l3.1 6.3L22 9.3l-5 4.9 1.2 6.9L12 18l-6.2 3.1L7 14.2 2 9.3l6.9-1z')}</>,
  compass: <><circle cx="12" cy="12" r="9" />{P('m9 15 2-6 4-2-2 6-4 2z')}</>,
  target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" />{P('M12 2v3M12 19v3M2 12h3M19 12h3')}</>,
  elev: <><rect x="4" y="3" width="16" height="18" rx="2" />{P('M10 10l2-3 2 3M10 14l2 3 2-3')}</>,
  wifi: <>{P('M5 12.5a9.5 9.5 0 0 1 14 0')}{P('M8.5 15.5a5 5 0 0 1 7 0')}<circle cx="12" cy="18.5" r="1" /></>,
  settings: <><circle cx="12" cy="12" r="3" />{P('M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z')}</>,
  qr: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" />{P('M14 14h3v3M21 14v7h-4M14 18v3')}</>,
  'turn-l': <>{P('M14 20v-7a4 4 0 0 0-4-4H5')}{P('m9 5-4 4 4 4')}</>,
  'turn-r': <>{P('M10 20v-7a4 4 0 0 1 4-4h5')}{P('m15 5 4 4-4 4')}</>,
  up: <>{P('M12 20V5')}{P('m6 11 6-6 6 6')}</>,
  flag: <>{P('M5 21V4')}{P('M5 4h11l-2 4 2 4H5')}</>,
  share: <><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" />{P('m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4')}</>,
};

export function Icon({ name, size = 20, className = '', strokeWidth = 1.8 }: { name: IconName; size?: number; className?: string; strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      {ICONS[name]}
    </svg>
  );
}
