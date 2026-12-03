import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HOTEL_COPY_GROUPS, chainHotelCreateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { chainKeys, switchHotel } from '../../lib/chain.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Tarayıcının bildiği saat dilimleri (öneri listesi; değer sunucuda doğrulanır). */
const TIME_ZONES = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Europe/Istanbul'];

/** Adım başlıklarının anahtarları (`chain.wizard.*`). */
const STEPS = ['stepIdentity', 'stepCopy', 'stepSummary'];
const IDENTITY_FIELDS = ['name', 'code', 'timezone', 'currency', 'address', 'phone', 'email'];

/** Para birimi farklıyken kopyalanmayan alanlar (`chain.wizard.skipped.*`). */
const SKIPPED_FIELDS = Object.freeze(['largePaymentThreshold', 'earlyCheckInFeeValue', 'lateCheckOutFeeValue']);

/**
 * Sonuç ekranı: yalnız SEÇİLEN grupların sonucu; seçilmeyenler tek satırda. Rol matrisi satırı yoksa kaynak otel
 * varsayılan matrisle çalışıyordur (yeni otel de öyle açılır) — "kopyalanmadı" demek yanıltır.
 *
 * @param {{ copy: string[], copied: { roomTypes: number, taxes: number, seasons: number, rolePermissions: number } }} result
 * @param {(key: string, vars?: object) => string} t
 */
function copiedLines({ copy, copied }, t) {
  const lines = [];
  if (copy.includes('GENERAL')) lines.push(t('chain.wizard.copiedGeneral'));
  const counts = [
    copy.includes('ROOM_TYPES') && t('chain.wizard.countRoomTypes', { count: copied.roomTypes }),
    copy.includes('TAXES') && t('chain.wizard.countTaxes', { count: copied.taxes }),
    copy.includes('SEASONS') && t('chain.wizard.countSeasons', { count: copied.seasons }),
  ].filter(Boolean);
  if (counts.length) lines.push(t('chain.wizard.copiedCounts', { items: counts.join(', ') }));
  if (copy.includes('ROLE_MATRIX')) {
    lines.push(copied.rolePermissions > 0 ? t('chain.wizard.copiedRoles') : t('chain.wizard.defaultRoles'));
  }
  const left = HOTEL_COPY_GROUPS.filter((group) => !copy.includes(group));
  if (left.length) lines.push(t('chain.wizard.notCopied', { groups: left.map((group) => t(`chain.copyGroup.${group}`)).join(', ') }));
  return lines;
}

/**
 * Yeni otel sihirbazı (modül 63): kimlik → kaynak otel ve kopyalanacak ayar grupları → özet. Kuran kişi yeni otelin
 * yöneticisi olur; sonunda yeni otele geçip odaları ve kullanıcıları tanımlayabilir.
 *
 * @param {{ sources: Array<{ id: string, name: string, code: string, currency: string, timezone: string }>, defaultSourceId: string, onClose: () => void }} props
 */
