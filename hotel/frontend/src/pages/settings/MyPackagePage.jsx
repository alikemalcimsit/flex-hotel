import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Card, Icon } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useI18n } from '../../i18n/index.jsx';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { daysLeftView, groupModules, isLicenseEndingSoon, licenseStateView, moduleLabel } from '../../lib/licenseView.js';

/** Bir modül satırı: ad, açıklama, bağımlılık ve durum (salt okunur). */
function ModuleRow({ module, byKey, locale, t }) {
  const isOn = module.core || module.licensed;
  const dependencies = module.dependsOn.map((key) => moduleLabel(byKey.get(key), locale, key));
  return (
    <li className={`flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3.5 ${isOn ? '' : 'opacity-60'}`}>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-bold text-ink">
          <Icon name={isOn ? 'checkCircle' : 'lock'} className={`size-4 shrink-0 ${isOn ? 'text-success' : 'text-ink-muted'}`} />
          {moduleLabel(module, locale)}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{module.description}</p>
        {dependencies.length > 0 && (
          <p className="mt-1 text-xs text-ink-muted">
            {t('license.my.needs', { module: moduleLabel(module, locale), needs: dependencies.join(', ') })}
          </p>
        )}
      </div>
      <div className="shrink-0">
        {module.core ? (
          <Badge tone="info">{t('license.my.core')}</Badge>
        ) : module.licensed ? (
          <Badge tone="success">{t('license.my.included')}</Badge>
        ) : (
          <Badge tone="neutral">{t('license.my.notIncluded')}</Badge>
        )}
      </div>
    </li>
  );
}

/**
 * Paketim (modül 72): otelin paketi, durumu, tarihleri ve modül listesi — SALT OKUNUR. Paketi / modülleri FlexAI ekibi
 * (platform) yönetir; fiyat bilgisi yoktur.
 */
export function MyPackagePage({ embedded = false }) {
  const { t, locale } = useI18n();
  const licenseQuery = useQuery({ queryKey: ['license', 'me'], queryFn: () => api('/license/me') });
  const catalogQuery = useQuery({ queryKey: ['license', 'catalog'], queryFn: () => api('/license/catalog') });

  const catalog = catalogQuery.data;
  const license = licenseQuery.data;
  const byKey = useMemo(() => new Map((catalog?.modules ?? []).map((module) => [module.key, module])), [catalog]);
  const groups = useMemo(() => groupModules(catalog?.modules ?? []), [catalog]);

  const header = embedded ? (
    <p className="max-w-3xl text-sm text-ink-muted">{t('license.my.description')}</p>
  ) : (
    <PageHeader title={t('license.my.title')} description={t('license.my.description')} />
  );
  if (licenseQuery.isPending || licenseQuery.isError) {
    return (
      <div className="flex flex-col gap-7">
        {header}
        <QueryFallback query={licenseQuery} errorTitle={t('license.my.loadFailed')} />
      </div>
    );
  }

  const state = licenseStateView(license);
  const remaining = daysLeftView(license);
  const modules = catalog?.modules ?? [];
  const optional = modules.filter((module) => !module.core);
  const openCount = optional.filter((module) => module.licensed).length;
  const isClosed = license.state === 'EXPIRED' || license.state === 'SUSPENDED' || license.state === 'CANCELLED' || license.state === 'NOT_STARTED';
  const endDate = license.state === 'TRIAL' ? license.trialEndsAt : license.validTo;

  return (
    <div className="flex flex-col gap-7">
      {header}

      {isClosed && (
        <Alert tone="danger" title={t(`license.my.closed.${license.state}.title`)}>
          {t(`license.my.closed.${license.state}.text`)}
        </Alert>
      )}
      {!isClosed && isLicenseEndingSoon(license) && (
        <Alert tone="warning" title={t('license.my.endingSoon.title')}>
          {t('license.my.endingSoon.text', { date: formatDate(license.endsAt) })}
        </Alert>
      )}

      <Card title={t('license.my.summary')}>
        <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('license.my.package')}</dt>
            <dd className="mt-1 text-base font-bold text-ink">{license.package?.name ?? t('license.my.noPackage')}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('license.my.status')}</dt>
            <dd className="mt-1">
              <Badge tone={state.tone}>{t(state.key)}</Badge>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('license.my.validFrom')}</dt>
            <dd className="mt-1 text-sm text-ink">{license.validFrom ? formatDate(license.validFrom) : '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{license.state === 'TRIAL' ? t('license.my.trialEnds') : t('license.my.validTo')}</dt>
            <dd className="mt-1 text-sm text-ink">
              {endDate ? formatDate(endDate) : t('license.my.noEnd')}
              {remaining && <span className="ml-2 text-xs text-ink-muted">({t(remaining.key, remaining.vars)})</span>}
            </dd>
          </div>
        </dl>
        {license.legacy && <p className="mt-5 text-sm text-ink-muted">{t('license.my.legacyNote')}</p>}
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <SummaryTile label={t('license.my.tile.open')} value={openCount} hint={t('license.my.tile.openHint', { total: optional.length })} icon="package" />
        <SummaryTile label={t('license.my.tile.core')} value={modules.length - optional.length} hint={t('license.my.tile.coreHint')} icon="lock" />
      </div>

      <Alert tone="info">{t('license.my.contact')}</Alert>

      {catalogQuery.isPending || catalogQuery.isError ? (
        <QueryFallback query={catalogQuery} errorTitle={t('license.my.catalogFailed')} />
      ) : (
        groups.map((group) => (
          <Card key={group.category} title={t(`license.category.${group.category}`)}>
            <ul className="-my-3.5 divide-y divide-line">
              {group.modules.map((module) => (
                <ModuleRow key={module.key} module={module} byKey={byKey} locale={locale} t={t} />
              ))}
            </ul>
          </Card>
        ))
      )}
    </div>
  );
}
