import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, Input, Select } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { APPOINTMENT_STATUS_TONES, addDays, appointmentStatusLabel, clinicKeys, formatDay, minuteOf, timeOf } from '../../lib/clinic.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { AppointmentDetailDialog, AppointmentFormDialog } from './AppointmentDialogs.jsx';
import { ClinicGuard, QueryState } from './ClinicShared.jsx';

/** Bir dakikanın ızgaradaki yüksekliği (piksel). */
const PX_PER_MINUTE = 1.6;
const STATUS_BG = Object.freeze({
  PLANNED: 'bg-surface border-line-strong',
  CONFIRMED: 'bg-info-soft border-info',
  ARRIVED: 'bg-warning-soft border-warning',
  IN_PROGRESS: 'bg-warning-soft border-warning',
  DONE: 'bg-success-soft border-success',
  NO_SHOW: 'bg-danger-soft border-danger opacity-70',
  CANCELLED: 'bg-black/[0.03] border-line opacity-50',
});

/**
 * Randevu takvimi (modül 68): günün hekim sütunları × saat ızgarası. Hekimin çalışmadığı saatler gri; boş hücreye tıklayınca
 * o hekim ve saatle yeni randevu, randevuya tıklayınca ayrıntı (durum, taşıma). İptal edilenler isteğe bağlı gösterilir.
 */
export function CalendarPage() {
  const t = useT();
  const can = useCan();
  const { today } = useHotelToday();
  const [params, setParams] = useSearchParams();
  const day = params.get('gun') ?? today;
  const [doctorId, setDoctorId] = useState('');
  const [showCancelled, setShowCancelled] = useState(false);
  const [creating, setCreating] = useState(null);
  const [openId, setOpenId] = useState(null);
  const setDay = (value) => setParams((current) => ({ ...Object.fromEntries(current), gun: value }));

  const setup = useQuery({ queryKey: clinicKeys.setup(), queryFn: () => api('/clinic/setup') });
  const calendar = useQuery({
    queryKey: clinicKeys.calendar(day, doctorId || undefined),
    queryFn: () => api(withQuery('/clinic/calendar', { day, doctorId: doctorId || undefined })),
    placeholderData: (previous) => previous,
  });
  const pending = QueryState({ query: calendar, label: t('clinic.calendar.loading'), errorTitle: t('clinic.calendar.loadFailed') }) ?? QueryState({ query: setup, label: t('clinic.common.setupLoading'), errorTitle: t('clinic.common.setupLoadFailed') });
  const canBook = can(PERMISSIONS.CLINIC_SCHEDULE);

  return (
    <ClinicGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('clinic.calendar.title')}
          description={t('clinic.calendar.description')}
          actions={canBook ? <Button icon="plus" onClick={() => setCreating({ day })}>{t('clinic.appointmentForm.titleNew')}</Button> : null}
        />
        <div className="flex flex-wrap items-end gap-3 rounded-card bg-surface p-4 shadow-card">
          <Button variant="outline" icon="chevronLeft" onClick={() => setDay(addDays(day, -1))}>{t('clinic.calendar.prevDay')}</Button>
          <Input label={t('clinic.common.day')} type="date" value={day} onChange={(event) => event.target.value && setDay(event.target.value)} />
          <Button variant="outline" onClick={() => setDay(addDays(day, 1))}>{t('clinic.calendar.nextDay')}</Button>
          {today && day !== today && <Button variant="ghost" onClick={() => setDay(today)}>{t('common.today')}</Button>}
          <Select
            label={t('clinic.common.doctor')}
            value={doctorId}
            onChange={(event) => setDoctorId(event.target.value)}
            options={[{ value: '', label: t('clinic.calendar.allDoctors') }, ...(setup.data?.doctors ?? []).filter((row) => row.active).map((row) => ({ value: row.id, label: row.displayName }))]}
          />
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            <input type="checkbox" checked={showCancelled} onChange={(event) => setShowCancelled(event.target.checked)} /> {t('clinic.calendar.showCancelled')}
          </label>
          <span className="ml-auto text-sm font-semibold text-ink">{formatDay(day)}</span>
        </div>
        {pending ?? <Grid calendar={calendar.data} showCancelled={showCancelled} canBook={canBook} onSlot={(slot) => setCreating(slot)} onOpen={setOpenId} />}
      </div>
      {creating && setup.data && <AppointmentFormDialog setup={setup.data} initial={creating} onClose={() => setCreating(null)} />}
      {openId && setup.data && <AppointmentDetailDialog id={openId} setup={setup.data} onClose={() => setOpenId(null)} />}
    </ClinicGuard>
  );
}

