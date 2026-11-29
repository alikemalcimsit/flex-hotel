import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DORM_CLASS_YEARS,
  DORM_CLASS_YEAR_LABELS,
  DORM_GUARDIAN_RELATIONS,
  DORM_GUARDIAN_RELATION_LABELS,
  DORM_MAX_GUARDIANS,
  PERSON_GENDER_LABELS,
  dormStudentCreateSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { apiPost } from '../../lib/api.js';
import { dormKeys } from '../../lib/dormitory.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const GENDER_OPTIONS = [{ value: '', label: 'Seçin' }, ...Object.entries(PERSON_GENDER_LABELS).map(([value, label]) => ({ value, label }))];
const CLASS_OPTIONS = [{ value: '', label: 'Belirtilmedi' }, ...DORM_CLASS_YEARS.map((value) => ({ value, label: DORM_CLASS_YEAR_LABELS[value] }))];
const RELATION_OPTIONS = DORM_GUARDIAN_RELATIONS.map((value) => ({ value, label: DORM_GUARDIAN_RELATION_LABELS[value] }));
const emptyGuardian = () => ({ name: '', relation: 'MOTHER', phone: '', email: '', isPrimary: false });

/**
 * Yeni öğrenci kartı (modül 65): misafir kartı bilgileri (ad, iletişim, cinsiyet) + okul + giriş kartı + veliler.
 * Aynı telefon / e-postada başka adlı misafir kartı varsa sunucu adayları döner: personel "aynı kişi" (o kartı seçer)
 * ya da "farklı kişi, yeni kart aç" der.
 *
 * @param {{ open: boolean, onClose: () => void, onCreated: (student: any) => void }} props
 */
