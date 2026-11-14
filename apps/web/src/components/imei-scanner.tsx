'use client';

import { ScanLine, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { imeiFrom } from '@/lib/imei';

// The Barcode Detection API (Chrome and Edge on Android, not every browser): no library needed.
type Detector = { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

/**
 * Camera scan of the IMEI barcode (box label, or the phone's "About" screen shown on another device). Offered only where
 * the browser can read barcodes; elsewhere typing the IMEI (*#06#) stays the way.
 */
export function ImeiScanner({ labels, onCode }: { labels: { scan: string; title: string; hint: string; unsupported: string; denied: string; close: string }; onCode: (imei: string) => void }) {
  const [supported, setSupported] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => setSupported(typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia), []);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current || stop) return;
        video.current.srcObject = stream;
        await video.current.play();
        const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
        const detector = new Ctor({ formats: ['code_128', 'code_39', 'ean_13', 'qr_code', 'data_matrix'] });
        while (!stop) {
          const codes = await detector.detect(video.current).catch(() => []);
          const imei = codes.map((c) => imeiFrom(c.rawValue)).find(Boolean);
          if (imei) {
            onCode(imei);
            setOpen(false);
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setError(labels.denied);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [open, onCode, labels.denied]);

  if (!supported) return null;
  return (
    <>
      <button type="button" onClick={() => { setError(''); setOpen(true); }} className="btn btn-ghost btn-sm mt-2">
        <ScanLine aria-hidden className="size-4" /> {labels.scan}
      </button>
      {open &&
        createPortal(
          <div role="dialog" aria-modal="true" aria-label={labels.title} className="fixed inset-0 z-[100] flex flex-col bg-black text-white">
            <div className="flex items-center justify-between gap-3 p-4" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}>
              <p className="font-semibold">{labels.title}</p>
              <button type="button" onClick={() => setOpen(false)} aria-label={labels.close} className="grid size-12 place-items-center rounded-full bg-white/15"><X aria-hidden className="size-6" /></button>
            </div>
            <div className="relative min-h-0 flex-1">
              <video ref={video} muted playsInline className="absolute inset-0 size-full object-cover" />
              <div aria-hidden className="absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-2xl border-2 border-white/80" />
            </div>
            <p className="p-4 text-center text-sm opacity-90" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>{error || labels.hint}</p>
          </div>,
          document.body,
        )}
    </>
  );
}
