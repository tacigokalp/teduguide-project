/** B-09 Search screen in the 491 design: free text -> POST /query -> "understood" card, filters, results. */
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import type { Location, LocationType, Person, QueryResponse } from '../../api/types';
import { Icon, type IconName } from '../../components/Icon';
import { SuggestInput } from '../../components/SuggestInput';
import { Button, Card, ErrorBox, focus, IconTile, LocationRow, Screen, SectionLabel, Spinner } from '../../components/ui';
import { VoiceButton } from '../../components/VoiceButton';
import { facultyExtra } from '../../data/facultyExtras';
import { clearRecent, recentSearches, rememberSearch } from '../../lib/recent';
import { useNavigation } from '../../state/NavigationProvider';
import { useSettings } from '../../state/settings';

type Filter = 'all' | 'rooms' | 'labs' | 'offices' | 'people' | 'facilities';
const ROOMS: LocationType[] = ['classroom', 'amphitheatre', 'studio', 'meeting'];
const FACILITIES: LocationType[] = ['library', 'study', 'wc', 'prayer', 'kitchenette', 'cafe', 'terrace', 'info'];

function matches(f: Filter, l: Location) {
  if (f === 'all') return true;
  if (f === 'rooms') return ROOMS.includes(l.type) || l.type === 'lab';
  if (f === 'labs') return l.type === 'lab';
  if (f === 'offices') return l.type === 'office';
  if (f === 'facilities') return FACILITIES.includes(l.type);
  return false;
}

const POPULAR: { q: string; icon: IconName; tone: 'red' | 'blue' | 'purple' | 'green'; labelKey: string }[] = [
  { q: 'D232', icon: 'door', tone: 'red', labelKey: 'search.popular.d232' },
  { q: 'D032', icon: 'layers', tone: 'blue', labelKey: 'search.popular.d032' },
  { q: 'Çapın', icon: 'user', tone: 'purple', labelKey: 'search.popular.capin' },
  { q: 'cafeteria', icon: 'clock', tone: 'green', labelKey: 'search.popular.cafe' },
];

