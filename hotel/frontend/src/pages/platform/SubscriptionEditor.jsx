import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LICENSE_STATUSES, isCoreModule } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useI18n } from '../../i18n/index.jsx';
import {
  effectiveOf,
  emptyToNull,
  inCatalogOrder,
  moduleLabel,
  problemList,
  problemsByModule,
  saveImpact,
  toDateInput,
} from '../../lib/licenseView.js';
import { platformPut } from '../../lib/platformApi.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ModulePicker } from './ModulePicker.jsx';

const NO_PACKAGE = '';
const FULL_PACKAGE_KEY = 'FULL';

/** Abonelik kaydından / eski kayıttan form başlangıcı. */
function initialForm(detail, packages) {
  const { subscription } = detail;
  const packageById = new Map(packages.map((pkg) => [pkg.id, pkg]));
  if (!subscription) {
    // Eski kayıt (abonelik yok = sınırsız): FULL pakete bağlayıp kaydetmek hiçbir şeyi değiştirmez.
    const full = packages.find((pkg) => pkg.key === FULL_PACKAGE_KEY);
    return { packageId: full?.id ?? NO_PACKAGE, enabled: (full?.modules ?? []).filter((key) => !isCoreModule(key)), status: 'ACTIVE', trialEndsAt: '', validFrom: '', validTo: '', notes: '' };
  }
  const base = packageById.get(subscription.packageId)?.modules ?? [];
  const enabled = effectiveOf({ packageModules: base, extraModules: subscription.extraModules, removedModules: subscription.removedModules }).filter((key) => !isCoreModule(key));
  return {
    packageId: subscription.packageId ?? NO_PACKAGE,
    enabled,
    status: subscription.status,
    trialEndsAt: toDateInput(subscription.trialEndsAt),
    validFrom: toDateInput(subscription.validFrom),
    validTo: toDateInput(subscription.validTo),
    notes: subscription.notes ?? '',
  };
}

/**
 * Otel aboneliği düzenleyicisi: paket seçimi, ek / çıkarılan modüller (etkin kümeden türetilir), durum, tarihler, not.
 * Yüksek etkili kayıtlar (askıya alma / iptal, etkin modülü kaldırma) otelin neyi kaybedeceğini listeleyen onay ister.
 */
