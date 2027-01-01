import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { OFFLINE_ACTION } from '@hotelos/hotel-contracts';
import { apiPatch } from '../../lib/api.js';
import { taskActions } from '../../lib/housekeeping.js';
import { doWork } from '../../lib/offline/workQueue.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Görev satırı işlemleri ve küçük diyaloglar: başlat, bitir, sorun bildir,
 * iptal. Sürüm (`expectedUpdatedAt`) her istekte gider; başka panel aynı
 * görevi değiştirdiyse sunucu 409 döner ve liste tazelenir.
 */

/** @param {{ task: object, onDone: () => void, onCancel: () => void }} props */
export function TaskRowActions({ task, onDone, onCancel }) {
  const t = useT();
  const can = useCan();
  const queryClient = useQueryClient();
  const [issueOpen, setIssueOpen] = useState(false);
  const actions = taskActions(task);

  const mutation = useMutation({
    mutationFn: ({ action }) => apiPatch(`/housekeeping/tasks/${task.id}/${action}`, { expectedUpdatedAt: task.updatedAt }),
    onSuccess: (_, { label }) => {
      toastSuccess(label);
      onDone();
    },
    onError: (error) => {
      toastError(error.message);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: ['housekeeping'] });
    },
  });

  if (!can(PERMISSIONS.HOUSEKEEPING_OPERATE) && !can(PERMISSIONS.HOUSEKEEPING_MANAGE)) return null;

  return (
    <span className="flex items-center justify-end gap-1.5">
      {can(PERMISSIONS.HOUSEKEEPING_OPERATE) && actions.canStart && (
        <Button
          size="sm"
          variant="outline"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate({ action: 'start', label: t('housekeeping.actions.started', { room: task.room?.number ?? '' }) })}
        >
          {t('housekeeping.actions.start')}
        </Button>
      )}
      {can(PERMISSIONS.HOUSEKEEPING_OPERATE) && actions.canComplete && (
        <Button
          size="sm"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate({ action: 'complete', label: t('housekeeping.actions.completed', { room: task.room?.number ?? '' }) })}
        >
          {t('housekeeping.actions.complete')}
        </Button>
      )}
      {can(PERMISSIONS.HOUSEKEEPING_OPERATE) && actions.canReportIssue && (
        <Button size="sm" variant="outline" icon="alertTriangle" onClick={() => setIssueOpen(true)}>
          {t('housekeeping.actions.issue')}
        </Button>
      )}
      {can(PERMISSIONS.HOUSEKEEPING_MANAGE) && actions.canCancel && (
        <Button size="sm" variant="outline" icon="trash" onClick={onCancel}>
          {t('housekeeping.actions.cancel')}
        </Button>
      )}
      {issueOpen && (
        <ReportIssueDialog
          task={task}
          onClose={() => setIssueOpen(false)}
          onDone={() => {
            setIssueOpen(false);
            onDone();
          }}
        />
      )}
    </span>
  );
}

/** Bağlantı yokken de bildirilir: iş cihazda bekler (modül 73). @param {{ task: object, onClose: () => void, onDone: () => void }} props */
export function ReportIssueDialog({ task, onClose, onDone }) {
  const t = useT();
  const [note, setNote] = useState('');

  const mutation = useMutation({
    mutationFn: () => doWork(OFFLINE_ACTION.HOUSEKEEPING_ISSUE, { entityId: task.id, title: task.room?.number ?? '', body: { expectedUpdatedAt: task.updatedAt, note: note.trim() } }),
    onSuccess: ({ isQueued }) => {
      toastSuccess(t(isQueued ? 'components.work.savedForLater' : 'housekeeping.issue.reported'));
      onDone();
    },
    onError: (error) => toastError(error.message),
  });

  return (
    <Modal
      open
      title={t('housekeeping.issue.title', { room: task.room?.number ?? '' })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            icon="alertTriangle"
            disabled={mutation.isPending || note.trim().length === 0}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? t('housekeeping.issue.sending') : t('housekeeping.issue.submit')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">
          {t('housekeeping.issue.hint')}
        </p>
        <Textarea
          label={t('housekeeping.issue.label')}
          placeholder={t('housekeeping.issue.placeholder')}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
    </Modal>
  );
}

/** @param {{ task: object, onClose: () => void, onDone: () => void }} props */
export function CancelTaskDialog({ task, onClose, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');

  const mutation = useMutation({
    mutationFn: () => apiPatch(`/housekeeping/tasks/${task.id}/cancel`, { expectedUpdatedAt: task.updatedAt, reason: reason.trim() }),
    onSuccess: () => {
      toastSuccess(t('housekeeping.cancel.done'));
      onDone();
    },
    onError: (error) => toastError(error.message),
  });

  return (
    <Modal
      open
      title={t('housekeeping.cancel.title', { room: task.room?.number ?? '' })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button icon="trash" disabled={mutation.isPending || reason.trim().length === 0} onClick={() => mutation.mutate()}>
            {mutation.isPending ? t('housekeeping.cancel.cancelling') : t('housekeeping.cancel.submit')}
          </Button>
        </>
      }
    >
      <Textarea
        label={t('housekeeping.cancel.reason')}
        placeholder={t('housekeeping.cancel.placeholder')}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </Modal>
  );
}
