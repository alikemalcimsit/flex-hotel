import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  API_BOOKING_STATUSES,
  API_RATE_LIMIT_DEFAULT,
  API_RATE_LIMIT_MAX,
  API_RATE_LIMIT_MIN,
  MAX_API_CLIENT_DESCRIPTION_LENGTH,
  MAX_API_CLIENT_NAME_LENGTH,
  apiClientCreateSchema,
  apiClientUpdateSchema,
} from '@hotelos/hotel-contracts';
import { Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPatch, apiPost } from '../../lib/api.js';
import { integrationKeys } from '../../lib/integrations.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';


/**
 * Uygulama aç / düzenle. Ad otelde tekil; hız sınırı uygulamanın bütün anahtarlarının toplamıdır; API'den açılan
 * rezervasyon opsiyonlu (resepsiyon kesinleştirir) ya da kesin açılır.
 *
 * @param {{ client?: any, onClose: () => void }} props
 */
export function ApiClientDialog({ client, onClose }) {
  const t = useT();
  const bookingOptions = API_BOOKING_STATUSES.map((value) => ({ value, label: t(`integrations.booking.${value}`) }));
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const editing = Boolean(client);
  const [values, setValues] = useState({
    name: client?.name ?? '',
    description: client?.description ?? '',
    contactEmail: client?.contactEmail ?? '',
    rateLimitPerMinute: String(client?.rateLimitPerMinute ?? API_RATE_LIMIT_DEFAULT),
    bookingStatus: client?.bookingStatus ?? 'PENDING',
  });
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const save = useMutation({
    mutationFn: (payload) => (editing ? apiPatch(`/integrations/clients/${client.id}`, payload) : apiPost('/integrations/clients', payload)),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: integrationKeys.all });
      if (editing) {
        queryClient.setQueryData(integrationKeys.client(saved.id), saved);
        toastSuccess(t('integrations.clientDialog.saved'));
        onClose();
      } else {
        toastSuccess(t('integrations.clientDialog.created'));
        navigate(`/entegrasyonlar/uygulamalar/${saved.id}`);
      }
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      else if (error.code === 'DUPLICATE') setErrors({ name: error.message });
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: integrationKeys.all });
      toastError(error.code === 'STALE_WRITE' ? t('integrations.clientDialog.stale') : error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const payload = { ...values, ...(editing ? { expectedUpdatedAt: client.updatedAt } : {}) };
    const checked = validateWith(editing ? apiClientUpdateSchema : apiClientCreateSchema, payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    save.mutate(payload);
  }

  const busy = save.isPending;
  return (
    <Modal
      open
      title={editing ? t('integrations.clientDialog.editTitle') : t('integrations.clientDialog.newTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="api-client-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : editing ? t('common.save') : t('integrations.clientDialog.create')}
          </Button>
        </>
      }
    >
      <form id="api-client-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Input label={t('integrations.clientDialog.name')} name="client-name" value={values.name} onChange={set('name')} error={errors.name} maxLength={MAX_API_CLIENT_NAME_LENGTH} placeholder={t('integrations.clientDialog.namePlaceholder')} disabled={busy} required />
        <Textarea label={t('integrations.clientDialog.description')} name="client-description" value={values.description} onChange={set('description')} error={errors.description} maxLength={MAX_API_CLIENT_DESCRIPTION_LENGTH} rows={2} placeholder={t('integrations.clientDialog.descriptionPlaceholder')} disabled={busy} />
        <Input label={t('integrations.clientDialog.email')} name="client-email" type="email" value={values.contactEmail} onChange={set('contactEmail')} error={errors.contactEmail} placeholder="entegrasyon@firma.com" disabled={busy} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label={t('integrations.clientDialog.rate')}
            name="client-rate"
            inputMode="numeric"
            value={values.rateLimitPerMinute}
            onChange={set('rateLimitPerMinute')}
            error={errors.rateLimitPerMinute}
            disabled={busy}
          />
          <Select label={t('integrations.clientDialog.booking')} name="client-booking" value={values.bookingStatus} onChange={set('bookingStatus')} options={bookingOptions} error={errors.bookingStatus} disabled={busy} />
        </div>
        <p className="-mt-2 text-xs text-ink-muted">
          {t('integrations.clientDialog.hint', { min: API_RATE_LIMIT_MIN, max: API_RATE_LIMIT_MAX })}
        </p>
      </form>
    </Modal>
  );
}
