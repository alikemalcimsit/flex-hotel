import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isCoreModule } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { inCatalogOrder, lostModules, moduleLabel, problemList, problemsByModule } from '../../lib/licenseView.js';
import { platformPost, platformPut } from '../../lib/platformApi.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ModulePicker } from './ModulePicker.jsx';

const KEY_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

/**
 * Paket oluştur / düzenle penceresi. `pkg` yoksa yeni paket. FULL paket salt okunurdur (modülleri ve pasifliği değişmez).
 * Paketi kullanan otellerin modül kaybetmesine yol açan kayıt, kaybı listeleyen onay ister.
 */
export function PackageEditor({ pkg, catalog, onClose }) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const isNew = !pkg;
  const isReadOnly = pkg?.allModules === true;
  const [form, setForm] = useState(() => ({
    key: pkg?.key ?? '',
    name: pkg?.name ?? '',
    description: pkg?.description ?? '',
    modules: (pkg?.modules ?? []).filter((key) => !isCoreModule(key)),
    isActive: pkg?.isActive ?? true,
    isPublic: pkg?.isPublic ?? false,
  }));
  const [errors, setErrors] = useState({});
  const [problems, setProblems] = useState([]);
  const [confirmLost, setConfirmLost] = useState(null);

  const nameOf = useMemo(() => {
    const byKey = new Map(catalog.modules.map((module) => [module.key, module]));
    return (key) => moduleLabel(byKey.get(key), locale, key);
  }, [catalog, locale]);
  const patch = (changes) => setForm((current) => ({ ...current, ...changes }));

  const save = useMutation({
    mutationFn: (body) => (isNew ? platformPost('/platform/packages', body) : platformPut(`/platform/packages/${pkg.id}`, body)),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['platform', 'packages'] });
      queryClient.invalidateQueries({ queryKey: ['platform', 'hotels'] });
      const affected = Array.isArray(data?.affectedHotels) ? data.affectedHotels.length : data?.affectedHotels;
      toastSuccess(affected ? t('platform.packages.savedAffected', { count: affected }) : t('platform.packages.saved'));
      onClose();
    },
    onError: (error) => {
      setConfirmLost(null);
      const list = problemList(error.details);
      setProblems(list);
      if (error.fields) setErrors(error.fields);
      toastError(list.length > 0 ? t('platform.sub.problems') : error.message);
    },
  });

  function buildBody() {
    const body = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      modules: inCatalogOrder(form.modules),
      isActive: form.isActive,
      isPublic: form.isPublic,
    };
    return isNew ? { key: form.key.trim().toUpperCase(), ...body } : body;
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (isReadOnly) return;
    const next = {};
    if (isNew && !KEY_PATTERN.test(form.key.trim().toUpperCase())) next.key = t('platform.packages.keyInvalid');
    if (!form.name.trim()) next.name = t('platform.packages.nameRequired');
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setProblems([]);
    const lost = isNew ? [] : lostModules(pkg.modules, form.modules);
    if (lost.length > 0 && pkg.hotelCount > 0) setConfirmLost(lost);
    else save.mutate(buildBody());
  }

  return (
    <>
      <Modal
        open
        size="xl"
        title={isNew ? t('platform.packages.newTitle') : isReadOnly ? t('platform.packages.viewTitle', { name: pkg.name }) : t('platform.packages.editTitle', { name: pkg.name })}
        onClose={onClose}
        footer={
          <>
            <Button variant="outline" onClick={onClose}>{isReadOnly ? t('common.close') : t('common.cancel')}</Button>
            {!isReadOnly && (
              <Button type="submit" form="package-form" icon="check" disabled={save.isPending}>
                {save.isPending ? t('platform.sub.saving') : t('common.save')}
              </Button>
            )}
          </>
        }
      >
        <form id="package-form" onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
          {isReadOnly && <Alert tone="info">{t('platform.packages.fullReadOnly')}</Alert>}
          {problems.length > 0 && (
            <Alert tone="danger" title={t('platform.sub.problems')}>
              <ul className="list-inside list-disc text-sm">
                {problems.map((problem, index) => (
                  <li key={`${problem.module}-${index}`}>{problem.message}</li>
                ))}
              </ul>
            </Alert>
          )}
          <div className="grid gap-5 md:grid-cols-2">
            <Input
              label={t('platform.packages.key')}
              value={form.key}
              disabled={!isNew}
              error={errors.key}
              placeholder="STANDARD"
              onChange={(event) => patch({ key: event.target.value.toUpperCase() })}
            />
            <Input label={t('platform.packages.name')} value={form.name} disabled={isReadOnly} error={errors.name} maxLength={80} onChange={(event) => patch({ name: event.target.value })} />
            <Textarea className="md:col-span-2" label={t('platform.packages.descriptionLabel')} value={form.description} disabled={isReadOnly} maxLength={1000} onChange={(event) => patch({ description: event.target.value })} />
            <Checkbox label={t('platform.packages.isActive')} hint={t('platform.packages.isActiveHint')} checked={form.isActive} disabled={isReadOnly} onChange={(event) => patch({ isActive: event.target.checked })} />
            <Checkbox label={t('platform.packages.isPublic')} hint={t('platform.packages.isPublicHint')} checked={form.isPublic} disabled={isReadOnly} onChange={(event) => patch({ isPublic: event.target.checked })} />
          </div>
          <div>
            <h3 className="mb-1 text-sm font-bold text-ink">{t('platform.packages.modulesTitle', { count: form.modules.length })}</h3>
            <p className="mb-4 text-xs text-ink-muted">{t('platform.packages.modulesHint')}</p>
            <ModulePicker modules={catalog.modules} value={form.modules} onChange={(modules) => patch({ modules })} disabled={isReadOnly} problems={problemsByModule({ problems })} />
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(confirmLost)}
        size="md"
        title={t('platform.packages.confirmTitle')}
        onClose={() => (save.isPending ? undefined : setConfirmLost(null))}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmLost(null)} disabled={save.isPending}>{t('common.cancel')}</Button>
            <Button variant="danger" icon="check" onClick={() => save.mutate(buildBody())} disabled={save.isPending}>
              {save.isPending ? t('platform.sub.saving') : t('platform.sub.confirm.submit')}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-ink-soft">{t('platform.packages.confirmText', { count: pkg?.hotelCount ?? 0 })}</p>
        <ul className="mt-4 max-h-64 list-inside list-disc overflow-y-auto text-sm font-semibold text-ink">
          {(confirmLost ?? []).map((key) => (
            <li key={key}>{nameOf(key)}</li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-ink-muted">{t('platform.sub.confirm.dataKept')}</p>
      </Modal>
    </>
  );
}
