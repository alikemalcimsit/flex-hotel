import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DEVICE_CATEGORIES, DEVICE_CATEGORY_LABELS, DEVICE_PROVIDER_STATUS_LABELS, MAX_DEVICE_ENCODERS, MAX_DOOR_KEYS, deviceSaveSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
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
  }));
  const [config, setConfig] = useState(() => configFormValues(provider, device?.config ?? {}));
  const [secrets, setSecrets] = useState(/** @type {Record<string, string>} */ ({}));
  const [clearSecrets, setClearSecrets] = useState(false);
  const [encoders, setEncoders] = useState(() => device?.options.encoders ?? [{ code: '1', label: 'Resepsiyon' }]);
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));

  const save = useMutation({
    mutationFn: (body) => (device ? apiPut(`/devices/items/${device.id}`, body) : apiPost('/devices', body)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: deviceKeys.all });
      toastSuccess(device ? 'Cihaz kaydedildi' : 'Cihaz eklendi');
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
    };
    const checked = validateWith(deviceSaveSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(body);
  }

  const choices = providers.filter((row) => row.category === category);
  const bridgeOptions = [
    { value: '', label: provider?.runsIn.includes('CLOUD') ? 'Köprüsüz (sunucuda çalışır)' : 'Köprü seçin' },
    ...bridges.filter((bridge) => !bridge.revokedAt || bridge.id === values.bridgeId).map((bridge) => ({ value: bridge.id, label: `${bridge.name}${bridge.revokedAt ? ' (iptal)' : ''}` })),
  ];

  return (
    <Modal
      open
      size="xl"
      title={device ? `Cihazı düzenle: ${device.name}` : 'Yeni cihaz'}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Vazgeç
          </Button>
          <Button type="submit" form="device-form" icon="check" disabled={busy || !provider}>
            {busy ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </>
      }
    >
      <form id="device-form" noValidate onSubmit={submit} className="flex flex-col gap-5">
        {save.isError && (
          <Alert tone="danger" title="Kaydedilmedi">
            {save.error.message}
          </Alert>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Cihaz adı" name="device-name" value={values.name} onChange={set('name')} error={errors.name} maxLength={80} placeholder="ör. Kilit sistemi" disabled={busy} />
          <Select
            label="Tür"
            name="device-category"
            options={DEVICE_CATEGORIES.map((value) => ({ value, label: DEVICE_CATEGORY_LABELS[value] }))}
            value={category}
            onChange={(event) => pickCategory(event.target.value)}
            disabled={busy || Boolean(device)}
          />
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-ink">Sistem</legend>
          {errors.provider && <p className="text-xs font-semibold text-danger-ink">{errors.provider}</p>}
          <div className="grid gap-2 md:grid-cols-2">
            {choices.map((row) => (
              <label key={row.code} className={`flex cursor-pointer flex-col gap-1.5 rounded-panel border p-3 text-sm ${row.code === providerCode ? 'border-ink bg-surface-muted' : 'border-line'}`}>
                <span className="flex items-start gap-2">
                  <input type="radio" name="device-provider" value={row.code} checked={row.code === providerCode} onChange={() => pickProvider(row.code)} disabled={busy} className="mt-1" />
                  <span className="flex-1 font-semibold text-ink">{row.label}</span>
                  <Badge tone={providerTone(row.status)}>{DEVICE_PROVIDER_STATUS_LABELS[row.status]}</Badge>
                </span>
                <span className="text-xs text-ink-soft">{row.note}</span>
                {row.source && (
                  <a href={row.source} target="_blank" rel="noreferrer" className="text-xs font-semibold text-ink-muted underline">
                    Kaynak belge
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
          <Select label="Köprü" name="device-bridge" options={bridgeOptions} value={values.bridgeId} onChange={set('bridgeId')} error={errors.bridgeId} disabled={busy} />
          {category === 'PBX' && <Input label="Oda → dahili kalıbı" name="device-extension" value={values.extensionPattern} onChange={set('extensionPattern')} error={errors.extensionPattern} placeholder="{room} ya da 2{room}" maxLength={20} disabled={busy} />}
          {category === 'LOCK' && (
            <Select
              label="Girişte varsayılan kart sayısı"
              name="device-key-count"
              options={Array.from({ length: MAX_DOOR_KEYS + 1 }, (_, count) => ({ value: String(count), label: count === 0 ? '0 (varsayılan: kart verilmez)' : String(count) }))}
              value={values.defaultKeyCount}
              onChange={set('defaultKeyCount')}
              disabled={busy}
            />
          )}
        </div>

        {category === 'LOCK' && <EncoderEditor encoders={encoders} onChange={setEncoders} error={errors.encoders} disabled={busy} />}

        <div className="flex flex-col gap-2">
          <Checkbox label="Girişte / çıkışta kendiliğinden çalışsın" hint="Kapalıysa yalnız elle (kart kopyala, yeniden kodla) komut gider." name="device-auto" checked={values.autoOnStay} onChange={set('autoOnStay')} disabled={busy} />
          <Checkbox
            label="Cihaz açık (canlı)"
            hint={provider?.status === 'DOCS_PENDING' ? 'Bu sistem doküman bekliyor; açılamaz.' : 'Açıkken konaklama olayları bu cihaza komut gönderir. Türde tek açık cihaz olur.'}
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
  const update = (index, key, value) => onChange(encoders.map((row, at) => (at === index ? { ...row, [key]: value } : row)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-semibold text-ink">Kodlayıcılar</legend>
      <p className="text-xs text-ink-muted">Kilit sistemindeki kodlayıcının kodu (ör. Salto'da kodlayıcı adı, FIAS'ta KC numarası) ve ekranda görünen adı. Girişte seçilir.</p>
      {error && <p className="text-xs font-semibold text-danger-ink">{error}</p>}
      {encoders.map((row, index) => (
        <div key={index} className="grid grid-cols-[1fr_2fr_auto] items-end gap-2">
          <Input label="Kod" name={`encoder-code-${index}`} value={row.code} onChange={(event) => update(index, 'code', event.target.value)} maxLength={24} disabled={disabled} />
          <Input label="Ad" name={`encoder-label-${index}`} value={row.label} onChange={(event) => update(index, 'label', event.target.value)} maxLength={60} disabled={disabled} />
          <Button size="sm" variant="ghost" icon="trash" aria-label="Kodlayıcıyı kaldır" onClick={() => onChange(encoders.filter((_, at) => at !== index))} disabled={disabled} />
        </div>
      ))}
      {encoders.length < MAX_DEVICE_ENCODERS && (
        <div>
          <Button size="sm" variant="outline" icon="plus" onClick={() => onChange([...encoders, { code: '', label: '' }])} disabled={disabled}>
            Kodlayıcı ekle
          </Button>
        </div>
      )}
    </fieldset>
  );
}
