import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DORM_MAX_BEDS_PER_ROOM, DORM_ROOM_GENDERS, DORM_ROOM_GENDER_LABELS, dormRoomCreateSchema, dormRoomUpdateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, EmptyState, Input, Select, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiDelete, apiPatch, apiPost, withQuery } from '../../lib/api.js';
import { dormKeys, formatDay } from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useRoomTypes } from '../rooms/useRoomTypes.js';
import { DormGuard, Tag } from './DormShared.jsx';

const PAGE_SIZE = 60;
const GENDER_TONES = { FEMALE: 'violet', MALE: 'sky', MIXED: 'neutral' };
const GENDER_FILTERS = [{ value: '', label: 'Tümü' }, ...DORM_ROOM_GENDERS.map((value) => ({ value, label: DORM_ROOM_GENDER_LABELS[value] }))];
const GENDER_OPTIONS = DORM_ROOM_GENDERS.map((value) => ({ value, label: DORM_ROOM_GENDER_LABELS[value] }));

/**
 * Yurt odaları ve yatakları (modül 65). Her yatak çekirdekte bir odadır ("101-A"): oda planı, kat hizmetleri ve
 * rezervasyon onu görür. Yatakta kalan / kalacak öğrenci, boş yatak ve kaldırma burada.
 */
