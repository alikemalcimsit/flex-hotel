import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DORM_CLASS_YEARS,
  DORM_GUARDIAN_RELATIONS,
  DORM_MAX_GUARDIANS,
  PERSON_GENDER_LABELS,
  dormStudentCreateSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { dormKeys } from '../../lib/dormitory.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Cinsiyet / sınıf / yakınlık seçenekleri etkin dilde (öğrenci sayfasının düzenleme penceresi de kullanır). */
export const genderOptions = (t) => [{ value: '', label: t('dormitory.common.choose') }, ...Object.keys(PERSON_GENDER_LABELS).map((value) => ({ value, label: t(`dormitory.gender.${value}`) }))];
export const classYearOptions = (t) => [{ value: '', label: t('dormitory.common.notSpecified') }, ...DORM_CLASS_YEARS.map((value) => ({ value, label: t(`dormitory.classYear.${value}`) }))];
export const relationOptions = (t) => DORM_GUARDIAN_RELATIONS.map((value) => ({ value, label: t(`dormitory.guardianRelation.${value}`) }));
const emptyGuardian = () => ({ name: '', relation: 'MOTHER', phone: '', email: '', isPrimary: false });

/**
 * Yeni öğrenci kartı (modül 65): misafir kartı bilgileri (ad, iletişim, cinsiyet) + okul + giriş kartı + veliler.
 * Aynı telefon / e-postada başka adlı misafir kartı varsa sunucu adayları döner: personel "aynı kişi" (o kartı seçer)
 * ya da "farklı kişi, yeni kart aç" der.
 *
 * @param {{ open: boolean, onClose: () => void, onCreated: (student: any) => void }} props
 */
export function StudentFormDialog({ open, onClose, onCreated }) {
  const t = useT();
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
      toastSuccess(t('dormitory.studentForm.created', { name: student.name }));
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
      title={t('dormitory.students.new')}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="dorm-student-form" icon="check" disabled={create.isPending}>
            {create.isPending ? t('common.saving') : t('dormitory.studentForm.submit')}
          </Button>
        </div>
      }
    >
      {candidates && (
        <Alert tone="warning" title={t('dormitory.studentForm.matchTitle')} className="mb-5">
          <p className="mb-3">{t('dormitory.studentForm.matchBody')}</p>
          <div className="flex flex-col gap-2">
            {candidates.map((candidate) => (
              <div key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 py-2">
                <span className="text-sm">
                  <span className="font-semibold">{candidate.firstName} {candidate.lastName}</span>
                  <span className="ml-2 text-ink-muted">{candidate.phone ?? candidate.email}</span>
                </span>
                <Button size="sm" variant="outline" onClick={() => submit(null, { guest: undefined, guestId: candidate.id })}>{t('dormitory.studentForm.useExisting')}</Button>
              </div>
            ))}
            <div>
              <Button size="sm" variant="secondary" onClick={() => submit(null, { forceNewGuest: true })}>{t('dormitory.studentForm.forceNew')}</Button>
            </div>
          </div>
        </Alert>
      )}
      <form id="dorm-student-form" onSubmit={submit} noValidate className="flex flex-col gap-6">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-bold text-ink">{t('dormitory.studentForm.studentSection')}</legend>
          <Input label={t('dormitory.studentForm.firstName')} value={form.firstName} onChange={(event) => set('firstName', event.target.value)} error={err('firstName')} required />
          <Input label={t('dormitory.studentForm.lastName')} value={form.lastName} onChange={(event) => set('lastName', event.target.value)} error={err('lastName')} required />
          <Input label={t('dormitory.common.phone')} type="tel" value={form.phone} onChange={(event) => set('phone', event.target.value)} error={err('phone')} placeholder="+90 5xx xxx xx xx" />
          <Input label={t('dormitory.common.email')} type="email" value={form.email} onChange={(event) => set('email', event.target.value)} error={err('email')} />
          <Select label={t('dormitory.studentForm.gender')} value={form.gender} onChange={(event) => set('gender', event.target.value)} options={genderOptions(t)} error={err('gender')} required />
          <Input label={t('dormitory.studentForm.cardUid')} value={form.cardUid} onChange={(event) => set('cardUid', event.target.value)} error={err('cardUid')} placeholder={t('dormitory.studentForm.cardPlaceholder')} />
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-bold text-ink">{t('dormitory.studentForm.school')}</legend>
          <Input label={t('dormitory.studentForm.school')} value={form.school} onChange={(event) => set('school', event.target.value)} error={err('school')} required />
          <Input label={t('dormitory.studentForm.department')} value={form.department} onChange={(event) => set('department', event.target.value)} error={err('department')} />
          <Input label={t('dormitory.studentForm.studentNo')} value={form.studentNo} onChange={(event) => set('studentNo', event.target.value)} error={err('studentNo')} />
          <Select label={t('dormitory.studentForm.classYear')} value={form.classYear} onChange={(event) => set('classYear', event.target.value)} options={classYearOptions(t)} error={err('classYear')} />
          <Input label={t('dormitory.studentForm.dietNote')} value={form.dietNote} onChange={(event) => set('dietNote', event.target.value)} error={err('dietNote')} className="sm:col-span-2" placeholder={t('dormitory.studentForm.dietPlaceholder')} />
        </fieldset>

        <fieldset className="flex flex-col gap-4">
          <legend className="mb-1 text-sm font-bold text-ink">{t('dormitory.studentForm.guardians')}</legend>
          {errors.guardians && <p className="text-sm text-danger-ink">{errors.guardians}</p>}
          {guardians.map((row, index) => (
            <div key={index} className="grid gap-3 rounded-card border border-line p-4 sm:grid-cols-2">
              <Input label={t('dormitory.guardian.name')} value={row.name} onChange={(event) => setGuardian(index, 'name', event.target.value)} error={errors[`guardians.${index}.name`]} required />
              <Select label={t('dormitory.guardian.relation')} value={row.relation} onChange={(event) => setGuardian(index, 'relation', event.target.value)} options={relationOptions(t)} />
              <Input label={t('dormitory.common.phone')} type="tel" value={row.phone} onChange={(event) => setGuardian(index, 'phone', event.target.value)} error={errors[`guardians.${index}.phone`]} required />
              <Input label={t('dormitory.common.email')} type="email" value={row.email} onChange={(event) => setGuardian(index, 'email', event.target.value)} error={errors[`guardians.${index}.email`]} />
              <div className="flex items-center justify-between gap-3 sm:col-span-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="primary-guardian" checked={row.isPrimary} onChange={() => setGuardian(index, 'isPrimary', true)} />
                  {t('dormitory.guardian.primary')}
                </label>
                {guardians.length > 1 && (
                  <Button size="sm" variant="ghost" icon="trash" onClick={() => setGuardians((rows) => {
                    const next = rows.filter((_, at) => at !== index);
                    return next.some((item) => item.isPrimary) ? next : next.map((item, at) => ({ ...item, isPrimary: at === 0 }));
                  })}>
                    {t('dormitory.common.remove')}
                  </Button>
                )}
              </div>
            </div>
          ))}
          {guardians.length < DORM_MAX_GUARDIANS && (
            <div>
              <Button size="sm" variant="outline" icon="plus" onClick={() => setGuardians((rows) => [...rows, emptyGuardian()])}>{t('dormitory.guardian.add')}</Button>
            </div>
          )}
        </fieldset>

        <Textarea label={t('dormitory.common.note')} value={form.notes} onChange={(event) => set('notes', event.target.value)} error={err('notes')} rows={2} />
      </form>
    </Modal>
  );
}
