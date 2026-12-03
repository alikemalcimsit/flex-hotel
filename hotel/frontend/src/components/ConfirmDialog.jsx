import { Alert, Button } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { Modal } from './Modal.jsx';

/**
 * Geri alınamaz işlemler için onay diyaloğu.
 *
 * `details` alanı, silme işlemi engellendiğinde backend'in döndüğü kullanım
 * sayılarını göstermek için: kullanıcı "silinemez" cevabını alınca *neyin*
 * engellediğini görmeli.
 *
 * Varsayılanlar silme içindir; geri alınabilir ama sonucu olan işlemler
 * (ör. içerideki misafiri başka odaya taşımak) `confirmVariant`/`confirmIcon`
 * ile kendi diliyle sorar — her onayı kırmızı "Sil" gibi göstermek, gerçekten
 * tehlikeli olanın dikkat çekmesini engeller.
 *
 * @param {{
 *   open: boolean, title: string, message: string, confirmLabel?: string,
 *   confirmVariant?: 'danger' | 'primary', confirmIcon?: string,
 *   onConfirm: () => void, onClose: () => void, isPending?: boolean, error?: Error | null,
 * }} props
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  confirmVariant = 'danger',
  confirmIcon = 'trash',
  onConfirm,
  onClose,
  isPending = false,
  error = null,
}) {
  const t = useT();
  const usage = error?.details?.usage;

  return (
    <Modal
      open={open}
      title={title}
      onClose={isPending ? () => {} : onClose}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant={confirmVariant} icon={confirmIcon} onClick={onConfirm} disabled={isPending}>
            {isPending ? t('components.confirm.processing') : confirmLabel ?? t('components.confirm.delete')}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-ink-soft">{message}</p>

      {error && (
        <Alert tone="danger" className="mt-5">
          <p>{error.message}</p>
          {usage && (
            <ul className="mt-2 list-inside list-disc text-xs">
              {Object.entries(usage).map(([key, count]) => (
                <li key={key}>
                  {key}: {count}
                </li>
              ))}
            </ul>
          )}
        </Alert>
      )}
    </Modal>
  );
}
