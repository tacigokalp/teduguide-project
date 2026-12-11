/** Map screen: browse a floor, tap a room to navigate there (FR-06). */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Location } from '../../api/types';
import { ErrorBox, Screen, SectionLabel, Spinner } from '../../components/ui';
import { useAsync } from '../../lib/useAsync';
import { FloorMap } from '../../map/FloorMap';
import { PIN } from '../../map/pins';
import { Icon } from '../../components/Icon';
import { focus as focusRing, typeIcon } from '../../components/ui';
import { Link } from 'react-router-dom';
import { useNavigation } from '../../state/NavigationProvider';

export function MapScreen() {
  const { block = 'D', floor: floorParam } = useParams();
  const [params] = useSearchParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const nav = useNavigation();
  const [floor, setFloor] = useState<number>(floorParam !== undefined ? Number(floorParam) : nav.position?.floor ?? 0);
  const floors = useAsync(() => api.floors(block), [block]);
  const rooms = useAsync(() => api.floorFeatures(block, floor), [block, floor]);
  const focusId = Number(params.get('focus'));
  const focus = rooms.data?.find((r) => r.locationId === focusId) ?? null;
  const current = floors.data?.find((f) => f.floor === floor);

  const goTo = async (loc: Location) => {
    const ok = await nav.goTo(loc);
    navigate(ok ? '/navigate' : '/position?next=navigate');
  };

  return (
    <Screen title={t('map.title', { block })} eyebrow={t('map.eyebrow')}>
      {floors.loading && <Spinner label={t('common.loading')} />}
      {floors.error && <ErrorBox message={floors.error.message} onRetry={floors.reload} />}
      {floors.data && (
        <>
          {current && (
            <FloorMap
              floor={current}
              rooms={rooms.data ?? []}
              position={nav.position}
              accuracyM={nav.accuracyM}
              destination={focus}
              onRoomSelect={(l) => void goTo(l)}
              floors={floors.data}
              onFloorChange={setFloor}
              block={block}
              fill
              className="h-[54vh]"
            />
          )}
          <p className="flex items-center gap-2 text-[12px] text-text3">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border border-blue bg-blue/25" />
            {t('map.tapHint')}
          </p>
          <FloorRoomList rooms={rooms.data ?? []} floorName={current?.label ?? String(floor)} />
        </>
      )}
    </Screen>
  );
}

const HIDDEN = new Set(['technical', 'storage', 'reserved']);

/** "On this floor" panel (idea from the 3D reference): coloured icons, names, distance from you. */
function FloorRoomList({ rooms, floorName }: { rooms: Location[]; floorName: string }) {
  const { t, i18n } = useTranslation();
  const nav = useNavigation();
  const [q, setQ] = useState('');
  const tr = i18n.language.startsWith('tr');
  const here = nav.position;
  const list = useMemo(() => {
    const words = q.trim().toLocaleLowerCase(i18n.language);
    return rooms
      .filter((r) => !HIDDEN.has(r.type))
      .filter((r) => !words || `${r.code} ${r.name} ${r.nameTr ?? ''}`.toLocaleLowerCase(i18n.language).includes(words))
      .map((r) => ({ r, d: here && here.floor === r.floor ? Math.hypot(here.x - r.x, here.y - r.y) : null }))
      .sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9) || a.r.code.localeCompare(b.r.code));
  }, [rooms, q, here, i18n.language]);

  if (!rooms.length) return null;
  return (
    <section aria-labelledby="floor-list-h" className="flex flex-col gap-2.5 rounded-2xl border border-line bg-card p-3">
      <SectionLabel>
        <span id="floor-list-h" className="flex items-center gap-1.5">
          <Icon name="layers" size={13} /> {t('map.onThisFloor', { floor: floorName })}
        </span>
      </SectionLabel>
      <label className="flex items-center gap-2 rounded-[11px] border border-line bg-bg2 px-3 focus-within:border-lineHi">
        <Icon name="search" size={14} className="text-text3" />
        <span className="sr-only">{t('map.filterRooms')}</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('map.filterRooms')} className="min-h-[40px] w-full bg-transparent text-[13px] text-text outline-none placeholder:text-text3" />
      </label>
      <ul className="flex max-h-[46vh] flex-col overflow-y-auto">
        {list.map(({ r, d }) => {
          const pin = PIN[r.type];
          return (
            <li key={r.locationId}>
              <Link to={`/place/${r.locationId}`} className={`flex min-h-touch items-center gap-3 rounded-[11px] px-1.5 py-1.5 hover:bg-cardHi ${focusRing}`}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white" style={{ background: pin?.color ?? '#334155' }}>
                  <Icon name={pin?.icon ?? typeIcon(r.type)} size={15} strokeWidth={2.1} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{tr ? r.nameTr ?? r.name : r.name}</span>
                  <span className="block font-mono text-[10.5px] text-text3">{r.code}</span>
                </span>
                {d !== null && <span className="shrink-0 rounded-full bg-cardHi px-2 py-0.5 font-mono text-[10.5px] text-text2">{Math.round(d)} m</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
