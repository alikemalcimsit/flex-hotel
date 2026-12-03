import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { platformApi, platformPost } from '../../lib/platformApi.js';
import { formatDateTime } from '../../lib/format.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const COLUMNS = ['month', 'rooms', 'activeUsers', 'llm', 'sms', 'whatsapp', 'computedAt'];

/** Aylık kullanım tablosu + "Yeniden hesapla". Yalnız sayılar: fiyat / para birimi yok. */
export function UsageCard({ hotelId }) {
  const t = useT();
  const queryClient = useQueryClient();
  const key = ['platform', 'hotel', hotelId, 'usage'];
  const query = useQuery({ queryKey: key, queryFn: () => platformApi(`/platform/hotels/${hotelId}/usage?months=6`) });
  const recompute = useMutation({
    mutationFn: () => platformPost(`/platform/hotels/${hotelId}/usage/recompute`, {}),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      queryClient.invalidateQueries({ queryKey: ['platform', 'hotels'] });
      toastSuccess(t('platform.usage.recomputed'));
    },
    onError: (error) => toastError(error.message),
  });
  const items = query.data?.items ?? [];

  return (
    <Card
      title={t('platform.usage.title')}
      description={t('platform.usage.description')}
      actions={
        <Button variant="outline" size="sm" icon="refresh" disabled={recompute.isPending} onClick={() => recompute.mutate()}>
          {recompute.isPending ? t('platform.usage.recomputing') : t('platform.usage.recompute')}
        </Button>
      }
    >
      {query.isPending ? (
        <Spinner className="py-6" />
      ) : query.isError ? (
        <Alert tone="danger">{query.error.message}</Alert>
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('platform.usage.empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
              <tr>
                {COLUMNS.map((column) => (
                  <th key={column} scope="col" className={`py-2.5 pr-4 ${column === 'month' || column === 'computedAt' ? '' : 'text-right'}`}>
                    {t(`platform.usage.${column === 'month' ? 'monthCol' : column === 'computedAt' ? 'computedAt' : column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line tabular-nums">
              {items.map((row) => (
                <tr key={row.month}>
                  <td className="py-2.5 pr-4 font-bold">{row.month}</td>
                  <td className="py-2.5 pr-4 text-right">{row.rooms}</td>
                  <td className="py-2.5 pr-4 text-right">{row.activeUsers}</td>
                  <td className="py-2.5 pr-4 text-right">{row.llmCostUsd}</td>
                  <td className="py-2.5 pr-4 text-right">{row.smsCount}</td>
                  <td className="py-2.5 pr-4 text-right">{row.whatsappCount}</td>
                  <td className="py-2.5 text-xs text-ink-muted">{formatDateTime(row.computedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
