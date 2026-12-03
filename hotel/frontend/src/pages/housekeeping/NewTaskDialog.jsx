import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { HOUSEKEEPING_MANUAL_TYPES, HOUSEKEEPING_PRIORITIES } from '@hotelos/hotel-contracts';
import { Button, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { RoomPicker } from '../../components/RoomPicker.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { priorityLabel, taskTypeLabel } from '../../lib/housekeeping.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Elle görev açma (kat şefi). Çıkış ve sabah görevleri otomatik düşer; bu
 * form ara temizlik, detaylı temizlik gibi plan dışı işler içindir. Misafir
 * isteği görevi elle açılmaz — istekten doğar (modül 7).
 */
export function NewTaskDialog({ onClose, onDone }) {
  const t = useT();
  const [roomId, setRoomId] = useState('');
  const [type, setType] = useState('STAYOVER');
  const [priority, setPriority] = useState('3');
  const [assignedToId, setAssignedToId] = useState('');
  const [notes, setNotes] = useState('');

  const staff = useQuery({
    queryKey: ['housekeeping', 'staff'],
    queryFn: () => api('/housekeeping/staff'),
  });

  const mutation = useMutation({
    mutationFn: () =>
      apiPost('/housekeeping/tasks', {
        roomId,
        type,
        priority: Number(priority),
        assignedToId: assignedToId || null,
        notes: notes.trim() || null,
      }),
    onSuccess: (task) => {
      toastSuccess(t('housekeeping.newTask.created', { room: task.room?.number ?? '' }));
      onDone();
      onClose();
    },
    onError: (error) => toastError(error.message),
  });

  return (
    <Modal
      open
      title={t('housekeeping.newTask.title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button icon="plus" disabled={mutation.isPending || !roomId} onClick={() => mutation.mutate()}>
            {mutation.isPending ? t('housekeeping.newTask.creating') : t('housekeeping.newTask.submit')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <RoomPicker label={t('housekeeping.room')} value={roomId} onChange={setRoomId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label={t('housekeeping.newTask.type')}
            value={type}
            onChange={(event) => setType(event.target.value)}
            options={HOUSEKEEPING_MANUAL_TYPES.map((value) => ({ value, label: taskTypeLabel(value) }))}
          />
          <Select
            label={t('housekeeping.priorityLabel')}
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
            options={HOUSEKEEPING_PRIORITIES.map((value) => ({ value: String(value), label: priorityLabel(value) }))}
          />
        </div>
        <Select
          label={t('housekeeping.newTask.staffOptional')}
          value={assignedToId}
          onChange={(event) => setAssignedToId(event.target.value)}
          options={[
            { value: '', label: t('housekeeping.newTask.assignLater') },
            ...(staff.data ?? []).map((user) => ({
              value: user.id,
              label: t('housekeeping.staffOption', { name: user.name, count: user.openTasks }),
            })),
          ]}
        />
        <Textarea
          label={t('housekeeping.newTask.noteOptional')}
          placeholder={t('housekeeping.newTask.notePlaceholder')}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </div>
    </Modal>
  );
}
