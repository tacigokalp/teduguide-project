import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button, Screen } from '../../components/ui';
import { speak } from '../../services/speech';
import { useNavigation } from '../../state/NavigationProvider';
import { useSettings } from '../../state/settings';

export function ArrivedScreen() {
  const { t, i18n } = useTranslation();
  const nav = useNavigation();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const place = nav.destination?.code ?? '';

  useEffect(() => {
    if (settings.voice) speak(t('arrived.spoken', { place }), i18n.language);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Screen title={t('arrived.title')} back={false}>
      <div role="status" className="flex flex-col items-center gap-4 py-10 text-center">
        <span aria-hidden="true" className="flex h-24 w-24 items-center justify-center rounded-full bg-green text-5xl text-bg">
          ✓
        </span>
        <p className="text-3xl font-bold">{t('arrived.title')}</p>
        <p className="font-mono text-xl text-red">{place}</p>
      </div>
      <Button
        onClick={() => {
          nav.reset();
          navigate('/', { replace: true });
        }}
      >
        {t('arrived.newSearch')}
      </Button>
    </Screen>
  );
}
