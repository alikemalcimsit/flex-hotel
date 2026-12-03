import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { timesharePointsAdjustSchema } from '@hotelos/hotel-contracts';
import { Button, Input } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { formatCount, formatDay, newRequestId, pointsKindLabel, timeshareKeys } from '../../lib/timeshare.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { CancelBookingButton } from './PointsPage.jsx';
import { PointsBookingDialog } from './PointsBookingDialog.jsx';
import { Section, fieldErrorsOf } from './TimeshareShared.jsx';

/**
 * Malik kartının puan bölümü (modül 66): kovalar (puan yılı, bakiye, son geçerlilik), hareketler, puanlı konaklamalar; puanla
 * konaklama açma, elle düzeltme (yönetim).
 * @param {{ owner: any }} props
 */
export function OwnerPointsSection({ owner }) {
  const t = useT();
  const can = useCan();
  const [booking, setBooking] = useState(false);
  if (!owner.points.enabled) return null;
  return (
    <Section
      title={t('timeshare.pointsSection.title', { points: formatCount(owner.points.available) })}
      actions={can(PERMISSIONS.TIMESHARE_OPERATE) ? <Button size="sm" icon="star" onClick={() => setBooking(true)}>{t('timeshare.common.pointsBooking')}</Button> : null}
    >
      <div className="flex flex-wrap gap-3">
        {owner.points.buckets.length === 0 && <p className="text-sm text-ink-muted">{t('timeshare.pointsSection.noPoints')}</p>}
        {owner.points.buckets.map((bucket) => (
          <div key={bucket.year} className={`rounded-item border px-3 py-2 text-sm ${bucket.expired ? 'border-line text-ink-muted line-through' : 'border-line-strong'}`}>
            <span className="font-bold">{bucket.year}</span>: {t('timeshare.pointsSection.bucketBalance', { points: formatCount(bucket.balance) })}
            <span className="block text-xs text-ink-muted">{t('timeshare.pointsSection.lastDay', { date: formatDay(bucket.expiresOn) })}</span>
          </div>
        ))}
      </div>
      {owner.points.bookings.length > 0 && (
        <ul className="flex flex-col gap-2 text-sm">
          {owner.points.bookings.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
              <span>
                <span className="font-semibold">{row.unit}</span> {formatDay(row.checkIn)} – {formatDay(row.checkOut)} · {t('timeshare.pointsSection.bookingPoints', { points: row.points })} · {row.confirmationCode}
                {row.status === 'CANCELLED' && <span className="text-ink-muted">{t('timeshare.pointsSection.cancelledRefund', { points: row.refundedPoints })}</span>}
              </span>
              {row.status === 'ACTIVE' && can(PERMISSIONS.TIMESHARE_OPERATE) && <CancelBookingButton id={row.id} />}
            </li>
          ))}
        </ul>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold text-ink">{t('timeshare.pointsSection.entries', { count: owner.points.entries.length })}</summary>
        <ul className="mt-2 flex flex-col gap-1">
          {owner.points.entries.map((entry) => (
            <li key={entry.id} className="flex justify-between gap-3">
              <span>{pointsKindLabel(entry.kind)} · {t('timeshare.pointsSection.bucket', { year: entry.pointYear })}{entry.note ? ` — ${entry.note}` : ''}</span>
              <span className={entry.points < 0 ? 'text-danger-ink' : 'text-success-ink'}>{entry.points > 0 ? '+' : ''}{entry.points}</span>
            </li>
          ))}
        </ul>
      </details>
      {can(PERMISSIONS.TIMESHARE_MANAGE) && <AdjustForm ownerId={owner.id} />}
      {booking && <PointsBookingDialog ownerId={owner.id} onClose={() => setBooking(false)} />}
    </Section>
  );
}

/** Elle puan düzeltmesi (yönetim; gerekçeli, kovayı eksiye düşürmez). @param {{ ownerId: string }} props */
function AdjustForm({ ownerId }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { today } = useHotelToday();
  const [form, setForm] = useState({ pointYear: today.slice(0, 4), points: '', note: '' });
  const [errors, setErrors] = useState({});
  const save = useMutation({
    mutationFn: (body) => apiPost(`/timeshare/owners/${ownerId}/points/adjust`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      setForm((current) => ({ ...current, points: '', note: '' }));
      toastSuccess(t('timeshare.pointsSection.adjusted'));
    },
    onError: (error) => {
      setErrors(fieldErrorsOf(error));
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { requestId: newRequestId(), ...form };
    const checked = validateWith(timesharePointsAdjustSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(body);
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-3 border-t border-line pt-4 sm:grid-cols-4 sm:items-end">
      <Input label={t('timeshare.pointsSection.bucketYear')} inputMode="numeric" value={form.pointYear} onChange={(event) => setForm((current) => ({ ...current, pointYear: event.target.value }))} error={errors.pointYear} />
      <Input label={t('timeshare.pointsSection.adjustPoints')} inputMode="numeric" value={form.points} onChange={(event) => setForm((current) => ({ ...current, points: event.target.value }))} error={errors.points} />
      <Input label={t('timeshare.pointsSection.reason')} value={form.note} onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))} error={errors.note} />
      <Button type="submit" variant="outline" disabled={save.isPending}>{t('timeshare.pointsSection.adjust')}</Button>
    </form>
  );
}
