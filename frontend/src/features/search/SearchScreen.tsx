/** B-09 Search screen: free text -> POST /query -> results (rooms and people). */
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import type { Location, QueryResponse } from '../../api/types';
import { Button, Card, ErrorBox, LocationRow, Screen, Spinner } from '../../components/ui';
import { VoiceButton } from '../../components/VoiceButton';
import { useNavigation } from '../../state/NavigationProvider';
import { useSettings } from '../../state/settings';

export function SearchScreen() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  const [res, setRes] = useState<QueryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { settings } = useSettings();
  const nav = useNavigation();
  const navigate = useNavigate();

  useEffect(() => {
    setText(q);
    if (!q.trim()) return;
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

  return (
    <Screen title={t('search.title')}>
      <form role="search" onSubmit={submit} className="flex gap-2">
        <label htmlFor="search-input" className="sr-only">
          {t('home.searchLabel')}
        </label>
        <input
          id="search-input"
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('home.searchPlaceholder')}
          className="min-h-touch min-w-0 flex-1 rounded-2xl bg-card px-4 text-text placeholder:text-text3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
        />
        <VoiceButton
          onText={(said) => {
            setText(said);
            setParams({ q: said });
          }}
        />
        <Button type="submit">{t('home.searchButton')}</Button>
      </form>

      <div aria-live="polite" className="space-y-3">
        {loading && <Spinner label={t('search.searching')} />}
        {error && <ErrorBox message={error} onRetry={() => submit()} />}
        {res && !loading && !error && (
          <>
            <p className="font-mono text-xs text-text3">
              {t('search.parsedBy', { by: t(`search.by.${res.parsedBy}`), ms: res.latencyMs })}
              {res.verified ? ` · ${t('search.verified')}` : ''}
            </p>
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
            {res.results.length === 0 && !res.people?.length && (
              <Card>
                <p className="font-semibold">{t('search.noResults', { q })}</p>
                <p className="mt-1 text-sm text-text2">{t('search.noResultsHint')}</p>
              </Card>
            )}
            {res.people && res.people.length > 0 && (
              <section aria-labelledby="people-h">
                <h2 id="people-h" className="mb-2 text-sm font-semibold uppercase tracking-wide text-text2">
                  {t('search.people')}
                </h2>
                <ul className="space-y-2">
                  {res.people.map((p) => (
                    <li key={p.personId}>
                      <Link to={`/person/${p.personId}`} className="block rounded-2xl bg-card p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue">
                        <p className="font-semibold">{`${p.title ?? ''} ${p.name}`.trim()}</p>
                        <p className="text-sm text-text2">{p.department}</p>
                        <p className="font-mono text-sm text-red">{p.room ?? t('person.noRoom')}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {res.results.length > 0 && (
              <section aria-labelledby="places-h">
                <h2 id="places-h" className="mb-2 text-sm font-semibold uppercase tracking-wide text-text2">
                  {t('search.places', { count: res.results.length, lng: i18n.language })}
                </h2>
                <ul className="space-y-2">
                  {res.results.map((l) => (
                    <LocationRow key={l.locationId} loc={l} onNavigate={goTo} />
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
