import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Spinner } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiDelete } from '../../lib/api.js';
import {
  CONTRACT_STATE_TONES,
  INSURANCE_LABELS,
  INSURANCE_TONES,
  ORDER_STATUS_TONES,
  boatTypeLabel,
  contractKindLabel,
  contractStateLabel,
  formatDay,
  formatMeters,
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
      toastSuccess('Tekne kartı silindi');
      navigate('/marina/tekneler');
    },
  });

  if (boat.isPending) return <MarinaGuard><Spinner label="Tekne yükleniyor…" className="py-16" /></MarinaGuard>;
  if (boat.isError) {
    return (
      <MarinaGuard>
        <Alert tone="danger" title="Tekne açılamadı" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => boat.refetch()}>Tekrar dene</Button>}>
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
          description={`${boatTypeLabel(data.type)} · ${data.flag} bayraklı · sahibi ${data.ownerName}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="arrowLeft" onClick={() => navigate('/marina/tekneler')}>Tekneler</Button>
              {can(PERMISSIONS.MARINA_MANAGE) && <Button variant="dangerSoft" icon="trash" onClick={() => setDeleting(true)}>Sil</Button>}
              {canContract && <Button icon="plus" onClick={() => setContracting(true)}>Bağlama sözleşmesi</Button>}
            </div>
          }
        />

        <div className="grid gap-6 xl:grid-cols-3">
          <Card title="Tekne kartı" actions={canContract ? <Button size="sm" variant="outline" icon="pencil" onClick={() => setEditing(true)}>Düzenle</Button> : null}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">Boy (LOA)</dt><dd className="tabular-nums">{formatMeters(data.length)}</dd>
              <dt className="text-ink-muted">En</dt><dd className="tabular-nums">{formatMeters(data.beam)}</dd>
              <dt className="text-ink-muted">Su çekimi</dt><dd className="tabular-nums">{formatMeters(data.draft)}</dd>
              <dt className="text-ink-muted">Ruhsat / sicil</dt><dd>{data.registrationNo ?? '—'}</dd>
              <dt className="text-ink-muted">Bağlama limanı</dt><dd>{data.homePort ?? '—'}</dd>
              <dt className="text-ink-muted">Kaptan</dt><dd>{data.captainName ? `${data.captainName}${data.captainPhone ? ` · ${data.captainPhone}` : ''}` : '—'}</dd>
            </dl>
            {data.notes && <p className="mt-4 whitespace-pre-line text-sm text-ink-muted">{data.notes}</p>}
          </Card>

          <Card title="Sahip">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">Ad</dt><dd className="font-semibold">{data.owner.name}</dd>
              <dt className="text-ink-muted">Telefon</dt><dd>{data.owner.phone ? <a href={`tel:${data.owner.phone.replace(/[^\d+]/g, '')}`} className="hover:underline">{data.owner.phone}</a> : '—'}</dd>
              <dt className="text-ink-muted">E-posta</dt><dd className="truncate">{data.owner.email ?? '—'}</dd>
              <dt className="text-ink-muted">Uyruk</dt><dd>{data.owner.nationality ?? '—'}</dd>
            </dl>
            {can(PERMISSIONS.GUESTS_VIEW) && (
              <Link to={`/misafirler/${data.owner.id}`} className="mt-4 inline-block text-sm font-semibold hover:underline">Misafir kartında iletişim ve kimlik →</Link>
            )}
          </Card>

          <Card title="Sigorta">
            <p className="mb-3"><Tag tone={INSURANCE_TONES[data.insurance]}>{INSURANCE_LABELS[data.insurance]}</Tag></p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">Şirket</dt><dd>{data.insuranceCompany ?? '—'}</dd>
              <dt className="text-ink-muted">Poliçe</dt><dd>{data.insurancePolicyNo ?? '—'}</dd>
              <dt className="text-ink-muted">Bitiş</dt><dd>{formatDay(data.insuranceExpiresOn)}</dd>
            </dl>
          </Card>
        </div>

        <Card title="Bağlama sözleşmeleri" description={live ? `Şu an: ${live.berth ?? 'yer atanmamış'} · ${contractKindLabel(live.kind)} · ${formatDay(live.endDate)} ayrılış` : 'Süren ya da başlayacak sözleşmesi yok.'}>
          {data.contracts.length === 0 ? (
            <p className="text-sm text-ink-muted">Henüz sözleşme yok.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-[0.06em] text-ink-muted">
                  <tr><th className="py-2 pr-4">Yer</th><th className="py-2 pr-4">Tür</th><th className="py-2 pr-4">Tarih</th><th className="py-2 pr-4">Durum</th><th className="py-2 pr-4 text-right">Boy</th><th className="py-2 text-right">Tutar</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.contracts.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2.5 pr-4"><ContractLink id={row.id}>{row.berth ?? 'Yer atanmamış'}</ContractLink></td>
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

        <Card title="Kara hizmetleri" description="Son 20 sipariş.">
          {data.orders.length === 0 ? (
            <p className="text-sm text-ink-muted">Kara hizmeti yok.</p>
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
        title={`${data.name} silinsin mi?`}
        message="Tekne kartı silinir; geçmiş sözleşmeler ve okumalar durur. Süren / gelecek sözleşmesi ya da planlanmış kara hizmeti olan tekne silinmez."
        confirmLabel="Sil"
        isPending={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
        onClose={() => setDeleting(false)}
      />
    </MarinaGuard>
  );
}
