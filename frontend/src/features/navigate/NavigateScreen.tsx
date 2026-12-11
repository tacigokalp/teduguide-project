/**
 * Navigation screen (B-12 + B-14): route preview -> step by step -> Arrived.
 * Speaks each new step in voice mode, vibrates on turns, follows the floor of the current step.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import type { RouteStep } from '../../api/types';
import { Button, Card, ErrorBox, floorLabel, Screen, Spinner } from '../../components/ui';
import { useAsync } from '../../lib/useAsync';
import { FloorMap, FloorSwitcher } from '../../map/FloorMap';
import { speak, vibrate } from '../../services/speech';
import { useOnline } from '../../services/offline';
import { useNavigation } from '../../state/NavigationProvider';
import { useSettings } from '../../state/settings';

const ICON: Record<RouteStep['type'], string> = { walk: '↑', turn: '↱', stairs: '⇅', elevator: '⇵', arrive: '◎' };

function stepIcon(s: RouteStep) {
  if (s.type === 'turn') return s.turn === 'left' ? '↰' : '↱';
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

  return (
    <Screen title={t('navigate.to', { place: destination.code })}>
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
            <Card>
              <p className="text-sm text-text2">{t('navigate.preview')}</p>
              <p className="text-lg font-semibold">{summary}</p>
              {route.accessible && <p className="text-green">{t('navigate.stepFreeRoute')}</p>}
            </Card>
          ) : (
            step && (
              <Card className="border-2 border-red/60">
                <div aria-live="assertive" aria-atomic="true" className="flex items-center gap-4">
                  <span aria-hidden="true" className="text-5xl">
                    {stepIcon(step)}
                  </span>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-text2">
                      {t('navigate.stepOf', { n: state.stepIndex + 1, total: route.steps.length })}
                    </p>
                    <p className="text-2xl font-bold">{text(step)}</p>
                  </div>
                </div>
              </Card>
            )
          )}

          <FloorSwitcher floors={floors.data} current={shownFloor} highlight={route.floorsInvolved} onChange={setViewFloor} />
          <FloorMap floor={current} route={route} position={nav.position} accuracyM={nav.accuracyM} destination={destination} className="h-72" />

          {state.status === 'ROUTE_READY' ? (
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={nav.start}>{t('navigate.start')}</Button>
              <Button variant="secondary" onClick={() => { nav.reset(); navigate('/'); }}>
                {t('common.cancel')}
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <Button onClick={nav.next}>{t('navigate.next')}</Button>
              <Button variant="secondary" aria-pressed={settings.voice} onClick={() => update({ voice: !settings.voice })}>
                {settings.voice ? t('navigate.voiceOn') : t('navigate.voiceOff')}
              </Button>
              <Button variant="secondary" onClick={() => { nav.reset(); navigate('/'); }}>
                {t('navigate.end')}
              </Button>
            </div>
          )}

          {state.status !== 'ROUTE_READY' && nav.positionSource !== 'wifi' && (
            <Button variant="ghost" onClick={() => nav.simulateWalk({ intervalMs: 700, noiseM: 0.5 })}>
              {t('navigate.simulate')}
            </Button>
          )}

          <section aria-labelledby="steps-h">
            <h2 id="steps-h" className="mb-2 text-sm font-semibold uppercase tracking-wide text-text2">
              {t('navigate.steps')}
            </h2>
            <ol className="space-y-1">
              {route.steps.map((s) => (
                <li
                  key={s.index}
                  aria-current={state.status !== 'ROUTE_READY' && s.index === state.stepIndex ? 'step' : undefined}
                  className={`flex gap-3 rounded-xl px-3 py-2 ${
                    state.status !== 'ROUTE_READY' && s.index === state.stepIndex ? 'bg-cardHi text-text' : s.index < state.stepIndex ? 'text-text3' : 'text-text2'
                  }`}
                >
                  <span aria-hidden="true">{stepIcon(s)}</span>
                  <span className="flex-1">{text(s)}</span>
                  <span className="font-mono text-xs">{floorLabel(s.floor)}</span>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </Screen>
  );
}
