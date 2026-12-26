/** Mic button (B-16) with a full-screen blurred listening overlay and visible feedback. */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listenOnce, speechInputSupported } from '../services/speech';
import { Icon } from './Icon';

export function VoiceButton({ onText, compact = false }: { onText: (text: string) => void; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const [listening, setListening] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const cancel = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => setMsg(null), 4000);
    return () => clearTimeout(timer);
  }, [msg]);

  if (!speechInputSupported()) return null;

  const stop = () => {
    cancel.current();
    setListening(false);
  };

  const toggle = async () => {
    if (listening) {
      stop();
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
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('voice.listening')}
          className="fixed inset-0 z-[1200] flex flex-col items-center justify-center gap-7 bg-bg/95 px-6 backdrop-blur-xl"
        >
          <button
            type="button"
            onClick={stop}
            aria-label={t('voice.stop')}
            className="absolute right-5 top-[max(env(safe-area-inset-top),20px)] flex h-11 w-11 items-center justify-center rounded-full border border-line bg-card text-text hover:bg-cardHi focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
          >
            <Icon name="x" size={18} />
          </button>

          <div className="relative flex h-32 w-32 items-center justify-center" aria-hidden="true">
            <span className="tg-voice-ring absolute inset-0 rounded-full border border-red/50" />
            <span className="tg-voice-ring absolute inset-0 rounded-full border border-red/35 [animation-delay:0.45s]" />
            <span className="tg-voice-ring absolute inset-0 rounded-full border border-red/20 [animation-delay:0.9s]" />
            <span className="relative flex h-[74px] w-[74px] items-center justify-center rounded-full bg-redStrong text-white shadow-[0_10px_40px_rgba(239,68,68,0.5)]">
              <Icon name="mic" size={30} />
            </span>
          </div>

          <div className="text-center">
            <p role="status" className="text-[21px] font-bold text-text">
              {t('voice.listening')}
            </p>
            <p className="mt-2 font-mono text-[12.5px] text-text2">“{t('home.askExample')}”</p>
          </div>

          <button
            type="button"
            onClick={stop}
            className="min-h-touch rounded-full border border-line bg-card px-6 text-[13.5px] font-semibold text-text hover:bg-cardHi focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
          >
            {t('common.cancel')}
          </button>
        </div>
      )}

      {msg && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 z-[1150] flex w-[calc(100%-36px)] max-w-sm -translate-x-1/2 items-center justify-between gap-3 rounded-xl border border-red/40 bg-card px-3.5 py-2.5 text-[13px] text-text shadow-xl"
        >
          <span>{msg}</span>
          <button
            type="button"
            onClick={() => setMsg(null)}
            aria-label={t('common.cancel')}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-text2 hover:bg-cardHi hover:text-text"
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
    </>
  );
}
