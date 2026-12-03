import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BOARD_TYPE_LABELS,
  DORM_INSTALLMENT_FILTERS,
  dormEnrollmentPlanSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Input, Select, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { ENROLLMENT_STATE_TONES, INSTALLMENT_TONES, dormKeys, enrollmentStateLabel, formatDay, installmentLabel } from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { DormGuard, DormSection, StudentLink, Tag } from './DormShared.jsx';
import { EnrollmentDialog } from './EnrollmentDialog.jsx';

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 300;
const ENROLLMENT_FILTERS = ['ACTIVE', 'UPCOMING', 'IN_HOUSE', 'ENDED', 'CANCELLED', 'ALL'];

/** Arama kutusunun gecikmeli değeri. */
function useDebounced(value) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return debounced;
}

/** Dönem seçimi (en yeni önce); varsayılan: bugünü içeren (süren) dönem, yoksa kayda açık ilk dönem, yoksa en yeni. */
function useTerms() {
  return useQuery({ queryKey: dormKeys.terms({}), queryFn: () => api(withQuery('/dormitory/terms', { limit: 100 })) });
}
const termOptions = (t, items, withAll) => [...(withAll ? [{ value: '', label: t('dormitory.enrollments.allTerms') }] : []), ...items.map((row) => ({ value: row.id, label: row.name }))];
const defaultTerm = (items, today) =>
  (items.find((row) => today && row.startDate <= today && today < row.endDate) ?? items.find((row) => row.status === 'OPEN') ?? items[0])?.id ?? '';

/** "Kayıt ve taksit" bölümü (sekmeler: Kayıtlar, Taksitler, Dönemler). */
export function EnrollmentSection() {
  const t = useT();
  return <DormSection to="/yurt/kayit" title={t('dormitory.enrollments.sectionTitle')} description={t('dormitory.enrollments.sectionDescription')} />;
}

/** `/yurt/kayit` → kayıtlar. */
export function EnrollmentIndex() {
  return <Navigate to="/yurt/kayit/liste" replace />;
}

