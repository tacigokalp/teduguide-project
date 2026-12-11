/** B-09 detail screens: one place (/place/:id) and one person (/person/:id). */
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Location } from '../../api/types';
import { Button, Card, ErrorBox, floorLabel, Screen, Spinner, TypeBadge } from '../../components/ui';
import { useAsync } from '../../lib/useAsync';
import { useNavigation } from '../../state/NavigationProvider';

function useGoTo() {
  const nav = useNavigation();
  const navigate = useNavigate();
  return async (loc: Location) => {
    const ok = await nav.goTo(loc);
    navigate(ok ? '/navigate' : '/position?next=navigate');
  };
}

export function PlaceScreen() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const goTo = useGoTo();
  const { data: loc, error, loading, reload } = useAsync(() => api.location(Number(id)), [id]);
  const tr = i18n.language.startsWith('tr');

  return (
    <Screen title={loc?.code ?? t('place.title')}>
      {loading && <Spinner label={t('common.loading')} />}
      {error && <ErrorBox message={error.message} onRetry={reload} />}
      {loc && (
        <>
          <Card>
            <p className="font-mono text-red">{loc.code}</p>
            <h2 className="text-2xl font-bold">{tr ? loc.nameTr ?? loc.name : loc.name}</h2>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-text2">
              <TypeBadge type={loc.type} />
              {t('common.blockFloor', { block: loc.building, floor: floorLabel(loc.floor) })}
            </p>
            {loc.accessible === true && <p className="mt-2 text-green">{t('place.stepFree')}</p>}
            {loc.occupants && loc.occupants.length > 0 && (
              <div className="mt-3">
                <h3 className="text-sm font-semibold text-text2">{t('place.occupants')}</h3>
                <ul>
                  {loc.occupants.map((o) => (
                    <li key={o.personId}>
                      <Link className="text-blue underline" to={`/person/${o.personId}`}>
                        {`${o.title ?? ''} ${o.name}`.trim()}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {loc.openingHours && (
              <div className="mt-3">
                <h3 className="text-sm font-semibold text-text2">{t('place.hours')}</h3>
                <ul className="font-mono text-sm">
                  {Object.entries(loc.openingHours).map(([d, h]) => (
                    <li key={d}>
                      {d}: {h}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
          <Button onClick={() => void goTo(loc)}>{t('common.navigateTo', { place: loc.code })}</Button>
          <Link to={`/map/${loc.building}/${loc.floor}?focus=${loc.locationId}`} className="text-center text-blue underline">
            {t('place.showOnMap')}
          </Link>
        </>
      )}
    </Screen>
  );
}

export function PersonScreen() {
  const { id } = useParams();
  const { t } = useTranslation();
  const goTo = useGoTo();
  const { data: p, error, loading, reload } = useAsync(() => api.person(Number(id)), [id]);
  const { data: loc } = useAsync(() => (p?.locationId ? api.location(p.locationId) : Promise.resolve(null)), [p?.locationId]);

  return (
    <Screen title={t('person.title')}>
      {loading && <Spinner label={t('common.loading')} />}
      {error && <ErrorBox message={error.message} onRetry={reload} />}
      {p && (
        <>
          <Card>
            <h2 className="text-2xl font-bold">{`${p.title ?? ''} ${p.name}`.trim()}</h2>
            {p.role && <p className="text-text2">{p.role}</p>}
            {p.department && <p className="text-text2">{p.department}</p>}
            <p className="mt-2 font-mono text-red">{p.room ?? t('person.noRoom')}</p>
          </Card>
          {loc ? (
            <Button onClick={() => void goTo(loc)}>{t('person.navigateToOffice')}</Button>
          ) : (
            <p className="text-sm text-text2">{t('person.roomUnknown')}</p>
          )}
        </>
      )}
    </Screen>
  );
}
