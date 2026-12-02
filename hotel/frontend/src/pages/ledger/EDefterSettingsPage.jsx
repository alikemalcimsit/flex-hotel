import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EDEFTER_ENVIRONMENTS, EDEFTER_ENVIRONMENT_LABELS, EDEFTER_MAX_ACCOUNTANTS, EDEFTER_PROVIDER_STATUS_LABELS, edefterSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Input, Select } from '@hotelos/ui';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { EDEFTER_PROVIDER_STATUS_TONES, edefterKeys } from '../../lib/edefter.js';
import { formatDateTime } from '../../lib/format.js';
import { ledgerKeys } from '../../lib/ledger.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

/**
 * e-Defter ayarları (modül 49; kaydetmek ve bağlantı denemesi `ledger.setup`): sağlayıcı kartları (hazır / doküman bekliyor),
 * kimlik bilgileri (yalnız yazılır), defter sahibi (boş alan fatura ayarından), SM / SMMM / YMM, başlangıç ayı ve
 * yıl ortasında geçişte devreden numaralar.
 */
export function EDefterSettingsPage() {
  const can = useCan();
  const query = useQuery({ queryKey: edefterKeys.settings, queryFn: () => api('/edefter/settings') });
  if (!query.data) return <QueryFallback query={query} errorTitle="e-Defter ayarları yüklenemedi" />;
  return <SettingsForm key={query.data.settings.updatedAt ?? 'default'} data={query.data} canSetup={can(PERMISSIONS.LEDGER_SETUP)} />;
}

const TEXT_FIELDS = ['username', 'taxNumber', 'title', 'buildingNumber', 'street', 'street2', 'city', 'postalCode', 'country', 'phone', 'fax', 'email', 'website', 'naceCode', 'creatorName', 'sourceApplication', 'startPeriod'];
const EMPTY_ACCOUNTANT = Object.freeze({ name: '', engagement: '', buildingNumber: '', street: '', street2: '', city: '', postalCode: '', country: 'Türkiye', phone: '', fax: '', email: '' });

/** @param {any} settings */
const formValues = (settings) => ({
  provider: settings.provider,
  environment: settings.environment,
  ...Object.fromEntries(TEXT_FIELDS.map((key) => [key, settings[key] ?? ''])),
  carryEntryCounter: String(settings.carryEntryCounter ?? 0),
  carryLineCounter: String(settings.carryLineCounter ?? 0),
  carryDocumentSequence: String(settings.carryDocumentSequence ?? 0),
  accountants: settings.accountants.length ? settings.accountants.map((row) => ({ ...EMPTY_ACCOUNTANT, ...Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value ?? ''])) })) : [{ ...EMPTY_ACCOUNTANT }],
  password: '',
  apiKey: '',
  clearCredentials: false,
});

