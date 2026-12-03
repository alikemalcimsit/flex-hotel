import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BOARD_TYPES, BOARD_TYPE_LABELS, dormTermCreateSchema, dormTermUpdateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { dormKeys, formatDay } from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useRoomTypes } from '../rooms/useRoomTypes.js';
import { Tag } from './DormShared.jsx';


/**
 * Kayıt dönemleri (modül 65): tarih aralığı, pansiyon, varsayılan taksit planı, yatak tipine göre dönem ücreti. Ücret
 * ve plan yalnız yeni kayıtlara uygulanır; kaydı olan dönemin tarihi ve pansiyonu değişmez.
 */
export function TermsTab() {
  const t = useT();
  const can = useCan();
  const hotel = useHotelContext();
  const [editing, setEditing] = useState(null);
  const queryClient = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: dormKeys.terms({ list: true }),
    queryFn: ({ pageParam }) => api(withQuery('/dormitory/terms', { cursor: pageParam || undefined, limit: 50 })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
  const canManage = can(PERMISSIONS.DORM_MANAGE);

  const toggle = useMutation({
    mutationFn: (term) => apiPost(`/dormitory/terms/${term.id}/status`, { status: term.status === 'OPEN' ? 'CLOSED' : 'OPEN', expectedUpdatedAt: term.updatedAt }),
    onSuccess: (term) => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess(term.status === 'OPEN' ? t('dormitory.terms.opened', { name: term.name }) : t('dormitory.terms.closed', { name: term.name }));
    },
    onError: (error) => toastError(error.message),
  });

  const columns = [
    { key: 'name', header: t('dormitory.common.term'), render: (row) => <span className="font-semibold">{row.name}<span className="block text-xs font-normal text-ink-muted">{formatDay(row.startDate)} – {formatDay(row.endDate)}</span></span> },
    { key: 'board', header: t('dormitory.terms.board'), render: (row) => (row.boardType in BOARD_TYPE_LABELS ? t(`dormitory.board.${row.boardType}`) : row.boardType) },
    {
      key: 'plan',
      header: t('dormitory.plan.count'),
      render: (row) =>
        `${t('dormitory.terms.planSummary', { count: row.installmentCount, date: formatDay(row.firstDueDate) })}${row.installmentCount > 1 ? ` · ${t('dormitory.terms.planInterval', { months: row.intervalMonths })}` : ''}`,
    },
    {
      key: 'fees',
      header: t('dormitory.enrollForm.fee'),
      render: (row) => (
        <ul className="text-xs">
          {row.fees.map((fee) => (
            <li key={fee.roomTypeId}>{fee.roomTypeName}: <MoneyText value={fee.amount} currency={hotel.data?.currency} /></li>
          ))}
        </ul>
      ),
    },
    { key: 'active', header: t('dormitory.students.colEnrollment'), render: (row) => row.activeEnrollments },
    { key: 'status', header: t('dormitory.common.status'), render: (row) => <Tag tone={row.status === 'OPEN' ? 'success' : 'neutral'}>{t(`dormitory.termStatus.${row.status}`)}</Tag> },
  ];

  return (
    <div className="flex flex-col gap-5">
      {canManage && (
        <div className="flex justify-end">
          <Button icon="plus" onClick={() => setEditing({})}>{t('dormitory.terms.new')}</Button>
        </div>
      )}
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        emptyTitle={t('dormitory.terms.empty')}
        emptyHint={canManage ? t('dormitory.terms.emptyHintManager') : t('dormitory.terms.emptyHint')}
        rowActions={
          canManage
            ? (row) => (
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditing(row)}>{t('dormitory.common.edit')}</Button>
                  <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(row)}>{row.status === 'OPEN' ? t('dormitory.terms.closeEnrollment') : t('dormitory.terms.openEnrollment')}</Button>
                </div>
              )
            : undefined
        }
      />
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>{t('dormitory.common.showMore')}</Button>
        </div>
      )}
      {editing && <TermDialog term={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** @param {{ term: any | null, onClose: () => void }} props */
function TermDialog({ term, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const types = useRoomTypes();
  const [form, setForm] = useState({
    name: term?.name ?? '',
    startDate: term?.startDate ?? '',
    endDate: term?.endDate ?? '',
    boardType: term?.boardType ?? 'HB',
    installmentCount: String(term?.installmentCount ?? 4),
    firstDueDate: term?.firstDueDate ?? '',
    intervalMonths: String(term?.intervalMonths ?? 1),
  });
  const [fees, setFees] = useState(() => Object.fromEntries((term?.fees ?? []).map((fee) => [fee.roomTypeId, fee.amount])));
  const [errors, setErrors] = useState({});
  const locked = Boolean(term?.activeEnrollments);
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const save = useMutation({
    mutationFn: (body) => (term ? apiPut(`/dormitory/terms/${term.id}`, body) : apiPost('/dormitory/terms', body)),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess(term ? t('dormitory.terms.saved', { name: saved.name }) : t('dormitory.terms.created', { name: saved.name }));
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = {
      ...form,
      fees: Object.entries(fees).filter(([, amount]) => String(amount).trim() !== '').map(([roomTypeId, amount]) => ({ roomTypeId, amount })),
      ...(term ? { expectedUpdatedAt: term.updatedAt } : {}),
    };
    const checked = validateWith(term ? dormTermUpdateSchema : dormTermCreateSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(body);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={term ? t('dormitory.terms.edit') : t('dormitory.terms.new')}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="dorm-term-form" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
        </div>
      }
    >
      <form id="dorm-term-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
        {locked && <Alert tone="info">{t('dormitory.terms.locked', { count: term.activeEnrollments })}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('dormitory.terms.name')} value={form.name} onChange={(event) => set('name', event.target.value)} error={errors.name} placeholder={t('dormitory.terms.namePlaceholder')} className="sm:col-span-2" required />
          <Input label={t('dormitory.terms.start')} type="date" value={form.startDate} onChange={(event) => set('startDate', event.target.value)} error={errors.startDate} disabled={locked} />
          <Input label={t('dormitory.terms.end')} type="date" value={form.endDate} onChange={(event) => set('endDate', event.target.value)} error={errors.endDate} disabled={locked} />
          <Select label={t('dormitory.terms.board')} value={form.boardType} onChange={(event) => set('boardType', event.target.value)} options={BOARD_TYPES.map((value) => ({ value, label: t(`dormitory.board.${value}`) }))} disabled={locked} />
        </div>
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-bold text-ink">{t('dormitory.terms.defaultPlan')}</legend>
          <Input label={t('dormitory.plan.count')} type="number" min={1} max={12} value={form.installmentCount} onChange={(event) => set('installmentCount', event.target.value)} error={errors.installmentCount} />
          <Input label={t('dormitory.plan.firstDue')} type="date" value={form.firstDueDate} onChange={(event) => set('firstDueDate', event.target.value)} error={errors.firstDueDate} />
          <Input label={t('dormitory.plan.interval')} type="number" min={1} max={6} value={form.intervalMonths} onChange={(event) => set('intervalMonths', event.target.value)} error={errors.intervalMonths} />
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-bold text-ink">{t('dormitory.terms.fees', { currency: hotel.data?.currency ?? '' })}</legend>
          {errors.fees && <p className="text-sm text-danger-ink">{errors.fees}</p>}
          {types.isPending ? (
            <p className="text-sm text-ink-muted">{t('dormitory.terms.bedTypesLoading')}</p>
          ) : types.roomTypes.length === 0 ? (
            <Alert tone="warning">{t('dormitory.terms.noBedTypes')}</Alert>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {types.roomTypes.map((type) => (
                <Input key={type.id} label={`${type.code} — ${type.name}`} inputMode="decimal" value={fees[type.id] ?? ''} onChange={(event) => setFees((current) => ({ ...current, [type.id]: event.target.value }))} placeholder={t('dormitory.terms.feePlaceholder')} />
              ))}
            </div>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
