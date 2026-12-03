import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { HR_PAGE_SIZE } from '@hotelos/hotel-contracts';
import { Button, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { daysText, hrKeys } from '../../lib/hr.js';
import { payrollKeys } from '../../lib/payroll.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { BalanceDetailDialog, LeaveAdjustmentDialog } from './LeaveAdjustmentDialog.jsx';

/**
 * İzin bakiyeleri (modül 52): personel başına yıllık izin hakkı, düzeltme, kullanılan, bekleyen, kalan ve sonraki
 * hak günü; bakiye günü (`asOf`) seçilir. Satıra tıklayınca hak kayıtları ve düzeltmeler; "Düzeltme ekle" (`hr.manage`).
 */
export function LeaveBalancesPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.HR_MANAGE);
  const { today } = useHotelToday();
  const [asOf, setAsOf] = useState(today);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null);
  useEffect(() => setPage(1), [search, departmentId, asOf]);

  const departments = useQuery({ queryKey: payrollKeys.departments, queryFn: () => api('/payroll/departments') });
  const filters = { asOf: asOf || undefined, search: search || undefined, departmentId: departmentId || undefined, page, pageSize: HR_PAGE_SIZE };
  const list = useQuery({ queryKey: hrKeys.balances(filters), queryFn: () => api(withQuery('/hr/leave-balances', filters)), placeholderData: keepPreviousData });
  const rows = (list.data?.items ?? []).map((item) => ({ ...item, id: item.employee.id }));

  const columns = [
    {
      key: 'employee',
      header: t('hr.common.employee'),
      render: (row) => (
        <button type="button" className="block text-left hover:underline" onClick={() => setDialog({ kind: 'detail', employee: row.employee })}>
          <span className="block font-semibold text-ink">{row.employee.name}</span>
          <span className="block text-xs text-ink-muted">
            {t('hr.balances.hired', { code: row.employee.code, date: formatDate(row.employee.hireDate) })}
          </span>
        </button>
      ),
    },
    { key: 'department', header: t('hr.common.department'), render: (row) => row.employee.department?.name ?? '—' },
    { key: 'earned', header: t('hr.balances.colEarned'), className: 'text-right tabular-nums', render: (row) => daysText(row.earned) },
    { key: 'adjusted', header: t('hr.balances.colAdjusted'), className: 'text-right tabular-nums', render: (row) => (Number(row.adjusted) > 0 ? `+${daysText(row.adjusted)}` : daysText(row.adjusted)) },
    { key: 'used', header: t('hr.employeeCard.used'), className: 'text-right tabular-nums', render: (row) => daysText(row.used) },
    { key: 'pending', header: t('hr.balances.colPending'), className: 'text-right tabular-nums', render: (row) => (Number(row.pendingDays) > 0 ? <span className="text-warning-ink">{daysText(row.pendingDays)}</span> : '—') },
    { key: 'balance', header: t('hr.balances.colBalance'), className: 'text-right tabular-nums', render: (row) => <span className={`font-bold ${Number(row.balance) < 0 ? 'text-sec-strong' : 'text-ink'}`}>{daysText(row.balance)}</span> },
    { key: 'next', header: t('hr.balances.colNext'), className: 'whitespace-nowrap', render: (row) => (row.nextAccrualOn ? formatDate(row.nextAccrualOn) : '—') },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Toolbar
        actions={
          canManage && (
            <Button type="button" icon="plus" onClick={() => setDialog({ kind: 'adjust', employee: null })}>
              {t('hr.balances.addAdjustment')}
            </Button>
          )
        }
      >
        <Input label={t('hr.balances.asOf')} name="balance-as-of" type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} className="w-full sm:w-40" />
        <Input label={t('hr.common.search')} name="balance-search" placeholder={t('hr.common.nameOrCode')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-52" />
        <Select label={t('hr.common.department')} name="balance-department" options={[{ value: '', label: t('hr.common.all') }, ...(departments.data ?? []).map((row) => ({ value: row.id, label: row.name }))]} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className="w-full sm:w-44" />
      </Toolbar>
      <p className="text-xs text-ink-muted">
        {t('hr.balances.ruleBefore')}{' '}
        <Link to="/ik/izinler" className="font-semibold hover:underline">
          {t('hr.layout.leaves')}
        </Link>{' '}
        {t('hr.balances.ruleAfter')}
      </p>
      <DataTable columns={columns} rows={rows} meta={list.data?.meta} isLoading={list.isPending} isFetching={list.isFetching} error={list.isError ? list.error : null} onRetry={() => list.refetch()} onPageChange={setPage} emptyTitle={t('hr.balances.empty')} />
      {dialog?.kind === 'adjust' && <LeaveAdjustmentDialog today={today} employee={dialog.employee} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'detail' && <BalanceDetailDialog employee={dialog.employee} asOf={asOf} onClose={() => setDialog(null)} onAdjust={canManage ? () => setDialog({ kind: 'adjust', employee: dialog.employee }) : undefined} />}
    </div>
  );
}
