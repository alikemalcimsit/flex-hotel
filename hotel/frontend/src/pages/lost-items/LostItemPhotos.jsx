import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { LOST_ITEM_MAX_PHOTOS } from '@hotelos/hotel-contracts';
import { Alert, Button, Icon, Spinner } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiDelete, apiPost } from '../../lib/api.js';
import { photoPath, preparePhoto, useProtectedImage } from '../../lib/lost-items.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Kayıp eşya fotoğrafları (modül 21): oturumla okunan önizleme, büyük
 * görünüm, ekleme (telefonda kamerayı açar) ve silme.
 */

/**
 * Liste satırının küçük görüntüsü (yoksa kategori simgesi).
 * @param {{ itemId: string, photoId: string | null, alt: string, className?: string }} props
 */
export function LostItemThumb({ itemId, photoId, alt, className = 'size-14' }) {
  const image = useProtectedImage(photoId ? photoPath(itemId, photoId, 'thumb') : null);
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-item border border-line bg-surface-muted ${className}`}>
      {image.url ? (
        <img src={image.url} alt={alt} className="size-full object-cover" />
      ) : image.isPending ? (
        <Spinner />
      ) : (
        <Icon name={image.isError ? 'alertTriangle' : 'package'} className="size-5 text-ink-muted" />
      )}
    </span>
  );
}

/**
 * Fotoğraf seçici: telefonda arka kamerayı açar, masaüstünde dosya seçtirir.
 * Seçilen her fotoğraf tarayıcıda küçültülüp `onPrepared`'a verilir.
 *
 * @param {{ remaining: number, disabled?: boolean, onPrepared: (photo: { contentType: string, image: string, thumbnail: string }) => Promise<void> | void, label?: string }} props
 */
export function PhotoPicker({ remaining, disabled = false, onPrepared, label }) {
  const t = useT();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);

  async function onFiles(event) {
    const files = [...(event.target.files ?? [])].slice(0, remaining);
    event.target.value = '';
    if (files.length === 0) return;
    setBusy(true);
    try {
      for (const file of files) {
        try {
          await onPrepared(await preparePhoto(file));
        } catch (error) {
          toastError(error.message || t('lostItems.photo.addFailed'));
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input ref={inputRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={onFiles} />
      <Button
        type="button"
        variant="outline"
        icon="camera"
        disabled={disabled || busy || remaining <= 0}
        onClick={() => inputRef.current?.click()}
      >
        {busy ? t('lostItems.photo.preparing') : remaining <= 0 ? t('lostItems.photo.max', { max: LOST_ITEM_MAX_PHOTOS }) : (label ?? t('lostItems.photo.add'))}
      </Button>
    </>
  );
}

/**
 * Eşya ekranının galerisi.
 * @param {{ item: any, canEdit: boolean, onChanged: () => void }} props
 */
export function LostItemGallery({ item, canEdit, onChanged }) {
  const t = useT();
  const [viewing, setViewing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const remaining = LOST_ITEM_MAX_PHOTOS - item.photos.length;

  const remove = useMutation({
    mutationFn: (photoId) => apiDelete(`/lost-items/${item.id}/photos/${photoId}`),
    onSuccess: () => {
      toastSuccess(t('lostItems.photo.deleted'));
      setRemoving(null);
      onChanged();
    },
  });

  async function upload(photo) {
    await apiPost(`/lost-items/${item.id}/photos`, photo);
    toastSuccess(t('lostItems.photo.added'));
    onChanged();
  }

  return (
    <div className="flex flex-col gap-3">
      {item.photos.length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-item border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-muted">
          <Icon name="camera" className="size-6" />
          {item.photosPurgedAt ? t('lostItems.photo.purged') : t('lostItems.photo.none')}
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {item.photos.map((photo, index) => (
            <li key={photo.id} className="relative">
              <button type="button" className="block w-full" onClick={() => setViewing(photo)} aria-label={t('lostItems.photo.enlarge', { n: index + 1 })}>
                <LostItemThumb itemId={item.id} photoId={photo.id} alt={t('lostItems.photo.alt', { description: item.description, n: index + 1 })} className="aspect-square w-full" />
              </button>
              {canEdit && (
                <button
                  type="button"
                  aria-label={t('lostItems.photo.deleteN', { n: index + 1 })}
                  onClick={() => setRemoving(photo)}
                  className="absolute right-1 top-1 grid size-8 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <Icon name="trash" className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div>
          <PhotoPicker remaining={remaining} onPrepared={upload} />
        </div>
      )}

      {viewing && <PhotoViewer item={item} photo={viewing} onClose={() => setViewing(null)} />}
      {removing && (
        <ConfirmDialog
          open
          title={t('lostItems.photo.deleteTitle')}
          message={t('lostItems.photo.deleteMessage')}
          confirmLabel={t('lostItems.photo.delete')}
          confirmIcon="trash"
          onConfirm={() => remove.mutate(removing.id)}
          onClose={() => setRemoving(null)}
          isPending={remove.isPending}
          error={remove.error}
        />
      )}
    </div>
  );
}

/** @param {{ item: any, photo: any, onClose: () => void }} props */
function PhotoViewer({ item, photo, onClose }) {
  const t = useT();
  const image = useProtectedImage(photoPath(item.id, photo.id, 'full'));
  return (
    <Modal open size="lg" title={t('lostItems.photo.viewerTitle', { reference: item.reference })} onClose={onClose}>
      {image.url ? (
        <img src={image.url} alt={item.description} className="mx-auto max-h-[70vh] w-auto rounded-item" />
      ) : image.isError ? (
        <Alert tone="danger" title={t('lostItems.photo.openFailed')}>{t('lostItems.photo.openFailedHint')}</Alert>
      ) : (
        <Spinner className="py-10" />
      )}
    </Modal>
  );
}