export function SubscriptionEditor({ hotelId, detail, packages, catalog }) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => initialForm(detail, packages));
  const [fieldErrors, setFieldErrors] = useState({});
  const [problems, setProblems] = useState([]);
  const [impact, setImpact] = useState(null);

  const catalogByKey = useMemo(() => new Map(catalog.modules.map((module) => [module.key, module])), [catalog]);
  const nameOf = (key) => moduleLabel(catalogByKey.get(key), locale, key);
  const selectedPackage = packages.find((pkg) => pkg.id === form.packageId) ?? null;
  const baseModules = useMemo(() => (selectedPackage?.modules ?? []).filter((key) => !isCoreModule(key)), [selectedPackage]);

  const extraModules = inCatalogOrder(form.enabled.filter((key) => !baseModules.includes(key)));
  const removedModules = inCatalogOrder(baseModules.filter((key) => !form.enabled.includes(key)));
  const preview = effectiveOf({ packageModules: baseModules, extraModules, removedModules });
  const marks = useMemo(() => {
    const result = {};
    for (const key of form.enabled) result[key] = baseModules.includes(key) ? 'package' : 'extra';
    for (const key of baseModules) if (!form.enabled.includes(key)) result[key] = 'removed';
    return result;
  }, [form.enabled, baseModules]);

  const patch = (changes) => setForm((current) => ({ ...current, ...changes }));
  const activePackages = packages.filter((pkg) => pkg.isActive || pkg.id === detail.subscription?.packageId);

  function changePackage(packageId) {
    const next = packages.find((pkg) => pkg.id === packageId);
    patch({ packageId, enabled: (next?.modules ?? []).filter((key) => !isCoreModule(key)) });
    setProblems([]);
  }

  const save = useMutation({
    mutationFn: (body) => platformPut(`/platform/hotels/${hotelId}/subscription`, body),
    onSuccess: () => {
      setProblems([]);
      setImpact(null);
      queryClient.invalidateQueries({ queryKey: ['platform', 'hotel', hotelId] });
      queryClient.invalidateQueries({ queryKey: ['platform', 'hotels'] });
      toastSuccess(t('platform.sub.saved'));
    },
    onError: (error) => {
      setImpact(null);
      const list = problemList(error.details);
      setProblems(list);
      if (error.fields && Object.keys(error.fields).length > 0) setFieldErrors(error.fields);
      toastError(list.length > 0 ? t('platform.sub.problems') : error.message);
    },
  });

  function buildBody() {
    return {
      packageId: form.packageId || null,
      extraModules,
      removedModules,
      status: form.status,
      trialEndsAt: emptyToNull(form.trialEndsAt),
      validFrom: emptyToNull(form.validFrom),
      validTo: emptyToNull(form.validTo),
      notes: emptyToNull(form.notes),
    };
  }

  function handleSubmit(event) {
    event.preventDefault();
    const errors = {};
    if (form.status === 'TRIAL' && !form.trialEndsAt) errors.trialEndsAt = t('platform.sub.trialRequired');
    if (form.validFrom && form.validTo && form.validTo < form.validFrom) errors.validTo = t('platform.sub.rangeInvalid');
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setProblems([]);
    const result = saveImpact({
      previousStatus: detail.subscription?.status ?? null,
      nextStatus: form.status,
      previousEffective: detail.effectiveModules,
      nextEffective: preview,
      previousFull: detail.license.full,
    });
    if (result.required) setImpact(result);
    else save.mutate(buildBody());
  }

  const problemMap = problemsByModule({ problems });

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-7" noValidate>
      <Card title={t('platform.sub.title')} description={t('platform.sub.description')}>
        <div className="grid gap-5 md:grid-cols-2">
          <Select
            label={t('platform.sub.package')}
            value={form.packageId}
            onChange={(event) => changePackage(event.target.value)}
            options={[{ value: NO_PACKAGE, label: t('platform.sub.noPackage') }, ...activePackages.map((pkg) => ({ value: pkg.id, label: `${pkg.name} (${pkg.key})${pkg.isActive ? '' : ` — ${t('platform.packages.inactive')}`}` }))]}
          />
          <Select
            label={t('platform.sub.status')}
            value={form.status}
            onChange={(event) => patch({ status: event.target.value })}
            options={LICENSE_STATUSES.map((value) => ({ value, label: t(`platform.sub.statusOption.${value}`) }))}
          />
          <Input label={t('platform.sub.trialEndsAt')} type="date" value={form.trialEndsAt} error={fieldErrors.trialEndsAt} onChange={(event) => patch({ trialEndsAt: event.target.value })} />
          <div className="hidden md:block" />
          <Input label={t('platform.sub.validFrom')} type="date" value={form.validFrom} error={fieldErrors.validFrom} onChange={(event) => patch({ validFrom: event.target.value })} />
          <Input label={t('platform.sub.validTo')} type="date" value={form.validTo} error={fieldErrors.validTo} onChange={(event) => patch({ validTo: event.target.value })} />
          <Textarea className="md:col-span-2" label={t('platform.sub.notes')} value={form.notes} maxLength={1000} onChange={(event) => patch({ notes: event.target.value })} />
        </div>
        <p className="mt-4 text-xs text-ink-muted">{t('platform.sub.dateHint')}</p>
      </Card>

      <Card title={t('platform.sub.modulesTitle')} description={t('platform.sub.modulesDescription')}>
        {problems.length > 0 && (
          <Alert tone="danger" title={t('platform.sub.problems')} className="mb-5">
            <ul className="list-inside list-disc text-sm">
              {problems.map((problem, index) => (
                <li key={`${problem.module}-${index}`}>{problem.message}</li>
              ))}
            </ul>
          </Alert>
        )}
        <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span>
            <strong>{t('platform.sub.extra')}:</strong> {extraModules.length > 0 ? extraModules.map(nameOf).join(', ') : '—'}
          </span>
          <span>
            <strong>{t('platform.sub.removed')}:</strong> {removedModules.length > 0 ? removedModules.map(nameOf).join(', ') : '—'}
          </span>
        </div>
        <ModulePicker modules={catalog.modules} value={form.enabled} onChange={(enabled) => patch({ enabled })} problems={problemMap} marks={marks} />
      </Card>

      <Card title={t('platform.sub.previewTitle')} description={t('platform.sub.previewDescription', { count: preview.length })}>
        <ul className="flex flex-wrap gap-2">
          {preview.map((key) => (
            <li key={key}>
              <Badge tone={isCoreModule(key) ? 'neutral' : 'success'} dot={false}>{nameOf(key)}</Badge>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-ink-muted">{t('platform.sub.previewNote')}</p>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-xs text-ink-muted">{t('platform.sub.auditHint')}</p>
        <Button type="submit" icon="check" disabled={save.isPending}>
          {save.isPending ? t('platform.sub.saving') : t('common.save')}
        </Button>
      </div>

      <Modal
        open={Boolean(impact)}
        title={t(impact?.reason === 'STATUS' ? 'platform.sub.confirm.statusTitle' : 'platform.sub.confirm.modulesTitle')}
        onClose={() => (save.isPending ? undefined : setImpact(null))}
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setImpact(null)} disabled={save.isPending}>{t('common.cancel')}</Button>
            <Button variant="danger" icon="check" onClick={() => save.mutate(buildBody())} disabled={save.isPending}>
              {save.isPending ? t('platform.sub.saving') : t('platform.sub.confirm.submit')}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-ink-soft">
          {t(impact?.reason === 'STATUS' ? 'platform.sub.confirm.statusText' : 'platform.sub.confirm.modulesText', { hotel: detail.hotel.name, count: impact?.lost.length ?? 0 })}
        </p>
        <ul className="mt-4 max-h-64 list-inside list-disc overflow-y-auto text-sm font-semibold text-ink">
          {(impact?.lost ?? []).map((key) => (
            <li key={key}>{nameOf(key)}</li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-ink-muted">{t('platform.sub.confirm.dataKept')}</p>
      </Modal>
    </form>
  );
}
