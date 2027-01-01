import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button, Icon } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { useOnlineStatus } from '../../lib/onlineStatus.js';
import { retryWork, sendWork, useWork, withdrawWork } from '../../lib/offline/workQueue.js';
import { formatListTime } from '../../lib/timeFormat.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { Modal } from '../Modal.jsx';
import { useWorkSender } from './useWorkSender.js';

const KNOWN_REASONS = Object.freeze(['STALE_WRITE', 'TOO_OLD', 'SERVER']);

/** @param {{ item: import('../../lib/offline/queue.js').WorkItem, isBehind: boolean }} props `isBehind`: aynı kaydın takılmış işini bekliyor */
function WorkRow({ item, isBehind }) {
  const t = useT();
  const { timeZone } = useHotelToday();
  const { problem } = item;
  const retry = useMutation({ mutationFn: () => retryWork(item.entityId) });
  const withdraw = useMutation({
    mutationFn: () => withdrawWork(item.requestId),
    onSuccess: (isRemoved) => {
      if (!isRemoved) toastError(t('components.work.alreadySent'));
      else if (!problem) toastSuccess(t('components.work.undone'));
    },
  });
  const isBusy = retry.isPending || withdraw.isPending;
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-ink [overflow-wrap:anywhere]">
            {item.title} · {t(`components.work.action.${item.action}`)}
          </p>
          {item.body.note && <p className="mt-0.5 line-clamp-2 text-sm text-ink-soft">{item.body.note}</p>}
          <p className="mt-0.5 text-xs text-ink-muted">
            {formatListTime(item.at, Date.now(), timeZone)}
            {isBehind && ` · ${t('components.work.waitsForPrevious')}`}
          </p>
        </div>
        {!problem && (
          <Button variant="outline" size="sm" disabled={isBusy} onClick={() => withdraw.mutate()}>
            {t('components.work.undo')}
          </Button>
        )}
      </div>
      {problem && (
        <div className="flex flex-col gap-3 rounded-item bg-warning-soft p-3">
          <p className="text-sm text-warning-ink">{KNOWN_REASONS.includes(problem.code) ? t(`components.work.reason.${problem.code}`) : problem.message}</p>
          <div className="flex flex-wrap gap-2">
            {problem.canRetry && (
              <Button size="sm" disabled={isBusy} onClick={() => retry.mutate()}>
                {t(problem.code === 'SERVER' ? 'components.work.tryAgain' : 'components.work.sendAnyway')}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={isBusy} onClick={() => withdraw.mutate()}>
              {t('components.work.remove')}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Gönderilmeyi bekleyen işlerin şeridi ve listesi (modül 73). Panelin ve telefon uygulamasının kabuğunda bir kez durur; işleri
 * gönderen de odur. Bekleyen iş yoksa görünmez.
 */
export function WorkBar() {
  const t = useT();
  useWorkSender();
  const isOnline = useOnlineStatus();
  const { items, watched } = useWork();
  const [isOpen, setIsOpen] = useState(false);
  const sendNow = useMutation({ mutationFn: sendWork });
  // Sonucu şu an ekranda beklenen iş burada yanıp sönmesin.
  const waiting = items.filter((item) => !watched.has(item.requestId));
  const stuckCount = waiting.filter((item) => item.problem).length;
  const stuckEntities = new Set();

  return (
    <>
      {waiting.length > 0 && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className={`flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-sm font-semibold sm:px-8 xl:px-10 print:hidden ${stuckCount > 0 ? 'bg-warning-soft text-warning-ink' : 'bg-info-soft text-info-ink'}`}
        >
          <Icon name={stuckCount > 0 ? 'alertTriangle' : 'clock'} className="size-4 shrink-0" />
          <span className="flex-1">{stuckCount > 0 ? t('components.work.barStuck', { count: stuckCount }) : t('components.work.barWaiting', { count: waiting.length })}</span>
          <Icon name="chevronRight" className="size-4 shrink-0" />
        </button>
      )}
      <Modal
        open={isOpen}
        size="sm"
        title={t('components.work.title')}
        onClose={() => setIsOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setIsOpen(false)}>
              {t('common.close')}
            </Button>
            {isOnline && waiting.length > stuckCount && (
              <Button icon="send" disabled={sendNow.isPending} onClick={() => sendNow.mutate()}>
                {t(sendNow.isPending ? 'components.work.sending' : 'components.work.sendNow')}
              </Button>
            )}
          </>
        }
      >
        {waiting.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('components.work.empty')}</p>
        ) : (
          <>
            <p className="mb-4 text-sm text-ink-muted">{t('components.work.hint')}</p>
            <ul className="divide-y divide-line">
              {waiting.map((item) => {
                const isBehind = !item.problem && stuckEntities.has(item.entityId);
                if (item.problem) stuckEntities.add(item.entityId);
                return <WorkRow key={item.requestId} item={item} isBehind={isBehind} />;
              })}
            </ul>
          </>
        )}
      </Modal>
    </>
  );
}
