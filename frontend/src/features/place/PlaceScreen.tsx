/** B-09 detail screens: one place (/place/:id) and one person (/person/:id). */
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { Location } from '../../api/types';
import { Icon } from '../../components/Icon';
import { Button, ErrorBox, IconTile, InfoRow, Screen, Spinner, TypeBadge, typeIcon, typeTone, useFloorName } from '../../components/ui';
import { facultyExtra } from '../../data/facultyExtras';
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
  const floorName = useFloorName();
  const { data: loc, error, loading, reload } = useAsync(() => api.location(Number(id)), [id]);
  const tr = i18n.language.startsWith('tr');

  return (
    <Screen title={loc?.code ?? t('place.title')} eyebrow={t('place.title')}>
      {loading && <Spinner label={t('common.loading')} />}
      {error && <ErrorBox message={error.message} onRetry={reload} />}
      {loc && (
        <>
          <section className="rounded-[18px] border border-line bg-card px-[18px] py-5">
            <div className="flex items-start gap-3.5">
              <IconTile icon={typeIcon(loc.type)} tone={typeTone(loc.type)} size="lg" />
              <div className="min-w-0">
                <p className="font-mono text-sm font-semibold text-red">{loc.code}</p>
                <h2 className="text-[22px] font-bold leading-tight tracking-tight">{tr ? loc.nameTr ?? loc.name : loc.name}</h2>
                <p className="mt-2">
                  <TypeBadge type={loc.type} />
                </p>
              </div>
            </div>
          </section>

          <div className="flex flex-col gap-2">
            <InfoRow icon="building" label={t('place.location')} tone="red">
              {t('common.block', { block: loc.building })} · {floorName(loc.floor)}
            </InfoRow>
            {loc.accessible === true && (
              <InfoRow icon="access" label={t('place.access')} tone="green">
                <span className="text-green">{t('place.stepFree')}</span>
              </InfoRow>
            )}
            {loc.occupants && loc.occupants.length > 0 && (
              <InfoRow icon="user" label={t('place.occupants')} tone="purple">
                <ul>
                  {loc.occupants.map((o) => (
                    <li key={o.personId}>
                      <Link className="text-purple underline underline-offset-2" to={`/person/${o.personId}`}>
                        {`${o.title ?? ''} ${o.name}`.trim()}
                      </Link>
                    </li>
                  ))}
                </ul>
              </InfoRow>
            )}
            {loc.openingHours && (
              <InfoRow icon="clock" label={t('place.hours')} tone="green">
                <ul className="font-mono text-[12px]">
                  {Object.entries(loc.openingHours).map(([d, h]) => (
                    <li key={d}>
                      {d}: {h}
                    </li>
                  ))}
                </ul>
              </InfoRow>
            )}
          </div>

          <Button className="!min-h-[52px] text-[15px]" onClick={() => void goTo(loc)}>
            <Icon name="nav" size={17} />
            {t('common.navigateTo', { place: loc.code })}
          </Button>
          <Link
            to={`/map/${loc.building}/${loc.floor}?focus=${loc.locationId}`}
            className="flex min-h-touch items-center justify-center gap-2 rounded-[13px] border border-line bg-card text-[14px] font-semibold text-text hover:bg-cardHi focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
          >
            <Icon name="map" size={16} />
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
  const floorName = useFloorName();
  const { data: p, error, loading, reload } = useAsync(() => api.person(Number(id)), [id]);
  const { data: loc } = useAsync(() => (p?.locationId ? api.location(p.locationId) : Promise.resolve(null)), [p?.locationId]);
  const extra = p ? facultyExtra(p) : null;

  return (
    <Screen title={t('person.title')} eyebrow={t('person.profile')}>
      {loading && <Spinner label={t('common.loading')} />}
      {error && <ErrorBox message={error.message} onRetry={reload} />}
      {p && (
        <>
          <section className="rounded-[18px] border border-line bg-card px-[18px] py-5 text-center">
            <span className="mx-auto mb-3 flex h-[72px] w-[72px] items-center justify-center rounded-full border-2 border-purple/30 bg-purple/15 text-purple">
              <Icon name="user" size={34} />
            </span>
            <h2 className="text-[19px] font-bold">{p.name}</h2>
            {p.title && <p className="mt-1 text-[12.5px] font-semibold text-purple">{p.title}</p>}
            {p.role && <p className="mt-1 text-[12px] text-text2">{p.role}</p>}
            {p.department && <p className="mt-1 text-[11.5px] text-text3">{p.department}</p>}
          </section>

          <div className="flex flex-col gap-2">
            <InfoRow icon="building" label={t('person.office')} tone="red">
              <span className="font-mono text-red">{p.room ?? t('person.noRoom')}</span>
              {loc && (
                <span className="text-text2">
                  {' '}
                  · {t('common.block', { block: loc.building })} · {floorName(loc.floor)}
                </span>
              )}
            </InfoRow>
            {extra?.officeHours && (
              <InfoRow icon="clock" label={t('person.officeHours')} tone="green">
                <span className="text-green">{extra.officeHours}</span>
              </InfoRow>
            )}
            {extra?.email && (
              <InfoRow icon="mail" label={t('person.email')} tone="blue">
                <a href={`mailto:${extra.email}`} className="text-[#93c5fd] underline underline-offset-2">
                  {extra.email}
                </a>
              </InfoRow>
            )}
            {extra?.specialization && (
              <InfoRow icon="star" label={t('person.specialization')} tone="orange">
                <span className="text-text">{extra.specialization}</span>
              </InfoRow>
            )}
          </div>

          {loc ? (
            <Button className="!min-h-[52px] text-[15px]" onClick={() => void goTo(loc)}>
              <Icon name="nav" size={17} />
              {t('person.navigateToOffice')}
            </Button>
          ) : (
            <p className="text-sm text-text2">{t('person.roomUnknown')}</p>
          )}
        </>
      )}
    </Screen>
  );
}
