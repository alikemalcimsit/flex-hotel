import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MAX_ALERT_MESSAGE_LENGTH, MAX_RESERVATION_ALERTS, RESERVATION_ALERT_STAGES, reservationAlertSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Spinner, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MultiChips } from '../../components/MultiChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPatch, apiPost } from '../../lib/api.js';
import { reservationKeys } from '../../lib/reservations.js';
import { alertStageLabel } from '../../lib/stayProfile.js';
import { formatDateTime } from '../../lib/timeFormat.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useStayAttention } from './StayAttention.jsx';

/**
 * Rezervasyon kartındaki uyarılar (paket A): personel "girişte şunu sor", "çıkışta minibarı kontrol et" gibi notu yazar
 * ve hangi anda ekrana çıkacağını seçer. İşi biten uyarı kapatılır, geçmişte kalır.
 *
 * @param {{ reservationId: string, canManage: boolean, timeZone: string }} props
 */
export function ReservationAlertsCard({ reservationId, canManage, timeZone }) {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useStayAttention(reservationId);
  /** `{ alert }` düzenleme, `{ alert: null }` yeni uyarı */
  const [editing, setEditing] = useState(null);
  const [closing, setClosing] = useState(null);
  const alerts = query.data?.alerts ?? [];

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: reservationKeys.attention(reservationId) });
    queryClient.invalidateQueries({ queryKey: reservationKeys.detail(reservationId) });
    queryClient.invalidateQueries({ queryKey: reservationKeys.history(reservationId) });
    queryClient.invalidateQueries({ queryKey: reservationKeys.lists });
  };
  const close = useMutation({
    mutationFn: (alert) => apiPost(`/reservations/${reservationId}/alerts/${alert.id}/close`),
    onSuccess: () => {
      toastSuccess(t('stay.alerts.closed'));
      setClosing(null);
      refresh();
    },
    onError: (error) => {
      setClosing(null);
      toastError(error.message);
      refresh();
    },
  });

  return (
    <Card
      title={t('stay.alerts.title')}
      description={t('stay.alerts.description')}
      actions={
        canManage && query.data && alerts.length < MAX_RESERVATION_ALERTS ? (
          <Button size="sm" variant="outline" icon="plus" onClick={() => setEditing({ alert: null })}>{t('stay.alerts.add')}</Button>
        ) : null
      }
    >
      {query.isPending && <Spinner className="py-4" />}
      {query.isError && (
        <Alert tone="danger" title={t('stay.alerts.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      )}
      {query.data && alerts.length === 0 && <p className="text-sm text-ink-muted">{t('stay.alerts.empty')}</p>}
      {alerts.length > 0 && (
        <ul className="flex flex-col divide-y divide-line">
          {alerts.map((alert) => (
            <li key={alert.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-60">
                <p className="whitespace-pre-wrap break-words text-sm font-semibold text-ink">{alert.message}</p>
                <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {alert.stages.map((stage) => <Badge key={stage} tone="warning" dot={false}>{alertStageLabel(stage)}</Badge>)}
                  <span className="text-xs text-ink-muted">{t('stay.alerts.by', { name: alert.createdBy, at: formatDateTime(alert.createdAt, timeZone) })}</span>
                </span>
              </div>
              {canManage && (
                <span className="flex gap-2">
                  <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEditing({ alert })}>{t('stay.alerts.edit')}</Button>
                  <Button size="sm" variant="outline" icon="check" onClick={() => setClosing(alert)}>{t('stay.alerts.close')}</Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <AlertForm
          reservationId={reservationId}
          alert={editing.alert}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(closing)}
        title={t('stay.alerts.closeTitle')}
        message={closing ? t('stay.alerts.closeMessage', { message: closing.message }) : ''}
        confirmLabel={t('stay.alerts.close')}
        confirmVariant="primary"
        confirmIcon="check"
        isPending={close.isPending}
        onConfirm={() => close.mutate(closing)}
        onClose={() => setClosing(null)}
      />
    </Card>
  );
}

/** @param {{ reservationId: string, alert: any | null, onClose: () => void, onSaved: () => void }} props */
function AlertForm({ reservationId, alert, onClose, onSaved }) {
  const t = useT();
  const [message, setMessage] = useState(alert?.message ?? '');
  const [stages, setStages] = useState(alert?.stages ?? []);
  const [errors, setErrors] = useState({});
  const save = useMutation({
    mutationFn: (body) => (alert ? apiPatch(`/reservations/${reservationId}/alerts/${alert.id}`, body) : apiPost(`/reservations/${reservationId}/alerts`, body)),
    onSuccess: () => {
      toastSuccess(t('stay.alerts.saved'));
      onSaved();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      else toastError(error.message);
      // Bu arada başkası kapattıysa liste tazelenir.
      if (error.code === 'ALERT_CLOSED') onSaved();
    },
  });
  const busy = save.isPending;

  function submit(event) {
    event.preventDefault();
    const result = validateWith(reservationAlertSchema, { message, stages });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    save.mutate(result.data);
  }

  return (
    <Modal
      open
      size="md"
      title={alert ? t('stay.alerts.editTitle') : t('stay.alerts.addTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="reservation-alert-form" icon="check" disabled={busy}>{busy ? t('common.saving') : t('common.save')}</Button>
        </>
      }
    >
      <form id="reservation-alert-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Textarea label={t('stay.alerts.message')} rows={3} maxLength={MAX_ALERT_MESSAGE_LENGTH} value={message} onChange={(event) => setMessage(event.target.value)} placeholder={t('stay.alerts.messagePlaceholder')} error={errors.message} disabled={busy} />
        <MultiChips label={t('stay.alerts.stages')} options={RESERVATION_ALERT_STAGES.map((stage) => ({ value: stage, label: alertStageLabel(stage) }))} values={stages} onChange={setStages} disabled={busy} error={errors.stages} />
      </form>
    </Modal>
  );
}
