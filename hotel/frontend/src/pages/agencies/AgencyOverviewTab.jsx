import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { AGENCY_STATUS_TONES, agencyKeys } from '../../lib/agencies.js';
import { formatPercent } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { AgencyFormDialog } from './AgencyDialogs.jsx';
import { useAgencyContext } from './AgencyPage.jsx';

/** @param {{ label: string, children: React.ReactNode }} props */
function Field({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{label}</dt>
      <dd className="break-words text-sm text-ink">{children || '—'}</dd>
    </div>
  );
}

/**
 * Acente kartı (modül 29): firma, yetkili, iletişim, vergi bilgisi, komisyon ve
 * vade. Düzenleme ve pasife alma `agencies.manage` ister. Aktif acentenin
 * satıştaki kontratı yoksa rezervasyon açılamayacağı uyarılır.
 */
export function AgencyOverviewTab() {
  const t = useT();
  const { agency } = useAgencyContext();
  const can = useCan();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);
  const canManage = can(PERMISSIONS.AGENCIES_MANAGE);

  const toggle = useMutation({
    mutationFn: () => apiPost(`/agencies/${agency.id}/status`, { expectedUpdatedAt: agency.updatedAt, status: agency.status === 'ACTIVE' ? 'PASSIVE' : 'ACTIVE' }),
    onSuccess: (saved) => {
      toastSuccess(saved.status === 'ACTIVE' ? t('agencies.overview.reactivated') : t('agencies.overview.deactivated'));
      queryClient.invalidateQueries({ queryKey: agencyKeys.all });
      setDialog(null);
    },
    onError: (error) => {
      toastError(error.code === 'STALE_WRITE' ? t('agencies.overview.stale') : error.message);
      queryClient.invalidateQueries({ queryKey: agencyKeys.all });
      setDialog(null);
    },
  });

  const selling = agency.contracts.some((contract) => contract.status === 'ACTIVE');
  return (
    <div className="flex flex-col gap-5">
      {agency.status === 'ACTIVE' && !selling && (
        <Alert
          tone="warning"
          title={t('agencies.overview.noContractTitle')}
          action={
            <Link to={`/acenteler/${agency.id}/kontratlar`}>
              <Button variant="outline" size="sm" icon="fileText">{t('agencies.overview.contracts')}</Button>
            </Link>
          }
        >
          {t('agencies.overview.noContractBody')}
        </Alert>
      )}
      {agency.status === 'PASSIVE' && (
        <Alert tone="info" title={t('agencies.overview.passiveTitle')}>
          {t('agencies.overview.passiveBody')}
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <div className="flex flex-col gap-5 p-1">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-ink">{t('agencies.overview.company')}</h2>
              {canManage && <Button variant="outline" size="sm" icon="pencil" onClick={() => setDialog('edit')}>{t('agencies.overview.edit')}</Button>}
            </div>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Field label={t('agencies.overview.companyName')}>{agency.name}</Field>
              <Field label={t('agencies.overview.code')}><span className="font-mono">{agency.code}</span></Field>
              <Field label={t('agencies.overview.contact')}>{agency.contactName}</Field>
              <Field label={t('agencies.overview.phone')}>{agency.phone}</Field>
              <Field label={t('agencies.overview.email')}>{agency.email}</Field>
              <Field label={t('agencies.overview.address')}>{agency.address}</Field>
              <Field label={t('agencies.overview.taxOffice')}>{agency.taxOffice}</Field>
              <Field label={t('agencies.overview.taxNumber')}>{agency.taxNumber}</Field>
            </dl>
            {agency.notes && (
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('agencies.overview.note')}</p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink-soft">{agency.notes}</p>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <div className="flex flex-col gap-5 p-1">
            <h2 className="text-lg font-bold text-ink">{t('agencies.overview.terms')}</h2>
            <dl className="grid gap-4">
              <Field label={t('agencies.overview.commission')}>{formatPercent(agency.commissionPct)}</Field>
              <Field label={t('agencies.overview.term')}>{agency.paymentTermDays ? t('agencies.overview.termAfterCheckout', { days: agency.paymentTermDays }) : t('agencies.overview.upfront')}</Field>
              <Field label={t('agencies.overview.roomPayment')}>{agency.paysRoomOnAccount ? t('agencies.overview.agencyPays') : t('agencies.overview.guestPays')}</Field>
              <Field label={t('agencies.overview.status')}><Badge tone={AGENCY_STATUS_TONES[agency.status]}>{t(`agencies.status.${agency.status}`)}</Badge></Field>
            </dl>
            <p className="text-xs text-ink-muted">
              {t('agencies.overview.commissionHint')}
            </p>
            {canManage && (
              <Button variant={agency.status === 'ACTIVE' ? 'dangerSoft' : 'outline'} icon={agency.status === 'ACTIVE' ? 'lock' : 'check'} onClick={() => setDialog('status')}>
                {agency.status === 'ACTIVE' ? t('agencies.overview.deactivate') : t('agencies.overview.reactivate')}
              </Button>
            )}
          </div>
        </Card>
      </div>

      {dialog === 'edit' && <AgencyFormDialog agency={agency} onClose={() => setDialog(null)} onSaved={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog === 'status'}
        title={agency.status === 'ACTIVE' ? t('agencies.overview.deactivateTitle') : t('agencies.overview.reactivateTitle')}
        message={
          agency.status === 'ACTIVE'
            ? t('agencies.overview.deactivateMessage', { name: agency.name })
            : t('agencies.overview.reactivateMessage', { name: agency.name })
        }
        confirmLabel={agency.status === 'ACTIVE' ? t('agencies.overview.deactivate') : t('agencies.overview.activate')}
        confirmVariant={agency.status === 'ACTIVE' ? 'danger' : 'primary'}
        confirmIcon={agency.status === 'ACTIVE' ? 'lock' : 'check'}
        isPending={toggle.isPending}
        onConfirm={() => toggle.mutate()}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}
