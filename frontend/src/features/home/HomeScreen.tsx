import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '../../components/Icon';
import { LanguageSwitch } from '../../components/LanguageSwitch';
import { BottomMenu, focus, IconTile, SectionLabel } from '../../components/ui';
import { SuggestInput } from '../../components/SuggestInput';
import { VoiceButton } from '../../components/VoiceButton';
import { NEARBY, nearestOfType } from '../../lib/places';
import { PIN } from '../../map/pins';
import { clearRecent, recentSearches } from '../../lib/recent';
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
  const [recents, setRecents] = useState<string[]>(() => recentSearches());

  function search(text: string) {
    const v = text.trim();
    if (v) navigate(`/search?q=${encodeURIComponent(v)}`);
  }

  const [nearbyMsg, setNearbyMsg] = useState<string | null>(null);

  /** "Nearest restroom / café / …": by walking distance from your position, then start the route. */
  async function goNearest(types: Parameters<typeof nearestOfType>[0]) {
    const best = nearestOfType(types, nav.position);
    if (!best) {
      setNearbyMsg(t('home.nearbyNone'));
      return;
    }
    const ok = await nav.goTo(best.loc);
    navigate(ok ? '/navigate' : '/position?next=navigate');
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
      <main className="flex flex-col bg-bg px-[22px] pb-28 pt-[max(env(safe-area-inset-top),16px)] text-text">
        <header className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex h-[42px] w-[42px] items-center justify-center rounded-xl bg-redStrong text-sm font-extrabold tracking-tight text-white shadow-[0_6px_20px_rgba(239,68,68,0.4)]">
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

        <form role="search" onSubmit={onSubmit} className="relative flex items-center gap-2.5 rounded-2xl border border-line bg-card py-2 pl-3.5 pr-2 focus-within:border-lineHi">
          <Icon name="search" size={17} className="text-text3" />
          <label htmlFor="home-search" className="sr-only">
            {t('home.searchLabel')}
          </label>
          <SuggestInput id="home-search" value={q} onChange={setQ} placeholder={t('home.searchPlaceholder')} />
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

        <section aria-labelledby="nearby-h" className="mb-6">
          <h2 id="nearby-h" className="sr-only">
            {t('home.nearby')}
          </h2>
          <ul className="-mx-[22px] flex gap-2 overflow-x-auto px-[22px] pb-1 [scrollbar-width:none]">
            {NEARBY.map((n) => {
              const pin = PIN[n.types[0]];
              return (
                <li key={n.key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => void goNearest(n.types)}
                    aria-label={t('home.nearest', { what: t(`home.nearbyKinds.${n.key}`) })}
                    className={`flex min-h-[40px] items-center gap-2 rounded-full border border-line bg-card py-1 pl-1.5 pr-3.5 text-[12.5px] font-semibold text-text hover:bg-cardHi ${focus}`}
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full text-white" style={{ background: pin?.color ?? '#334155' }}>
                      <Icon name={pin?.icon ?? 'pin'} size={14} strokeWidth={2.2} />
                    </span>
                    {t(`home.nearbyKinds.${n.key}`)}
                  </button>
                </li>
              );
            })}
          </ul>
          {nearbyMsg && (
            <p role="status" className="mt-2 text-[12px] text-text2">
              {nearbyMsg}
            </p>
          )}
        </section>

        <nav aria-label={t('home.quickNav')} className="mb-6">
          <ul className="grid grid-cols-2 gap-2.5">
            {quick.map((a) => {
              const activeAcc = a.key === 'accessible' && settings.stepFree;
              return (
                <li key={a.key}>
                  <Link
                    to={a.to}
                    aria-label={t(`home.quick.${a.key}`)}
                    className={`flex h-[94px] flex-col justify-between rounded-[15px] border px-3.5 py-3 hover:bg-cardHi ${focus} ${
                      activeAcc ? 'border-green/50 bg-green/10' : 'border-line bg-card'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <IconTile icon={a.icon} tone={activeAcc ? 'green' : 'muted'} size="sm" />
                      {activeAcc && <span className="rounded-md bg-green/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-green">{a.sub}</span>}
                    </div>
                    <span>
                      <span className="block text-[13px] font-semibold">{t(`home.quick.${a.key}`)}</span>
                      <span className="block truncate text-[11px] text-text2">{a.sub}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {recents.length > 0 && (
          <section aria-labelledby="recent-h">
            <div className="mb-2.5 flex items-center justify-between">
              <SectionLabel>
                <span id="recent-h">{t('home.recent')}</span>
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
