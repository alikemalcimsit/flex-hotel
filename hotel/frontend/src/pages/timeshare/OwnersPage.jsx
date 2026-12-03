import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { timeshareOwnerCreateSchema } from '@hotelos/hotel-contracts';
import { Button, Checkbox, Input, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { newRequestId, timeshareKeys } from '../../lib/timeshare.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { OwnerLink, TimeshareGuard, fieldErrorsOf } from './TimeshareShared.jsx';

const SEARCH_DELAY_MS = 300;

/**
 * Malikler (modül 66): malik no, ad, iletişim, geçerli hisse sayısı, yıllık puan, malik carisinin bakiyesi (aidat borcu artı,
 * kiralama payı alacağı eksi). Yeni malik: misafir kartı (aynı ad + telefon / e-posta varsa o kart) + malik carisi açılır.
 */
export function OwnersPage() {
  const can = useCan();
  const navigate = useNavigate();
  const hotel = useHotelContext();
  const currency = hotel.data?.currency;
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const list = useQuery({ queryKey: timeshareKeys.owners(search), queryFn: () => api(withQuery('/timeshare/owners', { search: search || undefined })), placeholderData: (previous) => previous });

  const columns = [
    { key: 'ownerNo', header: 'Malik no', className: 'whitespace-nowrap', render: (row) => <OwnerLink id={row.id}>{row.ownerNo}</OwnerLink> },
    {
      key: 'name',
      header: 'Malik',
      render: (row) => (
        <div className="min-w-0 max-w-[16rem]">
          <span className="block truncate font-semibold">{row.name}</span>
          <span className="block truncate text-xs text-ink-muted">{row.phone ?? row.email ?? 'İletişim yok'}</span>
        </div>
      ),
    },
    { key: 'shares', header: 'Hisse', className: 'text-right', render: (row) => row.activeShares },
    { key: 'points', header: 'Yıllık puan', className: 'text-right', render: (row) => (row.annualPoints ? row.annualPoints.toLocaleString('tr-TR') : '—') },
    {
      key: 'balance',
      header: 'Cari bakiye',
      className: 'text-right',
      render: (row) => (
        <span className={Number(row.ledgerAccount.balance) > 0 ? 'font-semibold text-danger-ink' : ''}>
          <MoneyText value={row.ledgerAccount.balance} currency={currency} />
          <span className="block text-xs font-normal text-ink-muted">{row.ledgerAccount.code}</span>
        </span>
      ),
    },
  ];

  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Malikler"
          description="Malik = misafir kartı + malik carisi (aidat borcu, kiralama payı alacağı) + puan üyeliği. Hisseler, yılların haftaları, puan ve aidat malik kartında."
          actions={can(PERMISSIONS.TIMESHARE_OPERATE) ? <Button icon="plus" onClick={() => setCreating(true)}>Yeni malik</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-end">
          <Input label="Ara" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Malik no ya da ad" className="lg:w-72" />
        </div>
        <DataTable
          columns={columns}
          rows={list.data ?? []}
          isLoading={list.isPending}
          isFetching={list.isFetching}
          error={list.error}
          onRetry={() => list.refetch()}
          emptyTitle={search ? 'Aramaya uyan malik yok' : 'Henüz malik yok'}
          emptyHint={can(PERMISSIONS.TIMESHARE_OPERATE) ? 'Malik kartını açıp hisselerini (daire + hafta) ekleyin.' : undefined}
        />
      </div>
      {creating && <OwnerDialog onClose={() => setCreating(false)} onCreated={(owner) => navigate(`/devremulk/malikler/${owner.id}`)} />}
    </TimeshareGuard>
  );
}

/** @param {{ onClose: () => void, onCreated: (owner: any) => void }} props */
function OwnerDialog({ onClose, onCreated }) {
  const queryClient = useQueryClient();
  const [requestId] = useState(newRequestId);
  const [form, setForm] = useState({ firstName: '', lastName: '', phone: '', email: '', annualPoints: '0', notes: '' });
  const [forceNewGuest, setForceNewGuest] = useState(false);
  const [matchWarning, setMatchWarning] = useState(null);
  const [errors, setErrors] = useState({});
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined, [`guest.${key}`]: undefined }));
  };
  const save = useMutation({
    mutationFn: (body) => apiPost('/timeshare/owners', body),
    onSuccess: (owner) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess(`${owner.name} malik olarak açıldı (${owner.ownerNo})`);
      onCreated(owner);
    },
    onError: (error) => {
      if (error.code === 'GUEST_MATCH') setMatchWarning(error.message);
      setErrors(fieldErrorsOf(error));
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { requestId, guest: { firstName: form.firstName, lastName: form.lastName, phone: form.phone, email: form.email }, forceNewGuest, annualPoints: form.annualPoints || '0', notes: form.notes };
    const checked = validateWith(timeshareOwnerCreateSchema, body);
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
      title="Yeni malik"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="timeshare-owner-form" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Malik aç'}</Button>
        </div>
      }
    >
      <form id="timeshare-owner-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Input label="Ad" value={form.firstName} onChange={(event) => set('firstName', event.target.value)} error={errors['guest.firstName']} />
        <Input label="Soyad" value={form.lastName} onChange={(event) => set('lastName', event.target.value)} error={errors['guest.lastName']} />
        <Input label="Telefon" value={form.phone} onChange={(event) => set('phone', event.target.value)} error={errors['guest.phone']} placeholder="+90 5xx" />
        <Input label="E-posta" type="email" value={form.email} onChange={(event) => set('email', event.target.value)} error={errors['guest.email']} />
        <Input label="Yıllık puan (puan / kulüp modu)" inputMode="numeric" value={form.annualPoints} onChange={(event) => set('annualPoints', event.target.value)} error={errors.annualPoints} />
        <Textarea label="Not" className="sm:col-span-2" rows={2} value={form.notes} onChange={(event) => set('notes', event.target.value)} error={errors.notes} />
        {matchWarning && (
          <div className="sm:col-span-2">
            <p className="mb-2 text-xs text-warning-ink">{matchWarning}</p>
            <Checkbox id="timeshare-owner-force" label="Yine de yeni misafir kartı aç" checked={forceNewGuest} onChange={(event) => setForceNewGuest(event.target.checked)} />
          </div>
        )}
      </form>
    </Modal>
  );
}
