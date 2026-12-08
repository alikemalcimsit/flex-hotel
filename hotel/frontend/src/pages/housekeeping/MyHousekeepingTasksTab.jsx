import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, EmptyState } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPatch, api, withQuery } from '../../lib/api.js';
import {
  PRIORITY_TONES,
  TASK_STATUS_TONES,
  priorityLabel,
  sortForCleaner,
  taskStatusLabel,
  taskTypeLabel,
} from '../../lib/housekeeping.js';
import { HOUSEKEEPING_CHANNEL } from '../../lib/socket.js';
import { useLiveChannel } from '../../lib/useLiveChannel.js';
import { useAuthStore } from '../../store/auth.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ReportIssueDialog } from './TaskDialogs.jsx';

const OFFLINE_REFRESH_MS = 30_000;
/** Telefonda eldivenli elle basılacak düğmeler: en az bu yükseklikte. */
// Dar telefonda üçüncü düğme alt satıra iner (yatay kaydırma olmasın); genişte tek satır.
const BIG_BUTTON_CLASS = 'min-h-14 grow basis-32 text-base';
/** Görevlinin açık işleri (bir günde bunu aşmaz) ve havuzun gösterilen en acil kısmı. */
const MY_TASKS_PAGE_SIZE = 100;
const POOL_PAGE_SIZE = 50;

/**
 * Görevlinin telefonu: bugünkü işlerim, büyük düğmelerle
 * "Başladım / Bitti / Sorun var". Sahipsiz görevler havuzda görünür;
 * "Başladım" diyen üstlenir.
 */