export function RoomsPage() {
  const can = useCan();
  const canManage = can(PERMISSIONS.DORM_MANAGE);
  const [gender, setGender] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const list = useInfiniteQuery({
    queryKey: dormKeys.rooms({ gender, search }),
    queryFn: ({ pageParam }) => api(withQuery('/dormitory/rooms', { gender: gender || undefined, search: search || undefined, cursor: pageParam || undefined, limit: PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  });
  const rooms = list.data?.pages.flatMap((page) => page.items) ?? [];
  const totals = rooms.reduce((acc, room) => ({ beds: acc.beds + room.bedCount, occupied: acc.occupied + room.occupied }), { beds: 0, occupied: 0 });

  const removeBed = useMutation({
    mutationFn: ({ room, bed }) => apiDelete(`/dormitory/rooms/${room.id}/beds/${bed.id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess('Yatak kaldırıldı');
      setRemoving(null);
    },
    onError: (error) => toastError(error.message),
  });

  return (
    <DormGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Odalar ve yataklar"
          description="Oda kız / erkek / karma; yataklar harfle (101-A). Yatak tipi dönem ücretini belirler. Doluluk bugüne göre."
          actions={canManage ? <Button icon="plus" onClick={() => setEditing({})}>Oda aç</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label="Oda" options={GENDER_FILTERS} value={gender} onChange={setGender} />
          <div className="flex items-end gap-4">
            <span className="pb-2 text-sm text-ink-muted">Listede {rooms.length} oda · {totals.occupied}/{totals.beds} yatak dolu</span>
            <Input label="Ara" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Oda no ya da blok" className="w-56" />
          </div>
        </div>

        {list.isPending ? (
          <Spinner label="Odalar yükleniyor…" className="py-12" />
        ) : list.isError ? (
          <Alert tone="danger" title="Odalar alınamadı" action={<Button size="sm" variant="outline" onClick={() => list.refetch()}>Tekrar dene</Button>}>{list.error.message}</Alert>
        ) : rooms.length === 0 ? (
          <div className="rounded-card bg-surface p-8 shadow-card">
            <EmptyState icon="bed" title={search || gender ? 'Bu süzgeçte oda yok' : 'Henüz oda yok'} description={canManage ? 'Oda açınca yatakları da açılır; yatak tipi Ayarlar › Oda tipleri\'ndendir.' : 'Odaları yurt müdürü açar.'} />
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {rooms.map((room) => (
              <article key={room.id} className={`flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card ${list.isFetching ? 'opacity-80' : ''}`}>
                <header className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-ink">Oda {room.number}</h3>
                    <p className="text-xs text-ink-muted">{room.floor}. kat{room.block ? ` · ${room.block}` : ''} · {room.occupied}/{room.bedCount} dolu</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Tag tone={GENDER_TONES[room.gender]}>{DORM_ROOM_GENDER_LABELS[room.gender]}</Tag>
                    {canManage && <Button size="sm" variant="ghost" icon="pencil" aria-label={`Oda ${room.number} düzenle`} onClick={() => setEditing(room)} />}
                  </div>
                </header>
                <ul className="flex flex-col gap-1.5">
                  {room.beds.map((bed) => (
                    <li key={bed.id} className="flex items-center justify-between gap-2 rounded-control border border-line px-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="font-bold">{bed.label}</span>
                        <span className="ml-2">
                          {bed.current ? (
                            bed.current.studentId ? <Link to={`/yurt/ogrenciler/${bed.current.studentId}`} className="font-semibold hover:underline">{bed.current.name}</Link> : <span className="font-semibold">{bed.current.name}</span>
                          ) : (
                            <span className="text-ink-muted">Boş</span>
                          )}
                        </span>
                        {bed.current && <span className="block truncate text-xs text-ink-muted">{formatDay(bed.current.checkOut)} ayrılış</span>}
                        {!bed.current && bed.next && <span className="block truncate text-xs text-ink-muted">Gelecek: {bed.next.name} · {formatDay(bed.next.checkIn)}</span>}
                      </span>
                      {canManage && !bed.current && !bed.next && room.beds.length > 1 && (
                        <Button size="sm" variant="ghost" icon="trash" aria-label={`${bed.number} yatağını kaldır`} onClick={() => setRemoving({ room, bed })} />
                      )}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
        {list.hasNextPage && (
          <div className="flex justify-center">
            <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>Daha fazla göster</Button>
          </div>
        )}
      </div>
      {editing && <RoomDialog room={editing.id ? editing : null} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        title="Yatak kaldırılsın mı?"
        message={removing ? `${removing.bed.number} yatağı kaldırılacak (geçmiş kayıtları durur).` : ''}
        confirmLabel="Kaldır"
        isPending={removeBed.isPending}
        error={removeBed.error}
        onConfirm={() => removeBed.mutate(removing)}
        onClose={() => setRemoving(null)}
      />
    </DormGuard>
  );
}

/** Oda aç / düzenle (yatak ekle, oda sil). @param {{ room: any | null, onClose: () => void }} props */
function RoomDialog({ room, onClose }) {
  const queryClient = useQueryClient();
  const types = useRoomTypes();
  const [form, setForm] = useState({ number: room?.number ?? '', floor: String(room?.floor ?? 1), block: room?.block ?? '', gender: room?.gender ?? 'FEMALE', roomTypeId: '', bedCount: '4', notes: room?.notes ?? '' });
  const [addCount, setAddCount] = useState('1');
  const [errors, setErrors] = useState({});
  const [deleting, setDeleting] = useState(false);
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const done = (message) => {
    queryClient.invalidateQueries({ queryKey: dormKeys.all });
    toastSuccess(message);
    onClose();
  };
  const fail = (error) => {
    if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
    toastError(error.message);
  };
  const save = useMutation({
    mutationFn: (body) => (room ? apiPatch(`/dormitory/rooms/${room.id}`, body) : apiPost('/dormitory/rooms', body)),
    onSuccess: (saved) => done(room ? `Oda ${saved.number} kaydedildi` : `Oda ${saved.number} ve ${saved.bedCount} yatak açıldı`),
    onError: fail,
  });
  const addBeds = useMutation({
    mutationFn: () => apiPost(`/dormitory/rooms/${room.id}/beds`, { count: addCount, expectedUpdatedAt: room.updatedAt }),
    onSuccess: (saved) => done(`Oda ${saved.number}: ${saved.bedCount} yatak`),
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/dormitory/rooms/${room.id}`),
    onSuccess: () => done(`Oda ${room.number} silindi`),
    onError: fail,
  });

  function submit(event) {
    event.preventDefault();
    const body = room
      ? { number: form.number, floor: form.floor, block: form.block, gender: form.gender, notes: form.notes, expectedUpdatedAt: room.updatedAt }
      : { number: form.number, floor: form.floor, block: form.block, gender: form.gender, roomTypeId: form.roomTypeId, bedCount: form.bedCount, notes: form.notes };
    const checked = validateWith(room ? dormRoomUpdateSchema : dormRoomCreateSchema, body);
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
      title={room ? `Oda ${room.number}` : 'Oda aç'}
      footer={
        <div className="flex flex-wrap justify-between gap-2">
          {room ? <Button variant="dangerSoft" icon="trash" onClick={() => setDeleting(true)}>Odayı sil</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>Vazgeç</Button>
            <Button type="submit" form="dorm-room-form" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
          </div>
        </div>
      }
    >
      <form id="dorm-room-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Input label="Oda numarası" value={form.number} onChange={(event) => set('number', event.target.value)} error={errors.number} required />
        <Input label="Kat" type="number" value={form.floor} onChange={(event) => set('floor', event.target.value)} error={errors.floor} />
        <Input label="Blok" value={form.block} onChange={(event) => set('block', event.target.value)} error={errors.block} placeholder="A Blok" />
        <Select label="Oda" value={form.gender} onChange={(event) => set('gender', event.target.value)} options={GENDER_OPTIONS} error={errors.gender} />
        {!room && (
          <>
            <Select
              label="Yatak tipi"
              value={form.roomTypeId}
              onChange={(event) => set('roomTypeId', event.target.value)}
              options={[{ value: '', label: types.isPending ? 'Yükleniyor…' : 'Seçin' }, ...types.options]}
              error={errors.roomTypeId}
            />
            <Input label="Yatak sayısı" type="number" min={1} max={DORM_MAX_BEDS_PER_ROOM} value={form.bedCount} onChange={(event) => set('bedCount', event.target.value)} error={errors.bedCount} />
          </>
        )}
        <Input label="Not" value={form.notes} onChange={(event) => set('notes', event.target.value)} error={errors.notes} className="sm:col-span-2" />
      </form>
      {room && room.bedCount < DORM_MAX_BEDS_PER_ROOM && (
        <div className="mt-6 flex items-end gap-3 border-t border-line pt-5">
          <Input label="Yatak ekle" type="number" min={1} max={DORM_MAX_BEDS_PER_ROOM - room.bedCount} value={addCount} onChange={(event) => setAddCount(event.target.value)} error={errors.count} className="w-32" />
          <Button variant="outline" icon="plus" disabled={addBeds.isPending} onClick={() => addBeds.mutate()}>Ekle</Button>
        </div>
      )}
      {room && (
        <ConfirmDialog
          open={deleting}
          title={`Oda ${room.number} silinsin mi?`}
          message="Oda ve yatakları silinir; yataklarda süren ya da gelecek kayıt varsa silinmez."
          confirmLabel="Sil"
          isPending={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate()}
          onClose={() => setDeleting(false)}
        />
      )}
    </Modal>
  );
}
