import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MAX_API_CLIENTS } from '@hotelos/hotel-contracts';
import { Badge, Button } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { useT } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { CLIENT_STATUS_TONES, integrationKeys, useIntegrationTime } from '../../lib/integrations.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { ApiClientDialog } from './ApiClientDialog.jsx';

/**
 * Uygulama listesi: açık anahtar ve abonelik sayısı, son kullanım, durum. Otelde en fazla `MAX_API_CLIENTS` uygulama
 * (liste sayfalanmaz; tek sorgu).
 */
export function ApiClientsTab() {
  const t = useT();
  const can = useCan();
  const formatTime = useIntegrationTime();
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: integrationKeys.clients(), queryFn: () => api('/integrations/clients') });
  const canManage = can(PERMISSIONS.INTEGRATIONS_MANAGE);

  const columns = [
    {
      key: 'name',
      header: t('integrations.clients.name'),
      render: (row) => (
        <Link to={`/entegrasyonlar/uygulamalar/${row.id}`} className="block min-w-0">
          <span className="block truncate font-semibold text-ink hover:underline">{row.name}</span>
          {row.description && <span className="block max-w-md truncate text-xs text-ink-muted">{row.description}</span>}
        </Link>
      ),
    },
    { key: 'keys', header: t('integrations.clients.activeKeys'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => row.activeKeyCount },
    { key: 'webhooks', header: t('integrations.clients.webhooks'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => row.webhookCount },
    { key: 'booking', header: t('integrations.clients.booking'), className: 'text-xs', render: (row) => t(`integrations.bookingShort.${row.bookingStatus}`, row.bookingStatus) },
    { key: 'used', header: t('integrations.clients.lastUsed'), className: 'whitespace-nowrap text-xs', render: (row) => (row.lastUsedAt ? formatTime(row.lastUsedAt) : <span className="text-ink-muted">{t('integrations.clients.never')}</span>) },
    { key: 'status', header: t('integrations.clients.status'), render: (row) => <Badge tone={CLIENT_STATUS_TONES[row.status]}>{t(`integrations.clientStatus.${row.status}`, row.status)}</Badge> },
  ];

  const count = list.data?.length ?? 0;
  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-soft">{t('integrations.clients.intro')}</p>
          <Button icon="plus" onClick={() => setCreating(true)} disabled={count >= MAX_API_CLIENTS}>
            {t('integrations.clients.new')}
          </Button>
        </div>
      )}
      <DataTable
        columns={columns}
        rows={list.data}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        emptyTitle={t('integrations.clients.emptyTitle')}
        emptyHint={canManage ? t('integrations.clients.emptyHintManage') : t('integrations.clients.emptyHint')}
      />
      {creating && <ApiClientDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
