import { useEffect, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Alert, Button } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { apiPost } from '../lib/api.js';
import { useJob } from '../lib/jobs.js';
import { toastError } from '../store/toast.js';

/**
 * Uzun işin ilerleme çubuğu (modül 69; göç, gün kapanışı): yüzde bilinmiyorsa belirsiz. Bitince çağırana haber verir.
 * `cancellable` kapalıysa "Durdur" düğmesi çıkmaz (yarıda kesilmesi anlamsız iş).
 * @param {{ jobId: string | null, onFinished: (job: any) => void, cancellable?: boolean }} props
 */
export function JobProgress({ jobId, onFinished, cancellable = true }) {
  const t = useT();
  const { job, isOpen, percent } = useJob(jobId);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) wasOpen.current = true;
    else if (wasOpen.current && job) {
      wasOpen.current = false;
      onFinished(job);
    }
  }, [isOpen, job, onFinished]);
  const cancel = useMutation({ mutationFn: () => apiPost(`/jobs/${jobId}/cancel`), onError: (error) => toastError(error.message) });
  if (!job) return null;
  if (job.status === 'FAILED') return <Alert tone="danger">{t('components.job.failed', { error: job.lastError ?? '—' })}</Alert>;
  if (!isOpen) return null;
  return (
    <div className="flex flex-col gap-2" role="status">
      <div className="flex items-center justify-between gap-3 text-sm text-ink-soft">
        <span>{job.progress?.label ? t('components.job.progress', { label: job.progress.label, done: job.progress.done ?? 0, total: job.progress.total ?? '?' }) : t('components.job.starting')}</span>
        {cancellable && (
          <Button size="sm" variant="ghost" onClick={() => cancel.mutate()} disabled={cancel.isPending || job.cancelRequested}>{t('components.job.cancel')}</Button>
        )}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
        <div className={`h-full bg-sec transition-all ${percent === null ? 'w-1/3 animate-pulse' : ''}`} style={percent === null ? undefined : { width: `${percent}%` }} />
      </div>
    </div>
  );
}
