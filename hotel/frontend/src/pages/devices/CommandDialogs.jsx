import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_DEVICE_NOTE_LENGTH, deviceManualSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Spinner, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { commandRoomText, commandTone, deviceKeys } from '../../lib/devices.js';
import { formatDateTime } from '../../lib/format.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

/**
 * "Elle yapıldı" / "İptal" (modül 62, `devices.operate`): not zorunlu. Elle yapılan komut bir daha gönderilmez; bağlı görev
 * kapanır. İptal "gerek kalmadı" demektir (ör. misafir kartı istemedi).
 * @param {{ kind: 'manual' | 'cancel', command: any, onClose: () => void }} props
 */
export function CommandNoteDialog({ kind, command, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const mutation = useMutation({
    mutationFn: (body) => apiPost(`/devices/commands/${command.id}/${kind}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess(kind === 'manual' ? t('devices.commands.manualSaved') : t('devices.commands.cancelled'));
      onClose();
    },
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(deviceManualSchema, { note });
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    mutation.mutate(checked.data);
  }
  const title = t('devices.commands.noteTitle', {
    kind: kind === 'manual' ? t('devices.commands.manual') : t('devices.commands.cancel'),
    action: t(`devices.action.${command.action}`, command.action),
    room: commandRoomText(command),
  });
  return (
    <Modal
      open
      title={title}
      onClose={mutation.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="device-note-form" icon="check" disabled={mutation.isPending}>
            {mutation.isPending ? t('common.saving') : kind === 'manual' ? t('devices.commands.mark') : t('devices.common.revoke')}
          </Button>
        </>
      }
    >
      {mutation.isError && (
        <Alert tone="danger" title={t('devices.common.notDone')} className="mb-4">
          {mutation.error.message}
        </Alert>
      )}
      <form id="device-note-form" noValidate onSubmit={submit} className="flex flex-col gap-3">
        <Textarea
          label={kind === 'manual' ? t('devices.commands.manualNote') : t('devices.commands.cancelNote')}
          name="device-note"
          rows={3}
          maxLength={MAX_DEVICE_NOTE_LENGTH}
          placeholder={kind === 'manual' ? t('devices.commands.manualPlaceholder') : t('devices.commands.cancelPlaceholder')}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          error={errors.note}
        />
      </form>
    </Modal>
  );
}

/** Komut ayrıntısı: yük özeti, sonuç ve durum geçmişi. @param {{ commandId: string, onClose: () => void }} props */
export function CommandDetailDialog({ commandId, onClose }) {
  const t = useT();
  const query = useQuery({ queryKey: deviceKeys.command(commandId), queryFn: () => api(`/devices/commands/${commandId}`) });
  const command = query.data?.command;
  return (
    <Modal
      open
      size="lg"
      title={command ? t('devices.commands.detailTitle', { action: t(`devices.action.${command.action}`, command.action), room: commandRoomText(command) }) : t('devices.commands.command')}
      onClose={onClose}
      footer={<Button variant="outline" onClick={onClose}>{t('common.close')}</Button>}
    >
      {query.isPending && <Spinner label={t('common.loading')} className="py-6" />}
      {query.isError && <Alert tone="danger" title={t('devices.commands.loadFailed')}>{query.error.message}</Alert>}
      {command && (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={commandTone(command.status)}>{t(`devices.commandStatus.${command.status}`, command.status)}</Badge>
            <span className="text-ink-soft">{command.deviceName}</span>
            {command.confirmationCode && <span className="font-mono text-xs">{command.confirmationCode}</span>}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            {command.guestName && (<><dt className="text-ink-muted">{t('devices.commands.guest')}</dt><dd>{command.guestName}</dd></>)}
            {command.keyCount && (<><dt className="text-ink-muted">{t('devices.commands.key')}</dt><dd>{command.keyCount}{command.encoderCode ? t('devices.commands.encoderSuffix', { code: command.encoderCode }) : ''}</dd></>)}
            {command.at && (<><dt className="text-ink-muted">{t('devices.common.time')}</dt><dd>{command.at.replace('T', ' ')}</dd></>)}
            <dt className="text-ink-muted">{t('devices.common.attempts')}</dt>
            <dd>{command.attempts}{command.nextAttemptAt && command.status === 'PENDING' ? t('devices.commands.nextSuffix', { time: formatDateTime(command.nextAttemptAt) }) : ''}</dd>
            <dt className="text-ink-muted">{t('devices.commands.requestedBy')}</dt>
            <dd>{command.requestedBy}</dd>
          </dl>
          {command.errorMessage && <Alert tone="danger" title={command.errorCode ? t('devices.commands.errorWithCode', { code: command.errorCode }) : t('devices.commands.error')}>{command.errorMessage}</Alert>}
          {command.result?.message && <Alert tone="success" title={t('devices.commands.deviceReply')}>{command.result.message}</Alert>}
          <ol className="flex flex-col gap-2 border-l border-line pl-4">
            {query.data.logs.map((log) => (
              <li key={log.id} className="text-xs">
                <span className="font-semibold text-ink">{formatDateTime(log.createdAt)}</span>
                {log.toState && <span className="text-ink-muted"> · {t(`devices.commandStatus.${log.toState}`, log.toState)}</span>}
                <span className="block text-ink-soft">{log.message}</span>
                <span className="block text-ink-muted">{log.actor}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}
