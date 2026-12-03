import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { HR_PAGE_SIZE, LEAVE_STATUSES, LEAVE_TYPES } from '@hotelos/hotel-contracts';
import { Badge, Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { LEAVE_STATUS_TONES, daysText, hrKeys } from '../../lib/hr.js';
import { payrollKeys } from '../../lib/payroll.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { LeaveCancelDialog, LeaveDialog } from './LeaveDialog.jsx';

/** Süzgeç seçenekleri ("Hepsi" + kodlar). @param {Function} t @param {string[]} values @param {string} prefix */
const withAll = (t, values, prefix) => [{ value: '', label: t('hr.common.all') }, ...values.map((value) => ({ value, label: t(`${prefix}${value}`) }))];
/** Onay kuyruğunda izin türü süzgeci (bkz. approvals/approvalTheme.js `FILTER_PARAMS`). */
const APPROVAL_QUEUE_PATH = '/onaylar/bekleyen?tur=LEAVE';

/**
 * İzinler (modül 52): arama, dönem, durum, tür ve departman süzgeçli liste; personel kartından `?employeeId=` ile
 * tek personelin izinleri. "İzin gir" (`hr.manage`) personel adına talep açar; satırda "İptal et" ve bekleyen için
 * onay kuyruğu bağlantısı (karar kuyruktan verilir, isteyen onaylayamaz).
 */
export function LeavesPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.HR_MANAGE);
  const { today } = useHotelToday();
  const [params, setParams] = useSearchParams();
  const employeeId = params.get('employeeId') ?? '';
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null);
  useEffect(() => setPage(1), [search, period.from, period.to, status, type, departmentId, employeeId]);

  const departments = useQuery({ queryKey: payrollKeys.departments, queryFn: () => api('/payroll/departments') });
  const filters = { search: search || undefined, from: period.from || undefined, to: period.to || undefined, status: status || undefined, type: type || undefined, departmentId: departmentId || undefined, employeeId: employeeId || undefined, page, pageSize: HR_PAGE_SIZE };
  const list = useQuery({ queryKey: hrKeys.leaves(filters), queryFn: () => api(withQuery('/hr/leaves', filters)), placeholderData: keepPreviousData });
  const pinnedEmployee = employeeId ? list.data?.items?.[0]?.employee : null;

  const columns = [
    {
      key: 'employee',
      header: t('hr.common.employee'),
      render: (row) => (
        <Link to={`/personel/${row.employee.id}`} className="block hover:underline">
          <span className="block font-semibold text-ink">{row.employee.name}</span>
          <span className="block text-xs text-ink-muted">
            {row.employee.code}
            {row.employee.department ? ` · ${row.employee.department.name}` : ''}
          </span>
        </Link>
      ),
    },
    { key: 'type', header: t('hr.leaves.colType'), render: (row) => t(`hr.leaveType.${row.type}`, row.typeLabel) },
    {
      key: 'range',
      header: t('hr.settings.date'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="block">
          <span className="block">
            {formatDate(row.startDate)} – {formatDate(row.endDate)}
          </span>
          {row.reason && <span className="block max-w-xs truncate text-xs text-ink-muted">{row.reason}</span>}
        </span>
      ),
    },
    { key: 'days', header: t('hr.balanceDetail.days'), className: 'text-right tabular-nums', render: (row) => daysText(row.days) },
    { key: 'status', header: t('hr.leaves.colStatus'), render: (row) => <Badge tone={LEAVE_STATUS_TONES[row.status]}>{t(`hr.leaveStatus.${row.status}`)}</Badge> },
    {
      key: 'requested',
      header: t('hr.leaves.colRequested'),
      render: (row) => (
        <span className="block text-xs text-ink-soft">
          <span className="block">{row.requestedBy ?? '—'}</span>
          <span className="block text-ink-muted">{formatDateTime(row.requestedAt)}</span>
        </span>
      ),
    },
    { key: 'decision', header: t('hr.leaves.colDecision'), render: (row) => <DecisionCell row={row} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Toolbar
        actions={
          canManage && (
            <Button type="button" icon="plus" onClick={() => setDialog({ kind: 'create' })}>
              {t('hr.leaveDialog.title')}
            </Button>
          )
        }
      >
        <Input label={t('hr.common.search')} name="leave-search" placeholder={t('hr.common.nameOrCode')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-48" />
        <Input label={t('hr.leaveDialog.start')} name="leave-from" type="date" value={period.from} onChange={(event) => setPeriod((current) => ({ ...current, from: event.target.value }))} className="w-full sm:w-40" />
        <Input label={t('hr.leaveDialog.end')} name="leave-to" type="date" min={period.from || undefined} value={period.to} onChange={(event) => setPeriod((current) => ({ ...current, to: event.target.value }))} className="w-full sm:w-40" />
        <Select label={t('hr.leaves.colStatus')} name="leave-status" options={withAll(t, LEAVE_STATUSES, 'hr.leaveStatus.')} value={status} onChange={(event) => setStatus(event.target.value)} className="w-full sm:w-40" />
        <Select label={t('hr.leaves.colType')} name="leave-type-filter" options={withAll(t, LEAVE_TYPES, 'hr.leaveType.')} value={type} onChange={(event) => setType(event.target.value)} className="w-full sm:w-48" />
        <Select label={t('hr.common.department')} name="leave-department" options={[{ value: '', label: t('hr.common.all') }, ...(departments.data ?? []).map((row) => ({ value: row.id, label: row.name }))]} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className="w-full sm:w-44" />
      </Toolbar>
      {employeeId && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          {t('hr.leaves.pinnedBefore')} <span className="font-semibold text-ink">{pinnedEmployee?.name ?? t('hr.leaves.pinnedFallback')}</span> {t('hr.leaves.pinnedAfter')}
          <Button type="button" size="sm" variant="ghost" icon="close" onClick={() => setParams({})}>
            {t('hr.common.clearFilter')}
          </Button>
        </p>
      )}
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={t('hr.leaves.empty')}
        emptyHint={t('hr.leaves.emptyHint')}
        rowActions={(row) => (
          <span className="inline-flex flex-wrap justify-end gap-1">
            {row.status === 'PENDING' && (
              <Link to={row.approvalId ? `${APPROVAL_QUEUE_PATH}&onay=${row.approvalId}` : APPROVAL_QUEUE_PATH} className="inline-flex items-center gap-1.5 rounded-item px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-black/[0.04] hover:text-ink">
                {t('hr.leaves.approvalQueue')}
              </Link>
            )}
            {canManage && (row.status === 'PENDING' || row.status === 'APPROVED') && (
              <Button type="button" size="sm" variant="ghost" icon="close" onClick={() => setDialog({ kind: 'cancel', leave: row })}>
                {t('hr.leaveCancel.submit')}
              </Button>
            )}
          </span>
        )}
      />
      {dialog?.kind === 'create' && <LeaveDialog today={today} employee={pinnedEmployee ?? null} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'cancel' && <LeaveCancelDialog leave={dialog.leave} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Karar / iptal hücresi: kim, ne zaman, notu. @param {{ row: any }} props */
function DecisionCell({ row }) {
  if (row.status === 'CANCELLED') {
    return (
      <span className="block text-xs text-ink-soft">
        <span className="block">{row.cancelledBy ?? '—'} · {formatDateTime(row.cancelledAt)}</span>
        {row.cancelReason && <span className="block max-w-xs truncate text-ink-muted">{row.cancelReason}</span>}
      </span>
    );
  }
  if (row.status === 'PENDING' || !row.decidedAt) return <span className="text-xs text-ink-muted">—</span>;
  return (
    <span className="block text-xs text-ink-soft">
      <span className="block">{row.decidedBy ?? '—'} · {formatDateTime(row.decidedAt)}</span>
      {row.decisionNote && <span className="block max-w-xs truncate text-ink-muted">{row.decisionNote}</span>}
    </span>
  );
}
