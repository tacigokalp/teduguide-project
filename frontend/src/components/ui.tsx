/**
 * Shared UI pieces in the look of the 491 prototype (design tokens in tailwind.config.ts):
 * dark cards with a thin border, icon tiles, coloured type badges and the bottom menu.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import type { Location, LocationType } from '../api/types';
import { useOnline } from '../services/offline';
import { Icon, type IconName } from './Icon';
import { LanguageSwitch } from './LanguageSwitch';

export const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue';

/** One user screen: header (back, title, language) + content + the bottom menu. */
export function Screen({
  title,
  eyebrow,
  children,
  back = true,
  actions,
  menu = true,
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
  back?: boolean;
  actions?: ReactNode;
  menu?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="mx-auto min-h-screen max-w-md bg-bg text-text">
      <main className={`flex flex-col gap-4 px-[18px] pt-[max(env(safe-area-inset-top),12px)] ${menu ? 'pb-28' : 'pb-10'}`}>
        <header className="flex items-center gap-2.5">
          {back && (
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label={t('common.back')}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-card text-text hover:bg-cardHi ${focus}`}
            >
              <Icon name="back" size={18} />
            </button>
          )}
          <div className="min-w-0 flex-1">
            {eyebrow && <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-text3">{eyebrow}</p>}
            <h1 className="truncate text-lg font-bold tracking-tight">{title}</h1>
          </div>
          {actions}
          <LanguageSwitch />
        </header>
        {children}
      </main>
      {menu && <BottomMenu />}
    </div>
  );
}

const MENU: { to: string; key: string; icon: IconName; end?: boolean }[] = [
  { to: '/', key: 'home', icon: 'home', end: true },
  { to: '/map', key: 'map', icon: 'map' },
  { to: '/navigate', key: 'navigate', icon: 'nav' },
  { to: '/settings', key: 'settings', icon: 'settings' },
];

/** The prototype's tab bar: Home · Map · Navigate · Search. */
export function BottomMenu() {
  const { t } = useTranslation();
  return (
    <nav
      aria-label={t('menu.label')}
      className="fixed inset-x-0 bottom-0 z-[900] mx-auto max-w-md border-t border-line bg-bg/95 px-2 pb-[max(env(safe-area-inset-bottom),14px)] pt-2 backdrop-blur-xl"
    >
      <ul className="flex justify-around">
        {MENU.map((m) => (
          <li key={m.key}>
            <NavLink
              to={m.to}
              end={m.end}
              className={({ isActive }) =>
                `flex min-h-touch min-w-[64px] flex-col items-center gap-1 rounded-xl px-3 py-1 text-[10.5px] font-semibold transition-colors ${focus} ${
                  isActive ? 'text-red' : 'text-text3 hover:text-text2'
                }`
              }
            >
              <Icon name={m.icon} size={22} />
              <span>{t(`menu.${m.key}`)}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'purple' }) {
  const look =
    variant === 'primary'
      ? 'bg-redStrong text-white shadow-[0_8px_24px_rgba(239,68,68,0.28)] hover:brightness-110'
      : variant === 'purple'
        ? 'bg-[#7c3aed] text-white hover:brightness-110'
        : variant === 'secondary'
          ? 'border border-line bg-card text-text hover:bg-cardHi'
          : 'bg-transparent text-text2 hover:text-text';
  return (
    <button
      type="button"
      {...props}
      className={`flex min-h-touch items-center justify-center gap-2 rounded-[13px] px-4 text-[14px] font-semibold disabled:opacity-50 ${look} ${focus} ${className}`}
    />
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-card p-4 ${className}`}>{children}</section>;
}

/** Square tile with an icon (prototype: 30–52 px, rounded, soft colour). */
export function IconTile({ icon, tone = 'muted', size = 'md' }: { icon: IconName; tone?: Tone; size?: 'sm' | 'md' | 'lg' }) {
  const box = size === 'sm' ? 'h-8 w-8 rounded-lg' : size === 'lg' ? 'h-[52px] w-[52px] rounded-[13px]' : 'h-[42px] w-[42px] rounded-[11px]';
  const px = size === 'sm' ? 15 : size === 'lg' ? 26 : 19;
  return (
    <span className={`flex shrink-0 items-center justify-center ${box} ${TONES[tone]}`}>
      <Icon name={icon} size={px} />
    </span>
  );
}

type Tone = 'muted' | 'red' | 'blue' | 'green' | 'orange' | 'purple' | 'cyan';
const TONES: Record<Tone, string> = {
  muted: 'bg-cardHi text-text',
  red: 'bg-red/15 text-red',
  blue: 'bg-blue/15 text-[#93c5fd]',
  green: 'bg-green/15 text-green',
  orange: 'bg-orange/15 text-orange',
  purple: 'bg-purple/15 text-purple',
  cyan: 'bg-cyan/15 text-cyan',
};

/** A row of the prototype's info cards: icon tile, small label, coloured value. */
export function InfoRow({ icon, label, children, tone = 'muted' }: { icon: IconName; label: string; children: ReactNode; tone?: Tone }) {
  return (
    <div className="flex items-start gap-3 rounded-[13px] border border-line bg-card px-3.5 py-3">
      <IconTile icon={icon} tone={tone} size="sm" />
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-text3">{label}</p>
        <div className="text-[13px] font-medium text-text">{children}</div>
      </div>
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-text3">{children}</h2>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center justify-center gap-2 py-5 font-mono text-xs text-text2">
      <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-text3 border-t-red" />
      {label}
    </p>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="rounded-2xl border border-red/40 bg-card p-4">
      <p className="text-text">{message}</p>
      {onRetry && (
        <Button variant="secondary" className="mt-3" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}

const TYPE_TONE: Partial<Record<LocationType, Tone>> = {
  classroom: 'blue',
  meeting: 'blue',
  lab: 'purple',
  amphitheatre: 'orange',
  studio: 'cyan',
  library: 'green',
  study: 'green',
  wc: 'green',
  prayer: 'green',
  kitchenette: 'green',
  cafe: 'green',
  terrace: 'green',
  info: 'green',
};

const TYPE_ICON: Partial<Record<LocationType, IconName>> = {
  library: 'book',
  study: 'book',
  wc: 'pin',
  prayer: 'pin',
  cafe: 'clock',
  kitchenette: 'clock',
  info: 'star',
  terrace: 'compass',
  amphitheatre: 'layers',
  lab: 'sparkle',
};

export const typeIcon = (type: string): IconName => TYPE_ICON[type as LocationType] ?? 'door';
export const typeTone = (type: string): Tone => TYPE_TONE[type as LocationType] ?? 'muted';

export function TypeBadge({ type, small }: { type: string; small?: boolean }) {
  const { t } = useTranslation();
  const tone = TYPE_TONE[type as LocationType];
  const look = tone ? TONES[tone] : 'bg-cardHi text-text2';
  return (
    <span className={`whitespace-nowrap rounded-md font-bold tracking-[0.04em] ${small ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'} ${look}`}>
      {t(`types.${type}`, { defaultValue: type })}
    </span>
  );
}

/** Short floor label for chips: G, 1, 2, -1 … */
export function floorLabel(floor: number) {
  return floor === 0 ? 'G' : floor === 5 ? 'R' : String(floor);
}

/** Long floor name: "Ground floor", "Floor 2", "Floor −1". */
export function useFloorName() {
  const { t } = useTranslation();
  return (floor: number) => (floor === 0 ? t('floors.ground') : t('floors.n', { n: floor }));
}

/** A search result (prototype RoomResultCard). The first result is the best match with a big button. */
export function LocationRow({ loc, onNavigate, best = false }: { loc: Location; onNavigate?: (l: Location) => void; best?: boolean }) {
  const { t, i18n } = useTranslation();
  const floorName = useFloorName();
  const name = i18n.language.startsWith('tr') ? loc.nameTr ?? loc.name : loc.name;
  return (
    <li className={`rounded-[15px] border bg-card p-3.5 ${best ? 'border-lineHi shadow-[0_0_0_1px_rgba(239,68,68,0.18)]' : 'border-line'}`}>
      <div className="flex items-start gap-3">
        <IconTile icon={typeIcon(loc.type)} tone={best ? 'red' : 'muted'} />
        <Link to={`/place/${loc.locationId}`} className={`min-w-0 flex-1 rounded-lg ${focus}`}>
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[17px] font-bold tracking-tight">{loc.code}</span>
            <TypeBadge type={loc.type} small />
            {best && (
              <span className="rounded bg-redStrong px-1.5 py-0.5 text-[9.5px] font-bold tracking-[0.05em] text-white">{t('search.bestMatch')}</span>
            )}
          </span>
          <span className="mt-0.5 block text-[12px] text-text2">{name}</span>
          <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-text3">
            <span className="font-mono text-[10px] font-semibold text-red">{t('common.block', { block: loc.building })}</span>
            <span aria-hidden="true">·</span>
            <span>{floorName(loc.floor)}</span>
            {loc.accessible === true && (
              <span className="flex items-center gap-1 text-green">
                <Icon name="access" size={12} />
                <span className="sr-only">{t('place.stepFree')}</span>
              </span>
            )}
          </span>
          {loc.occupants?.length ? (
            <span className="mt-1 block text-[11.5px] text-text2">{loc.occupants.map((o) => `${o.title ?? ''} ${o.name}`.trim()).join(', ')}</span>
          ) : null}
        </Link>
        {onNavigate && !best && (
          <button
            type="button"
            onClick={() => onNavigate(loc)}
            aria-label={t('common.navigateTo', { place: loc.code })}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[11px] bg-cardHi text-text hover:bg-redStrong hover:text-white ${focus}`}
          >
            <Icon name="nav" size={17} />
          </button>
        )}
      </div>
      {onNavigate && best && (
        <Button className="mt-3 w-full" onClick={() => onNavigate(loc)} aria-label={t('common.navigateTo', { place: loc.code })}>
          <Icon name="nav" size={16} />
          {t('search.startRoute')}
        </Button>
      )}
    </li>
  );
}

export function OfflineBanner() {
  const { t } = useTranslation();
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" aria-live="polite" className="sticky top-0 z-[1000] bg-orange px-4 py-2 text-center text-sm font-semibold text-bg">
      {t('offline.banner')}
    </div>
  );
}
