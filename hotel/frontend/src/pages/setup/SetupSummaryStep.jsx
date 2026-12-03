import { MODULE_CATALOG } from '@hotelos/hotel-contracts';
import { Alert } from '@hotelos/ui';
import { useI18n, useT } from '../../i18n/index.jsx';
import { moduleLabel } from '../../lib/licenseView.js';
import { roomCountOf } from '../../lib/setupForm.js';

/** @param {{ label: string, value: string }} props */
function Row({ label, value }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="font-semibold text-ink">{value}</dd>
    </div>
  );
}

/**
 * Adım 6: özet. Eksik zorunlu adım varsa uyarır (tamamlama düğmesi ekranda kapanır).
 *
 * @param {{ templateKey: string | null, form: any, saved: Record<string, unknown>, missing: string[] }} props
 */
export function SetupSummaryStep({ templateKey, form, saved, missing }) {
  const t = useT();
  const { locale } = useI18n();
  const none = t('setup.summary.none');
  const rooms = roomCountOf(form.ROOMS.groups);
  const modules = form.MODULES.modules.map((key) => moduleLabel(MODULE_CATALOG.find((module) => module.key === key), locale, key));
  return (
    <div className="flex flex-col gap-4">
      {missing.length > 0 && <Alert tone="warning">{t('setup.summary.missing', { steps: missing.map((step) => t(`setup.step.${step}`)).join(', ') })}</Alert>}
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        <Row label={t('setup.summary.type')} value={templateKey ? t(`setup.template.${templateKey}.label`) : none} />
        <Row label={t('setup.summary.hotel')} value={form.HOTEL.name || none} />
        <Row label={t('setup.summary.currency')} value={`${form.HOTEL.currency} · ${form.HOTEL.timezone}`} />
        <Row label={t('setup.summary.times')} value={`${form.HOTEL.checkInTime} / ${form.HOTEL.checkOutTime}`} />
        <Row label={t('setup.summary.roomTypes')} value={form.ROOMS.roomTypes.map((type) => type.code).join(', ') || none} />
        <Row label={t('setup.summary.rooms')} value={rooms.error ?? String(rooms.count)} />
        <Row label={t('setup.summary.seasons')} value={saved.SEASONS && form.SEASONS.seasons.length ? form.SEASONS.seasons.map((season) => season.name).join(', ') : none} />
        <Row label={t('setup.summary.users')} value={form.USERS.users.length ? form.USERS.users.map((user) => user.email).join(', ') : none} />
        <Row label={t('setup.summary.modules')} value={modules.length ? modules.join(', ') : none} />
      </dl>
      <Alert tone="info">{t('setup.summary.note')}</Alert>
    </div>
  );
}
