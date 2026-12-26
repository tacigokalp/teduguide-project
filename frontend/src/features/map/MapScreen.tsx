/** Map screen: switch between Campus overview and live D Block floor map; tap a room to navigate (FR-06). */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Location } from '../../api/types';
import { Icon } from '../../components/Icon';
import { ErrorBox, focus as focusRing, Screen, SectionLabel, Spinner, typeIcon } from '../../components/ui';
import campus from '../../data/campus.D.json';
import { useAsync } from '../../lib/useAsync';
import { CampusOverview } from '../../map/CampusOverview';
import { FloorMap } from '../../map/FloorMap';
import { PIN } from '../../map/pins';
import { useNavigation } from '../../state/NavigationProvider';

const HIDDEN = new Set(['technical', 'storage', 'reserved']);

const OCCUPANT_BY_LOC = new Map<number, string>();
for (const p of campus.people) {
  if (p.locationId !== null && !OCCUPANT_BY_LOC.has(p.locationId)) {
    OCCUPANT_BY_LOC.set(p.locationId, `${p.title ?? ''} ${p.name}`.trim());
  }
}

const ROOM_COUNT_BY_FLOOR = new Map<number, number>();
for (const l of campus.locations) {
  if (!HIDDEN.has(l.type)) {
    ROOM_COUNT_BY_FLOOR.set(l.floor, (ROOM_COUNT_BY_FLOOR.get(l.floor) ?? 0) + 1);
  }
}

export function MapScreen() {
  const { block = 'D', floor: floorParam } = useParams();
  const [params, setParams] = useSearchParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const nav = useNavigation();
  const [scope, setScope] = useState<'block' | 'campus'>(params.get('view') === 'campus' && floorParam === undefined ? 'campus' : 'block');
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

  const switchScope = (next: 'block' | 'campus') => {
    setScope(next);
    const nextParams = new URLSearchParams(params);
    if (next === 'campus') nextParams.set('view', 'campus');
    else nextParams.delete('view');
    setParams(nextParams, { replace: true });
  };

  return (
    <Screen title={scope === 'campus' ? t('map.campusTitle') : t('map.title', { block })} eyebrow={t('map.eyebrow')}>
      <div role="group" aria-label={t('map.scopeLabel')} className="grid grid-cols-2 gap-1 rounded-[13px] border border-line bg-card p-1">
        <button
          type="button"
          aria-pressed={scope === 'block'}
          onClick={() => switchScope('block')}
          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] text-[12.5px] font-semibold ${focusRing} ${
            scope === 'block' ? 'bg-redStrong text-white' : 'text-text2 hover:text-text'
          }`}
        >
          <Icon name="layers" size={14} />
          {t('common.block', { block })}
        </button>
        <button
          type="button"
          aria-pressed={scope === 'campus'}
          onClick={() => switchScope('campus')}
          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] text-[12.5px] font-semibold ${focusRing} ${
            scope === 'campus' ? 'bg-redStrong text-white' : 'text-text2 hover:text-text'
          }`}
        >
          <Icon name="building" size={14} />
          {t('map.campusTab')}
        </button>
      </div>

      {scope === 'campus' ? (
        <CampusOverview onOpenBlock={() => switchScope('block')} hasPosition={!!nav.position} />
      ) : (
        <>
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
                  className="h-[58vh] min-h-[300px]"
                />
              )}
              <div
                role="group"
                aria-label={t('map.floorStrip')}
                className="-mx-[18px] flex gap-1.5 overflow-x-auto px-[18px] pb-0.5 [scrollbar-width:none]"
              >
                {[...floors.data]
                  .sort((a, b) => a.floor - b.floor)
                  .map((f) => {
                    const active = f.floor === floor;
                    const tag = f.floor < 0 ? `B${-f.floor}` : f.floor === 0 ? 'GF' : `F${f.floor}`;
                    const cnt = ROOM_COUNT_BY_FLOOR.get(f.floor) ?? 0;
                    return (
                      <button
                        key={f.floor}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFloor(f.floor)}
                        className={`flex min-h-[44px] min-w-[46px] shrink-0 flex-col items-center justify-center rounded-[10px] border px-2.5 py-1 font-mono transition-colors ${focusRing} ${
                          active ? 'border-redStrong bg-redStrong text-white' : 'border-line bg-card text-text2 hover:bg-cardHi hover:text-text'
                        }`}
                      >
                        <span className="text-[12px] font-bold leading-tight">{tag}</span>
                        <span className="text-[10px] leading-tight opacity-80">{cnt}</span>
                      </button>
                    );
                  })}
              </div>
              <p className="flex items-center gap-2 text-[12px] text-text2">
                <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full border border-blue bg-blue/25" />
                {t('map.tapHint')}
              </p>
              <FloorRoomList rooms={rooms.data ?? []} floorName={current?.label ?? String(floor)} onNavigate={(l) => void goTo(l)} />
            </>
          )}
        </>
      )}
    </Screen>
  );
}

