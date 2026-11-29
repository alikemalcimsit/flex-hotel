import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DORM_ACCESS_DIRECTION_LABELS,
  DORM_ACCESS_METHOD_LABELS,
  DORM_CLASS_YEARS,
  DORM_CLASS_YEAR_LABELS,
  DORM_DENY_REASON_LABELS,
  DORM_GUARDIAN_RELATIONS,
  DORM_GUARDIAN_RELATION_LABELS,
  DORM_MAX_GUARDIANS,
  PERSON_GENDER_LABELS,
  dormGuardianSchema,
  dormStudentUpdateSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Checkbox, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiDelete, apiPatch, apiPost, apiPut } from '../../lib/api.js';
import {
  ENROLLMENT_STATE_TONES,
  INSTALLMENT_TONES,
  PRESENCE_TONES,
  dormKeys,
  enrollmentStateLabel,
  formatDay,
  formatStamp,
  installmentLabel,
  presenceLabel,
} from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { DormGuard, Tag } from './DormShared.jsx';
import { EnrollmentDialog } from './EnrollmentDialog.jsx';
import { LeaveDialog } from './LeaveDialog.jsx';

const RELATION_OPTIONS = DORM_GUARDIAN_RELATIONS.map((value) => ({ value, label: DORM_GUARDIAN_RELATION_LABELS[value] }));

/**
 * Öğrenci sayfası (modül 65): kart (okul, giriş kartı, beslenme notu), veliler, dönemlik kayıtlar (taksit durumuyla),
 * son giriş-çıkışlar ve izinler. Ad / iletişim / kimlik misafir kartında (CRM) düzenlenir.
 */
