/**
 * KVKK consent screen (B-12), shown before first use. Text = short version of docs/privacy-notice.md.
 * "Manual position only" = no camera, no WiFi scanning.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Screen } from '../../components/ui';
import { useSettings, type Consent } from '../../state/settings';

export function ConsentScreen() {
  const { t } = useTranslation();
  const { update } = useSettings();
  const navigate = useNavigate();
  const [more, setMore] = useState(false);

  const choose = (c: Consent) => {
    update({ consent: c });
    navigate('/', { replace: true });
  };

  return (
    <Screen title={t('consent.title')} back={false} menu={false}>
      <Card className="space-y-3">
        <p>{t('consent.intro')}</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>{t('consent.text')}</li>
          <li>{t('consent.position')}</li>
        </ul>
        <p className="font-semibold">{t('consent.notStored')}</p>
        <p className="text-sm text-text2">{t('consent.voice')}</p>
        {more && (
          <div className="space-y-2 border-t border-cardHi pt-3 text-sm text-text2">
            <p>{t('consent.more1')}</p>
            <p>{t('consent.more2')}</p>
            <p>{t('consent.more3')}</p>
          </div>
        )}
        <button type="button" className="text-blue underline" aria-expanded={more} onClick={() => setMore((m) => !m)}>
          {more ? t('consent.less') : t('consent.readMore')}
        </button>
      </Card>
      <Button onClick={() => choose('granted')}>{t('consent.allow')}</Button>
      <Button variant="secondary" onClick={() => choose('manual')}>
        {t('consent.manualOnly')}
      </Button>
      <p className="text-sm text-text2">{t('consent.manualHint')}</p>
    </Screen>
  );
}
