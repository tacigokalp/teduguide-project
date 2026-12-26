/**
 * QR sticker scanner (B-13, E2E-POS-001). Uses the camera (getUserMedia) and the browser's
 * BarcodeDetector where available, otherwise the jsQR library. Also accepts typed codes,
 * which keeps it usable without a camera and testable.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './ui';

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

export function QrScanner({ onResult }: { onResult: (payload: string) => void }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<'starting' | 'scanning' | 'no-camera'>('starting');
  const [typed, setTyped] = useState('');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const W = globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector };
    const detector = W.BarcodeDetector ? new W.BarcodeDetector({ formats: ['qr_code'] }) : null;

    const loop = async () => {
      if (stopped || !video.current || video.current.readyState < 2) {
        raf = requestAnimationFrame(() => void loop());
        return;
      }
      try {
        let value: string | null = null;
        if (detector) value = (await detector.detect(video.current))[0]?.rawValue ?? null;
        else {
          const { default: jsQR } = await import('jsqr');
          canvas.width = video.current.videoWidth;
          canvas.height = video.current.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video.current, 0, 0);
            value = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data ?? null;
          }
        }
        if (value) {
          stopped = true;
          onResult(value);
          return;
        }
      } catch {
        // keep scanning
      }
      raf = requestAnimationFrame(() => void loop());
    };

    if (!navigator.mediaDevices?.getUserMedia) setStatus('no-camera');
    else
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode: 'environment' } })
        .then((s) => {
          stream = s;
          if (video.current) {
            video.current.srcObject = s;
            void video.current.play();
          }
          setStatus('scanning');
          void loop();
        })
        .catch(() => setStatus('no-camera'));

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [onResult]);

  return (
    <div className="space-y-3">
      {status !== 'no-camera' ? (
        <video ref={video} autoPlay muted playsInline aria-label={t('qr.camera')} className="aspect-square w-full rounded-2xl bg-black object-cover" />
      ) : (
        <p role="status" className="text-text2">
          {t('qr.noCamera')}
        </p>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim()) onResult(typed.trim());
        }}
      >
        <label htmlFor="qr-typed" className="sr-only">
          {t('qr.typeCode')}
        </label>
        <input
          id="qr-typed"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="D-0-D032"
          className="min-h-touch flex-1 rounded-2xl bg-card px-3 font-mono text-text placeholder:text-text3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue"
        />
        <Button type="submit" variant="secondary">
          {t('qr.useCode')}
        </Button>
      </form>
    </div>
  );
}