export function StudentDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const hotel = useHotelContext();
  const [editing, setEditing] = useState(false);
  const [guardian, setGuardian] = useState(null);
  const [enrolling, setEnrolling] = useState(false);
  const [leave, setLeave] = useState(false);
  const student = useQuery({ queryKey: dormKeys.student(id), queryFn: () => api(`/dormitory/students/${id}`) });

  if (student.isPending) return <DormGuard><Spinner label="Öğrenci yükleniyor…" className="py-16" /></DormGuard>;
  if (student.isError) {
    return (
      <DormGuard>
        <Alert tone="danger" title="Öğrenci açılamadı" action={<Button size="sm" variant="outline" icon="refresh" onClick={() => student.refetch()}>Tekrar dene</Button>}>
          {student.error.message}
        </Alert>
      </DormGuard>
    );
  }
  const data = student.data;
  const tz = hotel.data?.timezone;
  const canEnroll = can(PERMISSIONS.DORM_ENROLL);
  const current = data.enrollments.find((row) => row.state === 'IN_HOUSE' || row.state === 'UPCOMING');

  return (
    <DormGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={data.name}
          description={`${data.school}${data.department ? ` · ${data.department}` : ''}${data.classYear ? ` · ${DORM_CLASS_YEAR_LABELS[data.classYear]}` : ''}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon="arrowLeft" onClick={() => navigate('/yurt/ogrenciler')}>Öğrenciler</Button>
              {canEnroll && <Button variant="outline" icon="calendar" onClick={() => setLeave(true)}>İzin ver</Button>}
              {canEnroll && <Button icon="plus" onClick={() => setEnrolling(true)}>Dönemlik kayıt</Button>}
            </div>
          }
        />

        <div className="grid gap-6 xl:grid-cols-3">
          <Card
            title="Öğrenci kartı"
            actions={canEnroll ? <Button size="sm" variant="outline" icon="pencil" onClick={() => setEditing(true)}>Düzenle</Button> : null}
          >
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-muted">Cinsiyet</dt><dd>{data.gender ? PERSON_GENDER_LABELS[data.gender] : 'Girilmemiş'}</dd>
              <dt className="text-ink-muted">Telefon</dt><dd>{data.phone ?? '—'}</dd>
              <dt className="text-ink-muted">E-posta</dt><dd className="truncate">{data.email ?? '—'}</dd>
              <dt className="text-ink-muted">Öğrenci no</dt><dd>{data.studentNo ?? '—'}</dd>
              <dt className="text-ink-muted">Giriş kartı</dt><dd>{data.cardUid ?? <span className="text-ink-muted">Tanımlı değil</span>}</dd>
              <dt className="text-ink-muted">Kapı</dt><dd><Tag tone={PRESENCE_TONES[data.presence]}>{presenceLabel(data.presence)}</Tag>{data.presenceAt && <span className="ml-2 text-xs text-ink-muted">{formatStamp(data.presenceAt, tz)}</span>}</dd>
              <dt className="text-ink-muted">Beslenme</dt><dd>{data.dietNote ?? '—'}</dd>
              <dt className="text-ink-muted">Kimlik</dt><dd>{data.hasIdentity ? 'Girilmiş' : <span className="text-warning-ink">Eksik (yerleşmede istenir)</span>}</dd>
            </dl>
            {data.notes && <p className="mt-4 whitespace-pre-line text-sm text-ink-muted">{data.notes}</p>}
            {can(PERMISSIONS.GUESTS_VIEW) && (
              <Link to={`/misafirler/${data.guestId}`} className="mt-4 inline-block text-sm font-semibold hover:underline">Misafir kartında ad, iletişim ve kimlik →</Link>
            )}
          </Card>

          <Card
            title="Veliler"
            description="Acil durumda önce “ilk aranacak” aranır."
            actions={canEnroll && data.guardians.length < DORM_MAX_GUARDIANS ? <Button size="sm" variant="outline" icon="plus" onClick={() => setGuardian({})}>Veli ekle</Button> : null}
          >
            <ul className="flex flex-col gap-3">
              {data.guardians.map((row) => (
                <li key={row.id} className="flex items-start justify-between gap-3 rounded-control border border-line px-3 py-2.5">
                  <div className="min-w-0 text-sm">
                    <span className="font-semibold">{row.name}</span>
                    <span className="ml-2 text-xs text-ink-muted">{DORM_GUARDIAN_RELATION_LABELS[row.relation]}</span>
                    {row.isPrimary && <Tag tone="info">İlk aranacak</Tag>}
                    <a href={`tel:${row.phone.replace(/[^\d+]/g, '')}`} className="block text-ink hover:underline">{row.phone}</a>
                    {row.email && <span className="block truncate text-xs text-ink-muted">{row.email}</span>}
                  </div>
                  {canEnroll && <Button size="sm" variant="ghost" icon="pencil" onClick={() => setGuardian(row)} aria-label={`${row.name} velisini düzenle`} />}
                </li>
              ))}
            </ul>
          </Card>

          <Card title="İzinler" description="Süren ve yakın tarihli izinler.">
            {data.leaves.length === 0 ? (
              <p className="text-sm text-ink-muted">Kayıtlı izin yok.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {data.leaves.map((row) => (
                  <li key={row.id} className="rounded-control border border-line px-3 py-2">
                    <span className="font-semibold">{formatStamp(row.startsAt, tz)} → {formatStamp(row.endsAt, tz)}</span>
                    <span className="block text-xs text-ink-muted">{row.reason}{row.destination ? ` · ${row.destination}` : ''}{row.guardianInformed ? ' · veli bilgili' : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card title="Dönemlik kayıtlar" description={current ? `Şu an: ${current.bed ?? 'yatak atanmamış'} · ${current.termName}` : 'Süren ya da başlayacak kaydı yok.'}>
          {data.enrollments.length === 0 ? (
            <p className="text-sm text-ink-muted">Henüz kayıt yok.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-[0.06em] text-ink-muted">
                  <tr><th className="py-2 pr-4">Dönem</th><th className="py-2 pr-4">Yatak</th><th className="py-2 pr-4">Tarih</th><th className="py-2 pr-4">Durum</th><th className="py-2 pr-4 text-right">Tutar</th><th className="py-2 pr-4 text-right">Ödenen</th><th className="py-2">Taksit</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.enrollments.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2.5 pr-4"><Link to={`/yurt/kayit/${row.id}`} className="font-semibold hover:underline">{row.termName}</Link></td>
                      <td className="py-2.5 pr-4">{row.bed ?? '—'}</td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">{formatDay(row.checkIn)} – {formatDay(row.checkOut)}</td>
                      <td className="py-2.5 pr-4"><Tag tone={ENROLLMENT_STATE_TONES[row.state]}>{enrollmentStateLabel(row.state)}</Tag></td>
                      <td className="py-2.5 pr-4 text-right"><MoneyText value={row.total} currency={data.currency} /></td>
                      <td className="py-2.5 pr-4 text-right"><MoneyText value={row.paid} currency={data.currency} /></td>
                      <td className="py-2.5">
                        <Tag tone={INSTALLMENT_TONES[row.headline]}>{installmentLabel(row.headline)}</Tag>
                        {Number(row.overdue) > 0 && <span className="ml-2 text-xs text-danger-ink">gecikmiş <MoneyText value={row.overdue} currency={data.currency} /></span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Son giriş-çıkışlar">
          {data.accessLogs.length === 0 ? (
            <p className="text-sm text-ink-muted">Kapı kaydı yok.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {data.accessLogs.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {formatStamp(row.at, tz)} · {row.result === 'ALLOWED' ? DORM_ACCESS_DIRECTION_LABELS[row.direction] : <span className="text-danger-ink">Reddedildi: {DORM_DENY_REASON_LABELS[row.denyReason]}</span>}
                    {row.late && <Tag tone="warning">Geç giriş</Tag>}
                  </span>
                  <span className="text-xs text-ink-muted">{DORM_ACCESS_METHOD_LABELS[row.method]}{row.gate ? ` · ${row.gate}` : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {editing && <ProfileDialog student={data} onClose={() => setEditing(false)} />}
      {guardian && <GuardianDialog studentId={data.id} guardian={guardian} canDelete={data.guardians.length > 1} onClose={() => setGuardian(null)} />}
      {enrolling && <EnrollmentDialog open student={{ id: data.id, name: data.name }} onClose={() => setEnrolling(false)} onCreated={(enrollment) => navigate(`/yurt/kayit/${enrollment.id}`)} />}
      {leave && <LeaveDialog open student={{ id: data.id, name: data.name }} onClose={() => setLeave(false)} />}
    </DormGuard>
  );
}

/** @param {{ student: any, onClose: () => void }} props */
function ProfileDialog({ student, onClose }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    gender: student.gender ?? '',
    school: student.school,
    department: student.department ?? '',
    studentNo: student.studentNo ?? '',
    classYear: student.classYear ?? '',
    cardUid: student.cardUid ?? '',
    dietNote: student.dietNote ?? '',
    notes: student.notes ?? '',
  });
  const [errors, setErrors] = useState({});
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const save = useMutation({
    mutationFn: (body) => apiPatch(`/dormitory/students/${student.id}`, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(dormKeys.student(student.id), updated);
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess('Öğrenci kartı kaydedildi');
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(dormStudentUpdateSchema, { ...form, gender: form.gender || undefined, classYear: form.classYear || null, expectedUpdatedAt: student.updatedAt });
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate({ ...form, gender: form.gender || undefined, classYear: form.classYear || null, expectedUpdatedAt: student.updatedAt });
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Öğrenci kartını düzenle"
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="dorm-profile-form" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
        </div>
      }
    >
      <form id="dorm-profile-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Select label="Cinsiyet" value={form.gender} onChange={(event) => set('gender', event.target.value)} options={[{ value: '', label: 'Seçin' }, ...Object.entries(PERSON_GENDER_LABELS).map(([value, label]) => ({ value, label }))]} error={errors.gender} />
        <Input label="Giriş kartı numarası" value={form.cardUid} onChange={(event) => set('cardUid', event.target.value)} error={errors.cardUid} />
        <Input label="Okul" value={form.school} onChange={(event) => set('school', event.target.value)} error={errors.school} required />
        <Input label="Bölüm" value={form.department} onChange={(event) => set('department', event.target.value)} error={errors.department} />
        <Input label="Öğrenci numarası" value={form.studentNo} onChange={(event) => set('studentNo', event.target.value)} error={errors.studentNo} />
        <Select label="Sınıf" value={form.classYear} onChange={(event) => set('classYear', event.target.value)} options={[{ value: '', label: 'Belirtilmedi' }, ...DORM_CLASS_YEARS.map((value) => ({ value, label: DORM_CLASS_YEAR_LABELS[value] }))]} error={errors.classYear} />
        <Input label="Beslenme / alerji notu" value={form.dietNote} onChange={(event) => set('dietNote', event.target.value)} error={errors.dietNote} className="sm:col-span-2" />
        <Textarea label="Not" value={form.notes} onChange={(event) => set('notes', event.target.value)} error={errors.notes} rows={3} className="sm:col-span-2" />
      </form>
    </Modal>
  );
}

/** @param {{ studentId: string, guardian: any, canDelete: boolean, onClose: () => void }} props */
function GuardianDialog({ studentId, guardian, canDelete, onClose }) {
  const queryClient = useQueryClient();
  const isNew = !guardian.id;
  const [form, setForm] = useState({ name: guardian.name ?? '', relation: guardian.relation ?? 'MOTHER', phone: guardian.phone ?? '', email: guardian.email ?? '', isPrimary: guardian.isPrimary ?? false, notes: guardian.notes ?? '' });
  const [errors, setErrors] = useState({});
  const [confirming, setConfirming] = useState(false);
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const done = (updated, message) => {
    queryClient.setQueryData(dormKeys.student(studentId), updated);
    toastSuccess(message);
    onClose();
  };
  const fail = (error) => {
    if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
    toastError(error.message);
  };
  const save = useMutation({
    mutationFn: (body) => (isNew ? apiPost(`/dormitory/students/${studentId}/guardians`, body) : apiPut(`/dormitory/students/${studentId}/guardians/${guardian.id}`, body)),
    onSuccess: (updated) => done(updated, isNew ? 'Veli eklendi' : 'Veli kaydedildi'),
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/dormitory/students/${studentId}/guardians/${guardian.id}`),
    onSuccess: (updated) => done(updated, 'Veli silindi'),
    onError: fail,
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(dormGuardianSchema, form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(checked.data);
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Veli ekle' : 'Veliyi düzenle'}
      footer={
        <div className="flex flex-wrap justify-between gap-2">
          {!isNew && canDelete ? <Button variant="dangerSoft" icon="trash" onClick={() => setConfirming(true)}>Sil</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>Vazgeç</Button>
            <Button type="submit" form="dorm-guardian-form" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
          </div>
        </div>
      }
    >
      <form id="dorm-guardian-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Input label="Ad soyad" value={form.name} onChange={(event) => set('name', event.target.value)} error={errors.name} required />
        <Select label="Yakınlık" value={form.relation} onChange={(event) => set('relation', event.target.value)} options={RELATION_OPTIONS} />
        <Input label="Telefon" type="tel" value={form.phone} onChange={(event) => set('phone', event.target.value)} error={errors.phone} required />
        <Input label="E-posta" type="email" value={form.email} onChange={(event) => set('email', event.target.value)} error={errors.email} />
        <Checkbox label="İlk aranacak" checked={form.isPrimary} onChange={(event) => set('isPrimary', event.target.checked)} className="sm:col-span-2" />
        <Textarea label="Not" value={form.notes} onChange={(event) => set('notes', event.target.value)} rows={2} className="sm:col-span-2" />
      </form>
      <ConfirmDialog
        open={confirming}
        title="Veli silinsin mi?"
        message={`${guardian.name} öğrencinin velileri arasından çıkarılacak.`}
        confirmLabel="Sil"
        isPending={remove.isPending}
        error={remove.error}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirming(false)}
      />
    </Modal>
  );
}
