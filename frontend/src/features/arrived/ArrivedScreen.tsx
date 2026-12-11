import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components/Icon';
import { arrivalSide } from '../../lib/places';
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
  const side = arrivalSide(nav.state.route, nav.destination);
  const sideText = side ? t(`arrived.side.${side}`, { place }) : null;

  useEffect(() => {
    if (settings.voice) speak(sideText ?? t('arrived.spoken', { place }), i18n.language);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Screen title={t('arrived.title')} back={false}>
      <div role="status" className="flex flex-col items-center gap-4 py-10 text-center">
        <span aria-hidden="true" className="relative flex h-28 w-28 items-center justify-center">
          <span className="absolute inset-0 rounded-full border-2 border-green/40" />
          <span className="absolute inset-3 rounded-full border border-green/25" />
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-green text-bg shadow-[0_10px_40px_rgba(34,197,94,0.45)]">
            <Icon name="check" size={40} strokeWidth={2.6} />
          </span>
        </span>
        <p className="text-3xl font-bold">{t('arrived.title')}</p>
        <p className="font-mono text-xl text-red">{place}</p>
        {sideText && (
          <p className="flex items-center gap-2 rounded-full border border-line bg-card px-4 py-2 text-[14px] font-semibold text-text">
            <Icon name={side === 'left' ? 'turn-l' : side === 'right' ? 'turn-r' : 'up'} size={16} className="text-green" />
            {sideText}
          </p>
        )}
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
