/** B-09 Search screen in the 491 design: free text -> POST /query -> "understood" card, filters, results. */
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import type { Location, LocationType, Person, QueryResponse } from '../../api/types';
import { Icon } from '../../components/Icon';
import { Button, Card, ErrorBox, focus, LocationRow, Screen, SectionLabel, Spinner } from '../../components/ui';
import { SuggestInput } from '../../components/SuggestInput';
import { VoiceButton } from '../../components/VoiceButton';
import { rememberSearch } from '../../lib/recent';
import { useNavigation } from '../../state/NavigationProvider';
import { useSettings } from '../../state/settings';

type Filter = 'all' | 'rooms' | 'offices' | 'people' | 'facilities';
const ROOMS: LocationType[] = ['classroom', 'amphitheatre', 'lab', 'studio', 'meeting'];
const FACILITIES: LocationType[] = ['library', 'study', 'wc', 'prayer', 'kitchenette', 'cafe', 'terrace', 'info'];

function matches(f: Filter, l: Location) {
  if (f === 'all') return true;
  if (f === 'rooms') return ROOMS.includes(l.type);
  if (f === 'offices') return l.type === 'office';
  if (f === 'facilities') return FACILITIES.includes(l.type);
  return false;
}

export function SearchScreen() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  const [res, setRes] = useState<QueryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const { settings } = useSettings();
  const nav = useNavigation();
  const navigate = useNavigate();

  useEffect(() => {
    setText(q);
    setFilter('all');
    if (!q.trim()) return;
    rememberSearch(q);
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

  const goTo = async (loc: Location) => {
    const ok = await nav.goTo(loc);
    navigate(ok ? '/navigate' : '/position?next=navigate');
  };

  const places = res ? res.results.filter((l) => matches(filter, l)) : [];
  const people = res?.people && (filter === 'all' || filter === 'people') ? res.people : [];
  const filters: Filter[] = ['all', 'rooms', 'offices', 'people', 'facilities'];

  return (
    <Screen title={t('search.title')}>
      <form role="search" onSubmit={submit} className="flex items-center gap-2 rounded-[13px] border border-line bg-card py-1.5 pl-3 pr-1.5 focus-within:border-lineHi">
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
                    <PersonCard key={p.personId} p={p} best={i === 0 && places.length === 0} />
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

/** Prototype PersonResultCard (purple). */
function PersonCard({ p, best }: { p: Person; best: boolean }) {
  const { t } = useTranslation();
  return (
    <li>
      <Link
        to={`/person/${p.personId}`}
        className={`flex items-start gap-3 rounded-[15px] border bg-card p-3.5 hover:bg-cardHi ${focus} ${best ? 'border-lineHi shadow-[0_0_0_1px_rgba(167,139,250,0.18)]' : 'border-line'}`}
      >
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
    </li>
  );
}
