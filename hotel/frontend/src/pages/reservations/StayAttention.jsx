import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { alertsForScreen } from '@hotelos/hotel-contracts';
import { Alert, Button, Icon } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { reservationKeys } from '../../lib/reservations.js';

/**
 * Konaklamanın "dikkat" özeti (paket A): rezervasyona yazılmış aşamalı uyarılar ve sorunlu misafir işareti. Rezervasyon
 * kartı, folyo, giriş ve çıkış pencereleri aynı kaynağı kullanır; hangi uyarının nerede çıkacağını sözleşme söyler
 * (`alertsForScreen`).
 */

/** @param {string} reservationId */
export function useStayAttention(reservationId) {
  return useQuery({
    queryKey: reservationKeys.attention(reservationId),
    queryFn: () => api(`/reservations/${reservationId}/attention`),
    enabled: Boolean(reservationId),
    staleTime: 0,
  });
}

/** Sorunlu işareti rezervasyon kartında ve girişte okunur; folyoda ve çıkışta rozet yeter. */
const PROBLEM_SCREENS = new Set(['RESERVATION', 'CHECK_IN']);

/**
 * Bu ekranda okunması gerekenler. `problemRead`: sorunlu işareti az önce rezervasyon kartında okundu.
 * @param {any} attention @param {'RESERVATION' | 'FOLIO' | 'CHECK_IN' | 'CHECK_OUT'} screen @param {{ problemRead?: boolean }} [options]
 */
export function noticesFor(attention, screen, { problemRead = false } = {}) {
  if (!attention) return { alerts: [], problem: null, any: false };
  const alerts = alertsForScreen(attention.alerts, screen, attention.status);
  const problem = PROBLEM_SCREENS.has(screen) && !problemRead ? attention.guest.problem : null;
  return { alerts, problem, any: alerts.length > 0 || Boolean(problem) };
}

/** Sorunlu işareti ve uyarı metinleri. @param {{ notices: ReturnType<typeof noticesFor> }} props */
export function NoticeList({ notices }) {
  const t = useT();
  const { alerts, problem } = notices;
  return (
    <div className="flex flex-col gap-3">
      {problem && (
        <Alert tone="danger" title={t('stay.notice.problem')}>
          <p className="whitespace-pre-wrap text-sm text-ink">
            {problem.reason ?? (problem.reasonHidden ? t('stay.notice.reasonHidden') : t('stay.notice.noReason'))}
          </p>
          <p className="mt-1 text-xs">{t('stay.notice.problemAt', { date: formatDate(problem.at) })}</p>
        </Alert>
      )}
      {alerts.map((alert) => (
        <div key={alert.id} className="flex items-start gap-3 rounded-control border border-warning-line bg-warning-soft px-4 py-3.5">
          <Icon name="bell" className="mt-0.5 size-[18px] shrink-0 text-warning-ink" />
          <div className="min-w-0">
            <p className="whitespace-pre-wrap break-words text-sm font-semibold text-ink">{alert.message}</p>
            <p className="mt-1 text-xs text-warning-ink">{t('stay.alerts.by', { name: alert.createdBy, at: formatDate(alert.createdAt) })}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Giriş ve çıkış penceresinin ilk adımı: form, uyarılar okunduktan sonra açılır.
 * @param {{ title: string, guestName: string, notices: ReturnType<typeof noticesFor>, onContinue: () => void, onClose: () => void }} props
 */
export function StayAttentionStep({ title, guestName, notices, onContinue, onClose }) {
  const t = useT();
  return (
    <Modal
      open
      size="md"
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="button" icon="check" onClick={onContinue}>{t('stay.notice.readContinue')}</Button>
        </>
      }
    >
      <p className="mb-3 text-sm font-bold text-ink">{t('stay.notice.title', { name: guestName })}</p>
      <NoticeList notices={notices} />
    </Modal>
  );
}

/**
 * Sayfa açılınca çıkan pencere (rezervasyon kartı, folyo). Her açılışta bir kez; okuyan "Okudum" der. Uyarılar
 * okunamadıysa sessiz kalmaz, yeniden denemeyi önerir. Çağıran, konaklama değişince `key` ile yeniler.
 *
 * @param {{ reservationId: string, screen: 'RESERVATION' | 'FOLIO', enabled?: boolean, onRead?: (notices: ReturnType<typeof noticesFor>) => void }} props
 */
export function StayAttentionPopup({ reservationId, screen, enabled = true, onRead }) {
  const t = useT();
  const query = useStayAttention(enabled ? reservationId : null);
  /** İlk taze cevap: `undefined` bekleniyor, `null` okunacak bir şey yok ya da okundu. */
  const [shown, setShown] = useState(undefined);
  const fresh = query.isFetchedAfterMount ? query.data : undefined;
  useEffect(() => {
    if (shown !== undefined || !fresh) return;
    const notices = noticesFor(fresh, screen);
    setShown(notices.any ? { name: fresh.guest.name, notices } : null);
  }, [fresh, shown, screen]);

  if (enabled && query.isError && shown === undefined) {
    return (
      <Alert
        tone="warning"
        title={t('stay.alerts.loadFailed')}
        action={<Button type="button" size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}
      >
        {t('stay.notice.loadFailedText')}
      </Alert>
    );
  }
  if (!shown) return null;
  const read = () => {
    onRead?.(shown.notices);
    setShown(null);
  };
  return (
    <Modal
      open
      size="md"
      title={t('stay.notice.title', { name: shown.name })}
      onClose={read}
      footer={<Button type="button" icon="check" onClick={read}>{t('stay.notice.read')}</Button>}
    >
      <NoticeList notices={shown.notices} />
    </Modal>
  );
}