/** @param {{ data: any, canSetup: boolean }} props */
function SettingsForm({ data, canSetup }) {
  const queryClient = useQueryClient();
  const { settings, providers, effective } = data;
  const [initial] = useState(() => formValues(settings));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const disabled = !canSetup;
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const setAccountant = (index, key) => (event) =>
    setValues((current) => ({ ...current, accountants: current.accountants.map((row, position) => (position === index ? { ...row, [key]: event.target.value } : row)) }));

  const save = useMutation({
    mutationFn: (body) => apiPut('/edefter/settings', body),
    onSuccess: (result) => {
      queryClient.setQueryData(edefterKeys.settings, result);
      queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
      toastSuccess('e-Defter ayarları kaydedildi');
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: edefterKeys.settings });
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = {
      ...values,
      expectedUpdatedAt: settings.updatedAt ?? null,
      password: values.clearCredentials ? null : values.password || null,
      apiKey: values.clearCredentials ? null : values.apiKey || null,
      accountants: values.accountants.filter((row) => row.name.trim() || row.engagement.trim()),
    };
    const checked = validateWith(edefterSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  }

  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  const chosen = providers.find((row) => row.code === values.provider);
  const environmentOptions = EDEFTER_ENVIRONMENTS.map((value) => ({
    value,
    label: EDEFTER_ENVIRONMENT_LABELS[value],
    disabled: value === 'LIVE' && (values.provider === 'TEST' || chosen?.status !== 'READY'),
  }));
  const field = (key, label, extra = {}) => (
    <Input label={label} name={`edefter-${key}`} value={values[key]} onChange={set(key)} error={errors[key]} placeholder={effective[key] && !values[key] ? `${effective[key]} (fatura ayarından)` : undefined} disabled={disabled} {...extra} />
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div>
        <Link to="/genel-muhasebe/e-defter" className="text-sm font-semibold text-ink-soft hover:underline">
          ← e-Defter ayları
        </Link>
      </div>
      {save.isError && (
        <Alert tone="danger" title={save.error.code === 'STALE_WRITE' ? 'Ayar bu arada değişti' : 'Kaydedilmedi'}>
          {save.error.message}
        </Alert>
      )}
      {!data.secretKeyConfigured && (
        <Alert tone="warning" title="Sunucuda şifreleme anahtarı yok">
          Entegratör parolası saklanamaz; sistem yöneticisi sunucuya şifreleme anahtarını tanımlamalı.
        </Alert>
      )}
      <Card title="Sağlayıcı" description="Defteri kimin imzalayıp GİB'e ileteceği. Her otel kendi sağlayıcısını seçer ve kendi kimlik bilgilerini girer.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {providers.map((row) => {
            const active = row.code === values.provider;
            return (
              <button
                key={row.code}
                type="button"
                disabled={disabled}
                onClick={() => setValues((current) => ({ ...current, provider: row.code, environment: row.status === 'READY' && row.code !== 'TEST' ? current.environment : 'TEST' }))}
                className={`flex flex-col gap-2 rounded-lg border p-4 text-left transition-colors ${active ? 'border-sec bg-sec-soft' : 'border-line hover:bg-surface-muted'}`}
                aria-pressed={active}
              >
                <span className="font-semibold">{row.label}</span>
                <Badge tone={EDEFTER_PROVIDER_STATUS_TONES[row.status]}>{EDEFTER_PROVIDER_STATUS_LABELS[row.status]}</Badge>
                <span className="text-xs text-ink-muted">{row.hint}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Select label="Ortam" name="edefter-environment" options={environmentOptions} value={values.environment} onChange={set('environment')} error={errors.environment} disabled={disabled} />
          {chosen?.status === 'DOCS_PENDING' && (
            <Alert tone="warning" title="Doküman bekliyor">
              Bu entegratörün servis dokümanı gelmeden gönderim yapılmaz ve canlı ortam seçilemez. Kimlik bilgilerini şimdiden kaydedebilirsiniz; şimdilik "Elle yükleme / mali müşavir" ile çalışın.
            </Alert>
          )}
        </div>
        {chosen?.needsCredentials && (
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {field('username', 'Kullanıcı adı', { autoComplete: 'off', maxLength: 120 })}
            {canSetup && (
              <Input label="Parola" name="edefter-password" type="password" autoComplete="new-password" placeholder={settings.hasCredentials ? 'Değiştirmek için yazın' : 'Parolayı yazın'} value={values.password} onChange={set('password')} error={errors.password} disabled={values.clearCredentials} />
            )}
            {canSetup && <Input label="API anahtarı (varsa)" name="edefter-api-key" type="password" autoComplete="new-password" value={values.apiKey} onChange={set('apiKey')} error={errors.apiKey} disabled={values.clearCredentials} />}
            {settings.hasCredentials && (
              <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
                <Badge tone="success">Kimlik bilgisi kayıtlı</Badge>
                {canSetup && <Checkbox label="Kimlik bilgilerini sil" name="edefter-clear" checked={values.clearCredentials} onChange={set('clearCredentials')} />}
              </div>
            )}
          </div>
        )}
        {canSetup && <ConnectionTest isDirty={dirty} />}
      </Card>
      <Card title="Defter sahibi" description="Boş bırakılan alanlarda fatura ayarındaki satıcı bilgisi kullanılır. Bina / kapı no, NACE kodu ve SM / SMMM bilgisi zorunludur (GİB kuralı).">
        <div className="grid gap-3 sm:grid-cols-3">
          {field('taxNumber', 'VKN (10) / TCKN (11)', { inputMode: 'numeric', maxLength: 11 })}
          <div className="sm:col-span-2">{field('title', 'Kurum unvanı / adı soyadı (kısaltmasız)', { maxLength: 250 })}</div>
          {field('buildingNumber', 'Bina / kapı no', { maxLength: 20 })}
          {field('street', 'Cadde', { maxLength: 120 })}
          {field('street2', 'Sokak / mahalle', { maxLength: 120 })}
          {field('city', 'Şehir', { maxLength: 60 })}
          {field('postalCode', 'Posta kodu', { inputMode: 'numeric', maxLength: 5 })}
          {field('country', 'Ülke', { maxLength: 60 })}
          {field('phone', 'Telefon', { inputMode: 'tel' })}
          {field('fax', 'Faks (isteğe bağlı)', { inputMode: 'tel' })}
          {field('email', 'E-posta', { type: 'email' })}
          {field('website', 'Web sitesi')}
          {field('naceCode', 'NACE kodu (ör. 55.10.02)', { maxLength: 15 })}
          {field('creatorName', 'Defteri oluşturan (ad soyad)', { maxLength: 120 })}
          <div className="sm:col-span-3">{field('sourceApplication', `Kaynak uygulama (boşsa "${data.defaultSourceApplication}")`, { maxLength: 200 })}</div>
        </div>
      </Card>
      <Card title="SM / SMMM / YMM" description={`Defterde en az bir meslek mensubu olmalı (en çok ${EDEFTER_MAX_ACCOUNTANTS}). Sözleşme: "SMMM sözleşmesi, 2026-01-01, M10120" (tür, tarih, numara).`}>
        <div className="flex flex-col gap-4">
          {values.accountants.map((row, index) => (
            <div key={index} className="grid gap-3 rounded-lg border border-line p-4 sm:grid-cols-3">
              <Input label="Adı soyadı ve unvanı" value={row.name} onChange={setAccountant(index, 'name')} error={errors[`accountants.${index}.name`]} disabled={disabled} placeholder="SMMM Ali Can" />
              <div className="sm:col-span-2">
                <Input label="Sözleşme" value={row.engagement} onChange={setAccountant(index, 'engagement')} error={errors[`accountants.${index}.engagement`]} disabled={disabled} placeholder="SMMM sözleşmesi, 2026-01-01, M10120" />
              </div>
              <Input label="Bina no" value={row.buildingNumber} onChange={setAccountant(index, 'buildingNumber')} disabled={disabled} />
              <Input label="Cadde" value={row.street} onChange={setAccountant(index, 'street')} disabled={disabled} />
              <Input label="Şehir" value={row.city} onChange={setAccountant(index, 'city')} disabled={disabled} />
              <Input label="Telefon" value={row.phone} onChange={setAccountant(index, 'phone')} error={errors[`accountants.${index}.phone`]} disabled={disabled} />
              <Input label="E-posta" value={row.email} onChange={setAccountant(index, 'email')} error={errors[`accountants.${index}.email`]} disabled={disabled} />
              {canSetup && values.accountants.length > 1 && (
                <div className="flex items-end">
                  <Button type="button" variant="ghost" icon="trash" onClick={() => setValues((current) => ({ ...current, accountants: current.accountants.filter((_, position) => position !== index) }))}>
                    Kaldır
                  </Button>
                </div>
              )}
            </div>
          ))}
          {canSetup && values.accountants.length < EDEFTER_MAX_ACCOUNTANTS && (
            <div>
              <Button type="button" variant="outline" icon="plus" onClick={() => setValues((current) => ({ ...current, accountants: [...current.accountants, { ...EMPTY_ACCOUNTANT }] }))}>
                Meslek mensubu ekle (ör. YMM)
              </Button>
            </div>
          )}
        </div>
      </Card>
      <Card
        title="Başlangıç ve numaralar"
        description="Yevmiye madde no, satır no ve belge kontrol no yıl boyunca müteselsildir. Yıl ortasında başlıyorsanız önceki sistemin bu yılki son numaralarını girin. İlk defter oluşturulduktan sonra değişmez."
      >
        {data.numberingLocked && (
          <Alert tone="info" title="Numaralar kilitli" className="mb-4">
            Bu otelde defter oluşturuldu; başlangıç ayı ve devreden numaralar değiştirilemez.
          </Alert>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <Input label="Başlangıç ayı" type="month" name="edefter-start" value={values.startPeriod} onChange={set('startPeriod')} error={errors.startPeriod} disabled={disabled || data.numberingLocked} />
          <Input label="Devreden son madde no" type="number" min={0} value={values.carryEntryCounter} onChange={set('carryEntryCounter')} error={errors.carryEntryCounter} disabled={disabled || data.numberingLocked} />
          <Input label="Devreden son satır no" type="number" min={0} value={values.carryLineCounter} onChange={set('carryLineCounter')} error={errors.carryLineCounter} disabled={disabled || data.numberingLocked} />
          <Input label="Devreden son belge sıra no" type="number" min={0} value={values.carryDocumentSequence} onChange={set('carryDocumentSequence')} error={errors.carryDocumentSequence} disabled={disabled || data.numberingLocked} />
        </div>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-muted">{settings.updatedAt ? `Son kayıt ${formatDateTime(settings.updatedAt)}${settings.updatedBy ? ` · ${settings.updatedBy}` : ''}` : 'Henüz kaydedilmedi.'}</p>
        {canSetup && (
          <Button type="submit" icon="check" disabled={save.isPending || !dirty}>
            {save.isPending ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        )}
      </div>
    </form>
  );
}

/** "Bağlantıyı test et": kayıtlı ayarla sağlayıcıya bağlanır, defter göndermez. @param {{ isDirty: boolean }} props */
function ConnectionTest({ isDirty }) {
  const test = useMutation({ mutationFn: () => apiPost('/edefter/settings/test', {}) });
  return (
    <div className="mt-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" icon="zap" onClick={() => test.mutate()} disabled={test.isPending}>
          {test.isPending ? 'Deneniyor…' : 'Bağlantıyı test et'}
        </Button>
        <p className="text-xs text-ink-muted">{isDirty ? 'Kaydedilmemiş değişiklik var: deneme kayıtlı ayarla yapılır.' : 'Kayıtlı ayarla denenir; defter gönderilmez.'}</p>
      </div>
      {test.isSuccess && (
        <Alert tone={test.data.ok ? 'success' : 'danger'} title={test.data.ok ? 'Bağlantı başarılı' : 'Bağlanılamadı'}>
          {test.data.message}
        </Alert>
      )}
      {test.isError && (
        <Alert tone="danger" title="Denenemedi">
          {test.error.message}
        </Alert>
      )}
    </div>
  );
}
