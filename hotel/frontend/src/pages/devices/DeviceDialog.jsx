import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DEVICE_CATEGORIES, MAX_DEVICE_ENCODERS, MAX_DOOR_KEYS, deviceSaveSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost, apiPut } from '../../lib/api.js';
import { configBody, configFormValues, deviceKeys, providerTone } from '../../lib/devices.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';
import { ProviderFields } from './ProviderFields.jsx';

/**
 * Cihaz ekle / düzenle (modül 62, `devices.manage`). Tür seçilir; o türün sistemleri kart olarak listelenir (Hazır, Saha denemesi
 * bekliyor, Doküman bekliyor). Doküman bekleyen sistem kapalı kaydedilebilir ama açılamaz. Bağlantı alanları sistemin
 * tanımından gelir; şifre alanı yalnız yazılır (boş bırakılırsa kayıtlı olan kalır).
 *
 * @param {{ device: any | null, providers: any[], bridges: any[], onClose: () => void }} props
 */
export function DeviceDialog({ device, providers, bridges, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState(device?.category ?? 'LOCK');
  const [providerCode, setProviderCode] = useState(device?.provider ?? providers.find((row) => row.category === (device?.category ?? 'LOCK'))?.code ?? '');
  const provider = providers.find((row) => row.code === providerCode) ?? null;
  const [values, setValues] = useState(() => ({
    name: device?.name ?? '',
    bridgeId: device?.bridgeId ?? '',
    isEnabled: device?.isEnabled ?? false,
    defaultKeyCount: String(device?.options.defaultKeyCount ?? 2),
    extensionPattern: device?.options.extensionPattern ?? '{room}',
    autoOnStay: device?.options.autoOnStay ?? true,
    callCharging: device?.options.callCharging ?? false,
    callRatePerMinute: device?.options.callRatePerMinute ?? '0.00',
    callMarkupPercent: String(device?.options.callMarkupPercent ?? 0),
  }));
  const [config, setConfig] = useState(() => configFormValues(provider, device?.config ?? {}));
  const [secrets, setSecrets] = useState(/** @type {Record<string, string>} */ ({}));
  const [clearSecrets, setClearSecrets] = useState(false);
  const [encoders, setEncoders] = useState(() => device?.options.encoders ?? [{ code: '1', label: t('devices.dialog.defaultEncoder') }]);
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));

  const save = useMutation({
    mutationFn: (body) => (device ? apiPut(`/devices/items/${device.id}`, body) : apiPost('/devices', body)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess(device ? t('devices.dialog.saved') : t('devices.dialog.added'));
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
    },
  });
  const busy = save.isPending;
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));

  /** @param {string} code */
  function pickProvider(code) {
    const next = providers.find((row) => row.code === code);
    setProviderCode(code);
    setConfig(configFormValues(next, code === device?.provider ? device.config : {}));
    setSecrets({});
    if (next?.status === 'DOCS_PENDING') setValues((current) => ({ ...current, isEnabled: false }));
  }

  /** @param {string} next */
  function pickCategory(next) {
    setCategory(next);
    pickProvider(providers.find((row) => row.category === next)?.code ?? '');
  }

  function submit(event) {
    event.preventDefault();
    const body = {
      expectedUpdatedAt: device?.updatedAt ?? null,
      name: values.name,
      category,
      provider: providerCode,
      bridgeId: values.bridgeId || null,
      isEnabled: values.isEnabled,
      config: configBody(provider, config),
      secrets: Object.fromEntries(Object.entries(secrets).filter(([, value]) => value)),
      clearSecrets,
      defaultKeyCount: values.defaultKeyCount,
      encoders: category === 'LOCK' ? encoders.filter((row) => row.code.trim() || row.label.trim()) : [],
      extensionPattern: values.extensionPattern,
      autoOnStay: values.autoOnStay,
      callCharging: category === 'PBX' && values.callCharging,
      callRatePerMinute: values.callRatePerMinute,
      callMarkupPercent: values.callMarkupPercent,
    };
    const checked = validateWith(deviceSaveSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(body);
  }

  const choices = providers.filter((row) => row.category === category);
  const bridgeOptions = [
    { value: '', label: provider?.runsIn.includes('CLOUD') ? t('devices.dialog.bridgeCloud') : t('devices.dialog.bridgePick') },
    ...bridges
      .filter((bridge) => !bridge.revokedAt || bridge.id === values.bridgeId)
      .map((bridge) => ({ value: bridge.id, label: bridge.revokedAt ? t('devices.dialog.bridgeRevoked', { name: bridge.name }) : bridge.name })),
  ];

  return (
    <Modal
      open
      size="xl"
      title={device ? t('devices.dialog.editTitle', { name: device.name }) : t('devices.dialog.newTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="device-form" icon="check" disabled={busy || !provider}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="device-form" noValidate onSubmit={submit} className="flex flex-col gap-5">
        {save.isError && (
          <Alert tone="danger" title={t('common.notSaved')}>
            {save.error.message}
          </Alert>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={t('devices.dialog.name')} name="device-name" value={values.name} onChange={set('name')} error={errors.name} maxLength={80} placeholder={t('devices.dialog.namePlaceholder')} disabled={busy} />
          <Select
            label={t('devices.dialog.category')}
            name="device-category"
            options={DEVICE_CATEGORIES.map((value) => ({ value, label: t(`devices.category.${value}`) }))}
            value={category}
            onChange={(event) => pickCategory(event.target.value)}
            disabled={busy || Boolean(device)}
          />
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-ink">{t('devices.dialog.system')}</legend>
          {errors.provider && <p className="text-xs font-semibold text-danger-ink">{errors.provider}</p>}
          <div className="grid gap-2 md:grid-cols-2">
            {choices.map((row) => (
              <label key={row.code} className={`flex cursor-pointer flex-col gap-1.5 rounded-panel border p-3 text-sm ${row.code === providerCode ? 'border-ink bg-surface-muted' : 'border-line'}`}>
                <span className="flex items-start gap-2">
                  <input type="radio" name="device-provider" value={row.code} checked={row.code === providerCode} onChange={() => pickProvider(row.code)} disabled={busy} className="mt-1" />
                  <span className="flex-1 font-semibold text-ink">{row.label}</span>
                  <Badge tone={providerTone(row.status)}>{t(`devices.providerStatus.${row.status}`, row.status)}</Badge>
                </span>
                <span className="text-xs text-ink-soft">{row.note}</span>
                {row.source && (
                  <a href={row.source} target="_blank" rel="noreferrer" className="text-xs font-semibold text-ink-muted underline">
                    {t('devices.dialog.source')}
                  </a>
                )}
              </label>
            ))}
          </div>
        </fieldset>

        {provider && provider.status !== 'DOCS_PENDING' && (
          <ProviderFields provider={provider} config={config} onConfig={setConfig} secrets={secrets} onSecrets={setSecrets} savedSecrets={device?.provider === provider.code ? device.secretKeys : []} clearSecrets={clearSecrets} onClearSecrets={setClearSecrets} errors={errors} disabled={busy} />
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Select label={t('devices.dialog.bridge')} name="device-bridge" options={bridgeOptions} value={values.bridgeId} onChange={set('bridgeId')} error={errors.bridgeId} disabled={busy} />
          {category === 'PBX' && <Input label={t('devices.dialog.extensionPattern')} name="device-extension" value={values.extensionPattern} onChange={set('extensionPattern')} error={errors.extensionPattern} placeholder={t('devices.dialog.extensionPlaceholder')} maxLength={20} disabled={busy} />}
          {category === 'LOCK' && (
            <Select
              label={t('devices.dialog.defaultKeyCount')}
              name="device-key-count"
              options={Array.from({ length: MAX_DOOR_KEYS + 1 }, (_, count) => ({ value: String(count), label: count === 0 ? t('devices.dialog.zeroKeys') : String(count) }))}
              value={values.defaultKeyCount}
              onChange={set('defaultKeyCount')}
              disabled={busy}
            />
          )}
        </div>

        {category === 'LOCK' && <EncoderEditor encoders={encoders} onChange={setEncoders} error={errors.encoders} disabled={busy} />}

        {category === 'PBX' && (
          <fieldset className="flex flex-col gap-3 rounded-item border border-line p-3">
            <legend className="px-1 text-sm font-semibold text-ink">{t('devices.dialog.callTitle')}</legend>
            <Checkbox label={t('devices.dialog.callCharging')} hint={t('devices.dialog.callChargingHint')} name="device-call-charging" checked={values.callCharging} onChange={set('callCharging')} disabled={busy} />
            {values.callCharging && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label={t('devices.dialog.callRate')} name="device-call-rate" inputMode="decimal" value={values.callRatePerMinute} onChange={set('callRatePerMinute')} error={errors.callRatePerMinute} disabled={busy} />
                  <Input label={t('devices.dialog.callMarkup')} name="device-call-markup" inputMode="numeric" value={values.callMarkupPercent} onChange={set('callMarkupPercent')} error={errors.callMarkupPercent} disabled={busy} />
                </div>
                <p className="text-xs text-ink-muted">{t('devices.dialog.callRateHint')}</p>
              </>
            )}
          </fieldset>
        )}

        <div className="flex flex-col gap-2">
          <Checkbox label={t('devices.dialog.autoOnStay')} hint={t('devices.dialog.autoOnStayHint')} name="device-auto" checked={values.autoOnStay} onChange={set('autoOnStay')} disabled={busy} />
          <Checkbox
            label={t('devices.dialog.enabled')}
            hint={provider?.status === 'DOCS_PENDING' ? t('devices.dialog.enabledDocsPending') : t('devices.dialog.enabledHint')}
            name="device-enabled"
            checked={values.isEnabled}
            onChange={set('isEnabled')}
            disabled={busy || provider?.status === 'DOCS_PENDING'}
          />
        </div>
      </form>
    </Modal>
  );
}

/** Kodlayıcılar (kilit): resepsiyon 1, arka ofis… @param {{ encoders: Array<{ code: string, label: string }>, onChange: (next: any[]) => void, error?: string, disabled?: boolean }} props */
function EncoderEditor({ encoders, onChange, error, disabled }) {
  const t = useT();
  const update = (index, key, value) => onChange(encoders.map((row, at) => (at === index ? { ...row, [key]: value } : row)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-semibold text-ink">{t('devices.dialog.encoders')}</legend>
      <p className="text-xs text-ink-muted">{t('devices.dialog.encodersHint')}</p>
      {error && <p className="text-xs font-semibold text-danger-ink">{error}</p>}
      {encoders.map((row, index) => (
        <div key={index} className="grid grid-cols-[1fr_2fr_auto] items-end gap-2">
          <Input label={t('devices.dialog.encoderCode')} name={`encoder-code-${index}`} value={row.code} onChange={(event) => update(index, 'code', event.target.value)} maxLength={24} disabled={disabled} />
          <Input label={t('devices.dialog.encoderLabel')} name={`encoder-label-${index}`} value={row.label} onChange={(event) => update(index, 'label', event.target.value)} maxLength={60} disabled={disabled} />
          <Button size="sm" variant="ghost" icon="trash" aria-label={t('devices.dialog.removeEncoder')} onClick={() => onChange(encoders.filter((_, at) => at !== index))} disabled={disabled} />
        </div>
      ))}
      {encoders.length < MAX_DEVICE_ENCODERS && (
        <div>
          <Button size="sm" variant="outline" icon="plus" onClick={() => onChange([...encoders, { code: '', label: '' }])} disabled={disabled}>
            {t('devices.dialog.addEncoder')}
          </Button>
        </div>
      )}
    </fieldset>
  );
}
