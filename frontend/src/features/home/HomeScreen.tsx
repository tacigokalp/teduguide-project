import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '../../components/Icon';
import { LanguageSwitch } from '../../components/LanguageSwitch';
import { BottomMenu, focus, IconTile, SectionLabel } from '../../components/ui';
import { VoiceButton } from '../../components/VoiceButton';
import { recentSearches } from '../../lib/recent';
import { useNavigation } from '../../state/NavigationProvider';
import { useSettings } from '../../state/settings';

/**
 * Home screen in the 491 prototype design (logo, big question, search bar with mic, quick actions,
 * recent searches, bottom menu) without the fake parts: no "Hi, Furkan" and no made-up recents.
 */
export function HomeScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const nav = useNavigation();
  const { settings } = useSettings();
  const [q, setQ] = useState('');
  const recents = recentSearches();

  function search(text: string) {
    const v = text.trim();
    if (v) navigate(`/search?q=${encodeURIComponent(v)}`);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    search(q);
  }

  const quick: { key: string; to: string; icon: IconName; sub: string }[] = [
    { key: 'map', to: '/map', icon: 'map', sub: t('home.quickSub.map') },
    { key: 'position', to: '/position', icon: 'target', sub: nav.position ? t('home.youAre', { floor: nav.position.floor === 0 ? 'G' : nav.position.floor }) : t('home.noPosition') },
    { key: 'accessible', to: '/settings', icon: 'access', sub: settings.stepFree ? t('home.quickSub.on') : t('home.quickSub.off') },
    { key: 'settings', to: '/settings', icon: 'settings', sub: t('home.quickSub.settings') },
  ];

  return (
    <div className="mx-auto min-h-screen max-w-md bg-bg text-text">
      <main className="flex flex-col bg-bg px-[22px] pb-28 pt-4 text-text">
        <header className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex h-[42px] w-[42px] items-center justify-center rounded-xl bg-red text-sm font-extrabold tracking-tight text-white shadow-[0_6px_20px_rgba(239,68,68,0.4)]">
              TG
            </span>
            <div>
              {/* lang="en": the brand name must not get Turkish capitalisation ("GUİDE") */}
              <p lang="en" className="text-[15.5px] font-bold">
                {t('app.name')}
              </p>
              <p className="text-[11.5px] text-text2">{t('app.tagline')}</p>
            </div>
          </div>
          <LanguageSwitch />
        </header>

        <h1 className="mb-5 text-[28px] font-bold leading-[1.15] tracking-tight">{t('home.title')}</h1>

        <form role="search" onSubmit={onSubmit} className="flex items-center gap-2.5 rounded-2xl border border-line bg-card py-2 pl-3.5 pr-2 focus-within:border-lineHi">
          <Icon name="search" size={17} className="text-text3" />
          <label htmlFor="home-search" className="sr-only">
            {t('home.searchLabel')}
          </label>
          <input
            id="home-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('home.searchPlaceholder')}
            className="min-h-touch min-w-0 flex-1 bg-transparent text-[14px] text-text outline-none placeholder:text-text3"
          />
          <VoiceButton onText={search} compact />
          <button
            type="submit"
            aria-label={t('home.searchButton')}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-redStrong text-white ${focus}`}
          >
            <Icon name="arrow-r" size={17} />
          </button>
        </form>
        <p className="mx-0.5 mb-6 mt-2.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-text3">
          <Icon name="sparkle" size={12} className="text-orange" />
          <span>{t('home.askHint')}</span>
          <button type="button" onClick={() => search(t('home.askExample'))} className={`rounded font-semibold text-text ${focus}`}>
            “{t('home.askExample')}”
          </button>
        </p>

        <nav aria-label={t('home.quickNav')} className="mb-6">
          <ul className="grid grid-cols-2 gap-2.5">
            {quick.map((a) => (
              <li key={a.key}>
                <Link
                  to={a.to}
                  aria-label={t(`home.quick.${a.key}`)}
                  className={`flex h-[94px] flex-col justify-between rounded-[15px] border border-line bg-card px-3.5 py-3 hover:bg-cardHi ${focus}`}
                >
                  <IconTile icon={a.icon} size="sm" />
                  <span>
                    <span className="block text-[13px] font-semibold">{t(`home.quick.${a.key}`)}</span>
                    <span className="block truncate text-[11px] text-text3">{a.sub}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {recents.length > 0 && (
          <section aria-labelledby="recent-h">
            <div className="mb-2.5">
              <SectionLabel>
                <span id="recent-h">{t('home.recent')}</span>
              </SectionLabel>
            </div>
            <ul className="flex flex-col gap-2">
              {recents.map((r) => (
                <li key={r}>
                  <button
                    type="button"
                    onClick={() => search(r)}
                    className={`flex w-full items-center gap-3 rounded-[13px] border border-line bg-card px-3 py-2.5 text-left hover:bg-cardHi ${focus}`}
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
      </main>
      <BottomMenu />
    </div>
  );
}
