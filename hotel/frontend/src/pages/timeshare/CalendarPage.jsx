import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { CELL_KINDS, CELL_STYLES, cellLabel, formatDay, lowerText, seasonLabel, timeshareKeys, weekdayLabel } from '../../lib/timeshare.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { tNow } from '../../i18n/translate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { QueryState, TimeshareGuard } from './TimeshareShared.jsx';

const SEASON_STRIPE = Object.freeze({ RED: 'bg-danger-ink', WHITE: 'bg-line-strong', BLUE: 'bg-info-ink' });
/** Hücre kısaltması (dar sütunda); harfler dile göre `timeshare.calendar.short.<tür>`. */
const CELL_SHORT = Object.freeze({ OWNER: 'M', RENTAL: 'K', BLOCKED: '!', CONFLICT: '×', PENDING: '·', POINTS: 'P', SOLD: 'S', FREE: '' });

/** @param {any} cell @param {any} week */
function cellTitle(cell, week, number) {
  const head = tNow('timeshare.calendar.cellHead', { number, week: week.week, checkIn: formatDay(week.checkIn), checkOut: formatDay(week.checkOut), season: seasonLabel(week.season) });
  const who = cell.owner ? ` — ${cell.owner} (${cell.ownerNo})` : cell.guest ? ` — ${cell.guest}` : '';
  const extra = [cell.swapped ? tNow('timeshare.calendar.swapped') : null, cell.soldTo ? tNow('timeshare.calendar.soldTo', { name: cell.soldTo }) : null, cell.message].filter(Boolean).join(' · ');
  return `${head}\n${cellLabel(cell.kind)}${who}${extra ? `\n${extra}` : ''}`;
}

/**
 * Haklar takvimi (modül 66): satırlar daireler, sütunlar yılın devremülk haftaları (52 / 53; üst şerit sezon rengi). Hücre:
 * malik kullanımı, kiralama havuzu (satıldıysa kime), aidat engeli, açılamadı, hissesi olup dağıtılmamış, puanla konaklama,
 * otelin satışı, boş. Takasla gelen kullanım çerçeveli. Malikli hücreye tıklayınca malik kartı açılır. Yönetim yılı dağıtır.
 */
export function CalendarPage() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { today } = useHotelToday();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear + 1);
  const calendar = useQuery({ queryKey: timeshareKeys.calendar(year), queryFn: () => api(`/timeshare/calendar?year=${year}`) });
  const allocate = useMutation({
    mutationFn: () => apiPost('/timeshare/allocations', { year }),
    onSuccess: (summary) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(t('timeshare.calendar.allocated', { year, reserved: summary.RESERVED, rental: summary.RENTAL, blocked: summary.BLOCKED, conflict: summary.CONFLICT, skipped: summary.SKIPPED }));
    },
    onError: (error) => toastError(error.message),
  });
  const pending = QueryState({ query: calendar, label: t('timeshare.calendar.loading'), errorTitle: t('timeshare.calendar.loadFailed') });
  const data = calendar.data;

  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('timeshare.calendar.title')}
          description={t('timeshare.calendar.description', { year, detail: data ? t('timeshare.calendar.descriptionDetail', { weeks: data.weeks.length, weekday: lowerText(weekdayLabel(data.weekStartDay)) }) : '' })}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" icon="chevronLeft" onClick={() => setYear((value) => value - 1)} aria-label={t('timeshare.calendar.prevYear')} />
              <span className="min-w-[4rem] text-center text-lg font-bold tabular-nums">{year}</span>
              <Button variant="outline" icon="chevronRight" onClick={() => setYear((value) => value + 1)} aria-label={t('timeshare.calendar.nextYear')} />
              {can(PERMISSIONS.TIMESHARE_MANAGE) && <Button icon="refresh" disabled={allocate.isPending} onClick={() => allocate.mutate()}>{allocate.isPending ? t('timeshare.calendar.allocating') : t('timeshare.calendar.allocate', { year })}</Button>}
            </div>
          }
        />
        <div className="flex flex-wrap gap-3 text-xs">
          {CELL_KINDS.map((kind) => (
            <span key={kind} className="flex items-center gap-1.5">
              <span className={`grid size-5 place-items-center rounded border border-line text-[10px] font-bold ${CELL_STYLES[kind]}`}>{t(`timeshare.calendar.short.${kind}`, CELL_SHORT[kind])}</span>
              {cellLabel(kind)}
            </span>
          ))}
        </div>
        {pending ?? (
          <div className="overflow-x-auto rounded-card bg-surface p-3 shadow-card">
            <table className="border-separate border-spacing-0.5 text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-surface pr-2 text-left font-bold text-ink-muted">{t('timeshare.common.unit')}</th>
                  {data.weeks.map((week) => (
                    <th key={week.week} title={t('timeshare.calendar.weekTitle', { week: week.week, checkIn: formatDay(week.checkIn), checkOut: formatDay(week.checkOut), season: seasonLabel(week.season) })} className="w-6 font-semibold text-ink-muted">
                      <span className={`mb-0.5 block h-1 rounded ${SEASON_STRIPE[week.season] ?? ''}`} />
                      {week.week}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.roomId}>
                    <th className="sticky left-0 z-10 whitespace-nowrap bg-surface pr-2 text-left font-semibold text-ink">{row.number}</th>
                    {row.cells.map((cell, index) => {
                      const week = data.weeks[index];
                      const clickable = Boolean(cell.ownerId);
                      return (
                        <td key={cell.week} className="p-0">
                          <button
                            type="button"
                            disabled={!clickable}
                            onClick={() => clickable && navigate(`/devremulk/malikler/${cell.ownerId}`)}
                            title={cellTitle(cell, week, row.number)}
                            className={`grid size-6 place-items-center rounded border text-[10px] font-bold ${CELL_STYLES[cell.kind]} ${cell.swapped ? 'border-2 border-warning-ink' : 'border-line'} ${clickable ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                          >
                            {t(`timeshare.calendar.short.${cell.kind}`, CELL_SHORT[cell.kind])}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </TimeshareGuard>
  );
}
