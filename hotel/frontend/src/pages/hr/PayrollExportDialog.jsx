import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { hrKeys } from '../../lib/hr.js';
import { parsePeriod, payrollKeys, periodOptions } from '../../lib/payroll.js';
import { toastSuccess } from '../../store/toast.js';

/** Sonuç tablosunda gösterilen ilk satır sayısı. */
const PREVIEW_ROWS = 15;

/**
 * Bordroya aktar (modül 52, `hr.manage`): ayın günlük puantajı ve onaylı izinleri 51'in aylık puantajına yazılır
 * (`PayrollAttendance`, kaynak TIMESHEET): eksik gün ve nedeni, çalışılan gün, fazla çalışma saati, bayram ve hafta
 * tatili çalışması. Onaylı / onaydaki ay reddedilir (`PAYROLL_MONTH_LOCKED`); hesaplanmış bordro bayatlar.
 * @param {{ today: string, departments: Array<{ id: string, name: string }>, onClose: () => void }} props
 */
export function PayrollExportDialog({ today, departments, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const options = periodOptions(today);
  const [period, setPeriod] = useState(options[1]?.value ?? options[0].value);
  const [departmentId, setDepartmentId] = useState('');
  const run = useMutation({
    mutationFn: () => apiPost('/hr/timesheets/export-payroll', { ...parsePeriod(period), departmentId: departmentId || null }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: hrKeys.all });
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toastSuccess(t('hr.export.done', { count: result.exported }));
    },
  });
  const result = run.data;
  const busy = run.isPending;
  return (
    <Modal
      open
      size="lg"
      title={t('hr.export.title')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {result ? t('common.close') : t('common.cancel')}
          </Button>
          <Button type="button" icon="upload" onClick={() => run.mutate()} disabled={busy}>
            {busy ? t('hr.export.running') : result ? t('hr.export.again') : t('hr.export.submit')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label={t('hr.export.month')} name="export-period" options={options.map((row) => ({ value: row.value, label: row.label }))} value={period} onChange={(event) => setPeriod(event.target.value)} disabled={busy} />
          <Select label={t('hr.common.department')} name="export-department" options={[{ value: '', label: t('hr.common.all') }, ...departments.map((row) => ({ value: row.id, label: row.name }))]} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} disabled={busy} />
        </div>
        <p className="text-xs text-ink-muted">{t('hr.export.hint')}</p>
        {run.isError && (
          <Alert tone="danger" title={run.error.code === 'PAYROLL_MONTH_LOCKED' ? t('hr.export.locked') : t('hr.export.failed')}>
            {run.error.message}
            {run.error.code === 'PAYROLL_MONTH_LOCKED' && (
              <>
                {' '}
                {t('hr.export.lockedHint')}{' '}
                <Link to="/bordro" className="font-semibold hover:underline">
                  {t('payroll.layout.runs')} →
                </Link>
              </>
            )}
          </Alert>
        )}
        {result && (
          <div className="flex flex-col gap-3">
            <Alert tone="success" title={result.skipped ? t('hr.export.resultSkipped', { period: result.period, count: result.exported, skipped: result.skipped }) : t('hr.export.result', { period: result.period, count: result.exported })}>
              {t('hr.export.resultBefore')}{' '}
              <Link to="/bordro/puantaj" className="font-semibold hover:underline">
                {t('payroll.layout.title')} → {t('payroll.layout.attendance')}
              </Link>{' '}
              {t('hr.export.resultAfter')}
            </Alert>
            {result.rows?.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-line text-left text-[0.65rem] uppercase tracking-[0.08em] text-ink-muted">
                    <tr>
                      <th className="py-2 pr-3">{t('hr.common.employee')}</th>
                      <th className="py-2 pr-3 text-right">{t('payroll.attendance.colMissing')}</th>
                      <th className="py-2 pr-3">{t('payroll.attendance.colReason')}</th>
                      <th className="py-2 pr-3 text-right">{t('hr.export.colWorked')}</th>
                      <th className="py-2 pr-3 text-right">{t('hr.export.colOvertime')}</th>
                      <th className="py-2 pr-3 text-right">{t('hr.export.colHoliday')}</th>
                      <th className="py-2 pr-3 text-right">{t('hr.timesheetStatus.REST')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {result.rows.slice(0, PREVIEW_ROWS).map((row) => (
                      <tr key={row.employee.id}>
                        <td className="py-1.5 pr-3 font-semibold text-ink">{row.employee.name}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{row.missingDays}</td>
                        <td className="py-1.5 pr-3 text-ink-soft">{row.missingReason ? `${row.missingReason} ${t(`payroll.missingReason.${row.missingReason}`, '')}` : '—'}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{row.workedDays}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{row.overtimeHours}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{row.holidayDays}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{row.weeklyRestDays}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {result.rows.length > PREVIEW_ROWS && <p className="mt-2 text-xs text-ink-muted">{t('hr.export.preview', { rows: PREVIEW_ROWS, count: result.rows.length })}</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
