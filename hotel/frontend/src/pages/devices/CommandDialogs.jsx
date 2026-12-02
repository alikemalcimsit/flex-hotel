import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEVICE_ACTION_LABELS, DEVICE_COMMAND_STATUS_LABELS, MAX_DEVICE_NOTE_LENGTH, deviceManualSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Spinner, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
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
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const mutation = useMutation({
    mutationFn: (body) => apiPost(`/devices/commands/${command.id}/${kind}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess(kind === 'manual' ? 'Elle yapıldı olarak işaretlendi' : 'Komut iptal edildi');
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
  const title = `${kind === 'manual' ? 'Elle yapıldı' : 'İptal'}: ${DEVICE_ACTION_LABELS[command.action] ?? command.action} (oda ${commandRoomText(command)})`;
  return (
    <Modal
      open
      title={title}
      onClose={mutation.isPending ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Vazgeç
          </Button>
          <Button type="submit" form="device-note-form" icon="check" disabled={mutation.isPending}>
            {mutation.isPending ? 'Kaydediliyor…' : kind === 'manual' ? 'İşaretle' : 'İptal et'}
          </Button>
        </>
      }
    >
      {mutation.isError && (
        <Alert tone="danger" title="Yapılmadı" className="mb-4">
          {mutation.error.message}
        </Alert>
      )}
      <form id="device-note-form" noValidate onSubmit={submit} className="flex flex-col gap-3">
        <Textarea
          label={kind === 'manual' ? 'Nasıl yapıldı' : 'Neden gerek kalmadı'}
          name="device-note"
          rows={3}
          maxLength={MAX_DEVICE_NOTE_LENGTH}
          placeholder={kind === 'manual' ? 'ör. Kart kilit sisteminin programından elle kodlandı' : 'ör. Misafir kart istemedi'}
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
  const query = useQuery({ queryKey: deviceKeys.command(commandId), queryFn: () => api(`/devices/commands/${commandId}`) });
  const command = query.data?.command;
  return (
    <Modal open size="lg" title={command ? `${DEVICE_ACTION_LABELS[command.action] ?? command.action} · oda ${commandRoomText(command)}` : 'Komut'} onClose={onClose} footer={<Button variant="outline" onClick={onClose}>Kapat</Button>}>
      {query.isPending && <Spinner label="Yükleniyor…" className="py-6" />}
      {query.isError && <Alert tone="danger" title="Yüklenemedi">{query.error.message}</Alert>}
      {command && (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={commandTone(command.status)}>{DEVICE_COMMAND_STATUS_LABELS[command.status]}</Badge>
            <span className="text-ink-soft">{command.deviceName}</span>
            {command.confirmationCode && <span className="font-mono text-xs">{command.confirmationCode}</span>}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            {command.guestName && (<><dt className="text-ink-muted">Misafir</dt><dd>{command.guestName}</dd></>)}
            {command.keyCount && (<><dt className="text-ink-muted">Kart</dt><dd>{command.keyCount}{command.encoderCode ? ` · kodlayıcı ${command.encoderCode}` : ''}</dd></>)}
            {command.at && (<><dt className="text-ink-muted">Zaman</dt><dd>{command.at.replace('T', ' ')}</dd></>)}
            <dt className="text-ink-muted">Deneme</dt>
            <dd>{command.attempts}{command.nextAttemptAt && command.status === 'PENDING' ? ` · sıradaki ${formatDateTime(command.nextAttemptAt)}` : ''}</dd>
            <dt className="text-ink-muted">İsteyen</dt>
            <dd>{command.requestedBy}</dd>
          </dl>
          {command.errorMessage && <Alert tone="danger" title={`Hata${command.errorCode ? ` (${command.errorCode})` : ''}`}>{command.errorMessage}</Alert>}
          {command.result?.message && <Alert tone="success" title="Cihazın cevabı">{command.result.message}</Alert>}
          <ol className="flex flex-col gap-2 border-l border-line pl-4">
            {query.data.logs.map((log) => (
              <li key={log.id} className="text-xs">
                <span className="font-semibold text-ink">{formatDateTime(log.createdAt)}</span>
                {log.toState && <span className="text-ink-muted"> · {DEVICE_COMMAND_STATUS_LABELS[log.toState] ?? log.toState}</span>}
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
