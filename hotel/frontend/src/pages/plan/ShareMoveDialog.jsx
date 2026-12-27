import { Alert, Button } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';

/**
 * Paylaşımlı odanın misafiri taşınıyor: oda arkadaşı da gelsin mi (paket C)? Yalnız bu misafir taşınırsa paylaşım biter.
 *
 * @param {{ sharers: string[], isPending: boolean, error: Error | null, onPick: (mode: 'TOGETHER' | 'SEPARATE') => void, onClose: () => void }} props
 */
export function ShareMoveDialog({ sharers, isPending, error, onPick, onClose }) {
  const t = useT();
  return (
    <Modal
      open
      size="sm"
      title={t('stay.share.moveTitle')}
      onClose={isPending ? () => {} : onClose}
      footer={
        <Button variant="outline" onClick={onClose} disabled={isPending}>
          {t('common.cancel')}
        </Button>
      }
    >
      <p className="text-sm leading-relaxed text-ink-soft">{t('stay.share.moveBody', { names: sharers.join(', ') })}</p>
      <div className="mt-5 flex flex-col gap-2">
        <Button icon="users" onClick={() => onPick('TOGETHER')} disabled={isPending}>
          {t('stay.share.moveTogether')}
        </Button>
        <Button variant="outline" icon="user" onClick={() => onPick('SEPARATE')} disabled={isPending}>
          {t('stay.share.moveSeparate')}
        </Button>
        <p className="text-xs text-ink-muted">{t('stay.share.moveSeparateHint')}</p>
      </div>
      {error && (
        <Alert tone="danger" className="mt-5">
          {error.message}
        </Alert>
      )}
    </Modal>
  );
}
