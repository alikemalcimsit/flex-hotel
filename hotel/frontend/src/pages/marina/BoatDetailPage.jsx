import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Spinner } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete } from '../../lib/api.js';
import {
  CONTRACT_STATE_TONES,
  INSURANCE_TONES,
  ORDER_STATUS_TONES,
  boatTypeLabel,
  contractKindLabel,
  contractStateLabel,
  formatDay,
  formatMeters,
  insuranceLabel,
  marinaKeys,
  orderStatusLabel,
} from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastSuccess } from '../../store/toast.js';
import { BoatFormDialog } from './BoatFormDialog.jsx';
import { ContractDialog } from './ContractDialog.jsx';
import { ContractLink, MarinaGuard, Tag } from './MarinaShared.jsx';

/**
 * Tekne sayfası (modül 67): kart (ölçüler, bayrak, ruhsat, kaptan, sigorta), sahip, sözleşmeler ve kara hizmetleri.
 * Sahibin adı / iletişimi / kimliği misafir kartında (CRM) düzenlenir.
 */
export function BoatDetailPage() {
  const t = useT();
  const { id } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [contracting, setContracting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const boat = useQuery({ queryKey: marinaKeys.boat(id), queryFn: () => api(`/marina/boats/${id}`) });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/marina/boats/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      toastSuccess(t('marina.boat.deleted'));
      navigate('/marina/tekneler');
    },
  });

  if (boat.isPending) return <MarinaGuard><Spinner label={t('marina.boat.loading')} className="py-16" /></MarinaGuard>;
  if (boat.isError) {
    return (
      <MarinaGuard>
        <Alert tone="danger" title={t('marina.boat.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => boat.refetch()}>{t('common.retry')}</Button>}>
          {boat.error.message}
        </Alert>
      </MarinaGuard>
    );
  }
  const data = boat.data;
  const canContract = can(PERMISSIONS.MARINA_CONTRACT);
  const live = data.contracts.find((row) => row.state === 'BERTHED' || row.state === 'UPCOMING');

  return (
    <MarinaGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={data.name}
          description={t('marina.boat.subtitle', { type: boatTypeLabel(data.type), flag: data.flag, owner: data.ownerName })}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="arrowLeft" onClick={() => navigate('/marina/tekneler')}>{t('marina.boats.title')}</Button>
              {can(PERMISSIONS.MARINA_MANAGE) && <Button variant="dangerSoft" icon="trash" onClick={() => setDeleting(true)}>{t('marina.common.delete')}</Button>}
              {canContract && <Button icon="plus" onClick={() => setContracting(true)}>{t('marina.boat.newContract')}</Button>}
            </div>
          }
        />

        <div className="grid gap-6 xl:grid-cols-3">
          <Card title={t('marina.boat.cardTitle')} actions={canContract ? <Button size="sm" variant="outline" icon="pencil" onClick={() => setEditing(true)}>{t('marina.common.edit')}</Button> : null}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">{t('marina.boat.length')}</dt><dd className="tabular-nums">{formatMeters(data.length)}</dd>
              <dt className="text-ink-muted">{t('marina.boat.beam')}</dt><dd className="tabular-nums">{formatMeters(data.beam)}</dd>
              <dt className="text-ink-muted">{t('marina.boat.draft')}</dt><dd className="tabular-nums">{formatMeters(data.draft)}</dd>
              <dt className="text-ink-muted">{t('marina.boat.registration')}</dt><dd>{data.registrationNo ?? '—'}</dd>
              <dt className="text-ink-muted">{t('marina.boat.homePort')}</dt><dd>{data.homePort ?? '—'}</dd>
              <dt className="text-ink-muted">{t('marina.boat.captain')}</dt><dd>{data.captainName ? `${data.captainName}${data.captainPhone ? ` · ${data.captainPhone}` : ''}` : '—'}</dd>
            </dl>
            {data.notes && <p className="mt-4 whitespace-pre-line text-sm text-ink-muted">{data.notes}</p>}
          </Card>

          <Card title={t('marina.boat.owner')}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">{t('marina.boat.ownerName')}</dt><dd className="font-semibold">{data.owner.name}</dd>
              <dt className="text-ink-muted">{t('marina.boat.phone')}</dt><dd>{data.owner.phone ? <a href={`tel:${data.owner.phone.replace(/[^\d+]/g, '')}`} className="hover:underline">{data.owner.phone}</a> : '—'}</dd>
              <dt className="text-ink-muted">{t('marina.boat.email')}</dt><dd className="truncate">{data.owner.email ?? '—'}</dd>
              <dt className="text-ink-muted">{t('marina.boat.nationality')}</dt><dd>{data.owner.nationality ?? '—'}</dd>
            </dl>
            {can(PERMISSIONS.GUESTS_VIEW) && (
              <Link to={`/misafirler/${data.owner.id}`} className="mt-4 inline-block text-sm font-semibold hover:underline">{t('marina.boat.guestCardLink')}</Link>
            )}
          </Card>

          <Card title={t('marina.boat.insurance')}>
            <p className="mb-3"><Tag tone={INSURANCE_TONES[data.insurance]}>{insuranceLabel(data.insurance)}</Tag></p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">{t('marina.boat.insuranceCompany')}</dt><dd>{data.insuranceCompany ?? '—'}</dd>
              <dt className="text-ink-muted">{t('marina.boat.policy')}</dt><dd>{data.insurancePolicyNo ?? '—'}</dd>
              <dt className="text-ink-muted">{t('marina.boat.expires')}</dt><dd>{formatDay(data.insuranceExpiresOn)}</dd>
            </dl>
          </Card>
        </div>

        <Card title={t('marina.boat.contracts')} description={live ? t('marina.boat.currentContract', { berth: live.berth ?? t('marina.boat.noBerthLower'), kind: contractKindLabel(live.kind), date: formatDay(live.endDate) }) : t('marina.boat.noLiveContract')}>
          {data.contracts.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('marina.boat.noContracts')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-[0.06em] text-ink-muted">
                  <tr><th className="py-2 pr-4">{t('marina.boats.colPlace')}</th><th className="py-2 pr-4">{t('marina.common.type')}</th><th className="py-2 pr-4">{t('marina.common.date')}</th><th className="py-2 pr-4">{t('marina.common.status')}</th><th className="py-2 pr-4 text-right">{t('marina.common.length')}</th><th className="py-2 text-right">{t('marina.common.amount')}</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.contracts.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2.5 pr-4"><ContractLink id={row.id}>{row.berth ?? t('marina.common.noBerth')}</ContractLink></td>
                      <td className="py-2.5 pr-4">{contractKindLabel(row.kind)}<span className="block text-xs text-ink-muted">{row.tariffName}</span></td>
                      <td className="whitespace-nowrap py-2.5 pr-4">{formatDay(row.startDate)} – {formatDay(row.endDate)}</td>
                      <td className="py-2.5 pr-4"><Tag tone={CONTRACT_STATE_TONES[row.state]}>{contractStateLabel(row.state)}</Tag></td>
                      <td className="py-2.5 pr-4 text-right tabular-nums">{formatMeters(row.billedLength)}</td>
                      <td className="py-2.5 text-right"><MoneyText value={row.total} currency={data.currency} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title={t('marina.boat.landServices')} description={t('marina.boat.lastOrders')}>
          {data.orders.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('marina.boat.noLandServices')}</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {data.orders.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-semibold">{row.serviceName}</span>
                    <span className="ml-2 text-ink-muted">{formatDay(row.plannedFor)}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    {row.amount && <MoneyText value={row.amount} currency={data.currency} />}
                    <Tag tone={ORDER_STATUS_TONES[row.status]}>{orderStatusLabel(row.status)}</Tag>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {editing && <BoatFormDialog boat={data} onClose={() => setEditing(false)} />}
      {contracting && <ContractDialog boat={data} onClose={() => setContracting(false)} onCreated={(contract) => navigate(`/marina/sozlesmeler/${contract.id}`)} />}
      <ConfirmDialog
        open={deleting}
        title={t('marina.boat.deleteTitle', { name: data.name })}
        message={t('marina.boat.deleteMessage')}
        confirmLabel={t('marina.common.delete')}
        isPending={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
        onClose={() => setDeleting(false)}
      />
    </MarinaGuard>
  );
}
