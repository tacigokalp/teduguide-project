/** Mic button (B-16). Hidden when the browser has no speech recognition. */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listenOnce, speechInputSupported } from '../services/speech';
import { Icon } from './Icon';

export function VoiceButton({ onText, compact = false }: { onText: (text: string) => void; compact?: boolean }) {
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
        className={`flex shrink-0 items-center justify-center transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue ${
          compact ? 'h-10 w-10 rounded-[11px]' : 'h-11 w-11 rounded-xl'
        } ${listening ? 'animate-pulse bg-redStrong text-white shadow-[0_0_0_6px_rgba(239,68,68,0.18)]' : 'bg-blue/20 text-[#93c5fd]'}`}
      >
        <Icon name="mic" size={compact ? 15 : 17} />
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
