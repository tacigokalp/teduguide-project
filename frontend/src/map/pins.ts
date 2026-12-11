/** Round icon pins for places people look for (3D view and the "On this floor" list). */
import type { LocationType } from '../api/types';
import type { IconName } from '../components/Icon';

export const PIN: Partial<Record<LocationType, { icon: IconName; color: string }>> = {
  wc: { icon: 'pin', color: '#38bdf8' },
  cafe: { icon: 'clock', color: '#f472b6' },
  kitchenette: { icon: 'clock', color: '#f472b6' },
  library: { icon: 'book', color: '#a78bfa' },
  study: { icon: 'book', color: '#a78bfa' },
  prayer: { icon: 'star', color: '#facc15' },
  info: { icon: 'star', color: '#fb923c' },
  amphitheatre: { icon: 'layers', color: '#fb923c' },
  lab: { icon: 'sparkle', color: '#c084fc' },
  terrace: { icon: 'compass', color: '#4ade80' },
  meeting: { icon: 'user', color: '#60a5fa' },
};

