import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { dormLeaveCreateSchema } from '@hotelos/hotel-contracts';
import { Button, Checkbox, Input } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { apiPost } from '../../lib/api.js';
import { dormKeys } from '../../lib/dormitory.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { StudentPicker } from './DormShared.jsx';

/**
 * İzin kaydı (modül 65): bu aralıkta dışarıda olan öğrenci yoklamada "izinli" görünür, geç dönüşü geç sayılmaz. Saatler
 * otelin saatidir. Varsayılan: bugün 18:00 – yarın 20:00.
 *
 * @param {{ open: boolean, onClose: () => void, student?: { id: string, name: string } | null }} props
 */
export function LeaveDialog({ open, onClose, student: fixedStudent = null }) {
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const today = hotel.data?.today ?? new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const [student, setStudent] = useState(fixedStudent);
  const [form, setForm] = useState({ startsAt: `${today}T18:00`, endsAt: `${tomorrow}T20:00`, reason: '', destination: '', guardianInformed: false });
  const [errors, setErrors] = useState({});
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const create = useMutation({
    mutationFn: (body) => apiPost('/dormitory/leaves', body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess('İzin kaydedildi');
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(dormLeaveCreateSchema, { ...form, studentId: student?.id });
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    create.mutate(checked.data);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="İzin ver"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="dorm-leave-form" icon="check" disabled={create.isPending}>{create.isPending ? 'Kaydediliyor…' : 'İzni kaydet'}</Button>
        </div>
      }
    >
      <form id="dorm-leave-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {fixedStudent ? (
          <p className="text-sm">Öğrenci: <span className="font-semibold">{fixedStudent.name}</span></p>
        ) : student ? (
          <p className="flex items-center gap-2 text-sm">Öğrenci: <span className="font-semibold">{student.name}</span><Button size="sm" variant="ghost" onClick={() => setStudent(null)}>Değiştir</Button></p>
        ) : (
          <StudentPicker onPick={setStudent} filter="IN_HOUSE" error={errors.studentId} />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Çıkış" type="datetime-local" value={form.startsAt} onChange={(event) => set('startsAt', event.target.value)} error={errors.startsAt} />
          <Input label="Dönüş" type="datetime-local" value={form.endsAt} onChange={(event) => set('endsAt', event.target.value)} error={errors.endsAt} />
        </div>
        <Input label="Sebep" value={form.reason} onChange={(event) => set('reason', event.target.value)} error={errors.reason} placeholder="Hafta sonu aile ziyareti" required />
        <Input label="Gideceği yer" value={form.destination} onChange={(event) => set('destination', event.target.value)} error={errors.destination} />
        <Checkbox label="Veli bilgilendirildi" checked={form.guardianInformed} onChange={(event) => set('guardianInformed', event.target.checked)} />
      </form>
    </Modal>
  );
}
