import { useState } from 'react';
import { MODULE_CATALOG, isCoreModule, moduleClosure } from '@hotelos/hotel-contracts';
import { Alert, Badge, Checkbox } from '@hotelos/ui';
import { useI18n, useT } from '../../i18n/index.jsx';
import { addWithDependencies, groupModules, moduleLabel, removeWithDependents } from '../../lib/licenseView.js';

/**
 * Adım 5: modüller. Yalnız bu tesis türünde kurulabilen, çekirdek olmayan modüller; bağımlılıklar kendiliğinden eklenir /
 * birlikte kaldırılır. Kiracı kendi kurulumunda lisansının (`licensed`) dışındakini seçemez (`null`: platform, hepsi serbest).
 *
 * @param {{ vertical: string, selected: string[], recommended: readonly string[], licensed: readonly string[] | null, error?: string, disabled: boolean, onChange: (next: string[]) => void }} props
 */
export function SetupModulesStep({ vertical, selected, recommended, licensed, error, disabled, onChange }) {
  const t = useT();
  const { locale } = useI18n();
  const [note, setNote] = useState(null);
  const labelOf = (key) => moduleLabel(MODULE_CATALOG.find((module) => module.key === key), locale, key);
  const isLicensed = (key) => licensed === null || moduleClosure([key]).every((dependency) => isCoreModule(dependency) || licensed.includes(dependency));
  const candidates = MODULE_CATALOG.filter((module) => !module.core && (module.vertical === null || module.vertical === vertical));

  function toggle(key, checked) {
    if (checked) {
      const { next, added } = addWithDependencies(selected, key);
      onChange(next);
      setNote(added.length ? t('setup.modules.addedDeps', { modules: added.map(labelOf).join(', ') }) : null);
    } else {
      const { dependents, next } = removeWithDependents(selected, key);
      onChange(next);
      setNote(dependents.length ? t('setup.modules.removedDeps', { modules: dependents.map(labelOf).join(', ') }) : null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-ink-soft">{t('setup.modules.hint')}</p>
      {note && <Alert tone="info">{note}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {groupModules(candidates).map(({ category, modules }) => (
        <fieldset key={category} className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-semibold text-ink">{t(`license.category.${category}`)}</legend>
          {modules.map((module) => {
            const allowed = isLicensed(module.key);
            return (
              <Checkbox
                key={module.key}
                name={`setup-module-${module.key}`}
                label={labelOf(module.key)}
                hint={allowed ? module.description : t('setup.modules.notLicensed')}
                checked={selected.includes(module.key)}
                disabled={disabled || !allowed}
                onChange={(event) => toggle(module.key, event.target.checked)}
              />
            );
          })}
        </fieldset>
      ))}
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
        {t('setup.modules.count', { count: selected.length })}
        {recommended.length > 0 && <Badge tone="neutral">{t('setup.modules.recommended')}: {recommended.length}</Badge>}
      </p>
    </div>
  );
}
