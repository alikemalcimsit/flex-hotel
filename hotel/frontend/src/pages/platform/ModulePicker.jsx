import { useMemo, useState } from 'react';
import { Alert, Badge, Checkbox } from '@hotelos/ui';
import { useI18n } from '../../i18n/index.jsx';
import { addWithDependencies, groupModules, moduleLabel, removeWithDependents } from '../../lib/licenseView.js';

/**
 * Modül seçici (paket tasarımı + otel aboneliği). Kategorilere göre gruplu onay kutuları; çekirdek modül listelenmez
 * (her zaman açık). Bağımlılık yardımcısı: bir modülü işaretlemek bağımlılıklarını da ekler; bir modülü kaldırmak ona
 * dayananları da kaldırır — ikisi de uyarıyla gösterilir.
 *
 * @param {{
 *   modules: Array<{ key: string, name: string, nameEn?: string, description?: string, core: boolean, dependsOn: string[] }>,
 *   value: readonly string[],
 *   onChange: (next: string[]) => void,
 *   disabled?: boolean,
 *   problems?: Record<string, string>,
 *   marks?: Record<string, 'package' | 'extra' | 'removed'>,
 * }} props `marks`: abonelik düzenleyicide modülün kaynağı (paketten / ek / çıkarılan) rozeti
 */
export function ModulePicker({ modules, value, onChange, disabled = false, problems = {}, marks }) {
  const { t, locale } = useI18n();
  const [notice, setNotice] = useState(null);
  const optional = useMemo(() => modules.filter((module) => !module.core), [modules]);
  const groups = useMemo(() => groupModules(optional), [optional]);
  const byKey = useMemo(() => new Map(modules.map((module) => [module.key, module])), [modules]);
  const selected = useMemo(() => new Set(value), [value]);
  const nameOf = (key) => moduleLabel(byKey.get(key), locale, key);

  function toggle(key, isChecked) {
    if (isChecked) {
      const { next, added } = addWithDependencies(value, key);
      setNotice(added.length > 0 ? { tone: 'info', text: t('platform.picker.addedDeps', { module: nameOf(key), deps: added.map(nameOf).join(', ') }) } : null);
      onChange(next);
      return;
    }
    const { next, dependents } = removeWithDependents(value, key);
    setNotice(dependents.length > 0 ? { tone: 'warning', text: t('platform.picker.removedDependents', { module: nameOf(key), dependents: dependents.map(nameOf).join(', ') }) } : null);
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-5">
      {notice && (
        <Alert tone={notice.tone}>
          <span role="status">{notice.text}</span>
        </Alert>
      )}
      {groups.map((group) => (
        <fieldset key={group.category} className="rounded-panel border border-line p-4">
          <legend className="px-2 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
            {t(`license.category.${group.category}`)}
            <span className="ml-2 font-semibold normal-case tracking-normal">
              ({group.modules.filter((module) => selected.has(module.key)).length}/{group.modules.length})
            </span>
          </legend>
          <ul className="grid gap-x-6 gap-y-3 md:grid-cols-2">
            {group.modules.map((module) => {
              const mark = marks?.[module.key];
              return (
                <li key={module.key} className="min-w-0">
                  <Checkbox
                    label={moduleLabel(module, locale)}
                    checked={selected.has(module.key)}
                    disabled={disabled}
                    onChange={(event) => toggle(module.key, event.target.checked)}
                    hint={module.dependsOn.length > 0 ? t('platform.picker.needs', { deps: module.dependsOn.map(nameOf).join(', ') }) : undefined}
                  />
                  {mark && mark !== 'package' && (
                    <Badge tone={mark === 'extra' ? 'success' : 'danger'} className="ml-7 mt-1">
                      {t(`platform.picker.mark.${mark}`)}
                    </Badge>
                  )}
                  {problems[module.key] && <p className="ml-7 mt-1 text-xs font-semibold text-danger-ink">{problems[module.key]}</p>}
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}
    </div>
  );
}
