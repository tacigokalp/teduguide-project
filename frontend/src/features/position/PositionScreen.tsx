/**
 * Manual position screen (B-12) + QR scan (B-13).
 * "Where are you?" -> pick a room from a list, tap the map, or scan a QR sticker.
 * With consent = 'manual', the camera button is not shown.
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Location } from '../../api/types';
import { Button, Card, ErrorBox, floorLabel, Screen, Spinner } from '../../components/ui';
import { QrScanner } from '../../components/QrScanner';
import { foldTr } from '../../lib/text';
import { useAsync } from '../../lib/useAsync';
import { FloorMap, FloorSwitcher } from '../../map/FloorMap';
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
      nav.setManualPosition(res.position);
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
      <p className="text-text2">{t('position.intro')}</p>
      <div role="tablist" aria-label={t('position.how')} className="grid grid-cols-3 gap-2">
        {(['list', 'map', ...(settings.consent === 'granted' ? ['qr'] : [])] as const).map((m) => (
          <Button key={m} role="tab" aria-selected={mode === m} variant={mode === m ? 'primary' : 'secondary'} onClick={() => setMode(m as typeof mode)}>
            {t(`position.mode.${m}`)}
          </Button>
        ))}
      </div>
      {error && <ErrorBox message={error} />}

      {mode === 'list' && (
        <Card>
          <label htmlFor="pos-filter" className="mb-1 block text-sm text-text2">
            {t('position.filter')}
          </label>
          <input
            id="pos-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="min-h-touch w-full rounded-xl bg-cardHi px-3 text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
          />
          {all.loading && <Spinner label={t('common.loading')} />}
          <ul className="mt-2 max-h-[50vh] space-y-1 overflow-y-auto">
            {shown.map((l) => (
              <li key={l.locationId}>
                <button
                  type="button"
                  onClick={() => void pickRoom(l)}
                  className="min-h-touch w-full rounded-xl px-3 text-left hover:bg-cardHi focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
                >
                  <span className="font-mono text-red">{l.code}</span> {tr ? l.nameTr ?? l.name : l.name}{' '}
                  <span className="text-text3">· {floorLabel(l.floor)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {mode === 'map' && floors.data && current && (
        <>
          <FloorSwitcher floors={floors.data} current={floor} onChange={setFloor} />
          <FloorMap
            floor={current}
            position={nav.position}
            className="h-[50vh]"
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
