import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { getCurrentLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost } from '../../lib/api.js';
import { escapeHtml, printHtml } from '../../lib/posPrint.js';
import { qrSvg } from '../../lib/qr.js';
import { rsKeys } from '../../lib/roomService.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Misafirin oda servisi bağlantısı (modül 41): konaklamaya ve odaya bağlı, imzalı adres; QR kodu (SVG) ve basılı oda
 * kartıyla girişte verilir (misafir sayfası modül 53). Yenilemek eskisini geçersiz kılar, iptal kapatır. Oda
 * değişince ya da çıkışta kendiliğinden geçersizdir. Misafir siparişi politikada kapalıysa bağlantı menüyü gösterir
 * ama sipariş almaz.
 *
 * @param {{ reservationId: string, onClose: () => void }} props
 */
export function RoomServiceLinkDialog({ reservationId, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const query = useQuery({ queryKey: rsKeys.link(reservationId), queryFn: () => api(`/pos/room-service/links/${reservationId}`) });
  const hotel = useHotelContext();
  const done = (message) => (data) => {
    queryClient.setQueryData(rsKeys.link(reservationId), data);
    setConfirmRevoke(false);
    toastSuccess(message);
  };
  const issue = useMutation({ mutationFn: () => apiPost(`/pos/room-service/links/${reservationId}`, {}), onSuccess: done(t('pos.rsLink.issued')), onError: (error) => toastError(error.message) });
  const revoke = useMutation({ mutationFn: () => apiDelete(`/pos/room-service/links/${reservationId}`), onSuccess: done(t('pos.rsLink.revoked')), onError: (error) => toastError(error.message) });
  const busy = issue.isPending || revoke.isPending;
  const data = query.data;
  const link = data?.link ?? null;
  const url = link ? `${window.location.origin}${link.path}` : '';
  // Kitaplığın ürettiği SVG (metin bizim bağlantımız, başlık kaçışlanmış): ekranda ve basılı kartta aynı kod.
  const qr = useMemo(() => (url ? qrSvg(url, { title: t('pos.rsLink.qrTitle', { room: data?.roomNumber ?? '' }) }) : ''), [url, data?.roomNumber, t]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toastSuccess(t('pos.menuMedia.copied'));
    } catch {
      toastError(t('pos.menuMedia.copyFailed'));
    }
  };
  const printCard = () => {
    const html =
      `<!doctype html><html lang="${getCurrentLocale()}"><head><meta charset="utf-8"><title>${escapeHtml(t('pos.outletKind.ROOM_SERVICE'))}</title>` +
      '<style>body{font-family:system-ui,sans-serif;width:90mm;margin:8mm auto;text-align:center;color:#000}h1{font-size:18px;margin:0 0 2mm}h2{font-size:14px;font-weight:600;margin:0 0 4mm}.qr{width:55mm;height:55mm;margin:0 auto 4mm}.qr svg{width:100%;height:100%}p{font-size:11px;margin:0 0 2mm}.url{word-break:break-all;color:#444;font-size:9px}</style></head><body>' +
      `<h1>${escapeHtml(hotel.data?.name ?? '')}</h1><h2>${escapeHtml(t('pos.rsLink.cardHeading', { room: data.roomNumber ?? '' }))}</h2>` +
      `<div class="qr">${qr}</div>` +
      `<p>${escapeHtml(t('pos.rsLink.cardScan'))}</p>` +
      `<p>${escapeHtml(t('pos.rsLink.cardValidity'))}</p>` +
      `<p class="url">${escapeHtml(url)}</p></body></html>`;
    if (!printHtml(html)) toastError(t('purchasing.common.printBlocked'));
  };

  return (
    <Modal
      open
      size="md"
      title={data?.roomNumber ? t('pos.rsLink.titleRoom', { room: data.roomNumber }) : t('pos.rsLink.title')}
      onClose={busy ? () => {} : onClose}
      footer={
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          {t('common.close')}
        </Button>
      }
    >
      {query.isPending && <Spinner label={t('pos.rsLink.loading')} className="py-6" />}
      {query.isError && (
        <Alert tone="danger" title={t('pos.rsLink.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      )}
      {data && (
        <div className="flex flex-col gap-4">
          {!data.guestOrderingEnabled && <Alert tone="warning" title={t('pos.rsLink.orderingOff')}>{t('pos.rsLink.orderingOffHint')}</Alert>}
          {!data.stayActive && <Alert tone="info" title={t('pos.rsLink.notInHouse')}>{t('pos.rsLink.notInHouseHint')}</Alert>}
          {link ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={link.valid ? 'success' : 'danger'}>{link.valid ? t('pos.rsLink.valid') : t('pos.rsLink.invalid')}</Badge>
                {link.invalidReason && <span className="text-sm text-danger-ink">{link.invalidReason}</span>}
                <span className="text-xs text-ink-muted">
                  {t('pos.rsLink.issuedBy', { by: link.createdBy })}{link.lastUsedAt ? t('pos.rsLink.opened') : t('pos.rsLink.notOpened')}
                </span>
              </div>
              {link.valid && <div className="mx-auto size-48 rounded-item border border-line bg-white p-1" dangerouslySetInnerHTML={{ __html: qr }} />}
              <input readOnly value={url} aria-label={t('pos.rsLink.guestLink')} className="w-full rounded-control border border-line bg-surface-muted px-3 py-2 font-mono text-xs" onFocus={(event) => event.target.select()} />
              <div className="flex flex-wrap gap-2">
                <Button type="button" icon="link" onClick={copy} disabled={busy || !link.valid}>
                  {t('pos.menuMedia.copy')}
                </Button>
                <Button type="button" variant="outline" icon="fileText" onClick={printCard} disabled={busy || !link.valid}>
                  {t('pos.rsLink.printCard')}
                </Button>
                {data.stayActive && (
                  <Button type="button" variant="outline" icon="refresh" onClick={() => issue.mutate()} disabled={busy}>
                    {issue.isPending ? t('pos.rsLink.renewing') : t('pos.rsLink.renew')}
                  </Button>
                )}
                {confirmRevoke ? (
                  <Button type="button" variant="danger" icon="close" onClick={() => revoke.mutate()} disabled={busy}>
                    {revoke.isPending ? t('stock.count.cancelling') : t('pos.rsLink.confirmRevoke')}
                  </Button>
                ) : (
                  <Button type="button" variant="dangerSoft" icon="close" onClick={() => setConfirmRevoke(true)} disabled={busy}>
                    {t('stock.count.cancel')}
                  </Button>
                )}
              </div>
              <p className="text-xs text-ink-muted">{t('pos.rsLink.renewHint')}</p>
            </>
          ) : (
            data.stayActive && (
              <div className="flex flex-col items-start gap-2">
                <p className="text-sm text-ink-soft">{t('pos.rsLink.none')}</p>
                <Button type="button" icon="link" onClick={() => issue.mutate()} disabled={busy}>
                  {issue.isPending ? t('pos.menuMedia.preparing') : t('pos.rsLink.issue')}
                </Button>
              </div>
            )
          )}
        </div>
      )}
    </Modal>
  );
}
