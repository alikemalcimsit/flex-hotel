import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CHANNEX_ENVIRONMENTS,
  CHANNEX_HORIZON_DAYS,
  DEFAULT_ICAL_HORIZON_DAYS,
  ICAL_PROVIDERS,
  MAX_CHANNEL_NAME_LENGTH,
  createChannelSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { channelKeys } from '../../lib/channelManager.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';


/**
 * Yeni kanal (modül 33). Channex'te bağlantı kaydederken denetlenir (anahtar,
 * mülk, para birimi); kanal "kuruluyor" açılır, eşleştirmeden sonra senkrona alınır.
 *
 * @param {{ onClose: () => void }} props
 */
export function NewChannelDialog({ onClose }) {
  const t = useT();
  const providerLabel = (provider) => t(`channels.provider.${provider}`);
  const typeOptions = [
    { value: 'CHANNEX', label: t('channels.type.CHANNEX') },
    { value: 'ICAL', label: t('channels.type.ICAL') },
  ];
  const environmentOptions = CHANNEX_ENVIRONMENTS.map((value) => ({ value, label: t(`channels.environment.${value}`) }));
  const providerOptions = ICAL_PROVIDERS.map((value) => ({ value, label: providerLabel(value) }));
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [values, setValues] = useState({ type: 'CHANNEX', name: 'Channex', environment: 'STAGING', propertyId: '', apiKey: '', priceMarkupPercent: '0', provider: 'AIRBNB' });
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const create = useMutation({
    mutationFn: (payload) => apiPost('/channel-manager', payload),
    onSuccess: (channel) => {
      toastSuccess(channel.type === 'CHANNEX' ? t('channels.new.connected', { name: channel.externalName ?? channel.name }) : t('channels.new.calendarCreated'));
      queryClient.invalidateQueries({ queryKey: channelKeys.all });
      navigate(`/kanallar/${channel.id}/eslestirme`);
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      else if (error.details?.field) setErrors({ [error.details.field]: error.message });
      toastError(error.message);
    },
  });

  function payloadOf() {
    return values.type === 'CHANNEX'
      ? { type: 'CHANNEX', name: values.name, environment: values.environment, propertyId: values.propertyId.trim(), apiKey: values.apiKey.trim(), priceMarkupPercent: values.priceMarkupPercent, horizonDays: CHANNEX_HORIZON_DAYS }
      : { type: 'ICAL', name: values.name, provider: values.provider, horizonDays: DEFAULT_ICAL_HORIZON_DAYS };
  }

  function submit(event) {
    event.preventDefault();
    const payload = payloadOf();
    const checked = validateWith(createChannelSchema, payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    create.mutate(payload);
  }

  const busy = create.isPending;
  return (
    <Modal
      open
      title={t('channels.new.title')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="channel-form" icon="check" disabled={busy}>
            {busy ? (values.type === 'CHANNEX' ? t('channels.new.checking') : t('channels.new.opening')) : t('channels.new.submit')}
          </Button>
        </>
      }
    >
      <form id="channel-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <ChoiceChips
          label={t('channels.new.type')}
          options={typeOptions}
          value={values.type}
          onChange={(type) => setValues((current) => ({ ...current, type, name: type === 'CHANNEX' ? 'Channex' : providerLabel(current.provider) }))}
          disabled={busy}
          required
        />
        <p className="text-xs text-ink-soft">
          {values.type === 'CHANNEX'
            ? t('channels.new.channexHint')
            : t('channels.new.icalHint')}
        </p>
        <Input label={t('channels.field.name')} name="channel-name" value={values.name} onChange={set('name')} error={errors.name} maxLength={MAX_CHANNEL_NAME_LENGTH} disabled={busy} required />
        {values.type === 'CHANNEX' ? (
          <>
            <Select label={t('channels.field.environment')} name="channel-environment" value={values.environment} onChange={set('environment')} options={environmentOptions} error={errors.environment} disabled={busy} />
            <Input
              label={t('channels.field.propertyId')}
              name="channel-property"
              value={values.propertyId}
              onChange={set('propertyId')}
              error={errors.propertyId}
              placeholder="3f2a9c1e-…"
              autoComplete="off"
              disabled={busy}
              required
            />
            <Input
              label={t('channels.field.apiKey')}
              name="channel-api-key"
              type="password"
              value={values.apiKey}
              onChange={set('apiKey')}
              error={errors.apiKey}
              autoComplete="new-password"
              disabled={busy}
              required
            />
            <Input
              label={t('channels.field.markup')}
              name="channel-markup"
              inputMode="decimal"
              value={values.priceMarkupPercent}
              onChange={set('priceMarkupPercent')}
              error={errors.priceMarkupPercent}
              disabled={busy}
              className="w-40"
            />
            <p className="-mt-2 text-xs text-ink-muted">{t('channels.field.markupHint')}</p>
          </>
        ) : (
          <Select
            label={t('channels.field.provider')}
            name="channel-provider"
            value={values.provider}
            onChange={(event) => setValues((current) => ({ ...current, provider: event.target.value, name: current.name === providerLabel(current.provider) ? providerLabel(event.target.value) : current.name }))}
            options={providerOptions}
            error={errors.provider}
            disabled={busy}
          />
        )}
        {errors.type && <Alert tone="danger" title={t('channels.new.failed')}>{errors.type}</Alert>}
      </form>
    </Modal>
  );
}