/** "On this floor" panel: coloured icons, names, occupant preview, distance, and 1-tap navigate. */
function FloorRoomList({
  rooms,
  floorName,
  onNavigate,
}: {
  rooms: Location[];
  floorName: string;
  onNavigate: (loc: Location) => void;
}) {
  const { t, i18n } = useTranslation();
  const nav = useNavigation();
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState(false);
  const tr = i18n.language.startsWith('tr');
  const here = nav.position;
  const list = useMemo(() => {
    const words = q.trim().toLocaleLowerCase(i18n.language);
    return rooms
      .filter((r) => !HIDDEN.has(r.type))
      .filter((r) => {
        if (!words) return true;
        const occ = OCCUPANT_BY_LOC.get(r.locationId) ?? '';
        return `${r.code} ${r.name} ${r.nameTr ?? ''} ${occ}`.toLocaleLowerCase(i18n.language).includes(words);
      })
      .map((r) => ({ r, d: here && here.floor === r.floor ? Math.hypot(here.x - r.x, here.y - r.y) : null }))
      .sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9) || a.r.code.localeCompare(b.r.code));
  }, [rooms, q, here, i18n.language]);

  if (!rooms.length) return null;
  return (
    <section aria-labelledby="floor-list-h" className="flex flex-col gap-2.5 rounded-2xl border border-line bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <SectionLabel>
          <span id="floor-list-h" className="flex items-center gap-1.5">
            <Icon name="layers" size={13} /> {t('map.onThisFloor', { floor: floorName })}
            <span className="rounded-full bg-cardHi px-1.5 py-0.5 font-mono text-[10px] text-text2">{list.length}</span>
          </span>
        </SectionLabel>
        {list.length > 6 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className={`rounded-lg px-2 py-1 text-[11px] font-semibold text-text2 hover:bg-cardHi hover:text-text ${focusRing}`}
          >
            {expanded ? t('consent.less') : t('map.expandList')}
          </button>
        )}
      </div>
      <label className="flex items-center gap-2 rounded-[11px] border border-line bg-bg2 px-3 focus-within:border-lineHi">
        <Icon name="search" size={14} className="text-text3" />
        <span className="sr-only">{t('map.filterRooms')}</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('map.filterRooms')} className="min-h-[40px] w-full bg-transparent text-[13px] text-text outline-none placeholder:text-text3" />
      </label>
      <ul className={`flex flex-col overflow-y-auto ${expanded ? 'max-h-[70vh]' : 'max-h-[42vh]'}`}>
        {list.map(({ r, d }) => {
          const pin = PIN[r.type];
          const occupant = OCCUPANT_BY_LOC.get(r.locationId);
          return (
            <li key={r.locationId} className="flex items-center gap-1.5">
              <Link to={`/place/${r.locationId}`} className={`flex min-h-touch min-w-0 flex-1 items-center gap-3 rounded-[11px] px-1.5 py-1.5 hover:bg-cardHi ${focusRing}`}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white" style={{ background: pin?.color ?? '#334155' }}>
                  <Icon name={pin?.icon ?? typeIcon(r.type)} size={15} strokeWidth={2.1} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{tr ? r.nameTr ?? r.name : r.name}</span>
                  <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-text2">
                    <span>{r.code}</span>
                    {r.accessible === true && (
                      <span className="inline-flex items-center text-green" title={t('place.stepFree')}>
                        <Icon name="access" size={11} />
                      </span>
                    )}
                    {occupant && <span className="truncate font-sans text-[11px] text-purple">· {occupant}</span>}
                  </span>
                </span>
                {d !== null && <span className="shrink-0 rounded-full bg-cardHi px-2 py-0.5 font-mono text-[10.5px] text-text2">{Math.round(d)} m</span>}
              </Link>
              <button
                type="button"
                onClick={() => onNavigate(r)}
                aria-label={t('common.navigateTo', { place: r.code })}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-line bg-bg2 text-red hover:bg-redStrong hover:text-white ${focusRing}`}
              >
                <Icon name="nav" size={14} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
