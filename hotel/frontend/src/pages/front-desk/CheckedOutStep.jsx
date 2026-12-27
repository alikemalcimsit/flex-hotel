import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { FOLIO_STATUS_TONES, folioKeys } from '../../lib/folios.js';
import { formatMoney } from '../../lib/format.js';
import { FOLIOS_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { StatementButtons } from '../folios/FolioPanel.jsx';
import { folioStatusText } from '../folios/labels.js';
import { SourceInvoice } from '../invoicing/SourceInvoice.jsx';

/** Folyoyu çıkıştan hemen sonra folyo aktörü kapatır; haber gelmezse bu aralıkla bakılır. */
const CLOSE_POLL_MS = 1500;
/** Bu kadar bakışta kapanmadıysa sormayı bırak, folyo ekranını öner. */
const CLOSE_POLL_LIMIT = 8;

/**
 * "Çıkış yapıldı" adımı (paket B): misafir hâlâ bankonun önündeyken hesap dökümü yazdırılır ve faturası kesilir.
 * Folyo birkaç saniye içinde kendiliğinden kapanır; fatura düğmesi o zaman çıkar.
 *
 * @param {{ reservationId: string, title: string, message: string, onClose: () => void }} props
 */
export function CheckedOutStep({ reservationId, title, message, onClose }) {
  const t = useT();
  useLiveChannel(FOLIOS_CHANNEL, {
    queryKeys: (payload) => (payload && payload.reservationId && payload.reservationId !== reservationId ? [] : [folioKeys.stay(reservationId)]),
  });
  const query = useQuery({
    queryKey: folioKeys.stay(reservationId),
    queryFn: () => api(`/folios/stays/${reservationId}`),
    staleTime: 0,
    refetchInterval: ({ state }) => (state.dataUpdateCount < CLOSE_POLL_LIMIT && settling(state.data) ? CLOSE_POLL_MS : false),
  });
  const folios = (query.data?.folios ?? []).filter((folio) => folio.status !== 'TRANSFERRED');
  const waiting = settling(query.data);
  return (
    <Modal open size="md" title={title} onClose={onClose} footer={<Button icon="check" onClick={onClose}>{t('frontDesk.checkOut.finish')}</Button>}>
      <div className="flex flex-col gap-4">
        <Alert tone="success" title={message}>{t('frontDesk.checkOut.doneHint')}</Alert>
        {query.isPending && <Spinner className="py-4" />}
        {query.isError && <Alert tone="danger" title={t('folio.stay.loadFailed')}>{query.error.message}</Alert>}
        {folios.map((folio) => (
          <section key={folio.id} className="flex flex-col gap-3 rounded-panel border border-line p-4" aria-label={folio.name}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                {folio.name}
                <Badge tone={FOLIO_STATUS_TONES[folio.status]}>{folioStatusText(folio.status)}</Badge>
              </span>
              <span className="text-sm font-bold tabular-nums">{formatMoney(folio.chargesTotal, folio.currency)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <StatementButtons folio={folio} />
              {folio.status === 'CLOSED' && Number(folio.chargesTotal) > 0 && <SourceInvoice kind="folio" id={folio.id} chooseAddress />}
            </div>
            {folio.status === 'OPEN' && (
              <p className="text-xs text-ink-muted">{Number(folio.balance) === 0 && waiting ? t('frontDesk.checkOut.closing') : t('frontDesk.checkOut.stillOpen')}</p>
            )}
          </section>
        ))}
      </div>
    </Modal>
  );
}

/** Bakiyesi sıfır ama henüz kapanmamış folyo var mı? @param {any} data */
const settling = (data) => !data || data.folios.some((folio) => folio.status === 'OPEN' && Number(folio.balance) === 0);
