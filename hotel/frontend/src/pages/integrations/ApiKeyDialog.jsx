import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { API_KEY_EXPIRY_DAYS, API_SCOPES, MAX_API_KEY_NAME_LENGTH, apiKeyCreateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { toggleScope } from '../../lib/apiScopes.js';
import { integrationKeys } from '../../lib/integrations.js';
import { validateWith } from '../../lib/validate.js';
import { toastError } from '../../store/toast.js';
import { SecretReveal } from './SecretReveal.jsx';


/**
 * Yeni API anahtarı: ad, kapsamlar, süre. Oluşunca anahtar bir kez gösterilir.
 * @param {{ client: any, onClose: () => void }} props
 */
export function ApiKeyDialog({ client, onClose }) {
  const t = useT();
  const expiryOptions = [
    { value: '', label: t('integrations.key.noExpiry') },
    ...API_KEY_EXPIRY_DAYS.map((days) => ({ value: String(days), label: t('integrations.key.days', { days }) })),
  ];
  const queryClient = useQueryClient();
  const [values, setValues] = useState({ name: '', scopes: ['availability:read', 'reservations:read'], expiresInDays: '' });
  const [errors, setErrors] = useState({});
  const [token, setToken] = useState(null);

  const create = useMutation({
    mutationFn: (payload) => apiPost(`/integrations/clients/${client.id}/keys`, payload),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: integrationKeys.all });
      setToken(result.token);
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const payload = { name: values.name, scopes: values.scopes, expiresInDays: values.expiresInDays ? Number(values.expiresInDays) : null };
    const checked = validateWith(apiKeyCreateSchema, payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    create.mutate(payload);
  }

  if (token) {
    return (
      <SecretReveal
        title={t('integrations.key.createdTitle')}
        label={t('integrations.key.label')}
        value={token}
        hint={t('integrations.key.createdHint')}
        onClose={onClose}
      />
    );
  }

  const busy = create.isPending;
  return (
    <Modal
      open
      title={t('integrations.key.title', { client: client.name })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="api-key-form" icon="key" disabled={busy}>
            {busy ? t('integrations.key.creating') : t('integrations.key.create')}
          </Button>
        </>
      }
    >
      <form id="api-key-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Input
          label={t('integrations.key.name')}
          name="key-name"
          value={values.name}
          onChange={(event) => setValues((current) => ({ ...current, name: event.target.value }))}
          error={errors.name}
          maxLength={MAX_API_KEY_NAME_LENGTH}
          placeholder={t('integrations.key.namePlaceholder')}
          disabled={busy}
          required
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('integrations.key.scopes')}</legend>
          {API_SCOPES.map((scope) => (
            <Checkbox
              key={scope}
              name={`scope-${scope}`}
              label={t(`integrations.scope.${scope}`, scope)}
              hint={t(`integrations.scopeHint.${scope}`, '')}
              checked={values.scopes.includes(scope)}
              onChange={(event) => setValues((current) => ({ ...current, scopes: toggleScope(current.scopes, scope, event.target.checked) }))}
              disabled={busy}
            />
          ))}
          {errors.scopes && <p className="text-xs font-semibold text-sec-strong">{errors.scopes}</p>}
        </fieldset>
        <Select
          label={t('integrations.key.expiry')}
          name="key-expiry"
          value={values.expiresInDays}
          onChange={(event) => setValues((current) => ({ ...current, expiresInDays: event.target.value }))}
          options={expiryOptions}
          error={errors.expiresInDays}
          disabled={busy}
        />
        {values.scopes.includes('guests:read') && (
          <Alert tone="info" title={t('integrations.key.personalDataTitle')}>
            {t('integrations.key.personalDataBody')}
          </Alert>
        )}
      </form>
    </Modal>
  );
}
