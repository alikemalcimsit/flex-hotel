import { useEffect, useMemo, useState } from 'react';
import { FOOD_PLATFORM_STATUS_LABELS, MAX_ONLINE_ORDER_ZONES, onlineOrderSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Checkbox, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { Switch } from '../../components/Switch.jsx';
import { SLOT_OPTIONS, WEEKDAY_SHORT, expandHours, groupHours, hoursSummary } from '../../lib/onlineOrder.js';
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
  const query = useOnlineOrderSettings();
  const canSetup = useCan()(PERMISSIONS.POS_SETUP);
  return (
    <div className="flex flex-col gap-4">
      <DeliveryTabs />
      {query.isPending ? <Spinner className="py-6" /> : query.isError ? <Alert tone="danger" title="Ayar yüklenemedi">{query.error.message}</Alert> : <SettingsForm data={query.data} canSetup={canSetup} />}
    </div>
  );
}

/** @param {{ data: any, canSetup: boolean }} props */
function SettingsForm({ data, canSetup }) {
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
      <Card title="Online sipariş sayfası" description="Müşteri otelin sitesinden / QR'dan menüyü görür, sepet doldurur, adres ve ödeme seçer. Kapıda ödemeli sipariş sizin onayınızla, online ödemeli sipariş ödenince mutfağa düşer.">
        <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-4">
          <Switch label="Online sipariş açık" showLabel checked={values.isEnabled} onChange={(isEnabled) => set({ isEnabled })} disabled={locked} />
          {errors.isEnabled && <p className="text-xs text-danger-ink">{errors.isEnabled}</p>}
          <Select
            label="Paket servis noktası (menü bu noktada satılan gruplardır)"
            value={values.outletId}
            onChange={(event) => set({ outletId: event.target.value })}
            options={[{ value: '', label: 'Seçin' }, ...outlets.map((outlet) => ({ value: outlet.id, label: outlet.name }))]}
            error={errors.outletId}
            disabled={locked}
          />
          {outlets.length === 0 && <Alert tone="warning" title="Paket servis noktası yok">Menü ve tanımlardan türü “Paket servis” olan bir satış noktası ekleyin.</Alert>}

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold text-ink">Ödeme seçenekleri</legend>
            <Checkbox label="Kapıda nakit (personel telefonla onaylar)" checked={values.allowDoorCash} onChange={(event) => set({ allowDoorCash: event.target.checked })} disabled={locked} />
            <Checkbox label="Kapıda kart (personel telefonla onaylar)" checked={values.allowDoorCard} onChange={(event) => set({ allowDoorCard: event.target.checked })} disabled={locked} />
            <Checkbox label="Online ödeme — Sanal POS (ödenince kendiliğinden mutfağa düşer)" checked={values.allowOnlinePay} onChange={(event) => set({ allowOnlinePay: event.target.checked })} disabled={locked} />
            {errors.allowDoorCash && <p className="text-xs text-danger-ink">{errors.allowDoorCash}</p>}
            {!data.onlinePayment.ready && <p className="text-xs text-warning-ink">Online ödeme şu an açılamaz: {data.onlinePayment.reason}.</p>}
            {data.onlinePayment.ready && data.onlinePayment.provider === 'TEST' && <p className="text-xs text-warning-ink">Sanal POS test ortamında: gerçek para alınmaz.</p>}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold text-ink">Sipariş saatleri — {hoursSummary(expandHours(values.hourRows))}</legend>
            {values.hourRows.map((row, index) => (
              <div key={index} className="flex flex-wrap items-end gap-2 rounded-item border border-line p-2">
                <div className="flex flex-wrap gap-1" role="group" aria-label="Günler">
                  {DAYS.map((day) => (
                    <Button key={day} type="button" size="sm" variant={row.days.includes(day) ? 'primary' : 'outline'} disabled={locked} onClick={() => setRow(index, { days: row.days.includes(day) ? row.days.filter((value) => value !== day) : [...row.days, day].sort() })}>
                      {WEEKDAY_SHORT[day]}
                    </Button>
                  ))}
                </div>
                <Input label="Başlangıç" type="time" value={row.from} onChange={(event) => setRow(index, { from: event.target.value })} disabled={locked} />
                <Input label="Bitiş" type="time" value={row.to} onChange={(event) => setRow(index, { to: event.target.value })} disabled={locked} />
                <Button type="button" size="sm" variant="outline" icon="close" disabled={locked} onClick={() => set({ hourRows: values.hourRows.filter((_, at) => at !== index) })}>
                  Kaldır
                </Button>
              </div>
            ))}
            {errors.hours && <p className="text-xs text-danger-ink">{errors.hours}</p>}
            <div>
              <Button type="button" size="sm" variant="outline" icon="plus" disabled={locked} onClick={() => set({ hourRows: [...values.hourRows, { days: [1, 2, 3, 4, 5], from: '11:00', to: '22:00' }] })}>
                Saat aralığı ekle
              </Button>
            </div>
            <p className="text-xs text-ink-muted">Boşsa açık garson vardiyası varken her zaman açık. Gece yarısını geçen saatleri iki aralık yazın (22:00–23:59 ve ertesi gün 00:00–01:00).</p>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold text-ink">Teslim bölgeleri</legend>
            {values.zones.map((zone, index) => (
              <div key={index} className="grid grid-cols-2 items-end gap-2 rounded-item border border-line p-2 sm:grid-cols-6">
                <Input label="Kod" value={zone.code} onChange={(event) => setZone(index, { code: event.target.value.toUpperCase() })} error={errors[`zones.${index}.code`]} disabled={locked} />
                <Input label="Bölge / mahalle" value={zone.name} onChange={(event) => setZone(index, { name: event.target.value })} error={errors[`zones.${index}.name`]} disabled={locked} />
                <Input label="Paket ücreti" inputMode="decimal" value={zone.fee} onChange={(event) => setZone(index, { fee: event.target.value })} error={errors[`zones.${index}.fee`]} disabled={locked} />
                <Input label="En az tutar" inputMode="decimal" value={zone.minOrder} onChange={(event) => setZone(index, { minOrder: event.target.value })} error={errors[`zones.${index}.minOrder`]} disabled={locked} />
                <Input label="Süre (dk)" type="number" inputMode="numeric" value={zone.minutes} onChange={(event) => setZone(index, { minutes: event.target.value })} error={errors[`zones.${index}.minutes`]} disabled={locked} />
                <Button type="button" size="sm" variant="outline" icon="close" disabled={locked} onClick={() => set({ zones: values.zones.filter((_, at) => at !== index) })}>
                  Kaldır
                </Button>
              </div>
            ))}
            <div>
              <Button type="button" size="sm" variant="outline" icon="plus" disabled={locked || values.zones.length >= MAX_ONLINE_ORDER_ZONES} onClick={() => set({ zones: [...values.zones, blankZone()] })}>
                Bölge ekle
              </Button>
            </div>
            <p className="text-xs text-ink-muted">Bölge yoksa tek bölge: paket politikasındaki ücret, en az tutar ve teslim süresi. En az tutar paket ücreti hariç ürün toplamıdır.</p>
          </fieldset>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select label="Zaman dilimi" value={values.slotMinutes} onChange={(event) => set({ slotMinutes: event.target.value })} options={SLOT_OPTIONS} disabled={locked} />
            <Input label="Dilim başına en fazla sipariş (0 = sınırsız)" type="number" inputMode="numeric" value={values.maxOrdersPerSlot} onChange={(event) => set({ maxOrdersPerSlot: event.target.value })} error={errors.maxOrdersPerSlot} disabled={locked} />
            <Input label="Online ödeme süresi (dk)" type="number" inputMode="numeric" value={values.paymentMinutes} onChange={(event) => set({ paymentMinutes: event.target.value })} error={errors.paymentMinutes} disabled={locked} />
            <Input label="Kapıda ödemeli onay süresi (dk)" type="number" inputMode="numeric" value={values.confirmMinutes} onChange={(event) => set({ confirmMinutes: event.target.value })} error={errors.confirmMinutes} disabled={locked} />
            <Input label="Telefon başına açık sipariş" type="number" inputMode="numeric" value={values.maxActivePerPhone} onChange={(event) => set({ maxActivePerPhone: event.target.value })} error={errors.maxActivePerPhone} disabled={locked} />
          </div>
          <Textarea label="Müşteriye not (sayfanın üstünde)" rows={2} value={values.notice} onChange={(event) => set({ notice: event.target.value })} error={errors.notice} disabled={locked} />
          {canSetup ? (
            <div>
              <Button type="submit" icon="check" disabled={busy}>
                {busy ? 'Kaydediliyor…' : 'Kaydet'}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-ink-muted">Ayarı yalnız tanım yetkilisi (pos.setup) değiştirir.</p>
          )}
        </form>
      </Card>
      <div className="flex flex-col gap-4">
        <PageLinkCard page={data.page} enabled={data.settings.isEnabled} />
        <Card title="Yemek platformları" description="Yemeksepeti, Getir Yemek, Trendyol Yemek, Migros Yemek: resmî entegrasyon dokümanı ve üye iş yeri anahtarı gelince her biri kendi bağlantısıyla eklenecek. Şimdilik platform siparişini “Yeni paket sipariş”ten “Web / platform” kaynağıyla girin.">
          <ul className="flex flex-col gap-2">
            {data.platforms.map((platform) => (
              <li key={platform.code} className="flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold text-ink">{platform.name}</span>
                <Badge tone="neutral">{FOOD_PLATFORM_STATUS_LABELS[platform.status]}</Badge>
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
  const url = page.url ?? `${window.location.origin}${page.path}`;
  const qr = useMemo(() => qrSvg(url, { title: 'Online sipariş bağlantısı' }), [url]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toastSuccess('Bağlantı kopyalandı');
    } catch {
      toastError('Kopyalanamadı; bağlantıyı seçip elle kopyalayın.');
    }
  };
  return (
    <Card title="Sayfanın bağlantısı" description="Otelin web sitesine, sosyal medyaya ya da broşüre koyun.">
      <div className="flex flex-col gap-3">
        {!enabled && <Alert tone="warning" title="Online sipariş kapalı">Bağlantı müşteriye “bulunamadı” gösterir.</Alert>}
        {!page.url && <Alert tone="warning" title="Misafir portalı adresi yok">Misafir portalı ayarlarından dış adresi girin; aşağıdaki bağlantı bu ekranın adresiyle kuruldu.</Alert>}
        <div className="mx-auto size-44" dangerouslySetInnerHTML={{ __html: qr }} />
        <code className="break-all rounded-item bg-surface-muted px-2 py-1 text-xs">{url}</code>
        <div>
          <Button type="button" size="sm" variant="outline" icon="clipboard" onClick={copy}>
            Bağlantıyı kopyala
          </Button>
        </div>
      </div>
    </Card>
  );
}
