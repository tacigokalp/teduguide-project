import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Card, Screen } from '../../components/ui';
import { clearRecent, recentSearches } from '../../lib/recent';
import { speechOutputSupported } from '../../services/speech';
import { MAP_THEMES, MAP_VIEWS, useSettings, type Settings } from '../../state/settings';

function Toggle({ id, label, hint, checked, onChange, disabled }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex min-h-touch items-center justify-between gap-4 py-2">
      <label htmlFor={id} className="flex-1">
        <span className="block font-semibold">{label}</span>
        {hint && <span className="block text-sm text-text2">{hint}</span>}
      </label>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-7 w-12 cursor-pointer accent-[#dc2626] focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
      />
    </div>
  );
}

export function SettingsScreen() {
  const { t, i18n } = useTranslation();
  const { settings, update } = useSettings();
  const set = (k: keyof Settings) => (v: boolean) => update({ [k]: v });

  return (
    <Screen title={t('settings.title')}>
      <Card>
        <fieldset>
          <legend className="mb-2 font-semibold">{t('settings.language')}</legend>
          <div className="flex gap-2">
            {(['en', 'tr'] as const).map((l) => (
              <label key={l} className="flex min-h-touch flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-cardHi">
                <input type="radio" name="lang" checked={i18n.language.startsWith(l)} onChange={() => void i18n.changeLanguage(l)} />
                {t(`language.${l}`)}
              </label>
            ))}
          </div>
        </fieldset>
      </Card>
      <Card>
        <Toggle id="set-stepfree" label={t('settings.stepFree')} hint={t('settings.stepFreeHint')} checked={settings.stepFree} onChange={set('stepFree')} />
        <Toggle
          id="set-voice"
          label={t('settings.voice')}
          hint={speechOutputSupported() ? t('settings.voiceHint') : t('settings.voiceUnsupported')}
          checked={settings.voice}
          onChange={set('voice')}
          disabled={!speechOutputSupported()}
        />
        <Toggle id="set-haptics" label={t('settings.haptics')} hint={t('settings.hapticsHint')} checked={settings.haptics} onChange={set('haptics')} />
      </Card>
      <Card>
        <fieldset>
          <legend className="mb-2 font-semibold">{t('settings.mapView')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {MAP_VIEWS.map((v) => (
              <label key={v} className={`flex min-h-touch cursor-pointer items-center justify-center gap-2 rounded-xl border px-2 ${settings.mapView === v ? 'border-red/60 bg-red/10' : 'border-line bg-cardHi'}`}>
                <input type="radio" name="map-view" checked={settings.mapView === v} onChange={() => update({ mapView: v })} className="accent-[#dc2626]" />
                <span className="text-[13px] font-semibold">{t(`map.views.${v}`)}</span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm text-text2">{t('settings.map3dHint')}</p>
        </fieldset>
      </Card>
      <Card>
        <fieldset>
          <legend className="mb-2 font-semibold">{t('settings.mapTheme')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {MAP_THEMES.map((theme) => (
              <label
                key={theme}
                className={`flex min-h-touch cursor-pointer items-center justify-center gap-2 rounded-xl border px-2 ${
                  settings.mapTheme === theme ? 'border-red/60 bg-red/10' : 'border-line bg-cardHi'
                }`}
              >
                <input
                  type="radio"
                  name="map-theme"
                  checked={settings.mapTheme === theme}
                  onChange={() => update({ mapTheme: theme })}
                  className="accent-[#dc2626]"
                />
                <span className="text-[13px] font-semibold">{t(`settings.themes.${theme}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </Card>
      <Card>
        <h2 className="font-semibold">{t('settings.privacy')}</h2>
        <p className="text-sm text-text2">{settings.consent === 'granted' ? t('settings.consentGranted') : t('settings.consentManual')}</p>
        <Link to="/consent" className="mt-2 inline-block text-blue underline">
          {t('settings.changeConsent')}
        </Link>
        <ClearRecent />
      </Card>
      <Link to="/diagnostics" className="block py-2 text-center text-sm text-text3 underline">
        Diagnostics
      </Link>
    </Screen>
  );
}

/** KVKK: the last 4 searches are kept in this browser (lib/recent.ts); the user can delete them. */
function ClearRecent() {
  const { t } = useTranslation();
  const [empty, setEmpty] = useState(() => recentSearches().length === 0);
  const [done, setDone] = useState(false);
  return (
    <div className="mt-3">
      <button
        type="button"
        disabled={empty}
        onClick={() => {
          clearRecent();
          setEmpty(true);
          setDone(true);
        }}
        className="min-h-touch text-blue underline disabled:text-text3 disabled:no-underline"
      >
        {t('settings.clearRecent')}
      </button>
      {done && <p role="status" className="text-sm text-text2">{t('settings.recentCleared')}</p>}
    </div>
  );
}
