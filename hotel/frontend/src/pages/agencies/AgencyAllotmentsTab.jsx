import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createAllotmentSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { useT } from '../../i18n/index.jsx';
import { agencyKeys } from '../../lib/agencies.js';
import { api, apiDelete, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastSuccess } from '../../store/toast.js';
import { validateWith } from '../../lib/validate.js';
import { useAgencyContext } from './AgencyPage.jsx';

/**
 * Acentenin allotment / kota sekmesi (modül 30): dönem boyunca gecelik ayrılan
 * oda kotası. Release tarihine (giriş − release günü) kadar kullanılmamış kota
 * genel satışa kapalıdır; kota garanti, tavan değil — dolunca acente genel
 * havuzdan satmaya devam eder.
 */

const EMPTY = { roomTypeId: '', startDate: '', endDate: '', quantity: '10', releaseDays: '7', notes: '' };

const allotmentKeys = {
  list: (agencyId, page) => ['agencies', 'allotments', agencyId, page],
  usage: (allotmentId) => ['agencies', 'allotment-usage', allotmentId],
};

export function AgencyAllotmentsTab() {
  const t = useT();
  const { agency } = useAgencyContext();
  const can = useCan();
  const queryClient = useQueryClient();
  const canManage = can(PERMISSIONS.AGENCIES_MANAGE);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [usageOf, setUsageOf] = useState(null);

  const query = useQuery({
    queryKey: allotmentKeys.list(agency.id, page),
    queryFn: () => api(withQuery(`/agencies/${agency.id}/allotments`, { page })),
    placeholderData: (previous) => previous,
  });
  const roomTypes = useQuery({ queryKey: ['settings', 'room-types', 'all'], queryFn: () => api('/settings/room-types?pageSize=200') });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['agencies', 'allotments', agency.id] });

  const createMutation = useMutation({
    mutationFn: (values) => apiPost(`/agencies/${agency.id}/allotments`, values),
    onSuccess: () => {
      invalidate();
      toastSuccess(t('agencies.allotment.added'));
      setEditing(null);
    },
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, values }) => apiPut(`/agencies/allotments/${id}`, values),
    onSuccess: () => {
      invalidate();
      toastSuccess(t('agencies.allotment.updated'));
      setEditing(null);
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (id) => apiDelete(`/agencies/allotments/${id}`),
    onSuccess: () => {
      invalidate();
      toastSuccess(t('agencies.allotment.deleted'));
      setDeleting(null);
    },
  });

  const columns = [
    { key: 'roomType', header: t('agencies.allotment.colRoomType'), className: 'font-semibold', render: (row) => `${row.roomTypeCode} — ${row.roomTypeName}` },
    { key: 'period', header: t('agencies.allotment.colPeriod'), render: (row) => `${formatDate(row.startDate)} – ${formatDate(row.endDate)}` },
    { key: 'quantity', header: t('agencies.allotment.colQuantity'), className: 'tabular-nums', render: (row) => t('agencies.allotment.rooms', { count: row.quantity }) },
    {
      key: 'releaseDays',
      header: t('agencies.allotment.colRelease'),
      render: (row) => (row.releaseDays > 0 ? t('agencies.allotment.releaseDays', { days: row.releaseDays }) : <Badge tone="neutral" dot={false}>{t('agencies.allotment.untilArrival')}</Badge>),
    },
    { key: 'notes', header: t('agencies.allotment.colNote'), className: 'max-w-48 truncate text-ink-muted', render: (row) => row.notes ?? '—' },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-muted">
          {t('agencies.allotment.hint')}
        </p>
        {canManage && (
          <Button icon="plus" onClick={() => setEditing(EMPTY)} disabled={!roomTypes.data?.items?.length}>
            {t('agencies.allotment.new')}
          </Button>
        )}
      </div>

      <DataTable
        columns={columns}
        rows={query.data?.items ?? []}
        meta={query.data?.meta}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.error}
        onRetry={query.refetch}
        onPageChange={setPage}
        emptyTitle={t('agencies.allotment.empty')}
        emptyHint={t('agencies.allotment.emptyHint')}
        rowActions={(row) => (
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" icon="chart" onClick={() => setUsageOf(row)}>
              {t('agencies.allotment.usage')}
            </Button>
            {canManage && (
              <>
                <Button variant="outline" size="sm" icon="pencil" onClick={() => setEditing(row)}>
                  {t('agencies.allotment.edit')}
                </Button>
                <Button variant="dangerSoft" size="sm" icon="trash" onClick={() => setDeleting(row)}>
                  {t('agencies.allotment.delete')}
                </Button>
              </>
            )}
          </div>
        )}
      />

      {editing && (
        <AllotmentFormModal
          key={editing.id ?? 'new'}
          initial={editing}
          roomTypes={roomTypes.data?.items ?? []}
          isPending={createMutation.isPending || updateMutation.isPending}
          error={createMutation.error ?? updateMutation.error}
          onClose={() => {
            setEditing(null);
            createMutation.reset();
            updateMutation.reset();
          }}
          onSubmit={(values) => {
            if (editing.id) updateMutation.mutate({ id: editing.id, values: { ...values, expectedUpdatedAt: editing.updatedAt } });
            else createMutation.mutate(values);
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title={t('agencies.allotment.deleteTitle')}
        message={t('agencies.allotment.deleteMessage', { code: deleting?.roomTypeCode, from: deleting ? formatDate(deleting.startDate) : '', to: deleting ? formatDate(deleting.endDate) : '' })}
        isPending={deleteMutation.isPending}
        error={deleteMutation.error}
        onClose={() => {
          setDeleting(null);
          deleteMutation.reset();
        }}
        onConfirm={() => deleteMutation.mutate(deleting.id)}
      />

      {usageOf && <AllotmentUsageModal allotment={usageOf} onClose={() => setUsageOf(null)} />}
    </div>
  );
}

function AllotmentFormModal({ initial, roomTypes, onSubmit, onClose, isPending, error }) {
  const t = useT();
  const [form, setForm] = useState({
    roomTypeId: initial.roomTypeId ?? '',
    startDate: initial.startDate ?? '',
    endDate: initial.endDate ?? '',
    quantity: String(initial.quantity ?? '10'),
    releaseDays: String(initial.releaseDays ?? '7'),
    notes: initial.notes ?? '',
  });
  const [errors, setErrors] = useState({});

  const setField = (key) => (event) => {
    const value = event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(createAllotmentSchema, { ...form, notes: form.notes || null });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onSubmit(result.data);
  }

  const roomTypeOptions = [
    { value: '', label: t('agencies.allotment.selectRoomType'), disabled: true },
    ...roomTypes.map((type) => ({ value: type.id, label: `${type.code} — ${type.name}` })),
  ];

  return (
    <Modal
      open
      title={initial.id ? t('agencies.allotment.editTitle') : t('agencies.allotment.new')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="allotment-form" icon="check" disabled={isPending}>
            {isPending ? t('common.saving') : t('agencies.allotment.save')}
          </Button>
        </>
      }
    >
      <form id="allotment-form" onSubmit={handleSubmit} className="grid gap-5 sm:grid-cols-2">
        <Select label={t('agencies.allotment.roomType')} name="roomTypeId" value={form.roomTypeId} onChange={setField('roomTypeId')} options={roomTypeOptions} error={errors.roomTypeId} className="sm:col-span-2" />
        <Input label={t('agencies.allotment.from')} name="startDate" type="date" value={form.startDate} onChange={setField('startDate')} error={errors.startDate} />
        <Input label={t('agencies.allotment.to')} name="endDate" type="date" value={form.endDate} onChange={setField('endDate')} error={errors.endDate} />
        <Input label={t('agencies.allotment.quantity')} name="quantity" type="number" min={1} max={500} value={form.quantity} onChange={setField('quantity')} error={errors.quantity} />
        <Input label={t('agencies.allotment.release')} name="releaseDays" type="number" min={0} max={365} value={form.releaseDays} onChange={setField('releaseDays')} error={errors.releaseDays} />
        <Textarea label={t('agencies.allotment.note')} name="notes" rows={2} maxLength={500} value={form.notes} onChange={setField('notes')} error={errors.notes} className="sm:col-span-2" />
      </form>
      {error && <Alert tone="danger" title={t('agencies.allotment.saveFailed')} className="mt-5">{error.message}</Alert>}
      <Alert tone="info" className="mt-5">
        {t('agencies.allotment.formHint')}
      </Alert>
    </Modal>
  );
}

/** Kota kullanım tablosu: gün gün verilen / kullanılan / kalan; release edilen günler soluk. */
function AllotmentUsageModal({ allotment, onClose }) {
  const t = useT();
  const query = useQuery({
    queryKey: allotmentKeys.usage(allotment.id),
    queryFn: () => api(`/agencies/allotments/${allotment.id}/usage`),
  });

  const usage = query.data;
  return (
    <Modal open title={t('agencies.allotment.usageTitle', { code: allotment.roomTypeCode })} onClose={onClose} footer={<Button variant="outline" onClick={onClose}>{t('common.close')}</Button>}>
      {query.isPending && (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      )}
      {query.isError && <Alert tone="danger" title={t('agencies.allotment.usageFailed')}>{query.error.message}</Alert>}
      {usage && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <Badge tone="info" dot={false}>{t('agencies.allotment.given', { count: usage.summary.givenNights })}</Badge>
            <Badge tone="success" dot={false}>{t('agencies.allotment.used', { count: usage.summary.usedNights })}</Badge>
            <Badge tone="neutral" dot={false}>{t('agencies.allotment.remaining', { count: usage.summary.remainingNights })}</Badge>
          </div>
          <div className="max-h-96 overflow-y-auto rounded-item border border-line">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-muted text-left text-xs text-ink-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">{t('agencies.allotment.colNight')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('agencies.allotment.colGiven')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('agencies.allotment.colUsed')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('agencies.allotment.colRemaining')}</th>
                  <th className="px-3 py-2 font-medium">{t('agencies.allotment.colState')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {usage.days.map((day) => (
                  <tr key={day.day} className={day.released ? 'text-ink-soft' : undefined}>
                    <td className="px-3 py-1.5">{formatDate(day.day)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{day.given}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{day.used}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums font-semibold">{day.remaining}</td>
                    <td className="px-3 py-1.5">
                      {day.released ? <Badge tone="neutral" dot={false}>{t('agencies.allotment.released')}</Badge> : <Badge tone="info" dot={false}>{t('agencies.allotment.held')}</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-muted">
            {t('agencies.allotment.usageHint')}
          </p>
        </div>
      )}
    </Modal>
  );
}
