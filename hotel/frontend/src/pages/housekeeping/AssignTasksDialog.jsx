import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Select, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Toplu atama (kat şefi sabah dağıtımı): işaretli görevler tek görevliye
 * verilir ya da atama kaldırılır (görev havuza döner). Listedeki açık görev
 * yükü şefin dengeli dağıtmasına yardım eder.
 */
export function AssignTasksDialog({ taskIds, onClose, onDone }) {
  const t = useT();
  const [assignedToId, setAssignedToId] = useState('');

  const staff = useQuery({
    queryKey: ['housekeeping', 'staff'],
    queryFn: () => api('/housekeeping/staff'),
  });

  const mutation = useMutation({
    mutationFn: () => apiPost('/housekeeping/tasks/assign', { taskIds, assignedToId: assignedToId || null }),
    onSuccess: () => {
      toastSuccess(
        assignedToId ? t('housekeeping.assign.assigned', { count: taskIds.length }) : t('housekeeping.assign.unassigned', { count: taskIds.length }),
      );
      onDone();
    },
    onError: (error) => toastError(error.message),
  });

  return (
    <Modal
      open
      title={t('housekeeping.assign.title', { count: taskIds.length })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button icon="users" disabled={mutation.isPending || staff.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? t('housekeeping.assign.assigning') : assignedToId ? t('housekeeping.assign.assign') : t('housekeeping.assign.unassign')}
          </Button>
        </>
      }
    >
      {staff.isPending ? (
        <Spinner className="py-4" />
      ) : (
        <div className="flex flex-col gap-3">
          <Select
            label={t('housekeeping.assign.staff')}
            value={assignedToId}
            onChange={(event) => setAssignedToId(event.target.value)}
            options={[
              { value: '', label: t('housekeeping.assign.unassignOption') },
              ...(staff.data ?? []).map((user) => ({
                value: user.id,
                label: t('housekeeping.staffOption', { name: user.name, count: user.openTasks }),
              })),
            ]}
          />
          {(staff.data ?? []).length === 0 && (
            <p className="text-sm text-ink-muted">
              {t('housekeeping.assign.noStaff')}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
