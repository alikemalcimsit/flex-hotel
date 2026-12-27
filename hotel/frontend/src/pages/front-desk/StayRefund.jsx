import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { folioKeys } from '../../lib/folios.js';
import { PaymentDialog } from '../folios/PaymentDialogs.jsx';

/**
 * Çıkışta misafirin alacağını iade (paket B): alacağın durduğu folyo bulunur, iade penceresi tutarıyla açılır. İade
 * folyo ekranındaki gibi ikinci bir yetkilinin onayına gider.
 *
 * @param {{ reservationId: string, onClose: () => void, onDone: () => void }} props
 */
export function StayRefund({ reservationId, onClose, onDone }) {
  const t = useT();
  const stay = useQuery({ queryKey: folioKeys.stay(reservationId), queryFn: () => api(`/folios/stays/${reservationId}`), staleTime: 0 });
  // Birden çok pencerede alacak varsa en büyüğü; kalanı ikinci iadeyle verilir.
  const folio =
    (stay.data?.folios ?? [])
      .filter((row) => row.status === 'OPEN' && Number(row.balance) < 0)
      .sort((a, b) => Number(a.balance) - Number(b.balance))[0] ?? null;
  const payments = useQuery({
    queryKey: [...folioKeys.all, 'refundable', folio?.id],
    queryFn: () => api(withQuery(`/folios/${folio.id}/payments`, { limit: 1 })),
    enabled: Boolean(folio),
    staleTime: 0,
  });
  if (folio && payments.data) {
    return (
      <PaymentDialog
        mode="refund"
        target={{ folioId: folio.id, name: folio.name, currency: folio.currency, balance: folio.balance, refundable: payments.data.refundable }}
        onClose={onClose}
        onDone={onDone}
      />
    );
  }
  const error = stay.error ?? payments.error;
  return (
    <Modal open size="sm" title={t('frontDesk.checkOut.refundGuest')} onClose={onClose} footer={<Button variant="outline" onClick={onClose}>{t('common.close')}</Button>}>
      {error ? (
        <Alert tone="danger" title={t('folio.stay.loadFailed')}>{error.message}</Alert>
      ) : stay.data && !folio ? (
        <Alert tone="info" title={t('frontDesk.checkOut.refundNotPosted')}>{t('frontDesk.checkOut.refundNotPostedBody')}</Alert>
      ) : (
        <Spinner className="py-6" />
      )}
    </Modal>
  );
}
