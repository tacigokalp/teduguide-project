/** Small shared UI pieces so all screens look the same (design tokens in tailwind.config.ts). */
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import type { Location } from '../api/types';
import { useOnline } from '../services/offline';
import { LanguageSwitch } from './LanguageSwitch';

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue';

export function Screen({ title, children, back = true, actions }: { title: string; children: ReactNode; back?: boolean; actions?: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 bg-bg px-4 pb-10 pt-4 text-text">
      <header className="flex items-center gap-2">
        {back && (
          <button type="button" onClick={() => navigate(-1)} aria-label={t('common.back')} className={`min-h-touch min-w-touch rounded-full bg-card text-xl ${focus}`}>
            <span aria-hidden="true">←</span>
          </button>
        )}
        <h1 className="flex-1 text-xl font-bold">{title}</h1>
        {actions}
        <LanguageSwitch />
      </header>
      {children}
    </main>
  );
}

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' }) {
  const look =
    variant === 'primary' ? 'bg-redStrong text-white' : variant === 'secondary' ? 'bg-card text-text hover:bg-cardHi' : 'bg-transparent text-text2 hover:text-text';
  return <button type="button" {...props} className={`min-h-touch rounded-2xl px-4 font-semibold disabled:opacity-50 ${look} ${focus} ${className}`} />;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl bg-card p-4 ${className}`}>{children}</section>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-text2">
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

export function TypeBadge({ type }: { type: string }) {
  const { t } = useTranslation();
  return <span className="rounded-full bg-cardHi px-2 py-0.5 font-mono text-xs text-text2">{t(`types.${type}`, { defaultValue: type })}</span>;
}

export function floorLabel(floor: number) {
  return floor === 0 ? 'G' : floor === 5 ? 'R' : String(floor);
}

export function LocationRow({ loc, onNavigate }: { loc: Location; onNavigate?: (l: Location) => void }) {
  const { t, i18n } = useTranslation();
  const name = i18n.language.startsWith('tr') ? loc.nameTr ?? loc.name : loc.name;
  return (
    <li className="flex items-center gap-3 rounded-2xl bg-card p-3">
      <Link to={`/place/${loc.locationId}`} className={`flex-1 rounded-xl ${focus}`}>
        <p className="font-mono text-sm text-red">{loc.code}</p>
        <p className="font-semibold">{name}</p>
        <p className="mt-1 flex items-center gap-2 text-sm text-text2">
          <TypeBadge type={loc.type} />
          {t('common.blockFloor', { block: loc.building, floor: floorLabel(loc.floor) })}
        </p>
        {loc.occupants?.length ? <p className="mt-1 text-sm text-text3">{loc.occupants.map((o) => `${o.title ?? ''} ${o.name}`.trim()).join(', ')}</p> : null}
      </Link>
      {onNavigate && (
        <Button onClick={() => onNavigate(loc)} aria-label={t('common.navigateTo', { place: loc.code })}>
          {t('common.go')}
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