/**
 * @param {{ calendar: any, showCancelled: boolean, canBook: boolean, onSlot: (slot: { day: string, time: string, doctorId: string }) => void, onOpen: (id: string) => void }} props
 */
function Grid({ calendar, showCancelled, canBook, onSlot, onOpen }) {
  const t = useT();
  if (!calendar.doctors.length) {
    return <p className="rounded-card bg-surface p-6 text-sm text-ink-muted shadow-card">{t('clinic.calendar.noDoctors')}</p>;
  }
  const startMinute = minuteOf(calendar.dayStart);
  const endMinute = minuteOf(calendar.dayEnd);
  const slots = [];
  for (let minute = startMinute; minute < endMinute; minute += calendar.slotMinutes) slots.push(minute);
  const height = (endMinute - startMinute) * PX_PER_MINUTE;
  const visible = calendar.appointments.filter((row) => showCancelled || !['CANCELLED', 'NO_SHOW'].includes(row.status));

  return (
    <div className="overflow-x-auto rounded-card bg-surface shadow-card">
      <div className="flex min-w-max">
        <div className="sticky left-0 z-10 w-16 shrink-0 border-r border-line bg-surface">
          <div className="h-12 border-b border-line" />
          <div className="relative" style={{ height }}>
            {slots.filter((minute) => minute % 60 === 0).map((minute) => (
              <span key={minute} className="absolute right-2 -translate-y-1/2 text-xs text-ink-muted" style={{ top: (minute - startMinute) * PX_PER_MINUTE }}>
                {timeOf(minute)}
              </span>
            ))}
          </div>
        </div>
        {calendar.doctors.map((doctor) => {
          const windows = doctor.windows.map((range) => ({ start: minuteOf(range.start), end: minuteOf(range.end) }));
          const working = (minute) => windows.some((range) => range.start <= minute && minute < range.end);
          return (
            <div key={doctor.id} className="w-56 shrink-0 border-r border-line">
              <div className="flex h-12 flex-col justify-center border-b border-line px-3">
                <span className="truncate text-sm font-bold text-ink" style={doctor.color ? { color: doctor.color } : undefined}>{doctor.name}</span>
                <span className="truncate text-xs text-ink-muted">{doctor.specialty ?? (windows.length ? doctor.windows.map((range) => `${range.start}–${range.end}`).join(', ') : t('clinic.calendar.notWorking'))}</span>
              </div>
              <div className="relative" style={{ height }}>
                {slots.map((minute) => (
                  <button
                    key={minute}
                    type="button"
                    disabled={!canBook}
                    aria-label={t('clinic.calendar.slotAria', { doctor: doctor.name, time: timeOf(minute) })}
                    onClick={() => onSlot({ day: calendar.day, time: timeOf(minute), doctorId: doctor.id })}
                    className={`absolute left-0 right-0 border-b border-line/60 ${working(minute) ? 'hover:bg-surface-muted' : 'bg-black/[0.04]'} ${canBook ? 'cursor-pointer' : 'cursor-default'}`}
                    style={{ top: (minute - startMinute) * PX_PER_MINUTE, height: calendar.slotMinutes * PX_PER_MINUTE }}
                  />
                ))}
                {visible
                  .filter((row) => row.doctorId === doctor.id)
                  .map((row) => {
                    const top = Math.max(0, (minuteOf(row.start) - startMinute) * PX_PER_MINUTE);
                    const bottom = Math.min(height, (minuteOf(row.end) - startMinute) * PX_PER_MINUTE);
                    return (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => onOpen(row.id)}
                        className={`absolute left-1 right-1 overflow-hidden rounded-item border-l-4 px-2 py-1 text-left text-xs shadow-sm ${STATUS_BG[row.status]}`}
                        style={{ top, height: Math.max(18, bottom - top - 2) }}
                        title={`${row.start}–${row.end} · ${row.patientName} · ${appointmentStatusLabel(row.status)}`}
                      >
                        <span className="block truncate font-bold text-ink">{row.start} {row.patientName}</span>
                        <span className="block truncate text-ink-soft">{row.sessionLabel ?? row.serviceName ?? t('clinic.calendar.examination')}{row.roomNumber ? ` · ${row.roomNumber}` : ''}</span>
                        <span className="sr-only">{appointmentStatusLabel(row.status)}</span>
                        <span className={`mt-0.5 inline-block rounded px-1 text-[10px] font-semibold ${APPOINTMENT_STATUS_TONES[row.status] === 'danger' ? 'text-danger-ink' : 'text-ink-muted'}`}>{appointmentStatusLabel(row.status)}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
