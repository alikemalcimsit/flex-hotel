import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TIMESHARE_SWAP_KINDS, timeshareSwapCreateSchema } from '@hotelos/hotel-contracts';
import { Button, Input, Select, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { RoomPicker } from '../../components/RoomPicker.jsx';
import { api, apiPost } from '../../lib/api.js';
import { newRequestId, swapKindLabel, timeshareKeys, weekText } from '../../lib/timeshare.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { fieldErrorsOf } from './TimeshareShared.jsx';

const KIND_OPTIONS = TIMESHARE_SWAP_KINDS.map((value) => ({ value, label: swapKindLabel(value) }));

/**
 * Takas talebi (modül 66, tesis içi): malikin o yılki haftası başka bir malikin aynı yıldaki haftasıyla (karşı malik kabul
 * eder, yönetim onaylar) ya da otelin boş bir haftasıyla (yönetim onaylar) değiştirilir.
 *
 * @param {{ usage: { id: string, year: number, unit: string, weekNumber: number }, ownerId: string, onClose: () => void }} props
 */
export function SwapDialog({ usage, ownerId, onClose }) {
  const queryClient = useQueryClient();
  const [requestId] = useState(newRequestId);
  const [kind, setKind] = useState('OWNER');
  const [counterpartUsageId, setCounterpart] = useState('');
  const [room, setRoom] = useState(null);
  const [targetWeek, setTargetWeek] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const calendar = useQuery({ queryKey: timeshareKeys.calendar(usage.year), queryFn: () => api(`/timeshare/calendar?year=${usage.year}`), enabled: kind === 'OWNER' });
  const candidates = useMemo(() => {
    const rows = calendar.data?.rows ?? [];
    return rows.flatMap((row) => row.cells.filter((cell) => cell.kind === 'OWNER' && cell.usageId && cell.ownerId !== ownerId).map((cell) => ({ value: cell.usageId, label: `${weekText(row.number, cell.week)} — ${cell.owner} (${cell.ownerNo})` })));
  }, [calendar.data, ownerId]);

  const save = useMutation({
    mutationFn: (body) => apiPost('/timeshare/swaps', body),
    onSuccess: (swap) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(swap.status === 'PENDING_OWNER' ? 'Takas talebi açıldı — karşı malikin cevabı bekleniyor' : 'Takas talebi yönetim onayına gitti');
      onClose();
    },
    onError: (error) => {
      setErrors(fieldErrorsOf(error));
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { requestId, usageId: usage.id, kind, note, ...(kind === 'OWNER' ? { counterpartUsageId: counterpartUsageId || null } : { targetRoomId: room?.id ?? null, targetWeek: targetWeek || null }) };
    const checked = validateWith(timeshareSwapCreateSchema, body);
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
      title={`Takas talebi — ${weekText(usage.unit, usage.weekNumber)} (${usage.year})`}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="timeshare-swap-form" icon="check" disabled={save.isPending}>{save.isPending ? 'Gönderiliyor…' : 'Talebi aç'}</Button>
        </div>
      }
    >
      <form id="timeshare-swap-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <ChoiceChips label="Takas türü" options={KIND_OPTIONS} value={kind} onChange={setKind} />
        {kind === 'OWNER' ? (
          <Select
            label="Karşı malikin haftası (aynı yıl, malik kullanımında)"
            value={counterpartUsageId}
            onChange={(event) => setCounterpart(event.target.value)}
            options={[{ value: '', label: calendar.isPending ? 'Yükleniyor…' : candidates.length ? 'Seçin' : 'Takasa uygun hafta yok' }, ...candidates]}
            error={errors.counterpartUsageId}
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <RoomPicker label="İstenen daire" value={room} onChange={setRoom} error={errors.targetRoomId} />
            <Input label="İstenen hafta (1–53)" inputMode="numeric" value={targetWeek} onChange={(event) => setTargetWeek(event.target.value)} error={errors.targetWeek} />
            <p className="text-xs text-ink-muted sm:col-span-2">Hafta otelin boş haftası olmalı: başka malikin hissesi değil, dairede o hafta rezervasyon yok. Onayda yeni daire / haftaya malik kullanımı açılır, eski haftanın rezervasyonu iptal edilir.</p>
          </div>
        )}
        <Textarea label="Not" rows={2} value={note} onChange={(event) => setNote(event.target.value)} error={errors.note} />
      </form>
    </Modal>
  );
}