export function NewHotelWizard({ sources, defaultSourceId, onClose }) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const zoneListId = useId();
  const initialSource = sources.find((source) => source.id === defaultSourceId) ?? sources[0];
  const [step, setStep] = useState(0);
  const [values, setValues] = useState({
    name: '',
    code: '',
    timezone: initialSource?.timezone ?? 'Europe/Istanbul',
    currency: initialSource?.currency ?? 'TRY',
    address: '',
    phone: '',
    email: '',
    sourceHotelId: initialSource?.id ?? '',
    copy: [...HOTEL_COPY_GROUPS],
  });
  const [errors, setErrors] = useState({});
  const [result, setResult] = useState(null);
  const [switching, setSwitching] = useState(false);
  /** Alan değişince o alanın hatası kalkar (düzeltilmiş alan kırmızı kalmasın). */
  const change = (key, value) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  };
  const set = (key) => (event) => change(key, event.target.value);

  const source = sources.find((item) => item.id === values.sourceHotelId);
  const currencyDiffers = Boolean(source) && source.currency !== values.currency.trim().toUpperCase();
  // Para birimi farklıysa oda tipi kopyalanamaz (taban fiyatlar başka birimde): seçim kendiliğinden kalkar.
  const copy = useMemo(() => (currencyDiffers ? values.copy.filter((group) => group !== 'ROOM_TYPES') : values.copy), [currencyDiffers, values.copy]);

  const create = useMutation({
    mutationFn: (payload) => apiPost('/chain/hotels', payload),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: chainKeys.all });
      queryClient.invalidateQueries({ queryKey: ['auth', 'hotels'] });
      setResult(created);
      toastSuccess(t('chain.wizard.created', { hotel: created.hotel.name }));
    },
    onError: (error) => {
      const fields = error.fields ?? {};
      if (Object.keys(fields).length) {
        setErrors(fields);
        if (IDENTITY_FIELDS.some((field) => fields[field])) setStep(0);
        else setStep(1);
      } else if (error.code === 'DUPLICATE') {
        setErrors({ code: error.message });
        setStep(0);
      }
      toastError(error.message);
    },
  });

  const payload = { ...values, copy };

  function next() {
    const checked = validateWith(chainHotelCreateSchema, payload);
    const stepFields = step === 0 ? IDENTITY_FIELDS : ['sourceHotelId', 'copy'];
    const stepErrors = checked.ok ? {} : Object.fromEntries(Object.entries(checked.errors).filter(([field]) => stepFields.includes(field)));
    if (Object.keys(stepErrors).length) {
      setErrors(stepErrors);
      return;
    }
    setErrors({});
    setStep((current) => current + 1);
  }

  function submit() {
    const checked = validateWith(chainHotelCreateSchema, payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      setStep(IDENTITY_FIELDS.some((field) => checked.errors[field]) ? 0 : 1);
      return;
    }
    create.mutate(checked.data);
  }

  async function openNewHotel() {
    setSwitching(true);
    try {
      await switchHotel(result.hotel.id);
      navigate('/ayarlar');
      toastSuccess(t('chain.wizard.switchedSetup', { hotel: result.hotel.name }));
    } catch (error) {
      toastError(error.message);
      setSwitching(false);
    }
  }

  const toggle = (group) => (event) =>
    change('copy', event.target.checked ? [...new Set([...values.copy, group])] : values.copy.filter((item) => item !== group));

  const busy = create.isPending || switching;

  if (result) {
    return (
      <Modal
        open
        title={t('chain.wizard.doneTitle')}
        onClose={busy ? () => {} : onClose}
        footer={
          <>
            <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.close')}</Button>
            <Button icon="arrowRight" onClick={openNewHotel} disabled={busy}>{switching ? t('chain.common.switching') : t('chain.wizard.switchToNew')}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm text-ink-soft">
          <p>{t('chain.wizard.doneBody', { hotel: result.hotel.name, code: result.hotel.code })}</p>
          <ul className="list-disc pl-5">
            {copiedLines(result, t).map((line) => <li key={line}>{line}</li>)}
            {result.skipped.length > 0 && (
              <li>
                {t('chain.wizard.skippedCurrency', {
                  fields: result.skipped.map((field) => (SKIPPED_FIELDS.includes(field) ? t(`chain.wizard.skipped.${field}`) : field)).join(', '),
                })}
              </li>
            )}
          </ul>
          <Alert tone="info">{t('chain.wizard.nextSteps')}</Alert>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      title={t('chain.wizard.title', { step: t(`chain.wizard.${STEPS[step]}`) })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          {step > 0 ? (
            <Button variant="outline" icon="arrowLeft" onClick={() => setStep((current) => current - 1)} disabled={busy}>{t('chain.wizard.back')}</Button>
          ) : (
            <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          )}
          {step < STEPS.length - 1 ? (
            <Button icon="arrowRight" onClick={next} disabled={busy}>{t('chain.wizard.next')}</Button>
          ) : (
            <Button icon="check" onClick={submit} disabled={busy}>{create.isPending ? t('chain.wizard.opening') : t('chain.wizard.open')}</Button>
          )}
        </>
      }
    >
      <ol className="mb-5 flex gap-2 text-xs font-semibold" aria-label={t('chain.wizard.steps')}>
        {STEPS.map((label, index) => (
          <li key={label} aria-current={index === step ? 'step' : undefined} className={`flex-1 rounded-full px-3 py-1 text-center ${index === step ? 'bg-ink text-white' : index < step ? 'bg-success-soft text-success-ink' : 'bg-surface-muted text-ink-muted'}`}>
            {index + 1}. {t(`chain.wizard.${label}`)}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <form onSubmit={(event) => { event.preventDefault(); next(); }} noValidate className="flex flex-col gap-4">
          <Input label={t('chain.wizard.name')} name="hotel-name" value={values.name} onChange={set('name')} error={errors.name} maxLength={200} placeholder={t('chain.wizard.namePlaceholder')} disabled={busy} required />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t('chain.wizard.code')} name="hotel-code" value={values.code} onChange={(event) => change('code', event.target.value.toUpperCase())} error={errors.code} maxLength={20} placeholder={t('chain.wizard.codePlaceholder')} disabled={busy} required />
            <Input label={t('chain.common.currency')} name="hotel-currency" value={values.currency} onChange={(event) => change('currency', event.target.value.toUpperCase())} error={errors.currency} maxLength={3} disabled={busy} required />
          </div>
          <Input label={t('chain.wizard.timezone')} name="hotel-timezone" list={zoneListId} value={values.timezone} onChange={set('timezone')} error={errors.timezone} disabled={busy} required />
          <datalist id={zoneListId}>
            {TIME_ZONES.map((zone) => <option key={zone} value={zone} />)}
          </datalist>
          <Input label={t('chain.wizard.address')} name="hotel-address" value={values.address} onChange={set('address')} error={errors.address} maxLength={500} disabled={busy} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t('chain.wizard.phone')} name="hotel-phone" value={values.phone} onChange={set('phone')} error={errors.phone} maxLength={40} disabled={busy} />
            <Input label={t('chain.common.email')} name="hotel-email" type="email" value={values.email} onChange={set('email')} error={errors.email} maxLength={200} disabled={busy} />
          </div>
          <p className="text-xs text-ink-muted">{t('chain.wizard.codeHint')}</p>
        </form>
      )}

      {step === 1 && (
        <div className="flex flex-col gap-4">
          <Select
            label={t('chain.wizard.source')}
            name="hotel-source"
            value={values.sourceHotelId}
            onChange={set('sourceHotelId')}
            options={sources.map((item) => ({ value: item.id, label: `${item.name} (${item.code}, ${item.currency})` }))}
            error={errors.sourceHotelId}
            disabled={busy}
          />
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-semibold text-ink">{t('chain.wizard.copyLegend')}</legend>
            {HOTEL_COPY_GROUPS.map((group) => {
              const blocked = group === 'ROOM_TYPES' && currencyDiffers;
              return (
                <Checkbox
                  key={group}
                  name={`copy-${group}`}
                  label={t(`chain.copyGroup.${group}`)}
                  hint={blocked ? t('chain.wizard.currencyBlocked', { from: source?.currency, to: values.currency.toUpperCase() }) : t(`chain.copyGroupHint.${group}`)}
                  checked={copy.includes(group)}
                  onChange={toggle(group)}
                  disabled={busy || blocked}
                />
              );
            })}
            {errors.copy && <p className="text-sm text-danger-ink">{errors.copy}</p>}
          </fieldset>
          {currencyDiffers && copy.includes('GENERAL') && (
            <Alert tone="warning">{t('chain.wizard.currencyWarning')}</Alert>
          )}
          <p className="text-xs text-ink-muted">{t('chain.wizard.neverCopied')}</p>
        </div>
      )}

      {step === 2 && (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Summary label={t('chain.common.hotel')} value={`${values.name} (${values.code})`} />
          <Summary label={t('chain.wizard.currencyTimezone')} value={`${values.currency} · ${values.timezone}`} />
          <Summary label={t('chain.wizard.sourceHotel')} value={source ? `${source.name} (${source.code})` : '—'} />
          <Summary label={t('chain.wizard.copyLegend')} value={copy.length ? copy.map((group) => t(`chain.copyGroup.${group}`)).join(', ') : t('chain.wizard.nothing')} />
          <div className="sm:col-span-2">
            <Alert tone="info">{t('chain.wizard.adminNote')}</Alert>
          </div>
        </dl>
      )}
    </Modal>
  );
}

/** @param {{ label: string, value: string }} props */
function Summary({ label, value }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="font-semibold text-ink">{value}</dd>
    </div>
  );
}