export function StudentFormDialog({ open, onClose, onCreated }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '', email: '', gender: '', school: '', department: '', studentNo: '', classYear: '', cardUid: '', dietNote: '', notes: '' });
  const [guardians, setGuardians] = useState([{ ...emptyGuardian(), isPrimary: true }]);
  const [errors, setErrors] = useState({});
  const [candidates, setCandidates] = useState(null);

  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const setGuardian = (index, key, value) => {
    setGuardians((rows) => rows.map((row, at) => (at === index ? { ...row, [key]: value } : key === 'isPrimary' && value ? { ...row, isPrimary: false } : row)));
    setErrors((current) => ({ ...current, [`guardians.${index}.${key}`]: undefined, guardians: undefined }));
  };

  const payload = (extra = {}) => ({
    guest: { firstName: form.firstName, lastName: form.lastName, phone: form.phone, email: form.email },
    gender: form.gender || undefined,
    school: form.school,
    department: form.department,
    studentNo: form.studentNo,
    classYear: form.classYear || null,
    cardUid: form.cardUid,
    dietNote: form.dietNote,
    notes: form.notes,
    guardians: guardians.map((row) => ({ ...row, email: row.email })),
    ...extra,
  });

  const create = useMutation({
    mutationFn: (body) => apiPost('/dormitory/students', body),
    onSuccess: (student) => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess(`${student.name} için öğrenci kartı açıldı`);
      onCreated(student);
    },
    onError: (error) => {
      if (error.code === 'GUEST_MATCH') {
        setCandidates(error.details?.candidates ?? []);
        return;
      }
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event, extra = {}) {
    event?.preventDefault();
    const body = payload(extra);
    const checked = validateWith(dormStudentCreateSchema, body);
    if (!checked.ok) {
      setErrors(flatten(checked.errors));
      return;
    }
    create.mutate(body);
  }

  /** Sunucu / şema hata anahtarları: "guest.firstName" → "firstName". */
  function flatten(fieldErrors) {
    return Object.fromEntries(Object.entries(fieldErrors).map(([key, message]) => [key.replace(/^guest\./, ''), message]));
  }

  const err = (key) => errors[key] ?? errors[`guest.${key}`];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Yeni öğrenci"
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="dorm-student-form" icon="check" disabled={create.isPending}>
            {create.isPending ? 'Kaydediliyor…' : 'Öğrenci kartını aç'}
          </Button>
        </div>
      }
    >
      {candidates && (
        <Alert tone="warning" title="Bu telefon / e-posta başka bir misafir kartında var" className="mb-5">
          <p className="mb-3">Aynı kişiyse o kartı seçin (konaklama geçmişi birleşik kalır); farklı kişiyse yeni kart açın.</p>
          <div className="flex flex-col gap-2">
            {candidates.map((candidate) => (
              <div key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 py-2">
                <span className="text-sm">
                  <span className="font-semibold">{candidate.firstName} {candidate.lastName}</span>
                  <span className="ml-2 text-ink-muted">{candidate.phone ?? candidate.email}</span>
                </span>
                <Button size="sm" variant="outline" onClick={() => submit(null, { guest: undefined, guestId: candidate.id })}>Aynı kişi, bu kartı kullan</Button>
              </div>
            ))}
            <div>
              <Button size="sm" variant="secondary" onClick={() => submit(null, { forceNewGuest: true })}>Farklı kişi, yeni kart aç</Button>
            </div>
          </div>
        </Alert>
      )}
      <form id="dorm-student-form" onSubmit={submit} noValidate className="flex flex-col gap-6">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-bold text-ink">Öğrenci</legend>
          <Input label="Ad" value={form.firstName} onChange={(event) => set('firstName', event.target.value)} error={err('firstName')} required />
          <Input label="Soyad" value={form.lastName} onChange={(event) => set('lastName', event.target.value)} error={err('lastName')} required />
          <Input label="Telefon" type="tel" value={form.phone} onChange={(event) => set('phone', event.target.value)} error={err('phone')} placeholder="+90 5xx xxx xx xx" />
          <Input label="E-posta" type="email" value={form.email} onChange={(event) => set('email', event.target.value)} error={err('email')} />
          <Select label="Cinsiyet" value={form.gender} onChange={(event) => set('gender', event.target.value)} options={GENDER_OPTIONS} error={err('gender')} required />
          <Input label="Giriş kartı numarası" value={form.cardUid} onChange={(event) => set('cardUid', event.target.value)} error={err('cardUid')} placeholder="Kartı okutun ya da yazın" />
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-bold text-ink">Okul</legend>
          <Input label="Okul" value={form.school} onChange={(event) => set('school', event.target.value)} error={err('school')} required />
          <Input label="Bölüm" value={form.department} onChange={(event) => set('department', event.target.value)} error={err('department')} />
          <Input label="Öğrenci numarası" value={form.studentNo} onChange={(event) => set('studentNo', event.target.value)} error={err('studentNo')} />
          <Select label="Sınıf" value={form.classYear} onChange={(event) => set('classYear', event.target.value)} options={CLASS_OPTIONS} error={err('classYear')} />
          <Input label="Beslenme / alerji notu" value={form.dietNote} onChange={(event) => set('dietNote', event.target.value)} error={err('dietNote')} className="sm:col-span-2" placeholder="Ör. çölyak, vejetaryen" />
        </fieldset>

        <fieldset className="flex flex-col gap-4">
          <legend className="mb-1 text-sm font-bold text-ink">Veli / yakın</legend>
          {errors.guardians && <p className="text-sm text-danger-ink">{errors.guardians}</p>}
          {guardians.map((row, index) => (
            <div key={index} className="grid gap-3 rounded-card border border-line p-4 sm:grid-cols-2">
              <Input label="Ad soyad" value={row.name} onChange={(event) => setGuardian(index, 'name', event.target.value)} error={errors[`guardians.${index}.name`]} required />
              <Select label="Yakınlık" value={row.relation} onChange={(event) => setGuardian(index, 'relation', event.target.value)} options={RELATION_OPTIONS} />
              <Input label="Telefon" type="tel" value={row.phone} onChange={(event) => setGuardian(index, 'phone', event.target.value)} error={errors[`guardians.${index}.phone`]} required />
              <Input label="E-posta" type="email" value={row.email} onChange={(event) => setGuardian(index, 'email', event.target.value)} error={errors[`guardians.${index}.email`]} />
              <div className="flex items-center justify-between gap-3 sm:col-span-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="primary-guardian" checked={row.isPrimary} onChange={() => setGuardian(index, 'isPrimary', true)} />
                  İlk aranacak
                </label>
                {guardians.length > 1 && (
                  <Button size="sm" variant="ghost" icon="trash" onClick={() => setGuardians((rows) => {
                    const next = rows.filter((_, at) => at !== index);
                    return next.some((item) => item.isPrimary) ? next : next.map((item, at) => ({ ...item, isPrimary: at === 0 }));
                  })}>
                    Kaldır
                  </Button>
                )}
              </div>
            </div>
          ))}
          {guardians.length < DORM_MAX_GUARDIANS && (
            <div>
              <Button size="sm" variant="outline" icon="plus" onClick={() => setGuardians((rows) => [...rows, emptyGuardian()])}>Veli ekle</Button>
            </div>
          )}
        </fieldset>

        <Textarea label="Not" value={form.notes} onChange={(event) => set('notes', event.target.value)} error={err('notes')} rows={2} />
      </form>
    </Modal>
  );
}
