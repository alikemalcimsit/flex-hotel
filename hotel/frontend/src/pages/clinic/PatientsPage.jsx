import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_GENDERS, CLINIC_GENDER_LABELS } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { clinicKeys, formatDay, formatStamp } from '../../lib/clinic.js';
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
    { key: 'fileNo', header: 'Dosya no', className: 'whitespace-nowrap', render: (row) => <PatientLink id={row.id}>{row.fileNo}</PatientLink> },
    {
      key: 'name',
      header: 'Hasta',
      render: (row) => (
        <div className="min-w-0 max-w-[16rem]">
          <span className="block truncate font-semibold">{row.name}</span>
          <span className="block truncate text-xs text-ink-muted">{row.phone ?? row.email ?? 'İletişim yok'}</span>
        </div>
      ),
    },
    { key: 'birth', header: 'Doğum', render: (row) => formatDay(row.birthDate) },
    { key: 'kind', header: 'Tür', render: (row) => (row.isTourist ? <Tag tone="violet">Sağlık turizmi{row.interpreterLanguage ? ` · ${row.interpreterLanguage}` : ''}</Tag> : <Tag tone="neutral">Yerel</Tag>) },
    { key: 'last', header: 'Son işlem', render: (row) => formatStamp(row.lastVisitAt ?? row.createdAt, hotel.data?.timezone) },
  ];

  return (
    <ClinicGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Hastalar"
          description="Hasta kartı = misafir kartı + dosya no. Klinik bilgi (alerji, ilaç, muayene notu) yalnız klinik yetkisi olanlara, kartın Klinik sekmesinde."
          actions={can(PERMISSIONS.CLINIC_SCHEDULE) ? <Button icon="plus" onClick={() => setCreating(true)}>Yeni hasta</Button> : null}
        />
        <div className="rounded-card bg-surface p-5 shadow-card">
          <Input label="Ara" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Ad, soyad, dosya no, telefon" className="lg:w-80" />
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
          emptyTitle={search ? 'Aramaya uyan hasta yok' : 'Henüz hasta yok'}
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
      toastSuccess(row.created ? `Hasta kartı açıldı: ${row.fileNo}` : `Bu kişinin kartı zaten var: ${row.fileNo}`);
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
      title="Yeni hasta"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button icon="check" disabled={save.isPending} onClick={() => save.mutate(false)}>{save.isPending ? 'Kaydediliyor…' : 'Kartı aç'}</Button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {match && (
          <Alert tone="warning" title="Bu iletişim bilgisi başka bir karta kayıtlı" className="sm:col-span-2" action={<Button size="sm" variant="outline" onClick={() => save.mutate(true)}>Yine de yeni kart aç</Button>}>
            {match}
          </Alert>
        )}
        <Input label="Ad" value={form.firstName} onChange={(event) => set('firstName', event.target.value)} error={errors.firstName} />
        <Input label="Soyad" value={form.lastName} onChange={(event) => set('lastName', event.target.value)} error={errors.lastName} />
        <Input label="Telefon" value={form.phone} onChange={(event) => set('phone', event.target.value)} error={errors.phone} placeholder="+90 5xx" />
        <Input label="E-posta" value={form.email} onChange={(event) => set('email', event.target.value)} error={errors.email} />
        <Input label="Uyruk (ülke kodu)" value={form.nationality} onChange={(event) => set('nationality', event.target.value.toUpperCase())} error={errors.nationality} placeholder="TR, DE, GB…" />
        <Input label="Doğum günü" type="date" value={form.birthDate} onChange={(event) => set('birthDate', event.target.value)} error={errors.birthDate} />
        <Select label="Cinsiyet" value={form.gender} onChange={(event) => set('gender', event.target.value)} options={[{ value: '', label: 'Seçilmedi' }, ...CLINIC_GENDERS.map((value) => ({ value, label: CLINIC_GENDER_LABELS[value] }))]} />
        <Input label="Tercüman dili (sağlık turizmi)" value={form.interpreterLanguage} onChange={(event) => set('interpreterLanguage', event.target.value)} placeholder="Almanca, Arapça…" />
        <div className="sm:col-span-2">
          <Checkbox id="clinic-tourist" label="Sağlık turizmi hastası (yurt dışından; konaklama / transfer / tercüman)" checked={form.isTourist} onChange={(event) => set('isTourist', event.target.checked)} />
        </div>
        <Textarea className="sm:col-span-2" label="İdari not (refakatçi, ulaşım — klinik bilgi yazmayın)" rows={2} value={form.adminNote} onChange={(event) => set('adminNote', event.target.value)} />
        <p className="text-xs text-ink-muted sm:col-span-2">Kart açıldıktan sonra KVKK aydınlatma ve açık rıza onayını kartın "Onaylar" bölümünden kaydedin; onaysız klinik bilgi yazılamaz.</p>
      </div>
    </Modal>
  );
}
