import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DORM_MAX_BEDS_PER_ROOM, DORM_ROOM_GENDERS, dormRoomCreateSchema, dormRoomUpdateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, EmptyState, Input, Select, Spinner } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPatch, apiPost, withQuery } from '../../lib/api.js';
import { dormKeys, formatDay } from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useRoomTypes } from '../rooms/useRoomTypes.js';
import { DormGuard, Tag } from './DormShared.jsx';

const PAGE_SIZE = 60;
const GENDER_TONES = { FEMALE: 'violet', MALE: 'sky', MIXED: 'neutral' };
const genderOptions = (t) => DORM_ROOM_GENDERS.map((value) => ({ value, label: t(`dormitory.roomGender.${value}`) }));

/**
 * Yurt odaları ve yatakları (modül 65). Her yatak çekirdekte bir odadır ("101-A"): oda planı, kat hizmetleri ve
 * rezervasyon onu görür. Yatakta kalan / kalacak öğrenci, boş yatak ve kaldırma burada.
 */
export function RoomsPage() {
  const t = useT();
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
      toastSuccess(t('dormitory.rooms.bedRemoved'));
      setRemoving(null);
    },
    onError: (error) => toastError(error.message),
  });

  return (
    <DormGuard>
      <div className="flex flex-col gap-6">
        <PageHeader
          title={t('dormitory.rooms.title')}
          description={t('dormitory.rooms.description')}
          actions={canManage ? <Button icon="plus" onClick={() => setEditing({})}>{t('dormitory.rooms.create')}</Button> : null}
        />
        <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card lg:flex-row lg:items-end lg:justify-between">
          <ChoiceChips label={t('dormitory.rooms.room')} options={[{ value: '', label: t('common.all') }, ...genderOptions(t)]} value={gender} onChange={setGender} />
          <div className="flex items-end gap-4">
            <span className="pb-2 text-sm text-ink-muted">{t('dormitory.rooms.totals', { rooms: rooms.length, occupied: totals.occupied, beds: totals.beds })}</span>
            <Input label={t('dormitory.common.search')} type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('dormitory.rooms.searchPlaceholder')} className="w-56" />
          </div>
        </div>

        {list.isPending ? (
          <Spinner label={t('dormitory.rooms.loading')} className="py-12" />
        ) : list.isError ? (
          <Alert tone="danger" title={t('dormitory.rooms.loadFailed')} action={<Button size="sm" variant="outline" onClick={() => list.refetch()}>{t('common.retry')}</Button>}>{list.error.message}</Alert>
        ) : rooms.length === 0 ? (
          <div className="rounded-card bg-surface p-8 shadow-card">
            <EmptyState icon="bed" title={search || gender ? t('dormitory.rooms.emptyFilter') : t('dormitory.rooms.empty')} description={canManage ? t('dormitory.rooms.emptyHintManager') : t('dormitory.rooms.emptyHint')} />
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {rooms.map((room) => (
              <article key={room.id} className={`flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card ${list.isFetching ? 'opacity-80' : ''}`}>
                <header className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-ink">{t('dormitory.rooms.roomNumber', { number: room.number })}</h3>
                    <p className="text-xs text-ink-muted">{t('dormitory.common.floor', { floor: room.floor })}{room.block ? ` · ${room.block}` : ''} · {t('dormitory.rooms.occupancy', { occupied: room.occupied, beds: room.bedCount })}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Tag tone={GENDER_TONES[room.gender]}>{t(`dormitory.roomGender.${room.gender}`)}</Tag>
                    {canManage && <Button size="sm" variant="ghost" icon="pencil" aria-label={t('dormitory.rooms.editRoom', { number: room.number })} onClick={() => setEditing(room)} />}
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
                            <span className="text-ink-muted">{t('dormitory.rooms.vacant')}</span>
                          )}
                        </span>
                        {bed.current && <span className="block truncate text-xs text-ink-muted">{t('dormitory.rooms.checkOut', { date: formatDay(bed.current.checkOut) })}</span>}
                        {!bed.current && bed.next && <span className="block truncate text-xs text-ink-muted">{t('dormitory.rooms.next', { name: bed.next.name, date: formatDay(bed.next.checkIn) })}</span>}
                      </span>
                      {canManage && !bed.current && !bed.next && room.beds.length > 1 && (
                        <Button size="sm" variant="ghost" icon="trash" aria-label={t('dormitory.rooms.removeBedLabel', { bed: bed.number })} onClick={() => setRemoving({ room, bed })} />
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
            <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>{t('dormitory.common.showMore')}</Button>
          </div>
        )}
      </div>
      {editing && <RoomDialog room={editing.id ? editing : null} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={Boolean(removing)}
        title={t('dormitory.rooms.removeBedTitle')}
        message={removing ? t('dormitory.rooms.removeBedMessage', { bed: removing.bed.number }) : ''}
        confirmLabel={t('dormitory.common.remove')}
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
  const t = useT();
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
    onSuccess: (saved) => done(room ? t('dormitory.rooms.saved', { number: saved.number }) : t('dormitory.rooms.created', { number: saved.number, beds: saved.bedCount })),
    onError: fail,
  });
  const addBeds = useMutation({
    mutationFn: () => apiPost(`/dormitory/rooms/${room.id}/beds`, { count: addCount, expectedUpdatedAt: room.updatedAt }),
    onSuccess: (saved) => done(t('dormitory.rooms.bedsAdded', { number: saved.number, beds: saved.bedCount })),
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/dormitory/rooms/${room.id}`),
    onSuccess: () => done(t('dormitory.rooms.deleted', { number: room.number })),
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
      title={room ? t('dormitory.rooms.roomNumber', { number: room.number }) : t('dormitory.rooms.create')}
      footer={
        <div className="flex flex-wrap justify-between gap-2">
          {room ? <Button variant="dangerSoft" icon="trash" onClick={() => setDeleting(true)}>{t('dormitory.rooms.delete')}</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form="dorm-room-form" icon="check" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
          </div>
        </div>
      }
    >
      <form id="dorm-room-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Input label={t('dormitory.rooms.number')} value={form.number} onChange={(event) => set('number', event.target.value)} error={errors.number} required />
        <Input label={t('dormitory.rooms.floor')} type="number" value={form.floor} onChange={(event) => set('floor', event.target.value)} error={errors.floor} />
        <Input label={t('dormitory.rooms.block')} value={form.block} onChange={(event) => set('block', event.target.value)} error={errors.block} placeholder={t('dormitory.rooms.blockPlaceholder')} />
        <Select label={t('dormitory.rooms.room')} value={form.gender} onChange={(event) => set('gender', event.target.value)} options={genderOptions(t)} error={errors.gender} />
        {!room && (
          <>
            <Select
              label={t('dormitory.rooms.bedType')}
              value={form.roomTypeId}
              onChange={(event) => set('roomTypeId', event.target.value)}
              options={[{ value: '', label: types.isPending ? t('common.loading') : t('dormitory.common.choose') }, ...types.options]}
              error={errors.roomTypeId}
            />
            <Input label={t('dormitory.rooms.bedCount')} type="number" min={1} max={DORM_MAX_BEDS_PER_ROOM} value={form.bedCount} onChange={(event) => set('bedCount', event.target.value)} error={errors.bedCount} />
          </>
        )}
        <Input label={t('dormitory.common.note')} value={form.notes} onChange={(event) => set('notes', event.target.value)} error={errors.notes} className="sm:col-span-2" />
      </form>
      {room && room.bedCount < DORM_MAX_BEDS_PER_ROOM && (
        <div className="mt-6 flex items-end gap-3 border-t border-line pt-5">
          <Input label={t('dormitory.rooms.addBeds')} type="number" min={1} max={DORM_MAX_BEDS_PER_ROOM - room.bedCount} value={addCount} onChange={(event) => setAddCount(event.target.value)} error={errors.count} className="w-32" />
          <Button variant="outline" icon="plus" disabled={addBeds.isPending} onClick={() => addBeds.mutate()}>{t('dormitory.rooms.add')}</Button>
        </div>
      )}
      {room && (
        <ConfirmDialog
          open={deleting}
          title={t('dormitory.rooms.deleteTitle', { number: room.number })}
          message={t('dormitory.rooms.deleteMessage')}
          confirmLabel={t('dormitory.common.delete')}
          isPending={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate()}
          onClose={() => setDeleting(false)}
        />
      )}
    </Modal>
  );
}
