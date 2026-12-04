import { useQuery } from '@tanstack/react-query';
import { isJobOpen, jobPercent } from '@hotelos/hotel-contracts';
import { api } from './api.js';
import { JOBS_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';

/**
 * Uzun iş (modül 69): ilerleme çubuğunun verisi. Canlı haberle (`jobs.changed`) tazelenir; bağlantı yoksa iş açıkken
 * birkaç saniyede bir sorulur. İş bitince sorgu durur.
 */

export const jobKeys = Object.freeze({ all: ['jobs'], one: (jobId) => ['jobs', jobId] });
const POLL_MS = 3_000;

/**
 * @param {string | null | undefined} jobId
 * @returns {{ job: any, isOpen: boolean, percent: number | null, isLoading: boolean }}
 */
export function useJob(jobId) {
  const { isLive } = useLiveChannel(JOBS_CHANNEL, { enabled: Boolean(jobId), queryKeys: (payload) => [jobKeys.one(payload?.jobId ?? jobId)] });
  const query = useQuery({
    queryKey: jobKeys.one(jobId),
    queryFn: () => api(`/jobs/${jobId}`),
    enabled: Boolean(jobId),
    refetchInterval: (state) => (state.state.data && isJobOpen(state.state.data.status) && !isLive ? POLL_MS : false),
  });
  const job = query.data ?? null;
  return { job, isOpen: Boolean(job && isJobOpen(job.status)), percent: job ? jobPercent(job.progress, job.status) : null, isLoading: query.isPending && Boolean(jobId) };
}
