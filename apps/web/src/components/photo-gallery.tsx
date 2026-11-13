'use client';

import { AlertCircle, Camera, Loader2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { PhotoViewer } from './photo-viewer';
import { refreshTicket, requestPhotoSlot } from '@/app/actions/ticket-detail';
import type { PhotoItem } from '@/lib/api';
import type { Dict, Locale } from '@/lib/i18n';

// Dev: the API is on another origin. Docker/prod: same origin through the reverse proxy (leave unset).
const ORIGIN = process.env.NEXT_PUBLIC_API_ORIGIN ?? '';

/** Shrinks a phone photo before upload (12 MP camera shots are 3-6 MB): faster on mobile data, same quality for a repair record. */
async function downscale(file: File, max = 1600): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    return blob ?? file;
  } catch {
    return file; // the server re-encodes anyway
  }
}

export function PhotoGallery({ ticketId, photos, locale, t, canAdd }: { ticketId: string; photos: PhotoItem[]; locale: Locale; t: Dict; canAdd: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setFailed(false);
    setUploading((n) => n + files.length);
    await Promise.all(
      Array.from(files).map(async (file) => {
        try {
          const blob = await downscale(file);
          const slot = await requestPhotoSlot(ticketId);
          if (!slot.ok) throw new Error('slot');
          const res = await fetch(ORIGIN + slot.uploadUrl, { method: 'PUT', headers: { 'Content-Type': blob.type || 'image/jpeg' }, body: blob });
          if (!res.ok) throw new Error(String(res.status));
        } catch {
          setFailed(true);
        } finally {
          setUploading((n) => n - 1);
        }
      }),
    );
    await refreshTicket(locale, ticketId);
    router.refresh();
    if (input.current) input.current.value = '';
  };

  const openIndex = photos.findIndex((p) => p.id === open);
  const close = useCallback(() => setOpen(null), []);

  return (
    <div>
      {photos.length === 0 && uploading === 0 ? (
        <p className="rounded-2xl border border-dashed px-4 py-5 text-sm text-muted" style={{ borderColor: 'var(--border-strong)' }}>{t.detail.noPhotos}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-2.5">
          {photos.map((p) => (
            <motion.li key={p.id} layout initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }}>
              <button type="button" onClick={() => setOpen(p.id)} className="block aspect-square w-full overflow-hidden rounded-2xl" style={{ background: 'var(--surface-2)' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ORIGIN + p.url} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 hover:scale-105" />
              </button>
            </motion.li>
          ))}
          {Array.from({ length: uploading }).map((_, i) => (
            <li key={`u${i}`} className="grid aspect-square place-items-center rounded-2xl" style={{ background: 'var(--surface-2)' }} aria-label={t.detail.uploading}>
              <Loader2 aria-hidden className="size-6 animate-spin text-muted" />
            </li>
          ))}
        </ul>
      )}

      {canAdd && (
        <>
          <input ref={input} type="file" accept="image/*" multiple className="sr-only" id="photo-input" onChange={(e) => onFiles(e.target.files)} />
          <label htmlFor="photo-input" className="btn btn-ghost btn-sm mt-3 w-full cursor-pointer">
            <Camera aria-hidden className="size-5" /> {uploading > 0 ? t.detail.uploading : t.detail.addPhoto}
          </label>
        </>
      )}
      {failed && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="size-4" /> {t.detail.photoFailed}
        </p>
      )}

      <AnimatePresence>
        {openIndex >= 0 && <PhotoViewer key="viewer" urls={photos.map((p) => ORIGIN + p.url)} start={openIndex} t={t} onClose={close} />}
      </AnimatePresence>
    </div>
  );
}
