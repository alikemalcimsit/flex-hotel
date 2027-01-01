import { useRef, useState } from 'react';
import { Button } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { preparePhoto } from '../lib/photo.js';
import { toastError } from '../store/toast.js';

/**
 * Fotoğraf seçici: telefonda arka kamerayı açar, bilgisayarda dosya seçtirir. Her fotoğraf cihazda küçültülüp
 * `onPrepared`'a verilir; biri olmazsa ötekiler sürer.
 *
 * @param {{ limits: Parameters<typeof preparePhoto>[1], max: number, remaining: number, disabled?: boolean, label?: string,
 *   onPrepared: (photo: { contentType: 'image/jpeg', image: string, thumbnail: string }) => Promise<void> | void }} props
 */
export function PhotoPicker({ limits, max, remaining, disabled = false, label, onPrepared }) {
  const t = useT();
  const inputRef = useRef(null);
  const [isBusy, setIsBusy] = useState(false);

  async function onFiles(event) {
    const picked = [...(event.target.files ?? [])];
    event.target.value = '';
    if (picked.length === 0) return;
    setIsBusy(true);
    try {
      for (const file of picked.slice(0, remaining)) {
        try {
          await onPrepared(await preparePhoto(file, limits));
        } catch (error) {
          toastError(error);
        }
      }
      if (picked.length > remaining) toastError(t('components.photo.max', { count: max }));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <>
      <input ref={inputRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={onFiles} />
      <Button type="button" variant="outline" icon="camera" disabled={disabled || isBusy || remaining <= 0} onClick={() => inputRef.current?.click()}>
        {isBusy ? t('components.photo.preparing') : remaining <= 0 ? t('components.photo.max', { count: max }) : (label ?? t('components.photo.add'))}
      </Button>
    </>
  );
}
