import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_GENDERS } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { clinicKeys, formatDay, formatStamp, genderLabel } from '../../lib/clinic.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ClinicGuard, PatientLink, Tag } from './ClinicShared.jsx';

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 300;

/**
 * Hastalar (modül 68): hasta kartı = misafir kartı (CRM) + dosya no. Arama ad, soyad, dosya no, telefon, e-posta ile. Liste
 * idari bilgidir; klinik bilgi kartın "Klinik" sekmesinde ve yalnız yetkiliye.
 */
export function PatientsPage() {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const hotel = useHotelContext();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const list = useQuery({
    queryKey: clinicKeys.patients({ search, page }),
    queryFn: () => api(withQuery('/clinic/patients', { search: search || undefined, page, pageSize: PAGE_SIZE })),
    placeholderData: (previous) => previous,
  });

  const columns = [
    { key: 'fileNo', header: t('clinic.patients.fileNo'), className: 'whitespace-nowrap', render: (row) => <PatientLink id={row.id}>{row.fileNo}</PatientLink> },
    {
      key: 'name',
      header: t('clinic.common.patient'),
      render: (row) => (
        <div className="min-w-0 max-w-[16rem]">
          <span className="block truncate font-semibold">{row.name}</span>
          <span className="block truncate text-xs text-ink-muted">{row.phone ?? row.email ?? t('clinic.patients.noContact')}</span>
        </div>
      ),
    },
    { key: 'birth', header: t('clinic.patients.birth'), render: (row) => formatDay(row.birthDate) },
    { key: 'kind', header: t('clinic.patients.kind'), render: (row) => (row.isTourist ? <Tag tone="violet">{t('clinic.common.healthTourism')}{row.interpreterLanguage ? ` · ${row.interpreterLanguage}` : ''}</Tag> : <Tag tone="neutral">{t('clinic.patients.local')}</Tag>) },
    { key: 'last', header: t('clinic.patients.lastActivity'), render: (row) => formatStamp(row.lastVisitAt ?? row.createdAt, hotel.data?.timezone) },
  ];

  return (
    <ClinicGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('clinic.patients.title')}
          description={t('clinic.patients.description')}
          actions={can(PERMISSIONS.CLINIC_SCHEDULE) ? <Button icon="plus" onClick={() => setCreating(true)}>{t('clinic.patients.new')}</Button> : null}
        />
        <div className="rounded-card bg-surface p-5 shadow-card">
          <Input label={t('clinic.common.search')} type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('clinic.patients.searchPlaceholder')} className="lg:w-80" />
        </div>
        <DataTable
          columns={columns}
          rows={list.data?.items ?? []}
          meta={list.data?.meta}
          onPageChange={setPage}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          emptyTitle={search ? t('clinic.patients.emptySearch') : t('clinic.patients.empty')}
        />
      </div>
      {creating && <PatientFormDialog onClose={() => setCreating(false)} onCreated={(row) => navigate(`/klinik/hastalar/${row.id}`)} />}
    </ClinicGuard>
  );
}

const EMPTY = { firstName: '', lastName: '', phone: '', email: '', nationality: 'TR', birthDate: '', gender: '', isTourist: false, interpreterLanguage: '', adminNote: '' };

/**
 * Yeni hasta: misafir kartı (aynı ad + telefon / e-posta varsa o kart kullanılır) + hasta bilgisi.
 * @param {{ onClose: () => void, onCreated: (row: any) => void }} props
 */
export function PatientFormDialog({ onClose, onCreated }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [match, setMatch] = useState(null);
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const save = useMutation({
    mutationFn: (forceNewGuest) =>
      apiPost('/clinic/patients', {
        guest: { firstName: form.firstName, lastName: form.lastName, phone: form.phone || null, email: form.email || null, nationality: form.nationality || null },
        forceNewGuest,
        birthDate: form.birthDate || null,
        gender: form.gender || null,
        isTourist: form.isTourist,
        interpreterLanguage: form.interpreterLanguage || null,
        adminNote: form.adminNote || null,
      }),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ['clinic', 'patients'] });
      toastSuccess(row.created ? t('clinic.patientForm.created', { fileNo: row.fileNo }) : t('clinic.patientForm.exists', { fileNo: row.fileNo }));
      onCreated(row);
      onClose();
    },
    onError: (error) => {
      if (error.code === 'GUEST_MATCH') return setMatch(error.message);
      const fields = Object.fromEntries(Object.entries(error.fields ?? {}).map(([key, text]) => [key.replace(/^guest\./, ''), text]));
      if (Object.keys(fields).length) setErrors(fields);
      return toastError(error.message);
    },
  });

  return (
    <Modal
      open
      size="lg"
      title={t('clinic.patients.new')}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button icon="check" disabled={save.isPending} onClick={() => save.mutate(false)}>{save.isPending ? t('common.saving') : t('clinic.patientForm.open')}</Button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {match && (
          <Alert tone="warning" title={t('clinic.patientForm.matchTitle')} className="sm:col-span-2" action={<Button size="sm" variant="outline" onClick={() => save.mutate(true)}>{t('clinic.patientForm.forceNew')}</Button>}>
            {match}
          </Alert>
        )}
        <Input label={t('clinic.patientForm.firstName')} value={form.firstName} onChange={(event) => set('firstName', event.target.value)} error={errors.firstName} />
        <Input label={t('clinic.patientForm.lastName')} value={form.lastName} onChange={(event) => set('lastName', event.target.value)} error={errors.lastName} />
        <Input label={t('clinic.common.phone')} value={form.phone} onChange={(event) => set('phone', event.target.value)} error={errors.phone} placeholder="+90 5xx" />
        <Input label={t('clinic.common.email')} value={form.email} onChange={(event) => set('email', event.target.value)} error={errors.email} />
        <Input label={t('clinic.patientForm.nationality')} value={form.nationality} onChange={(event) => set('nationality', event.target.value.toUpperCase())} error={errors.nationality} placeholder={t('clinic.patientForm.nationalityPlaceholder')} />
        <Input label={t('clinic.common.birthDate')} type="date" value={form.birthDate} onChange={(event) => set('birthDate', event.target.value)} error={errors.birthDate} />
        <Select label={t('clinic.common.gender')} value={form.gender} onChange={(event) => set('gender', event.target.value)} options={[{ value: '', label: t('clinic.common.notSelected') }, ...CLINIC_GENDERS.map((value) => ({ value, label: genderLabel(value) }))]} />
        <Input label={t('clinic.patientForm.interpreterLanguage')} value={form.interpreterLanguage} onChange={(event) => set('interpreterLanguage', event.target.value)} placeholder={t('clinic.patientForm.interpreterPlaceholder')} />
        <div className="sm:col-span-2">
          <Checkbox id="clinic-tourist" label={t('clinic.patientForm.isTourist')} checked={form.isTourist} onChange={(event) => set('isTourist', event.target.checked)} />
        </div>
        <Textarea className="sm:col-span-2" label={t('clinic.patientForm.adminNote')} rows={2} value={form.adminNote} onChange={(event) => set('adminNote', event.target.value)} />
        <p className="text-xs text-ink-muted sm:col-span-2">{t('clinic.patientForm.consentHint')}</p>
      </div>
    </Modal>
  );
}
