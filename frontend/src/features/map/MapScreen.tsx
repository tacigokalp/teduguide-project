/** Map screen: browse a floor, tap a room to navigate there (FR-06). */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Location } from '../../api/types';
import { ErrorBox, Screen, Spinner } from '../../components/ui';
import { useAsync } from '../../lib/useAsync';
import { FloorMap } from '../../map/FloorMap';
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
        </>
      )}
    </Screen>
  );
}
