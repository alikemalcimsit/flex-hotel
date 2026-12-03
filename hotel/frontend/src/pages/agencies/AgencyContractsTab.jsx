import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Badge, Button, EmptyState, Icon } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { CONTRACT_STATUS_TONES } from '../../lib/agencies.js';
import { formatDate } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { CreateContractDialog } from './AgencyDialogs.jsx';
import { useAgencyContext } from './AgencyPage.jsx';

/**
 * Acentenin kontratları (modül 29): taslak, satışta ve sonlandırılmış; en yeni
 * dönem önce. Yeni kontrat taslak açılır, fiyatları kontrat sayfasında girilip
 * satışa açılır. Açma `agencies.manage` ister.
 */
export function AgencyContractsTab() {
  const t = useT();
  const { agency } = useAgencyContext();
  const can = useCan();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const canManage = can(PERMISSIONS.AGENCIES_MANAGE);
  const contracts = agency.contracts;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-muted">
          {t('agencies.contracts.hint')}
        </p>
        {canManage && <Button icon="plus" onClick={() => setCreating(true)}>{t('agencies.contracts.new')}</Button>}
      </div>

      {agency.status === 'PASSIVE' && <Alert tone="info" title={t('agencies.contracts.passiveTitle')}>{t('agencies.contracts.passiveBody')}</Alert>}

      {contracts.length === 0 ? (
        <EmptyState icon="fileText" title={t('agencies.contracts.empty')} description={canManage ? t('agencies.contracts.emptyHint') : undefined} />
      ) : (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card bg-surface shadow-card">
          {contracts.map((contract) => (
            <li key={contract.id}>
              <Link to={`/acenteler/kontrat/${contract.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm hover:bg-surface-muted">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{contract.name}</span>
                    <Badge tone={CONTRACT_STATUS_TONES[contract.status]}>{t(`agencies.contractStatus.${contract.status}`)}</Badge>
                  </span>
                  <span className="mt-0.5 block text-xs text-ink-muted">
                    {formatDate(contract.startDate)} – {formatDate(contract.endDate)} · {t('agencies.contracts.rateRows', { count: contract.rateCount })}
                    {contract.stopSaleCount > 0 && t('agencies.contracts.stopSales', { count: contract.stopSaleCount })}
                  </span>
                  {contract.status === 'ENDED' && contract.endReason && <span className="mt-0.5 block text-xs text-ink-soft">{t('agencies.contracts.endReason', { reason: contract.endReason })}</span>}
                </span>
                <Icon name="chevronRight" className="size-4 shrink-0 text-ink-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <CreateContractDialog
          agencyId={agency.id}
          onClose={() => setCreating(false)}
          onCreated={(contract) => {
            setCreating(false);
            navigate(`/acenteler/kontrat/${contract.id}`);
          }}
        />
      )}
    </div>
  );
}
