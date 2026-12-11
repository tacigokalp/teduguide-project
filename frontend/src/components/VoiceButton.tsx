/** Mic button (B-16). Hidden when the browser has no speech recognition. */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listenOnce, speechInputSupported } from '../services/speech';

export function VoiceButton({ onText }: { onText: (text: string) => void }) {
  const { t, i18n } = useTranslation();
  const [listening, setListening] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const cancel = useRef<() => void>(() => undefined);
  if (!speechInputSupported()) return null;

  const toggle = async () => {
    if (listening) {
      cancel.current();
      setListening(false);
      return;
    }
    setMsg(null);
    setListening(true);
    const l = listenOnce(i18n.language);
    cancel.current = l.cancel;
    try {
      onText(await l.result);
    } catch {
      setMsg(t('voice.notHeard'));
    } finally {
      setListening(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void toggle()}
        aria-pressed={listening}
        aria-label={listening ? t('voice.stop') : t('home.voiceButton')}
        className={`min-h-touch min-w-touch rounded-2xl text-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue ${
          listening ? 'animate-pulse bg-redStrong text-white' : 'bg-card text-text'
        }`}
      >
        <span aria-hidden="true">🎤</span>
      </button>
      {listening && (
        <span role="status" className="sr-only">
          {t('voice.listening')}
        </span>
      )}
      {msg && (
        <span role="status" className="sr-only">
          {msg}
        </span>
      )}
    </>
  );
}
