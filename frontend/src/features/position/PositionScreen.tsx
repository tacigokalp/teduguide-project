/**
 * Manual position screen (B-12) + QR scan (B-13).
 * "Where are you?" -> pick a room from a list, tap the map, or scan a QR sticker.
 * With consent = 'manual', the camera button is not shown.
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components/Icon';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Location } from '../../api/types';
import { Button, Card, ErrorBox, floorLabel, Screen, Spinner } from '../../components/ui';
import { QrScanner } from '../../components/QrScanner';
import { foldTr } from '../../lib/text';
import { useAsync } from '../../lib/useAsync';
import { FloorMap } from '../../map/FloorMap';
import { useNavigation } from '../../state/NavigationProvider';
import { useSettings } from '../../state/settings';

export function PositionScreen({ block = 'D' }: { block?: string }) {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const nav = useNavigation();
  const { settings } = useSettings();
  const [mode, setMode] = useState<'list' | 'map' | 'qr'>('list');
  const [filter, setFilter] = useState('');
  const [floor, setFloor] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const floors = useAsync(() => api.floors(block), [block]);
  const all = useAsync(async () => (await Promise.all((await api.floors(block)).map((f) => api.floorFeatures(block, f.floor)))).flat(), [block]);
  const tr = i18n.language.startsWith('tr');

  const shown = useMemo(() => {
    const q = foldTr(filter);
    return (all.data ?? [])
      .filter((l) => !q || foldTr(`${l.code} ${l.name} ${l.nameTr ?? ''}`).includes(q))
      .sort((a, b) => a.code.localeCompare(b.code))
      .slice(0, 40);
  }, [all.data, filter]);

  const done = async () => {
    if (params.get('next') === 'navigate' && nav.destination) {
      await nav.goTo(nav.destination);
      navigate('/navigate', { replace: true });
    } else if (location.key === 'default') navigate('/', { replace: true }); // opened directly: go home
    else navigate(-1);
  };

  const pickRoom = async (l: Location) => {
    setError(null);
    try {
      const res = await api.position({ method: 'manual', manual: { locationId: l.locationId }, qrPayload: null, rssi: null });
      nav.setManualPosition(res.position, l.code);
      await done();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const onQr = async (payload: string) => {
    setError(null);
    try {
      await nav.scanQr(payload);
      await done();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('position.qrUnknown'));
    }
  };

  const current = floors.data?.find((f) => f.floor === floor);

  return (
    <Screen title={t('position.title')}>
      <p className="text-[13px] text-text2">{t('position.intro')}</p>
      <div role="tablist" aria-label={t('position.how')} className="grid grid-cols-3 gap-1 rounded-[13px] border border-line bg-card p-1">
        {(['list', 'map', ...(settings.consent === 'granted' ? ['qr'] : [])] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m as typeof mode)}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-[10px] text-[12.5px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue ${
              mode === m ? 'bg-redStrong text-white' : 'text-text2 hover:text-text'
            }`}
          >
            <Icon name={m === 'list' ? 'door' : m === 'map' ? 'map' : 'qr'} size={14} />
            {t(`position.mode.${m}`)}
          </button>
        ))}
      </div>
      {error && <ErrorBox message={error} />}

      {mode === 'list' && (
        <Card className="!p-3">
          <label htmlFor="pos-filter" className="sr-only">
            {t('position.filter')}
          </label>
          <div className="flex items-center gap-2 rounded-[11px] border border-line bg-bg2 px-3 focus-within:border-lineHi">
            <Icon name="search" size={15} className="text-text3" />
            <input
              id="pos-filter"
              value={filter}
              placeholder={t('position.filter')}
              onChange={(e) => setFilter(e.target.value)}
              className="min-h-touch w-full bg-transparent text-[14px] text-text outline-none placeholder:text-text3"
            />
          </div>
          {all.loading && <Spinner label={t('common.loading')} />}
          <ul className="mt-2 max-h-[50vh] space-y-1 overflow-y-auto">
            {shown.map((l) => (
              <li key={l.locationId}>
                <button
                  type="button"
                  onClick={() => void pickRoom(l)}
                  className="flex min-h-touch w-full items-center gap-3 rounded-[11px] px-2.5 py-1.5 text-left hover:bg-cardHi focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
                >
                  <span className="w-16 shrink-0 font-mono text-[12.5px] font-semibold text-red">{l.code}</span>
                  <span className="min-w-0 flex-1 truncate text-[13px]">{tr ? l.nameTr ?? l.name : l.name}</span>
                  <span className="shrink-0 rounded-md bg-cardHi px-1.5 py-0.5 font-mono text-[10.5px] text-text2">{floorLabel(l.floor)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {mode === 'map' && floors.data && current && (
        <>
          <FloorMap
            floor={current}
            position={nav.position}
            className="h-[50vh]"
            floors={floors.data}
            allow3d={false}
            onFloorChange={setFloor}
            block={block}
            onMapClick={(x, y) => nav.setManualPosition({ buildingCode: block, floor, x, y })}
          />
          <p className="text-sm text-text2">{t('position.tapMap')}</p>
          <Button disabled={!nav.position} onClick={() => void done()}>
            {t('position.confirm')}
          </Button>
        </>
      )}

      {mode === 'qr' && <QrScanner onResult={(p) => void onQr(p)} />}
    </Screen>
  );
}