export function SearchScreen() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  const [res, setRes] = useState<QueryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [recents, setRecents] = useState<string[]>(() => recentSearches());
  const { settings } = useSettings();
  const nav = useNavigation();
  const navigate = useNavigate();

  useEffect(() => {
    setText(q);
    setFilter('all');
    if (!q.trim()) {
      setRes(null);
      setError(null);
      setRecents(recentSearches());
      return;
    }
    rememberSearch(q);
    setRecents(recentSearches());
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .query({ text: q, lang: 'auto', accessible: settings.stepFree, position: nav.position, rssi: null })
      .then((r) => alive && setRes(r))
      .catch((e: unknown) => alive && setError(e instanceof ApiError ? e.message : t('errors.generic')))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (text.trim()) setParams({ q: text.trim() });
  };

  const runQuick = (term: string) => {
    setText(term);
    setParams({ q: term });
  };

  const goTo = async (loc: Location) => {
    const ok = await nav.goTo(loc);
    navigate(ok ? '/navigate' : '/position?next=navigate');
  };

  const goToPersonOffice = async (person: Person) => {
    if (!person.locationId) return;
    try {
      const loc = await api.location(person.locationId);
      await goTo(loc);
    } catch {
      navigate(`/person/${person.personId}`);
    }
  };

  const places = res ? res.results.filter((l) => matches(filter, l)) : [];
  const people = res?.people && (filter === 'all' || filter === 'people') ? res.people : [];
  const filters: Filter[] = ['all', 'rooms', 'labs', 'offices', 'people', 'facilities'];

  return (
    <Screen title={t('search.title')}>
      <form role="search" onSubmit={submit} className="relative flex items-center gap-2 rounded-[13px] border border-line bg-card py-1.5 pl-3 pr-1.5 focus-within:border-lineHi">
        <Icon name="search" size={15} className="text-text3" />
        <label htmlFor="search-input" className="sr-only">
          {t('home.searchLabel')}
        </label>
        <SuggestInput id="search-input" value={text} onChange={setText} placeholder={t('home.searchPlaceholder')} />
        <VoiceButton
          compact
          onText={(said) => {
            setText(said);
            setParams({ q: said });
          }}
        />
        <Button type="submit" className="!min-h-0 h-10 !px-3 text-[13px]">
          {t('home.searchButton')}
        </Button>
      </form>

      {!q.trim() && (
        <div className="flex flex-col gap-5">
          {recents.length > 0 && (
            <section aria-labelledby="search-recent-h" className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <SectionLabel>
                  <span id="search-recent-h">{t('home.recent')}</span>
                </SectionLabel>
                <button
                  type="button"
                  onClick={() => {
                    clearRecent();
                    setRecents([]);
                  }}
                  className={`rounded px-1.5 py-0.5 text-[11.5px] font-semibold text-red hover:underline ${focus}`}
                >
                  {t('search.clearRecent')}
                </button>
              </div>
              <ul className="flex flex-col gap-2">
                {recents.map((r) => (
                  <li key={r}>
                    <button
                      type="button"
                      onClick={() => runQuick(r)}
                      className={`flex min-h-touch w-full items-center gap-3 rounded-[13px] border border-line bg-card px-3 py-2 text-left hover:bg-cardHi ${focus}`}
                    >
                      <IconTile icon="clock" size="sm" tone="blue" />
                      <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{r}</span>
                      <Icon name="arrow-r" size={13} className="text-text3" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="search-pop-h" className="flex flex-col gap-2.5">
            <SectionLabel>
              <span id="search-pop-h">{t('search.popularTitle')}</span>
            </SectionLabel>
            <ul className="grid grid-cols-2 gap-2">
              {POPULAR.map((item) => (
                <li key={item.q}>
                  <button
                    type="button"
                    onClick={() => runQuick(item.q)}
                    className={`flex min-h-[56px] w-full items-center gap-2.5 rounded-[13px] border border-line bg-card px-3 py-2 text-left hover:bg-cardHi ${focus}`}
                  >
                    <IconTile icon={item.icon} size="sm" tone={item.tone} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-text">{t(item.labelKey)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      <div aria-live="polite" className="flex flex-col gap-3">
        {loading && <Spinner label={t('search.searching')} />}
        {error && <ErrorBox message={error} onRetry={() => submit()} />}
        {res && !loading && !error && (
          <>
            <Card className="!p-3.5">
              <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold text-orange">
                <Icon name="sparkle" size={13} />
                {t('search.parsedBy', { by: t(`search.by.${res.parsedBy}`), ms: res.latencyMs })}
              </p>
              <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                <Chip k="intent" v={res.intent} />
                {res.entities.room && <Chip k="room" v={res.entities.room} />}
                {res.entities.person && <Chip k="person" v={res.entities.person} />}
                {res.verified && (
                  <span className="flex items-center gap-1 rounded-md bg-green/15 px-2 py-1 text-green">
                    <Icon name="check" size={11} /> {t('search.verified')}
                  </span>
                )}
              </div>
              {res.answer && <p className="mt-2.5 text-[14px] leading-snug">{i18n.language.startsWith('tr') ? res.answer.textTr : res.answer.text}</p>}
            </Card>

            {res.clarification && (
              <Card>
                <p className="mb-2 font-semibold">{t('search.whichOne')}</p>
                <div className="flex flex-wrap gap-2">
                  {res.clarification.options.map((o) => (
                    <Button key={o} variant="secondary" onClick={() => setParams({ q: o })}>
                      {o}
                    </Button>
                  ))}
                </div>
              </Card>
            )}

            <div role="group" aria-label={t('search.filterLabel')} className="-mx-[18px] flex gap-1.5 overflow-x-auto px-[18px] pb-1 [scrollbar-width:none]">
              {filters.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[12px] font-semibold ${focus} ${
                    filter === f ? 'border-white bg-white text-black' : 'border-line bg-card text-text2'
                  }`}
                >
                  {t(`search.filters.${f}`)}
                </button>
              ))}
            </div>

            {places.length === 0 && people.length === 0 && (
              <Card>
                <p className="font-semibold">{t('search.noResults', { q })}</p>
                <p className="mt-1 text-sm text-text2">{t('search.noResultsHint')}</p>
              </Card>
            )}

            {people.length > 0 && (
              <section aria-labelledby="people-h" className="flex flex-col gap-2.5">
                <SectionLabel>
                  <span id="people-h">{t('search.people')}</span>
                </SectionLabel>
                <ul className="flex flex-col gap-2.5">
                  {people.map((p, i) => (
                    <PersonCard key={p.personId} p={p} best={i === 0 && places.length === 0} onNavigate={() => void goToPersonOffice(p)} />
                  ))}
                </ul>
              </section>
            )}

            {places.length > 0 && (
              <section aria-labelledby="places-h" className="flex flex-col gap-2.5">
                <SectionLabel>
                  <span id="places-h">{t('search.places', { count: places.length, lng: i18n.language })}</span>
                </SectionLabel>
                <ul className="flex flex-col gap-2.5">
                  {places.map((l, i) => (
                    <LocationRow key={l.locationId} loc={l} onNavigate={goTo} best={i === 0} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </Screen>
  );
}

function Chip({ k, v }: { k: string; v: string }) {
  return (
    <span className="flex items-center gap-1 rounded-md border border-line bg-cardHi px-2 py-1 text-text3">
      <span>{k}</span>
      <span aria-hidden="true" className="opacity-60">
        =
      </span>
      <span className="font-semibold text-text">{v}</span>
    </span>
  );
}

/** Prototype PersonResultCard (purple): includes office hours and a direct Navigate to Office button. */
function PersonCard({ p, best, onNavigate }: { p: Person; best: boolean; onNavigate: () => void }) {
  const { t } = useTranslation();
  const extra = facultyExtra(p);
  return (
    <li className={`rounded-[15px] border bg-card p-3.5 ${best ? 'border-lineHi shadow-[0_0_0_1px_rgba(167,139,250,0.18)]' : 'border-line'}`}>
      <Link to={`/person/${p.personId}`} className={`flex items-start gap-3 rounded-lg hover:opacity-90 ${focus}`}>
        <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-purple/15 text-purple">
          <Icon name="user" size={19} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold">{`${p.title ?? ''} ${p.name}`.trim()}</span>
          {(p.role || p.department) && <span className="mt-0.5 block text-[11.5px] text-text2">{p.role ?? p.department}</span>}
          <span className="mt-1 block font-mono text-[11px] font-semibold text-red">{p.room ?? t('person.noRoom')}</span>
        </span>
        <Icon name="arrow-r" size={14} className="mt-1 text-text3" />
      </Link>
      {extra?.officeHours && (
        <p className="mt-2.5 flex items-center gap-2 rounded-[9px] bg-bg2 px-2.5 py-2 text-[11.5px] text-text2">
          <Icon name="clock" size={13} className="text-green" />
          <span className="font-semibold text-green">{t('person.officeHours')}:</span>
          <span className="truncate">{extra.officeHours}</span>
        </p>
      )}
      {p.locationId !== null && (
        <Button variant="purple" className="mt-2.5 w-full" onClick={onNavigate}>
          <Icon name="nav" size={15} />
          {t('person.navigateToOffice')}
        </Button>
      )}
    </li>
  );
}
