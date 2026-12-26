/**
 * B-16: Voice input, spoken steps and vibration (Project.md §12 B11).
 * Voice input uses the browser's SpeechRecognition. In Chrome the audio goes to Google
 * (said on the Consent screen / privacy notice). Where it is not supported, the mic is hidden.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

type Recognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
};

function recognitionCtor(): (new () => Recognition) | null {
  const w = globalThis as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** In the Android app the WebView's SpeechRecognition does not work; a native plugin opens Android's speech dialog. */
type SpeechInputPlugin = { listen(o: { lang: string }): Promise<{ text: string }> };
const SpeechInput = registerPlugin<SpeechInputPlugin>('SpeechInput');
const nativeSpeech = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SpeechInput');

export const speechInputSupported = () => nativeSpeech() || recognitionCtor() !== null;

/** Listen once and resolve with what was said. lang: "tr" | "en". */
export function listenOnce(lang: string): { result: Promise<string>; cancel: () => void } {
  if (nativeSpeech()) {
    const result = SpeechInput.listen({ lang: lang.startsWith('tr') ? 'tr-TR' : 'en-US' }).then((r) => r.text);
    return { result, cancel: () => undefined };
  }
  const Ctor = recognitionCtor();
  if (!Ctor) return { result: Promise.reject(new Error('not-supported')), cancel: () => undefined };
  const r = new Ctor();
  r.lang = lang.startsWith('tr') ? 'tr-TR' : 'en-US';
  r.interimResults = false;
  r.maxAlternatives = 1;
  const result = new Promise<string>((resolve, reject) => {
    let done = false;
    r.onresult = (e) => {
      done = true;
      resolve(e.results[0][0].transcript);
    };
    r.onerror = (e) => {
      done = true;
      reject(new Error(e.error));
    };
    r.onend = () => {
      if (!done) reject(new Error('no-speech'));
    };
  });
  r.start();
  return { result, cancel: () => r.abort() };
}

/** In the Android app the WebView has no speechSynthesis; a native plugin uses Android's text-to-speech. */
type SpeechOutputPlugin = { speak(o: { text: string; lang: string }): Promise<void> };
const SpeechOutput = registerPlugin<SpeechOutputPlugin>('SpeechOutput');
const nativeTts = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SpeechOutput');

export const speechOutputSupported = () => nativeTts() || typeof globalThis.speechSynthesis !== 'undefined';

/** Speak a text, cancelling whatever is still being spoken. */
export function speak(text: string, lang: string) {
  if (nativeTts()) {
    void SpeechOutput.speak({ text, lang: lang.startsWith('tr') ? 'tr-TR' : 'en-US' }).catch(() => undefined);
    return;
  }
  if (typeof globalThis.speechSynthesis === 'undefined') return;
  const synth = globalThis.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang.startsWith('tr') ? 'tr-TR' : 'en-US';
  synth.speak(u);
}

export const VIBRATION = { left: [100], right: [100, 80, 100], arrive: [200, 100, 200] } as const;

/** 1 pulse = left, 2 pulses = right (FR-11). Does nothing where unsupported (iOS Safari). */
export function vibrate(kind: keyof typeof VIBRATION): boolean {
  const nav = globalThis.navigator as Navigator | undefined;
  if (!nav || typeof nav.vibrate !== 'function') return false;
  return nav.vibrate([...VIBRATION[kind]]);
}