export function MyHousekeepingTasksTab() {
  const t = useT();
  const meId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();
  const [issueTask, setIssueTask] = useState(null);

  const { isLive } = useLiveChannel(HOUSEKEEPING_CHANNEL, {
    queryKeys: [['housekeeping']],
    minIntervalMs: 1000,
  });

  // Görevlinin işleri, havuz ve bugün bitirdikleri sunucuda ayrı süzülür: büyük otelde günün görevleri
  // yüzlercedir, ilk sayfayı tarayıcıda ayıklamak görevlinin kendi işini gizlerdi.
  const poll = { refetchInterval: isLive ? false : OFFLINE_REFRESH_MS, placeholderData: (previous) => previous };
  const mineQuery = useQuery({
    queryKey: ['housekeeping', 'my-tasks', 'mine', meId],
    queryFn: () => api(withQuery('/housekeeping/tasks', { assignedToId: meId, openOnly: true, page: 1, pageSize: MY_TASKS_PAGE_SIZE })),
    enabled: Boolean(meId),
    ...poll,
  });
  const poolQuery = useQuery({
    queryKey: ['housekeeping', 'my-tasks', 'pool'],
    queryFn: () => api(withQuery('/housekeeping/tasks', { unassigned: true, openOnly: true, page: 1, pageSize: POOL_PAGE_SIZE })),
    ...poll,
  });
  const doneQuery = useQuery({
    queryKey: ['housekeeping', 'my-tasks', 'done', meId],
    queryFn: () => api(withQuery('/housekeeping/tasks', { assignedToId: meId, status: 'DONE', page: 1, pageSize: 1 })),
    enabled: Boolean(meId),
    ...poll,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['housekeeping'] });

  const mutation = useMutation({
    mutationFn: ({ task, action }) => apiPatch(`/housekeeping/tasks/${task.id}/${action}`, { expectedUpdatedAt: task.updatedAt }),
    onSuccess: (_, { task, action }) => {
      toastSuccess(t(action === 'start' ? 'housekeeping.my.started' : 'housekeeping.my.finished', { room: task.room?.number ?? '' }));
      refresh();
    },
    onError: (error) => {
      toastError(error.message);
      if (error.code === 'STALE_WRITE' || error.code === 'ASSIGNED_ELSEWHERE') refresh();
    },
  });

  // Yükleniyor ve hata ayrı: hata "üzerinizde görev yok" diye okunmasın.
  const waiting = [mineQuery, poolQuery].find((query) => !query.data);
  if (waiting) return <QueryFallback query={waiting} errorTitle={t('housekeeping.my.loadFailed')} />;

  const mine = sortForCleaner(mineQuery.data.items);
  const pool = sortForCleaner(poolQuery.data.items);
  const poolTotal = poolQuery.data.meta.total;
  const doneToday = doneQuery.data?.meta.total ?? 0;

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <div className="flex items-center justify-between text-sm text-ink-muted">
        <span>
          {t('housekeeping.my.doneToday')} <strong className="text-ink">{doneToday}</strong> · {t('housekeeping.my.onMe')}{' '}
          <strong className="text-ink">{mine.length}</strong>
        </span>
        <Badge tone={isLive ? 'success' : 'warning'}>{isLive ? t('common.live') : t('common.notLive')}</Badge>
      </div>

      {mine.length === 0 && pool.length === 0 ? (
        <EmptyState icon="checkCircle" title={t('housekeeping.my.emptyTitle')} description={t('housekeeping.my.emptyDescription')} />
      ) : (
        <>
          {mine.map((task) => (
            <TaskCard key={task.id} task={task} mutation={mutation} onIssue={() => setIssueTask(task)} />
          ))}
          {pool.length > 0 && (
            <>
              <h2 className="mt-2 text-sm font-bold uppercase tracking-wide text-ink-muted">
                {t('housekeeping.my.pool', { count: poolTotal })}
              </h2>
              {poolTotal > pool.length && (
                <p className="-mt-3 text-xs text-ink-muted">{t('housekeeping.my.poolPartial', { count: pool.length })}</p>
              )}
              {pool.map((task) => (
                <TaskCard key={task.id} task={task} mutation={mutation} onIssue={() => setIssueTask(task)} claimable />
              ))}
            </>
          )}
        </>
      )}

      {issueTask && (
        <ReportIssueDialog
          task={issueTask}
          onClose={() => setIssueTask(null)}
          onDone={() => {
            setIssueTask(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

/** @param {{ task: object, mutation: object, onIssue: () => void, claimable?: boolean }} props */
function TaskCard({ task, mutation, onIssue, claimable = false }) {
  const t = useT();
  const busy = mutation.isPending;
  return (
    <section className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-2xl font-black leading-tight">{task.room?.number ?? '—'}</p>
          <p className="text-sm text-ink-muted">
            {t('housekeeping.floorNumber', { floor: task.room?.floor ?? '—' })} · {taskTypeLabel(task.type)}
          </p>
        </div>
        <span className="flex flex-col items-end gap-1">
          <Badge tone={TASK_STATUS_TONES[task.status] ?? 'neutral'}>{taskStatusLabel(task.status)}</Badge>
          <Badge tone={PRIORITY_TONES[task.priority] ?? 'neutral'}>{priorityLabel(task.priority)}</Badge>
        </span>
      </header>

      <div className="flex flex-wrap gap-1.5">
        {task.arrivalToday && (
          <Badge tone="info" dot>
            {t('housekeeping.my.arrivalFirst')}
          </Badge>
        )}
        {task.carriedOver && <Badge tone="warning">{t('housekeeping.my.carriedOver')}</Badge>}
        {task.issue && <Badge tone="danger">{t('housekeeping.my.issueReported')}</Badge>}
      </div>

      {/* Misafir isteği serbest metin: rozet tek satırdır, uzun istek dar telefonda ekranı taşırırdı. */}
      {task.guestRequest && <p className="rounded-item bg-violet-50 p-2 text-sm font-semibold text-violet-800">{t('housekeeping.my.guestRequest', { title: task.guestRequest.title })}</p>}

      {task.notes && <p className="rounded-item bg-surface-muted p-2 text-sm">{task.notes}</p>}

      <div className="flex flex-wrap gap-2">
        {task.status === 'PENDING' && (
          <Button
            className={BIG_BUTTON_CLASS}
            variant="outline"
            disabled={busy}
            onClick={() => mutation.mutate({ task, action: 'start' })}
          >
            {claimable ? t('housekeeping.my.claimStart') : t('housekeeping.my.iStarted')}
          </Button>
        )}
        <Button className={BIG_BUTTON_CLASS} disabled={busy} onClick={() => mutation.mutate({ task, action: 'complete' })}>
          {t('housekeeping.my.done')}
        </Button>
        <Button className={BIG_BUTTON_CLASS} variant="outline" icon="alertTriangle" disabled={busy} onClick={onIssue}>
          {t('housekeeping.my.hasIssue')}
        </Button>
      </div>
    </section>
  );
}
