import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { EXPORT_APPROVAL_HOURS, EXPORT_REASON_LENGTH, exportApprovalRequestSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Textarea } from '@hotelos/ui';
import { useT } from '../i18n/index.jsx';
import { apiPost } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { validateWith } from '../lib/validate.js';
import { useAuthStore } from '../store/auth.js';
import { closeExportApproval, useExportApprovalStore } from '../store/exportApproval.js';
import { toastError, toastSuccess } from '../store/toast.js';
import { Modal } from './Modal.jsx';

/** Dosya indirmek için ikinci yetkilinin onayını isteme penceresi (modül 71); uygulamanın kökünde bir kez durur. */
export function ExportApprovalHost() {
  const file = useExportApprovalStore((s) => s.file);
  const isSignedIn = useAuthStore((s) => Boolean(s.user));
  return file && isSignedIn ? <ExportApprovalDialog key={`${file.kind}:${file.resourceId}`} file={file} /> : null;
}

/** @param {{ file: import('../store/exportApproval.js').PendingExport }} props */
function ExportApprovalDialog({ file }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const send = useMutation({
    mutationFn: (values) => apiPost('/security/export-approvals', values),
    onSuccess: (result) => {
      closeExportApproval();
      toastSuccess(t(result.status === 'GRANTED' ? 'components.exportApproval.alreadyGranted' : 'components.exportApproval.sent'));
    },
    onError: (error) => {
      if (Object.keys(error.fields ?? {}).length > 0) return setErrors(error.fields);
      toastError(error.message);
      if (error.code === 'EXPORT_APPROVAL_OFF') closeExportApproval();
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    if (send.isPending) return;
    const result = validateWith(exportApprovalRequestSchema, { kind: file.kind, resourceId: file.resourceId, reason });
    setErrors(result.ok ? {} : result.errors);
    if (result.ok) send.mutate(result.data);
  }

  const waiting = Boolean(file.requestedAt);
  return (
    <Modal
      open
      size="sm"
      title={t(waiting ? 'components.exportApproval.waitingTitle' : 'components.exportApproval.title')}
      onClose={() => {
        if (!send.isPending) closeExportApproval();
      }}
      footer={
        waiting ? (
          <Button type="button" onClick={closeExportApproval}>
            {t('common.close')}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={closeExportApproval} disabled={send.isPending}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="export-approval-form" icon="send" disabled={send.isPending}>
              {send.isPending ? t('components.exportApproval.sending') : t('components.exportApproval.submit')}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="font-bold text-ink">{file.label}</p>
        {waiting ? (
          <Alert tone="info">{t('components.exportApproval.waiting', { date: formatDateTime(file.requestedAt) })}</Alert>
        ) : (
          <form id="export-approval-form" onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
            <p className="leading-relaxed text-ink-soft">{t('components.exportApproval.hint', { hours: EXPORT_APPROVAL_HOURS })}</p>
            <Textarea
              label={t('components.exportApproval.reason')}
              name="reason"
              rows={3}
              maxLength={EXPORT_REASON_LENGTH.max}
              placeholder={t('components.exportApproval.reasonPlaceholder')}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setErrors({});
              }}
              error={errors.reason}
            />
          </form>
        )}
      </div>
    </Modal>
  );
}
