import { afterEach, describe, expect, it, vi } from 'vitest';
import { listenOnce, speak, speechInputSupported, vibrate, VIBRATION } from './speech';

afterEach(() => vi.unstubAllGlobals());

describe('vibration (FR-11)', () => {
  it('1 pulse for left, 2 for right', () => {
    const v = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate: v });
    vibrate('left');
    vibrate('right');
    expect(v.mock.calls).toEqual([[[100]], [[100, 80, 100]]]);
    expect(VIBRATION.right.length).toBe(3);
  });
  it('does nothing where vibration is not supported', () => {
    vi.stubGlobal('navigator', {});
    expect(vibrate('left')).toBe(false);
  });
});

describe('speech', () => {
  it('speaks in the chosen language and cancels the previous sentence', () => {
    const synth = { cancel: vi.fn(), speak: vi.fn() };
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', function (this: { text: string }, t: string) {
      this.text = t;
    });
    speak('Sola dönün', 'tr');
    expect(synth.cancel).toHaveBeenCalled();
    expect(synth.speak.mock.calls[0][0]).toMatchObject({ text: 'Sola dönün', lang: 'tr-TR' });
  });

  it('voice input is hidden when the browser has no SpeechRecognition', async () => {
    expect(speechInputSupported()).toBe(false);
    await expect(listenOnce('en').result).rejects.toThrow('not-supported');
  });

  it('voice input returns what was said', async () => {
    class FakeRec {
      lang = '';
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror = null;
      onend = null;
      start() {
        setTimeout(() => this.onresult?.({ results: [[{ transcript: 'D232 nerede' }]] }), 0);
      }
      abort() {}
    }
    vi.stubGlobal('webkitSpeechRecognition', FakeRec);
    expect(speechInputSupported()).toBe(true);
    await expect(listenOnce('tr').result).resolves.toBe('D232 nerede');
  });
});
