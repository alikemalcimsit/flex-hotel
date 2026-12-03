import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { timesharePointsBookingSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { RoomPicker } from '../../components/RoomPicker.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { newRequestId, seasonLabel, timeshareKeys } from '../../lib/timeshare.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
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
      toastSuccess(`Puanla konaklama açıldı: ${booking.unit} · ${booking.points} puan (${booking.confirmationCode})`);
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
      title="Puanla konaklama"
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="timeshare-points-form" icon="check" disabled={save.isPending || Boolean(quote.data?.problem)}>{save.isPending ? 'Açılıyor…' : 'Rezervasyonu aç'}</Button>
        </div>
      }
    >
      <form id="timeshare-points-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {!ownerId && (
          <Select
            label="Malik"
            className="sm:col-span-2"
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
            options={[{ value: '', label: owners.isPending ? 'Yükleniyor…' : 'Seçin' }, ...(owners.data ?? []).map((row) => ({ value: row.id, label: `${row.ownerNo} — ${row.name}` }))]}
            error={errors.ownerId}
          />
        )}
        <RoomPicker label="Daire" value={room} onChange={setRoom} error={errors.roomId} />
        <div />
        <Input label="Giriş" type="date" value={checkIn} min={today} onChange={(event) => setCheckIn(event.target.value)} error={errors.checkIn} />
        <Input label="Çıkış" type="date" value={checkOut} min={checkIn} onChange={(event) => setCheckOut(event.target.value)} error={errors.checkOut} />
        <div className="sm:col-span-2">
          {quote.isError && <Alert tone="danger" title="Bedel hesaplanamadı">{quote.error.message}</Alert>}
          {quote.data?.problem && <Alert tone="warning" title="Puan tablosu eksik">{quote.data.problem}</Alert>}
          {quote.data && !quote.data.problem && (
            <p className="text-sm text-ink">
              <span className="font-bold">{quote.data.total.toLocaleString('tr-TR')} puan</span>
              <span className="text-ink-muted"> — {quote.data.nights.length} gece: {summarizeNights(quote.data.nights)}</span>
            </p>
          )}
        </div>
        <Textarea label="Not" className="sm:col-span-2" rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} error={errors.notes} />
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
    return `${count} gece ${seasonLabel(season)} × ${points}`;
  }).join(', ');
}