/** Kayıtlar listesi. */
export function EnrollmentsTab() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const hotel = useHotelContext();
  const terms = useTerms();
  const [termId, setTermId] = useState('');
  const [filter, setFilter] = useState('ACTIVE');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput);
  const [creating, setCreating] = useState(false);

  const list = useInfiniteQuery({
    queryKey: dormKeys.enrollments({ termId, filter, search }),
    queryFn: ({ pageParam }) => api(withQuery('/dormitory/enrollments', { termId: termId || undefined, filter, search: search || undefined, cursor: pageParam || undefined, limit: PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
  const currency = hotel.data?.currency;

  const columns = [
    { key: 'student', header: t('dormitory.students.colStudent'), render: (row) => <StudentLink id={row.studentId} name={row.studentName} /> },
    { key: 'term', header: t('dormitory.common.term'), render: (row) => <span>{row.termName}<span className="block text-xs text-ink-muted">{formatDay(row.checkIn)} – {formatDay(row.checkOut)}</span></span> },
    { key: 'bed', header: t('dormitory.common.bed'), render: (row) => row.bed ?? '—' },
    { key: 'state', header: t('dormitory.common.status'), render: (row) => <Tag tone={ENROLLMENT_STATE_TONES[row.state]}>{enrollmentStateLabel(row.state)}</Tag> },
    { key: 'total', header: t('dormitory.common.amount'), className: 'text-right', render: (row) => <span className="block text-right"><MoneyText value={row.total} currency={currency} /></span> },
    { key: 'paid', header: t('dormitory.common.paid'), className: 'text-right', render: (row) => <span className="block text-right"><MoneyText value={row.paid} currency={currency} /></span> },
    {
      key: 'installments',
      header: t('dormitory.plan.count'),
      render: (row) => (
        <div>
          <Tag tone={INSTALLMENT_TONES[row.headline]}>{installmentLabel(row.headline)}</Tag>
          {row.nextDue && row.headline !== 'OVERDUE' && <span className="block text-xs text-ink-muted">{t('dormitory.enrollments.nextDue', { date: formatDay(row.nextDue.dueDate) })}</span>}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid gap-4 sm:grid-cols-2 lg:flex lg:items-end">
            <Select label={t('dormitory.common.term')} value={termId} onChange={(event) => setTermId(event.target.value)} options={termOptions(t, terms.data?.items ?? [], true)} className="lg:w-64" />
            <Input label={t('dormitory.common.search')} type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('dormitory.enrollments.searchPlaceholder')} className="lg:w-72" />
          </div>
          {can(PERMISSIONS.DORM_ENROLL) && <Button icon="plus" onClick={() => setCreating(true)}>{t('dormitory.enrollments.new')}</Button>}
        </div>
        <ChoiceChips label={t('dormitory.common.status')} options={ENROLLMENT_FILTERS.map((value) => ({ value, label: t(`dormitory.enrollmentFilter.${value}`) }))} value={filter} onChange={setFilter} />
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        emptyTitle={t('dormitory.enrollments.emptyFilter')}
        emptyHint={t('dormitory.enrollments.emptyHint')}
        rowActions={(row) => <Link to={`/yurt/kayit/${row.id}`} className="text-sm font-semibold hover:underline">{t('dormitory.common.open')}</Link>}
      />
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>{list.isFetchingNextPage ? t('common.loading') : t('dormitory.common.showMore')}</Button>
        </div>
      )}
      {creating && <EnrollmentDialog open onClose={() => setCreating(false)} onCreated={(enrollment) => navigate(`/yurt/kayit/${enrollment.id}`)} />}
    </div>
  );
}

/** Taksit durumu (dönem bazında). */
export function InstallmentsTab() {
  const t = useT();
  const hotel = useHotelContext();
  const terms = useTerms();
  const [termId, setTermId] = useState('');
  const [filter, setFilter] = useState('OVERDUE');
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput);
  const activeTerm = termId || defaultTerm(terms.data?.items ?? [], hotel.data?.today);

  const list = useQuery({
    queryKey: dormKeys.installments({ termId: activeTerm, filter, search, page }),
    queryFn: () => api(withQuery('/dormitory/installments', { termId: activeTerm, filter, search: search || undefined, page, limit: PAGE_SIZE })),
    enabled: Boolean(activeTerm),
    placeholderData: (previous) => previous,
  });
  const currency = hotel.data?.currency;

  if (terms.isPending) return <Spinner label={t('dormitory.terms.loading')} className="py-12" />;
  if (terms.isError) return <Alert tone="danger" title={t('dormitory.terms.loadFailed')}>{terms.error.message}</Alert>;
  if (terms.data.items.length === 0) return <Alert tone="info" title={t('dormitory.terms.empty')}>{t('dormitory.installments.noTerms')}</Alert>;

  const summary = list.data?.summary;
  const columns = [
    {
      key: 'student',
      header: t('dormitory.students.colStudent'),
      render: (row) => (
        <div className="min-w-0">
          <StudentLink id={row.studentId} name={row.studentName} />
          <span className="block text-xs text-ink-muted">{row.bed ?? t('dormitory.common.noBed')}{row.studentNo ? ` · ${row.studentNo}` : ''}</span>
        </div>
      ),
    },
    {
      key: 'contact',
      header: t('dormitory.installments.guardian'),
      render: (row) => (row.guardian ? <span className="text-sm">{row.guardian.name}<a href={`tel:${row.guardian.phone.replace(/[^\d+]/g, '')}`} className="block text-xs hover:underline">{row.guardian.phone}</a></span> : '—'),
    },
    { key: 'planned', header: t('dormitory.installments.planned'), className: 'text-right', render: (row) => <span className="block text-right"><MoneyText value={row.planned} currency={currency} /></span> },
    { key: 'paid', header: t('dormitory.common.paid'), className: 'text-right', render: (row) => <span className="block text-right"><MoneyText value={row.paid} currency={currency} /></span> },
    {
      key: 'overdue',
      header: t('dormitory.common.overdue'),
      className: 'text-right',
      render: (row) => (Number(row.overdue) > 0 ? <span className="block text-right text-danger-ink"><MoneyText value={row.overdue} currency={currency} /><span className="block text-xs">{t('dormitory.installments.days', { days: row.overdueDays })}</span></span> : <span className="block text-right text-ink-muted">—</span>),
    },
    { key: 'next', header: t('dormitory.installments.nextDue'), render: (row) => (row.nextDue ? <span>{formatDay(row.nextDue.dueDate)}<span className="block text-xs text-ink-muted"><MoneyText value={row.nextDue.remaining} currency={currency} /></span></span> : '—') },
    {
      key: 'headline',
      header: t('dormitory.common.status'),
      render: (row) => (
        <div className="flex flex-col gap-1">
          <Tag tone={INSTALLMENT_TONES[row.headline]}>{installmentLabel(row.headline)}</Tag>
          {row.planMismatch && <span className="text-xs text-warning-ink">{t('dormitory.installments.planMismatch')}</span>}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
        <div className="grid gap-4 sm:grid-cols-2 lg:flex lg:items-end">
          <Select label={t('dormitory.common.term')} value={activeTerm} onChange={(event) => { setTermId(event.target.value); setPage(1); }} options={termOptions(t, terms.data.items, false)} className="lg:w-64" />
          <Input label={t('dormitory.common.search')} type="search" value={searchInput} onChange={(event) => { setSearchInput(event.target.value); setPage(1); }} placeholder={t('dormitory.enrollments.searchPlaceholder')} className="lg:w-72" />
        </div>
        <ChoiceChips label={t('dormitory.common.show')} options={DORM_INSTALLMENT_FILTERS.map((value) => ({ value, label: t(`dormitory.installmentFilter.${value}`) }))} value={filter} onChange={(value) => { setFilter(value); setPage(1); }} />
      </div>
      {summary && (
        // Tutarlar büyük (milyonlar): dört sütun yalnız çok geniş ekranda, yoksa sayı simgenin üstüne biner.
        <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
          <SummaryTile label={t('dormitory.students.colEnrollment')} value={summary.enrollments} hint={t('dormitory.installments.paidCount', { count: summary.paidCount })} icon="users" />
          <SummaryTile label={t('dormitory.installments.plannedTile', { currency: currency ?? '' })} value={<MoneyText value={summary.planned} />} icon="wallet" />
          <SummaryTile label={t('dormitory.common.paidTile', { currency: currency ?? '' })} value={<MoneyText value={summary.paid} />} icon="checkCircle" />
          <SummaryTile label={t('dormitory.common.overdueTile', { currency: currency ?? '' })} value={<MoneyText value={summary.overdue} />} hint={t('dormitory.installments.studentCount', { count: summary.overdueCount })} icon="alertTriangle" tone={summary.overdueCount ? 'danger' : 'neutral'} selected={filter === 'OVERDUE'} onClick={() => { setFilter('OVERDUE'); setPage(1); }} />
        </div>
      )}
      <DataTable
        columns={columns}
        rows={list.data?.items ?? []}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={filter === 'OVERDUE' ? t('dormitory.installments.noOverdue') : t('dormitory.enrollments.emptyFilter')}
        rowActions={(row) => <Link to={`/yurt/kayit/${row.enrollmentId}`} className="text-sm font-semibold hover:underline">{t('dormitory.common.open')}</Link>}
      />
    </div>
  );
}

/** Kayıt ayrıntısı: konaklama, ücret, taksit planı ve dağılımı, folyolar, yeniden plan. */
export function EnrollmentDetailPage() {
  const t = useT();
  const { id } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const [replanning, setReplanning] = useState(false);
  const enrollment = useQuery({ queryKey: dormKeys.enrollment(id), queryFn: () => api(`/dormitory/enrollments/${id}`) });

  if (enrollment.isPending) return <DormGuard><Spinner label={t('dormitory.enrollment.loading')} className="py-16" /></DormGuard>;
  if (enrollment.isError) {
    return (
      <DormGuard>
        <Alert tone="danger" title={t('dormitory.enrollment.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => enrollment.refetch()}>{t('common.retry')}</Button>}>{enrollment.error.message}</Alert>
      </DormGuard>
    );
  }
  const data = enrollment.data;
  const live = data.state === 'UPCOMING' || data.state === 'IN_HOUSE';
  const canReplan = live && can(PERMISSIONS.DORM_ENROLL);

  return (
    <DormGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={`${data.student.name} · ${data.term.name}`}
          description={`${data.bed?.number ?? t('dormitory.enrollment.noBed')} · ${formatDay(data.checkIn)} – ${formatDay(data.checkOut)} · ${data.term.boardType in BOARD_TYPE_LABELS ? t(`dormitory.board.${data.term.boardType}`) : data.term.boardType}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="user" onClick={() => navigate(`/yurt/ogrenciler/${data.student.id}`)}>{t('dormitory.picker.label')}</Button>
              {can(PERMISSIONS.RESERVATIONS_VIEW) && <Button variant="outline" icon="calendar" onClick={() => navigate(`/rezervasyonlar/${data.reservationId}`)}>{t('dormitory.enrollment.reservation')}</Button>}
              {can(PERMISSIONS.FOLIO_VIEW) && <Button variant="outline" icon="wallet" onClick={() => navigate(`/folyolar/${data.reservationId}`)}>{t('dormitory.enrollment.folio')}</Button>}
            </div>
          }
        />
        {data.planMismatch && live && (
          <Alert tone="warning" title={t('dormitory.enrollment.mismatchTitle')} action={canReplan ? <Button size="sm" variant="outline" onClick={() => setReplanning(true)}>{t('dormitory.enrollment.rebuildPlan')}</Button> : null}>
            {t('dormitory.enrollment.mismatchPlanned')} <MoneyText value={data.planned} currency={data.currency} />{t('dormitory.enrollment.mismatchTotal')} <MoneyText value={data.total} currency={data.currency} /> {t('dormitory.enrollment.mismatchReason')}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryTile label={t('dormitory.common.status')} value={enrollmentStateLabel(data.state)} icon="bed" />
          <SummaryTile label={t('dormitory.enrollment.amountTile', { currency: data.currency ?? '' })} value={<MoneyText value={data.total} />} hint={Number(data.discount) > 0 ? t('dormitory.enrollment.feeMinusDiscount', { fee: formatMoney(data.fee, data.currency), discount: formatMoney(data.discount, data.currency) }) : t('dormitory.enrollment.noDiscount')} icon="wallet" />
          <SummaryTile label={t('dormitory.common.paidTile', { currency: data.currency ?? '' })} value={<MoneyText value={data.paid} />} hint={Number(data.credit) > 0 ? t('dormitory.enrollment.overpaid', { amount: formatMoney(data.credit, data.currency) }) : undefined} icon="checkCircle" />
          <SummaryTile label={t('dormitory.common.overdueTile', { currency: data.currency ?? '' })} value={<MoneyText value={data.overdue} />} icon="alertTriangle" tone={Number(data.overdue) > 0 ? 'danger' : 'neutral'} />
        </div>

        <Card title={t('dormitory.plan.title')} description={t('dormitory.enrollment.planDescription')} actions={canReplan ? <Button size="sm" variant="outline" icon="refresh" onClick={() => setReplanning(true)}>{t('dormitory.enrollment.changePlan')}</Button> : null}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-[0.06em] text-ink-muted">
                <tr><th className="py-2 pr-4">{t('dormitory.enrollment.colInstallment')}</th><th className="py-2 pr-4">{t('dormitory.enrollment.colDue')}</th><th className="py-2 pr-4 text-right">{t('dormitory.common.amount')}</th><th className="py-2 pr-4 text-right">{t('dormitory.common.paid')}</th><th className="py-2 pr-4 text-right">{t('dormitory.enrollment.colRemaining')}</th><th className="py-2">{t('dormitory.common.status')}</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.installments.map((row) => (
                  <tr key={row.seq}>
                    <td className="py-2.5 pr-4">{row.seq}.</td>
                    <td className="py-2.5 pr-4">{formatDay(row.dueDate)}</td>
                    <td className="py-2.5 pr-4 text-right"><MoneyText value={row.amount} currency={data.currency} /></td>
                    <td className="py-2.5 pr-4 text-right"><MoneyText value={row.paid} currency={data.currency} /></td>
                    <td className="py-2.5 pr-4 text-right"><MoneyText value={row.remaining} currency={data.currency} /></td>
                    <td className="py-2.5"><Tag tone={INSTALLMENT_TONES[row.status]}>{installmentLabel(row.status)}</Tag></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={t('dormitory.enrollment.folios')} description={t('dormitory.enrollment.foliosDescription')}>
          {data.folios.length === 0 ? (
            <p className="text-sm text-ink-muted">{t('dormitory.enrollment.noFolios')}</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {data.folios.map((folio) => (
                <li key={folio.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{t('dormitory.enrollment.folioWindow', { window: folio.window })}</span>
                  <span className="text-ink-muted">{t('dormitory.enrollment.charges')} <MoneyText value={folio.charges} currency={data.currency} /> · {t('dormitory.common.paid')} <MoneyText value={folio.payments} currency={data.currency} /> · {t('dormitory.enrollment.balance')} <MoneyText value={folio.balance} currency={data.currency} /></span>
                </li>
              ))}
            </ul>
          )}
          {data.discountReason && <p className="mt-4 text-xs text-ink-muted">{t('dormitory.enrollment.discountReason', { reason: data.discountReason })}</p>}
          {data.notes && <p className="mt-1 text-xs text-ink-muted">{t('dormitory.enrollment.notes', { notes: data.notes })}</p>}
        </Card>
      </div>
      {replanning && <ReplanDialog enrollment={data} onClose={() => setReplanning(false)} />}
    </DormGuard>
  );
}

/** @param {{ enrollment: any, onClose: () => void }} props */
function ReplanDialog({ enrollment, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    installmentCount: String(Math.max(1, enrollment.installments.filter((row) => row.status !== 'PAID').length)),
    firstDueDate: enrollment.nextDue?.dueDate ?? enrollment.planDefaults.firstDueDate,
    intervalMonths: String(enrollment.planDefaults.intervalMonths),
  });
  const [errors, setErrors] = useState({});
  const save = useMutation({
    mutationFn: (body) => apiPut(`/dormitory/enrollments/${enrollment.id}/plan`, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(dormKeys.enrollment(enrollment.id), updated);
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess(t('dormitory.replan.saved'));
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(dormEnrollmentPlanSchema, { ...form, expectedUpdatedAt: enrollment.updatedAt });
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate({ ...form, expectedUpdatedAt: enrollment.updatedAt });
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={t('dormitory.replan.title')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="dorm-replan-form" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('dormitory.replan.submit')}</Button>
        </div>
      }
    >
      <form id="dorm-replan-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-ink-muted">
          {t('dormitory.replan.totalPrefix')}<MoneyText value={enrollment.total} currency={enrollment.currency} />{t('dormitory.replan.body')}
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label={t('dormitory.plan.count')} type="number" min={1} max={12} value={form.installmentCount} onChange={(event) => setForm((current) => ({ ...current, installmentCount: event.target.value }))} error={errors.installmentCount} />
          <Input label={t('dormitory.plan.firstDue')} type="date" value={form.firstDueDate} max={enrollment.checkOut} onChange={(event) => setForm((current) => ({ ...current, firstDueDate: event.target.value }))} error={errors.firstDueDate} />
          <Input label={t('dormitory.plan.interval')} type="number" min={1} max={6} value={form.intervalMonths} onChange={(event) => setForm((current) => ({ ...current, intervalMonths: event.target.value }))} error={errors.intervalMonths} />
        </div>
      </form>
    </Modal>
  );
}
