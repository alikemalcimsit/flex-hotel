import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TIMESHARE_SEASONS, timeshareShareCreateSchema, timeshareShareUpdateSchema } from '@hotelos/hotel-contracts';
import { Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { RoomPicker } from '../../components/RoomPicker.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { comma, newRequestId, seasonLabel, timeshareKeys, weekText } from '../../lib/timeshare.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { fieldErrorsOf } from './TimeshareShared.jsx';

const blankToNull = (text) => (String(text ?? '').trim() === '' ? null : String(text).trim().replace(',', '.'));

/**
 * Hisse (tapu) kaydı ya da düzeltme / devir (modül 66). Yeni hissede daire + hafta + sezon + başlangıç yılı; aynı daire +
 * haftada yılları çakışan hisse varsa sunucu reddeder. Var olan hissede daire ve hafta değişmez; malik (devir), sezon, tapu
 * no, bitiş yılı ve özel aidat değişir.
 *
 * @param {{ ownerId: string, share?: any | null, onClose: () => void }} props
 */
export function ShareDialog({ ownerId, share = null, onClose }) {
  const t = useT();
  const seasonOptions = TIMESHARE_SEASONS.map((value) => ({ value, label: seasonLabel(value) }));
  const queryClient = useQueryClient();
  const { today } = useHotelToday();
  const [requestId] = useState(newRequestId);
  const [room, setRoom] = useState(null);
  const [form, setForm] = useState({
    ownerId,
    weekNumber: share ? String(share.weekNumber) : '',
    season: share?.season ?? 'RED',
    deedNumber: share?.deedNumber ?? '',
    startYear: share ? String(share.startYear) : today.slice(0, 4),
    endYear: share?.endYear ? String(share.endYear) : '',
    annualDues: comma(share?.annualDues),
    notes: share?.notes ?? '',
  });
  const [errors, setErrors] = useState({});
  const owners = useQuery({ queryKey: timeshareKeys.owners(''), queryFn: () => api('/timeshare/owners'), enabled: Boolean(share) });
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const save = useMutation({
    mutationFn: (body) => (share ? apiPut(`/timeshare/shares/${share.id}`, body) : apiPost('/timeshare/shares', body)),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(t('timeshare.shareDialog.saved', { unit: weekText(saved.unit, saved.weekNumber) }));
      onClose();
    },
    onError: (error) => {
      setErrors(fieldErrorsOf(error));
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const common = { ownerId: form.ownerId, season: form.season, deedNumber: form.deedNumber, endYear: blankToNull(form.endYear), annualDues: blankToNull(form.annualDues), notes: form.notes };
    const body = share ? { ...common, expectedUpdatedAt: share.updatedAt } : { ...common, requestId, roomId: room?.id ?? null, weekNumber: form.weekNumber, startYear: form.startYear };
    const checked = validateWith(share ? timeshareShareUpdateSchema : timeshareShareCreateSchema, body);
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
      title={share ? t('timeshare.shareDialog.editTitle', { week: weekText(share.unit, share.weekNumber) }) : t('timeshare.shareDialog.newTitle')}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('timeshare.common.cancel')}</Button>
          <Button type="submit" form="timeshare-share-form" icon="check" disabled={save.isPending}>{save.isPending ? t('timeshare.common.saving') : t('timeshare.common.save')}</Button>
        </div>
      }
    >
      <form id="timeshare-share-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {share ? (
          <Select
            label={t('timeshare.shareDialog.ownerTransfer')}
            className="sm:col-span-2"
            value={form.ownerId}
            onChange={(event) => set('ownerId', event.target.value)}
            options={(owners.data ?? [{ id: ownerId, ownerNo: '…', name: t('timeshare.shareDialog.thisOwner') }]).map((row) => ({ value: row.id, label: `${row.ownerNo} — ${row.name}` }))}
            error={errors.ownerId}
          />
        ) : (
          <>
            <RoomPicker label={t('timeshare.common.unit')} value={room} onChange={setRoom} error={errors.roomId} />
            <Input label={t('timeshare.shareDialog.week')} inputMode="numeric" value={form.weekNumber} onChange={(event) => set('weekNumber', event.target.value)} error={errors.weekNumber} />
          </>
        )}
        <Select label={t('timeshare.shareDialog.season')} value={form.season} onChange={(event) => set('season', event.target.value)} options={seasonOptions} error={errors.season} />
        <Input label={t('timeshare.owner.deedNo')} value={form.deedNumber} onChange={(event) => set('deedNumber', event.target.value)} error={errors.deedNumber} />
        {!share && <Input label={t('timeshare.shareDialog.startYear')} inputMode="numeric" value={form.startYear} onChange={(event) => set('startYear', event.target.value)} error={errors.startYear} />}
        <Input label={t('timeshare.shareDialog.endYear')} inputMode="numeric" value={form.endYear} onChange={(event) => set('endYear', event.target.value)} error={errors.endYear} />
        <Input label={t('timeshare.shareDialog.customDues')} inputMode="decimal" value={form.annualDues} onChange={(event) => set('annualDues', event.target.value)} error={errors.annualDues} />
        <Textarea label={t('timeshare.common.note')} className="sm:col-span-2" rows={2} value={form.notes} onChange={(event) => set('notes', event.target.value)} error={errors.notes} />
        {share && <p className="text-xs text-ink-muted sm:col-span-2">{t('timeshare.shareDialog.transferHint')}</p>}
      </form>
    </Modal>
  );
}
