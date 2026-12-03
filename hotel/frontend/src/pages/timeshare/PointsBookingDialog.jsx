import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { timesharePointsBookingSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { RoomPicker } from '../../components/RoomPicker.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatCount, newRequestId, seasonLabel, timeshareKeys } from '../../lib/timeshare.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { tNow } from '../../i18n/translate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { fieldErrorsOf } from './TimeshareShared.jsx';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Puanla konaklama (modül 66, puan / kulüp modu): malik + boş daire + tarih; bedel gece gece (gecenin sezonu × daire tipinin gece
 * puanı) önceden gösterilir. Puan en eski geçerli kovadan düşer; yetmezse rezervasyon açılmaz.
 *
 * @param {{ ownerId?: string | null, onClose: () => void }} props
 */
export function PointsBookingDialog({ ownerId = null, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { today } = useHotelToday();
  const [requestId] = useState(newRequestId);
  const [owner, setOwner] = useState(ownerId ?? '');
  const [room, setRoom] = useState(null);
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState({});
  const owners = useQuery({ queryKey: timeshareKeys.owners(''), queryFn: () => api('/timeshare/owners'), enabled: !ownerId });
  const ready = room && ISO_DAY.test(checkIn) && ISO_DAY.test(checkOut) && checkOut > checkIn;
  const quote = useQuery({ queryKey: ['timeshare', 'quote', room?.id, checkIn, checkOut], queryFn: () => api(withQuery('/timeshare/points/quote', { roomId: room.id, checkIn, checkOut })), enabled: Boolean(ready), retry: false });

  const save = useMutation({
    mutationFn: (body) => apiPost('/timeshare/points/bookings', body),
    onSuccess: (booking) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(t('timeshare.booking.created', { unit: booking.unit, points: booking.points, code: booking.confirmationCode }));
      onClose();
    },
    onError: (error) => {
      setErrors(fieldErrorsOf(error));
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { requestId, ownerId: owner || null, roomId: room?.id ?? null, checkIn, checkOut, notes };
    const checked = validateWith(timesharePointsBookingSchema, body);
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
      title={t('timeshare.common.pointsBooking')}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('timeshare.common.cancel')}</Button>
          <Button type="submit" form="timeshare-points-form" icon="check" disabled={save.isPending || Boolean(quote.data?.problem)}>{save.isPending ? t('timeshare.booking.opening') : t('timeshare.booking.open')}</Button>
        </div>
      }
    >
      <form id="timeshare-points-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {!ownerId && (
          <Select
            label={t('timeshare.common.owner')}
            className="sm:col-span-2"
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
            options={[{ value: '', label: owners.isPending ? t('timeshare.common.loading') : t('timeshare.common.select') }, ...(owners.data ?? []).map((row) => ({ value: row.id, label: `${row.ownerNo} — ${row.name}` }))]}
            error={errors.ownerId}
          />
        )}
        <RoomPicker label={t('timeshare.common.unit')} value={room} onChange={setRoom} error={errors.roomId} />
        <div />
        <Input label={t('timeshare.common.checkIn')} type="date" value={checkIn} min={today} onChange={(event) => setCheckIn(event.target.value)} error={errors.checkIn} />
        <Input label={t('timeshare.common.checkOut')} type="date" value={checkOut} min={checkIn} onChange={(event) => setCheckOut(event.target.value)} error={errors.checkOut} />
        <div className="sm:col-span-2">
          {quote.isError && <Alert tone="danger" title={t('timeshare.booking.quoteFailed')}>{quote.error.message}</Alert>}
          {quote.data?.problem && <Alert tone="warning" title={t('timeshare.booking.chartMissing')}>{quote.data.problem}</Alert>}
          {quote.data && !quote.data.problem && (
            <p className="text-sm text-ink">
              <span className="font-bold">{t('timeshare.booking.total', { points: formatCount(quote.data.total) })}</span>
              <span className="text-ink-muted">{t('timeshare.booking.nights', { count: quote.data.nights.length, summary: summarizeNights(quote.data.nights) })}</span>
            </p>
          )}
        </div>
        <Textarea label={t('timeshare.common.note')} className="sm:col-span-2" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} error={errors.notes} />
      </form>
    </Modal>
  );
}

/** "2 gece Beyaz × 200, 1 gece Kırmızı × 300" @param {Array<{ season: string, points: number }>} nights */
function summarizeNights(nights) {
  const groups = new Map();
  for (const night of nights) {
    const key = `${night.season}|${night.points}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return [...groups].map(([key, count]) => {
    const [season, points] = key.split('|');
    return tNow('timeshare.booking.nightGroup', { count, season: seasonLabel(season), points });
  }).join(', ');
}
