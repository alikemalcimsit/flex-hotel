import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, EmptyState, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPatch, withQuery } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { taskTypeLabel } from '../../lib/housekeeping.js';
import { HOUSEKEEPING_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const OFFLINE_REFRESH_MS = 60_000;
/** Kuyruğun bir seferde gösterilen kısmı; onaylandıkça sıradakiler gelir. */
const INSPECTION_PAGE_SIZE = 100;

/**
 * Kat şefi kontrolü: bitmiş ve henüz kontrol edilmemiş temizlik görevleri.
 * Onayla → oda "Kontrol edildi"; reddet → oda yeniden "Kirli" ve öncelikli
 * düzeltme görevi açılır. Dört göz: temizliği yapan kendi işini onaylayamaz
 * (kural sunucuda; ekran yalnızca hatayı gösterir).
 */
export function HousekeepingInspectionTab() {
  const t = useT();
  const queryClient = useQueryClient();
  const [reject, setReject] = useState(null);

  const { isLive } = useLiveChannel(HOUSEKEEPING_CHANNEL, {
    queryKeys: [['housekeeping']],
    minIntervalMs: 1500,
  });

  const list = useQuery({
    queryKey: ['housekeeping', 'inspection'],
    // Kontrol bekleyenler sunucuda süzülür: "bitmiş" görevlerin ilk sayfası onaylanmışlarla dolup bekleyeni saklamasın.
    queryFn: () => api(withQuery('/housekeeping/tasks', { awaitingInspection: true, page: 1, pageSize: INSPECTION_PAGE_SIZE })),
    refetchInterval: isLive ? false : OFFLINE_REFRESH_MS,
    placeholderData: (previous) => previous,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['housekeeping'] });

  const approve = useMutation({
    mutationFn: (task) => apiPatch(`/housekeeping/tasks/${task.id}/inspect`, { expectedUpdatedAt: task.updatedAt, passed: true }),
    onSuccess: (result) => {
      toastSuccess(t('housekeeping.inspection.approved', { room: result.task.room?.number ?? '' }));
      refresh();
    },
    onError: (error) => {
      toastError(error.message);
      if (error.code === 'STALE_WRITE') refresh();
    },
  });

  if (!list.data) return <QueryFallback query={list} errorTitle={t('housekeeping.inspection.loadFailed')} />;

  const awaiting = list.data.items;
  const awaitingTotal = list.data.meta.total;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between text-sm text-ink-muted">
        <span>
          {t('housekeeping.inspection.awaitingCount')} <strong className="text-ink">{awaitingTotal}</strong>
          {awaitingTotal > awaiting.length ? ` · ${t('housekeeping.inspection.partial', { count: awaiting.length })}` : ''}
        </span>
        <Badge tone={isLive ? 'success' : 'warning'}>{isLive ? t('common.live') : t('common.notLive')}</Badge>
      </div>

      {awaiting.length === 0 ? (
        <EmptyState icon="checkCircle" title={t('housekeeping.inspection.emptyTitle')} description={t('housekeeping.inspection.emptyDescription')} />
      ) : (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card bg-surface shadow-card">
          {awaiting.map((task) => (
            <li key={task.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-black">{task.room?.number ?? '—'}</span>
                  <Badge tone="neutral">{t('housekeeping.floorNumber', { floor: task.room?.floor ?? '—' })}</Badge>
                  <Badge tone="sky">{taskTypeLabel(task.type)}</Badge>
                  {task.arrivalToday && (
                    <Badge tone="info" dot>
                      {t('housekeeping.tasks.arrivalToday')}
                    </Badge>
                  )}
                </span>
                <span className="mt-0.5 block text-sm text-ink-muted">
                  {t('housekeeping.inspection.cleanedBy', { name: task.completedBy?.name ?? '—', date: task.completedAt ? formatDate(task.completedAt) : '—' })}
                  {task.completionNote ? ` · "${task.completionNote}"` : ''}
                </span>
              </span>
              <span className="flex gap-2">
                <Button size="sm" icon="check" disabled={approve.isPending} onClick={() => approve.mutate(task)}>
                  {t('housekeeping.inspection.approve')}
                </Button>
                <Button size="sm" variant="outline" icon="close" onClick={() => setReject(task)}>
                  {t('housekeeping.inspection.reject')}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {reject && (
        <RejectDialog
          task={reject}
          onClose={() => setReject(null)}
          onDone={() => {
            setReject(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

/** @param {{ task: object, onClose: () => void, onDone: () => void }} props */
function RejectDialog({ task, onClose, onDone }) {
  const t = useT();
  const [note, setNote] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      apiPatch(`/housekeeping/tasks/${task.id}/inspect`, { expectedUpdatedAt: task.updatedAt, passed: false, note: note.trim() }),
    onSuccess: (result) => {
      const room = result.task.room?.number ?? '';
      const assignee = result.followUpTask?.assignedTo?.name;
      toastSuccess(
        assignee
          ? t('housekeeping.inspection.rejectedAssigned', { room, name: assignee })
          : t('housekeeping.inspection.rejected', { room }),
      );
      onDone();
    },
    onError: (error) => toastError(error.message),
  });

  return (
    <Modal
      open
      title={t('housekeeping.inspection.rejectTitle', { room: task.room?.number ?? '' })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button icon="close" disabled={mutation.isPending || note.trim().length === 0} onClick={() => mutation.mutate()}>
            {mutation.isPending ? t('housekeeping.issue.sending') : t('housekeeping.inspection.rejectSubmit')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">
          {t('housekeeping.inspection.rejectHint')}
        </p>
        <Textarea
          label={t('housekeeping.inspection.rejectReason')}
          placeholder={t('housekeeping.inspection.rejectPlaceholder')}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
    </Modal>
  );
}
