import { useEffect, useMemo, useState } from 'react';
import { MAX_ONLINE_ORDER_ZONES, onlineOrderSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { Switch } from '../../components/Switch.jsx';
import { useT } from '../../i18n/index.jsx';
import { expandHours, groupHours, hoursSummary, slotOptions, weekdayShort } from '../../lib/onlineOrder.js';
import { useOnlineOrderSettings, useSaveOnlineOrderSettings } from '../../lib/onlineOrderQueries.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { qrSvg } from '../../lib/qr.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { validateWith } from '../../lib/validate.js';
import { DeliveryTabs } from './DeliveryTabs.jsx';

const DAYS = [1, 2, 3, 4, 5, 6, 7];
const blankZone = () => ({ code: '', name: '', fee: '0', minOrder: '0', minutes: '45' });

/** Ayar → form değerleri (sayılar metin; saatler satır satır). @param {any} settings */
const toForm = (settings) => ({
  ...settings,
  slotMinutes: String(settings.slotMinutes),
  maxOrdersPerSlot: String(settings.maxOrdersPerSlot),
  paymentMinutes: String(settings.paymentMinutes),
  confirmMinutes: String(settings.confirmMinutes),
  maxActivePerPhone: String(settings.maxActivePerPhone),
  outletId: settings.outletId ?? '',
  notice: settings.notice ?? '',
  hourRows: groupHours(settings.hours),
  zones: settings.zones.map((zone) => ({ ...zone, minutes: String(zone.minutes) })),
});

/**
 * Online sipariş sayfasının ayarı (modül 42'nin public sayfası; Restoran → Paket servis → Online sipariş). Açma /
 * kapama, paket servis noktası, ödeme seçenekleri (online ödeme Sanal POS hazırken), açık saatler, dilim sınırı,
 * teslim bölgeleri (ücret, en az tutar, süre), ödeme / onay süreleri, telefon başına sınır, müşteriye not; sayfanın
 * bağlantısı + QR; yemek platformları (doküman bekleniyor). Düzenleme `pos.setup`; diğerleri okur.
 */
export function OnlineOrderSettingsPage() {
  const t = useT();
  const query = useOnlineOrderSettings();
  const canSetup = useCan()(PERMISSIONS.POS_SETUP);
  return (
    <div className="flex flex-col gap-4">
      <DeliveryTabs />
      {query.isPending ? <Spinner className="py-6" /> : query.isError ? <Alert tone="danger" title={t('pos.onlineSettings.loadFailed')}>{query.error.message}</Alert> : <SettingsForm data={query.data} canSetup={canSetup} />}
    </div>
  );
}

/** @param {{ data: any, canSetup: boolean }} props */
function SettingsForm({ data, canSetup }) {
  const t = useT();
  const [values, setValues] = useState(() => toForm(data.settings));
  const [errors, setErrors] = useState({});
  const save = useSaveOnlineOrderSettings();
  useEffect(() => setValues(toForm(data.settings)), [data.settings]);
  const busy = save.isPending;
  const locked = busy || !canSetup;
  const set = (patch) => setValues((current) => ({ ...current, ...patch }));
  const outlets = data.outlets.filter((outlet) => outlet.isActive);

  function submit(event) {
    event.preventDefault();
    const { hourRows, ...rest } = values;
    const body = { ...rest, outletId: values.outletId || null, notice: values.notice || null, hours: expandHours(hourRows), zones: values.zones };
    const checked = validateWith(onlineOrderSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data, { onError: (error) => { setErrors(error.fields ?? {}); toastError(error.message); } });
  }

  const setZone = (index, patch) => set({ zones: values.zones.map((zone, at) => (at === index ? { ...zone, ...patch } : zone)) });
  const setRow = (index, patch) => set({ hourRows: values.hourRows.map((row, at) => (at === index ? { ...row, ...patch } : row)) });

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Card title={t('pos.onlineSettings.title')} description={t('pos.onlineSettings.description')}>
        <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-4">
          <Switch label={t('pos.onlineSettings.enabled')} showLabel checked={values.isEnabled} onChange={(isEnabled) => set({ isEnabled })} disabled={locked} />
          {errors.isEnabled && <p className="text-xs text-danger-ink">{errors.isEnabled}</p>}
          <Select
            label={t('pos.onlineSettings.outlet')}
            value={values.outletId}
            onChange={(event) => set({ outletId: event.target.value })}
            options={[{ value: '', label: t('pos.onlineSettings.pick') }, ...outlets.map((outlet) => ({ value: outlet.id, label: outlet.name }))]}
            error={errors.outletId}
            disabled={locked}
          />
          {outlets.length === 0 && <Alert tone="warning" title={t('pos.deliveryForm.noOutlet')}>{t('pos.deliveryBoard.noOutletHint')}</Alert>}

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold text-ink">{t('pos.onlineSettings.paymentOptions')}</legend>
            <Checkbox label={t('pos.onlineSettings.doorCash')} checked={values.allowDoorCash} onChange={(event) => set({ allowDoorCash: event.target.checked })} disabled={locked} />
            <Checkbox label={t('pos.onlineSettings.doorCard')} checked={values.allowDoorCard} onChange={(event) => set({ allowDoorCard: event.target.checked })} disabled={locked} />
            <Checkbox label={t('pos.onlineSettings.onlinePay')} checked={values.allowOnlinePay} onChange={(event) => set({ allowOnlinePay: event.target.checked })} disabled={locked} />
            {errors.allowDoorCash && <p className="text-xs text-danger-ink">{errors.allowDoorCash}</p>}
            {!data.onlinePayment.ready && <p className="text-xs text-warning-ink">{t('pos.onlineSettings.onlinePayUnavailable', { reason: data.onlinePayment.reason })}</p>}
            {data.onlinePayment.ready && data.onlinePayment.provider === 'TEST' && <p className="text-xs text-warning-ink">{t('pos.onlineSettings.testMode')}</p>}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold text-ink">{t('pos.onlineSettings.hours', { summary: hoursSummary(expandHours(values.hourRows)) })}</legend>
            {values.hourRows.map((row, index) => (
              <div key={index} className="flex flex-wrap items-end gap-2 rounded-item border border-line p-2">
                <div className="flex flex-wrap gap-1" role="group" aria-label={t('pos.onlineSettings.days')}>
                  {DAYS.map((day) => (
                    <Button key={day} type="button" size="sm" variant={row.days.includes(day) ? 'primary' : 'outline'} disabled={locked} onClick={() => setRow(index, { days: row.days.includes(day) ? row.days.filter((value) => value !== day) : [...row.days, day].sort() })}>
                      {weekdayShort(day)}
                    </Button>
                  ))}
                </div>
                <Input label={t('banquet.calendar.start')} type="time" value={row.from} onChange={(event) => setRow(index, { from: event.target.value })} disabled={locked} />
                <Input label={t('banquet.events.end')} type="time" value={row.to} onChange={(event) => setRow(index, { to: event.target.value })} disabled={locked} />
                <Button type="button" size="sm" variant="outline" icon="close" disabled={locked} onClick={() => set({ hourRows: values.hourRows.filter((_, at) => at !== index) })}>
                  {t('banquet.items.remove')}
                </Button>
              </div>
            ))}
            {errors.hours && <p className="text-xs text-danger-ink">{errors.hours}</p>}
            <div>
              <Button type="button" size="sm" variant="outline" icon="plus" disabled={locked} onClick={() => set({ hourRows: [...values.hourRows, { days: [1, 2, 3, 4, 5], from: '11:00', to: '22:00' }] })}>
                {t('pos.onlineSettings.addHours')}
              </Button>
            </div>
            <p className="text-xs text-ink-muted">{t('pos.onlineSettings.hoursHint')}</p>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold text-ink">{t('pos.onlineSettings.zones')}</legend>
            {values.zones.map((zone, index) => (
              <div key={index} className="grid grid-cols-2 items-end gap-2 rounded-item border border-line p-2 sm:grid-cols-6">
                <Input label={t('stock.warehouses.code')} value={zone.code} onChange={(event) => setZone(index, { code: event.target.value.toUpperCase() })} error={errors[`zones.${index}.code`]} disabled={locked} />
                <Input label={t('pos.onlineSettings.zoneName')} value={zone.name} onChange={(event) => setZone(index, { name: event.target.value })} error={errors[`zones.${index}.name`]} disabled={locked} />
                <Input label={t('pos.onlineSettings.zoneFee')} inputMode="decimal" value={zone.fee} onChange={(event) => setZone(index, { fee: event.target.value })} error={errors[`zones.${index}.fee`]} disabled={locked} />
                <Input label={t('pos.onlineSettings.zoneMin')} inputMode="decimal" value={zone.minOrder} onChange={(event) => setZone(index, { minOrder: event.target.value })} error={errors[`zones.${index}.minOrder`]} disabled={locked} />
                <Input label={t('pos.onlineSettings.zoneMinutes')} type="number" inputMode="numeric" value={zone.minutes} onChange={(event) => setZone(index, { minutes: event.target.value })} error={errors[`zones.${index}.minutes`]} disabled={locked} />
                <Button type="button" size="sm" variant="outline" icon="close" disabled={locked} onClick={() => set({ zones: values.zones.filter((_, at) => at !== index) })}>
                  {t('banquet.items.remove')}
                </Button>
              </div>
            ))}
            <div>
              <Button type="button" size="sm" variant="outline" icon="plus" disabled={locked || values.zones.length >= MAX_ONLINE_ORDER_ZONES} onClick={() => set({ zones: [...values.zones, blankZone()] })}>
                {t('pos.onlineSettings.addZone')}
              </Button>
            </div>
            <p className="text-xs text-ink-muted">{t('pos.onlineSettings.zonesHint')}</p>
          </fieldset>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select label={t('pos.onlineSettings.slot')} value={values.slotMinutes} onChange={(event) => set({ slotMinutes: event.target.value })} options={slotOptions()} disabled={locked} />
            <Input label={t('pos.onlineSettings.maxPerSlot')} type="number" inputMode="numeric" value={values.maxOrdersPerSlot} onChange={(event) => set({ maxOrdersPerSlot: event.target.value })} error={errors.maxOrdersPerSlot} disabled={locked} />
            <Input label={t('pos.onlineSettings.paymentMinutes')} type="number" inputMode="numeric" value={values.paymentMinutes} onChange={(event) => set({ paymentMinutes: event.target.value })} error={errors.paymentMinutes} disabled={locked} />
            <Input label={t('pos.onlineSettings.confirmMinutes')} type="number" inputMode="numeric" value={values.confirmMinutes} onChange={(event) => set({ confirmMinutes: event.target.value })} error={errors.confirmMinutes} disabled={locked} />
            <Input label={t('pos.onlineSettings.perPhone')} type="number" inputMode="numeric" value={values.maxActivePerPhone} onChange={(event) => set({ maxActivePerPhone: event.target.value })} error={errors.maxActivePerPhone} disabled={locked} />
          </div>
          <Textarea label={t('pos.onlineSettings.notice')} rows={2} value={values.notice} onChange={(event) => set({ notice: event.target.value })} error={errors.notice} disabled={locked} />
          {canSetup ? (
            <div>
              <Button type="submit" icon="check" disabled={busy}>
                {busy ? t('common.saving') : t('common.save')}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-ink-muted">{t('pos.onlineSettings.readOnly')}</p>
          )}
        </form>
      </Card>
      <div className="flex flex-col gap-4">
        <PageLinkCard page={data.page} enabled={data.settings.isEnabled} />
        <Card title={t('pos.onlineSettings.platforms')} description={t('pos.onlineSettings.platformsHint')}>
          <ul className="flex flex-col gap-2">
            {data.platforms.map((platform) => (
              <li key={platform.code} className="flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold text-ink">{platform.name}</span>
                <Badge tone="neutral">{t(`pos.foodPlatformStatus.${platform.status}`)}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

/** Sayfanın bağlantısı ve QR'ı (portal adresi yoksa uyarı). @param {{ page: { path: string, url: string | null }, enabled: boolean }} props */
function PageLinkCard({ page, enabled }) {
  const t = useT();
  const url = page.url ?? `${window.location.origin}${page.path}`;
  const qr = useMemo(() => qrSvg(url, { title: t('pos.onlineSettings.link') }), [url, t]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toastSuccess(t('pos.menuMedia.copied'));
    } catch {
      toastError(t('pos.menuMedia.copyFailed'));
    }
  };
  return (
    <Card title={t('pos.onlineSettings.pageLink')} description={t('pos.onlineSettings.pageLinkHint')}>
      <div className="flex flex-col gap-3">
        {!enabled && <Alert tone="warning" title={t('pos.onlineSettings.disabled')}>{t('pos.onlineSettings.disabledHint')}</Alert>}
        {!page.url && <Alert tone="warning" title={t('pos.onlineSettings.noPortal')}>{t('pos.onlineSettings.noPortalHint')}</Alert>}
        <div className="mx-auto size-44" dangerouslySetInnerHTML={{ __html: qr }} />
        <code className="break-all rounded-item bg-surface-muted px-2 py-1 text-xs">{url}</code>
        <div>
          <Button type="button" size="sm" variant="outline" icon="clipboard" onClick={copy}>
            {t('pos.onlineSettings.copyLink')}
          </Button>
        </div>
      </div>
    </Card>
  );
}
