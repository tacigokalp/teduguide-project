/**
 * Navigation screen (B-12 + B-14): route preview -> step by step -> Arrived.
 * Speaks each new step in voice mode, vibrates on turns, follows the floor of the current step.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { RouteStep } from '../../api/types';
import { Icon, type IconName } from '../../components/Icon';
import { Button, Card, ErrorBox, floorLabel, focus, IconTile, Screen, Spinner, TypeBadge, useFloorName } from '../../components/ui';
import { useAsync } from '../../lib/useAsync';
import { FloorMap } from '../../map/FloorMap';
import { speak, vibrate } from '../../services/speech';
import { useOnline } from '../../services/offline';
import { useNavigation } from '../../state/NavigationProvider';
import { useSettings } from '../../state/settings';

const ICON: Record<RouteStep['type'], IconName> = { walk: 'up', turn: 'turn-r', stairs: 'stairs', elevator: 'elev', arrive: 'flag' };

function stepIcon(s: RouteStep): IconName {
  if (s.type === 'turn') return s.turn === 'left' ? 'turn-l' : s.turn === 'right' ? 'turn-r' : 'up';
  return ICON[s.type];
}

export function NavigateScreen({ block = 'D' }: { block?: string }) {
  const { t, i18n } = useTranslation();
  const tr = i18n.language.startsWith('tr');
  const nav = useNavigation();
  const { state, destination } = nav;
  const { settings, update } = useSettings();
  const navigate = useNavigate();
  const online = useOnline();
  const floors = useAsync(() => api.floors(block), [block]);
  const route = state.route;
  const step = route?.steps[state.stepIndex];
  const [viewFloor, setViewFloor] = useState<number | null>(null);
  const shownFloor = viewFloor ?? step?.floor ?? nav.position?.floor ?? route?.floorsInvolved[0] ?? 0;
  const current = floors.data?.find((f) => f.floor === shownFloor);
  const spoken = useRef<string>('');
  const text = (s: RouteStep) => (tr ? s.textTr : s.text);
  const floorName = useFloorName();

  // follow the active step's floor automatically
  useEffect(() => setViewFloor(null), [state.stepIndex, state.status]);

  useEffect(() => {
    if (state.status === 'ARRIVED') {
      if (settings.haptics) vibrate('arrive');
      navigate('/arrived', { replace: true });
    }
  }, [state.status, navigate, settings.haptics]);

  // voice + haptics for every new step while navigating
  useEffect(() => {
    if (state.status !== 'NAVIGATING' || !step) return;
    const key = `${state.stepIndex}:${i18n.language}`;
    if (spoken.current === key) return;
    spoken.current = key;
    if (settings.voice) speak(text(step), i18n.language);
    if (settings.haptics && step.type === 'turn' && step.turn && step.turn !== 'straight') vibrate(step.turn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status, state.stepIndex, settings.voice, settings.haptics, i18n.language]);

  const summary = useMemo(
    () =>
      route
        ? t('navigate.summary', {
            m: Math.round(route.distanceM),
            min: Math.max(1, Math.round(route.etaSec / 60)),
            floors: route.floorsInvolved.map(floorLabel).join(' → '),
          })
        : '',
    [route, t],
  );

  if (state.status === 'IDLE' || !destination) {
    return (
      <Screen title={t('navigate.title')}>
        <Card>
          <p>{t('navigate.noDestination')}</p>
          <Link to="/" className="mt-2 inline-block text-blue underline">
            {t('common.home')}
          </Link>
        </Card>
      </Screen>
    );
  }

  const navigating = state.status === 'NAVIGATING' || state.status === 'REROUTING';
  const nextStep = route?.steps[state.stepIndex + 1];
  const floorsUsed = route ? route.floorsInvolved.length - 1 : 0;

  return (
    <Screen
      title={`${destination.code} · ${floorName(destination.floor)}`}
      eyebrow={t('navigate.navigatingTo')}
      actions={
        navigating ? (
          <span aria-hidden="true" className="mr-1 h-2 w-2 animate-pulse rounded-full bg-green shadow-[0_0_0_4px_rgba(34,197,94,0.25)]" />
        ) : undefined
      }
    >
      {!online && route && <p className="text-sm text-orange">{t('offline.lastRoute')}</p>}

      {state.status === 'PROCESSING' && <Spinner label={t('navigate.finding')} />}

      {state.status === 'ERROR' && state.error && (
        <>
          <ErrorBox message={t(`errors.${state.error.code}`, { defaultValue: state.error.message })} onRetry={nav.retry} />
          {state.error.code === 'NO_ACCESSIBLE_ROUTE' && (
            <Button variant="secondary" onClick={() => update({ stepFree: false })}>
              {t('navigate.allowStairs')}
            </Button>
          )}
          {(state.error.code === 'NETWORK' || state.error.code === 'TIMEOUT') && (
            <Button variant="secondary" onClick={() => void nav.useLastRoute()}>
              {t('offline.showLast')}
            </Button>
          )}
          {state.error.code === 'POSITION_OFF_GRAPH' && (
            <Link to="/position?next=navigate" className="text-blue underline">
              {t('navigate.setPosition')}
            </Link>
          )}
        </>
      )}

      {route && floors.data && current && (
        <>
          {state.status === 'REROUTING' && (
            <p role="status" className="rounded-xl bg-orange px-3 py-2 font-semibold text-bg">
              {t('navigate.rerouting')}
            </p>
          )}

          {state.status === 'ROUTE_READY' ? (
            <Card className="!p-3.5">
              <div className="flex items-center gap-3">
                <IconTile icon="nav" tone="red" size="lg" />
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-text3">{t('navigate.preview')}</p>
                  <p className="text-[15px] font-semibold">{summary}</p>
                  {route.accessible && (
                    <p className="mt-0.5 flex items-center gap-1 text-[12px] text-green">
                      <Icon name="access" size={13} /> {t('navigate.stepFreeRoute')}
                    </p>
                  )}
                </div>
              </div>
            </Card>
          ) : (
            step && (
              <>
                <Card className="!p-3.5">
                  <div aria-live="assertive" aria-atomic="true" className="flex items-center gap-3">
                    <IconTile icon={stepIcon(step)} tone={step.type === 'stairs' || step.type === 'elevator' ? 'orange' : 'blue'} size="lg" />
                    <div className="min-w-0 flex-1">
                      {step.distanceM >= 1 && (
                        <p className="flex items-baseline gap-1.5">
                          <span className="text-[26px] font-bold leading-none tracking-tight">{Math.round(step.distanceM)}</span>
                          <span className="text-[12px] text-text2">m</span>
                        </p>
                      )}
                      <p className={`${step.distanceM >= 1 ? 'mt-1 text-[13px] text-text2' : 'text-[18px] font-bold'} leading-snug`}>{text(step)}</p>
                    </div>
                  </div>
                </Card>
                <div className="flex items-center justify-between gap-3 rounded-[10px] border border-line bg-bg2 px-3 py-2.5 text-[11.5px]">
                  <span className="flex min-w-0 items-center gap-2 text-text2">
                    {nextStep && (
                      <>
                        <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded bg-orange/15 text-orange">
                          <Icon name={stepIcon(nextStep)} size={11} strokeWidth={2.2} />
                        </span>
                        <span className="truncate">
                          {t('navigate.then')} {text(nextStep)}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-text3">{t('navigate.stepOf', { n: state.stepIndex + 1, total: route.steps.length })}</span>
                </div>
              </>
            )
          )}

          <FloorMap
            floor={current}
            route={route}
            position={nav.position}
            accuracyM={nav.accuracyM}
            destination={destination}
            floors={floors.data}
            onFloorChange={setViewFloor}
            block={block}
            className="h-[300px]"
          />

          <ol aria-hidden="true" className="-mx-1 flex items-start overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
            {route.steps.map((s, i) => {
              const done = state.status !== 'ROUTE_READY' && i < state.stepIndex;
              const now = state.status !== 'ROUTE_READY' && i === state.stepIndex;
              const big = s.type === 'stairs' || s.type === 'elevator';
              return (
                <li key={s.index} className="flex min-w-0 flex-1 items-start">
                  <span className="flex min-w-[46px] flex-col items-center">
                    {big ? (
                      <span className="flex h-[26px] w-[26px] items-center justify-center rounded-[7px] bg-blue/15 text-blue shadow-[0_0_0_3px_rgba(59,130,246,0.14)]">
                        <Icon name={stepIcon(s)} size={13} />
                      </span>
                    ) : (
                      <span
                        className={`my-2 h-2.5 w-2.5 rounded-full ${i === 0 ? 'bg-green' : s.type === 'arrive' ? 'bg-orange' : now ? 'bg-red' : done ? 'bg-text3' : 'bg-text2'}`}
                      />
                    )}
                    <span className={`mt-1 font-mono text-[9px] ${now ? 'text-text' : 'text-text3'}`}>{s.distanceM >= 1 ? `${Math.round(s.distanceM)} m` : floorLabel(s.floor)}</span>
                  </span>
                  {i < route.steps.length - 1 && <span className="mt-3 h-px min-w-[6px] flex-1 border-t border-dashed border-lineHi" />}
                </li>
              );
            })}
          </ol>

          <div className="grid grid-cols-3 gap-2">
            <Stat big={t('navigate.minutes', { min: Math.max(1, Math.round(route.etaSec / 60)) })} small={t('navigate.arrival')} />
            <Stat big={`${Math.round(route.distanceM)} m${floorsUsed ? ` · ${floorsUsed} ${t('navigate.fl')}` : ''}`} small={t('navigate.distance')} />
            <Stat
              big={nav.accuracyM ? `±${Math.round(nav.accuracyM)} m` : t('navigate.manual')}
              small={t('navigate.accuracy')}
              green={!!nav.accuracyM}
            />
          </div>

          <div className="flex items-center gap-3 rounded-[13px] border border-line bg-card px-3.5 py-3">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange shadow-[0_0_0_4px_rgba(245,158,11,0.14)]" />
            <div className="min-w-0 flex-1">
              <p className="text-[9.5px] font-bold uppercase tracking-[0.06em] text-text3">{t('navigate.destination')}</p>
              <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold">
                {destination.code}
                <TypeBadge type={destination.type} small />
              </p>
            </div>
            <span className="font-mono text-[10.5px] font-bold text-red">
              {destination.building} · {floorName(destination.floor)}
            </span>
          </div>

          {state.status === 'ROUTE_READY' ? (
            <div className="grid grid-cols-[2fr_1fr] gap-2">
              <Button onClick={nav.start}>
                <Icon name="nav" size={16} />
                {t('navigate.start')}
              </Button>
              <Button variant="secondary" onClick={() => { nav.reset(); navigate('/'); }}>
                {t('common.cancel')}
              </Button>
            </div>
          ) : (
            <>
              <Button className="!min-h-[50px]" onClick={nav.next}>
                {t('navigate.next')}
                <Icon name="arrow-r" size={16} />
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={settings.voice}
                  onClick={() => update({ voice: !settings.voice })}
                  className={`flex min-h-touch items-center justify-center gap-1.5 rounded-[11px] border text-[13px] font-semibold ${focus} ${
                    settings.voice ? 'border-blue bg-blue text-white' : 'border-line bg-card text-text'
                  }`}
                >
                  <Icon name="volume" size={14} />
                  {settings.voice ? t('navigate.voiceOn') : t('navigate.voiceOff')}
                </button>
                <button
                  type="button"
                  onClick={() => { nav.reset(); navigate('/'); }}
                  className={`flex min-h-touch items-center justify-center gap-1.5 rounded-[11px] border border-red/40 bg-card text-[13px] font-semibold text-red ${focus}`}
                >
                  <Icon name="stop" size={13} />
                  {t('navigate.end')}
                </button>
              </div>
            </>
          )}

          {state.status !== 'ROUTE_READY' && nav.positionSource !== 'wifi' && (
            <Button variant="ghost" onClick={() => nav.simulateWalk({ intervalMs: 700, noiseM: 0.5 })}>
              <Icon name="wave" size={15} />
              {t('navigate.simulate')}
            </Button>
          )}

          <details className="rounded-[13px] border border-line bg-card px-3.5 py-2.5">
            <summary className={`cursor-pointer text-[11px] font-bold uppercase tracking-[0.08em] text-text3 ${focus}`}>
              <span id="steps-h">{t('navigate.steps')}</span>
            </summary>
            <ol aria-labelledby="steps-h" className="mt-2 space-y-1">
              {route.steps.map((s) => (
                <li
                  key={s.index}
                  aria-current={state.status !== 'ROUTE_READY' && s.index === state.stepIndex ? 'step' : undefined}
                  className={`flex items-center gap-3 rounded-lg px-2 py-1.5 text-[13px] ${
                    state.status !== 'ROUTE_READY' && s.index === state.stepIndex ? 'bg-cardHi text-text' : s.index < state.stepIndex ? 'text-text3' : 'text-text2'
                  }`}
                >
                  <Icon name={stepIcon(s)} size={14} />
                  <span className="flex-1">{text(s)}</span>
                  <span className="font-mono text-[10px]">{floorLabel(s.floor)}</span>
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
    </Screen>
  );
}

function Stat({ big, small, green = false }: { big: string; small: string; green?: boolean }) {
  return (
    <div className="rounded-[11px] border border-line bg-card px-2.5 py-2">
      <p className={`text-[12.5px] font-bold ${green ? 'text-green' : 'text-text'}`}>{big}</p>
      <p className="mt-0.5 text-[9.5px] text-text3">{small}</p>
    </div>
  );
}
