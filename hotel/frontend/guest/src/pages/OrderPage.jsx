import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Badge, Button, Icon, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { GuestError, assetUrl, guestApi, onlineShopPath } from '../api.js';
import { FullPageMessage, LanguageSwitch } from '../App.jsx';
import { errorText, useI18n } from '../i18n.jsx';
import { MAX_ONLINE_LINE_QUANTITY, MAX_ONLINE_ORDER_LINES } from '../limits.js';
import { solveChallenge } from '../pow.js';
import { useLoad } from '../useLoad.js';

const cents = (value) => Math.round(Number(value) * 100);
const fromCents = (value) => (value / 100).toFixed(2);
const WEEK_DAYS = Object.freeze([1, 2, 3, 4, 5, 6, 7]);

/**
 * Online paket sipariş sayfası (modül 42'nin public sayfası): `/misafir/siparis/<otel kodu>`. Menü (paket servis
 * noktasında satılanlar), sepet, teslim bilgisi, ödeme (kapıda nakit / kart ya da online kartla), gönder. Fiyat ve
 * toplam sunucuda yeniden hesaplanır; ekrandaki tutar önizlemedir. Gönderirken tarayıcı işlem sorusunu çözer
 * (captcha yerine). Online ödemede güvenli ödeme sayfasına, kapıda ödemede takip sayfasına geçilir.
 */
export function OrderPage() {
  const { hotelCode } = useParams();
  const { t, fmt } = useI18n();
  const shop = useLoad(onlineShopPath(hotelCode));
  const [cart, setCart] = useState(() => new Map());
  const [step, setStep] = useState('menu');
  const data = shop.data;
  useEffect(() => {
    if (data?.hotel?.name) document.title = `${data.hotel.name} · ${t('order.title')}`;
  }, [data?.hotel?.name, t]);

  if (shop.loading && !data) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <Spinner label={t('common.loading')} />
      </main>
    );
  }
  if (shop.error && !data) return <FullPageMessage code={shop.error.code} error={shop.error} onRetry={['NETWORK', 'RATE_LIMIT', 'UNKNOWN'].includes(shop.error.code) ? () => shop.reload() : null} />;

  const money = (value) => fmt.money(value, data.hotel.currency);
  const lines = [...cart.values()];
  const itemsCents = lines.reduce((sum, line) => sum + cents(line.item.price) * line.quantity, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const change = (item, delta) =>
    setCart((current) => {
      const next = new Map(current);
      const line = next.get(item.id);
      const quantity = Math.min(MAX_ONLINE_LINE_QUANTITY, (line?.quantity ?? 0) + delta);
      if (quantity <= 0) next.delete(item.id);
      else if (line || next.size < MAX_ONLINE_ORDER_LINES) next.set(item.id, { item, quantity, note: line?.note ?? '' });
      return next;
    });
  const setNote = (id, note) => setCart((current) => new Map(current).set(id, { ...current.get(id), note }));

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
        <div className="flex items-center justify-between gap-3 px-5 py-3">
          <span className="min-w-0">
            <span className="block truncate font-brand text-lg font-bold text-ink">{data.hotel.name}</span>
            <span className="block text-xs text-ink-muted">
              {t('order.title')} · {data.outlet.name}
            </span>
          </span>
          <LanguageSwitch />
        </div>
        {step === 'menu' && data.categories.length > 1 && (
          <nav aria-label={t('menu.categories')} className="flex gap-2 overflow-x-auto px-5 pb-3">
            {data.categories.map((category) => (
              <a key={category.id} href={`#grup-${category.id}`} className="shrink-0 rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-ink-soft">
                {category.name}
              </a>
            ))}
          </nav>
        )}
      </header>
      <main className="flex flex-1 flex-col gap-5 px-5 py-5 pb-32">
        {data.notice && <Alert tone="info">{data.notice}</Alert>}
        {!data.open && <Alert tone="warning">{t(`order.closed.${data.closedReason}`)}</Alert>}
        {data.hours.length > 0 && <HoursNote hours={data.hours} />}
        {step === 'menu' ? (
          <Menu categories={data.categories} cart={cart} money={money} onChange={change} canOrder={data.open} />
        ) : (
          <Checkout shop={data} hotelCode={hotelCode} lines={lines} itemsCents={itemsCents} money={money} onBack={() => setStep('menu')} onNote={setNote} onChange={change} onReload={() => shop.reload({ quiet: true })} />
        )}
      </main>
      {step === 'menu' && count > 0 && data.open && (
        <div className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-lg border-t border-line bg-surface/95 px-5 py-3 backdrop-blur" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          <Button type="button" className="w-full" icon="package" onClick={() => setStep('checkout')}>
            {t('order.checkout')} · {t('order.cartCount', { count })} · {money(fromCents(itemsCents))}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Açık saatler (otelin saatiyle). @param {{ hours: Array<{ day: number, from: string, to: string }> }} props */
function HoursNote({ hours }) {
  const { t, language } = useI18n();
  const names = useMemo(() => {
    // 2026-11-30 Pazartesi: gün 1..7 → 30 Kasım + (gün − 1).
    const format = new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' });
    return Object.fromEntries(WEEK_DAYS.map((day) => [day, format.format(new Date(Date.UTC(2026, 10, 29 + day, 12)))]));
  }, [language]);
  return (
    <p className="text-xs text-ink-muted">
      <Icon name="clock" className="mr-1 inline size-3" />
      {t('order.hours')}: {hours.map((range) => `${names[range.day]} ${range.from}–${range.to}`).join(' · ')}
    </p>
  );
}

/** @param {{ categories: any[], cart: Map<string, any>, money: (value: string) => string, onChange: (item: any, delta: number) => void, canOrder: boolean }} props */
function Menu({ categories, cart, money, onChange, canOrder }) {
  const { t } = useI18n();
  if (!categories.length) return <p className="text-sm text-ink-muted">{t('menu.empty')}</p>;
  return categories.map((category) => (
    <section key={category.id} id={`grup-${category.id}`} className="scroll-mt-28">
      <h2 className="mb-3 font-brand text-lg font-bold text-ink">{category.name}</h2>
      <ul className="flex flex-col gap-3">
        {category.items.map((item) => {
          const quantity = cart.get(item.id)?.quantity ?? 0;
          return (
            <li key={item.id} className={`flex gap-3 rounded-panel border border-line bg-surface p-3 ${item.soldOut ? 'opacity-60' : ''}`}>
              {item.image && <img src={assetUrl(item.image.thumb)} alt="" loading="lazy" decoding="async" className="size-20 shrink-0 rounded-item object-cover" />}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-ink">{item.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-ink">{money(item.price)}</span>
                </div>
                {item.description && <p className="text-xs text-ink-soft">{item.description}</p>}
                <div className="flex flex-wrap items-center gap-1">
                  {item.soldOut && <Badge tone="danger">{t('menu.soldOut')}</Badge>}
                  {item.allergens?.map((allergen) => (
                    <span key={allergen} className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning-ink">
                      {t(`allergen.${allergen}`)}
                    </span>
                  ))}
                </div>
                {canOrder && !item.soldOut && (
                  <div className="mt-1 flex items-center justify-end gap-2">
                    {quantity > 0 && (
                      <>
                        <Button type="button" size="sm" variant="outline" aria-label="−" onClick={() => onChange(item, -1)}>
                          −
                        </Button>
                        <span className="w-6 text-center font-bold tabular-nums" aria-live="polite">
                          {quantity}
                        </span>
                      </>
                    )}
                    <Button type="button" size="sm" variant={quantity ? 'outline' : 'primary'} icon={quantity ? undefined : 'plus'} aria-label={quantity ? '+' : t('order.add')} onClick={() => onChange(item, 1)}>
                      {quantity ? '+' : t('order.add')}
                    </Button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  ));
}

/**
 * Teslim bilgisi, ödeme ve gönder.
 * @param {{ shop: any, hotelCode: string, lines: any[], itemsCents: number, money: (value: string) => string, onBack: () => void, onNote: (id: string, note: string) => void, onChange: (item: any, delta: number) => void, onReload: () => void }} props
 */
function Checkout({ shop, hotelCode, lines, itemsCents, money, onBack, onNote, onChange, onReload }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const requestId = useRef(crypto.randomUUID());
  const [form, setForm] = useState({ customerName: '', phone: '', address: '', addressNote: '', note: '', zoneCode: shop.zones[0]?.code ?? '', payment: shop.payments[0] ?? '', changeFor: '', consent: false, website: '' });
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const zone = shop.zones.length ? (shop.zones.find((entry) => entry.code === form.zoneCode) ?? null) : shop.defaults;
  const feeCents = zone && itemsCents > 0 ? cents(zone.fee) : 0;
  const below = zone && cents(zone.minOrder) > itemsCents;
  const busy = phase !== 'idle';

  async function submit(event) {
    event.preventDefault();
    setError(null);
    const missing = Object.fromEntries(['customerName', 'phone', 'address'].filter((key) => !form[key].trim()).map((key) => [key, t('order.required')]));
    if (shop.zones.length && !form.zoneCode) missing.zoneCode = t('order.required');
    setFieldErrors(missing);
    if (Object.keys(missing).length || !form.consent || below) return;
    try {
      setPhase('verifying');
      // Soru her gönderimde tazedir (süresi 15 dk; tek kullanımlık).
      const fresh = await guestApi(onlineShopPath(hotelCode));
      const challenge = await solveChallenge(fresh.challenge);
      setPhase('sending');
      const body = {
        requestId: requestId.current,
        customerName: form.customerName,
        phone: form.phone,
        address: form.address,
        addressNote: form.addressNote || null,
        note: form.note || null,
        zoneCode: shop.zones.length ? form.zoneCode : null,
        lines: lines.map((line) => ({ menuItemId: line.item.id, quantity: line.quantity, note: line.note || null })),
        payment: form.payment,
        changeFor: form.payment === 'DOOR_CASH' && form.changeFor ? form.changeFor : null,
        challenge,
        website: form.website,
        consent: true,
      };
      const placed = await guestApi(onlineShopPath(hotelCode, '/orders'), { method: 'POST', body });
      if (placed.redirectUrl) {
        window.location.assign(placed.redirectUrl);
        return;
      }
      navigate(`/siparis/takip/${placed.token}`);
    } catch (caught) {
      setPhase('idle');
      if (caught instanceof GuestError && caught.code === 'CHALLENGE_FAILED') requestId.current = crypto.randomUUID();
      if (caught instanceof GuestError && ['SHOP_CLOSED', 'VALIDATION'].includes(caught.code)) onReload();
      setFieldErrors(caught?.fields ?? {});
      setError(caught);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <button type="button" onClick={onBack} className="flex items-center gap-1 self-start text-sm font-semibold text-ink-soft" disabled={busy}>
        <Icon name="arrowLeft" className="size-4" /> {t('order.back')}
      </button>
      <section className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-3">
        <h2 className="font-semibold text-ink">{t('order.cart')}</h2>
        {lines.length === 0 && <p className="text-sm text-ink-muted">{t('order.cartEmpty')}</p>}
        {lines.map((line) => (
          <div key={line.item.id} className="flex flex-col gap-1 border-b border-line pb-2 last:border-0">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 flex-1">
                <strong className="tabular-nums">{line.quantity}×</strong> {line.item.name}
              </span>
              <span className="tabular-nums">{money(fromCents(cents(line.item.price) * line.quantity))}</span>
              <Button type="button" size="sm" variant="outline" aria-label="−" onClick={() => onChange(line.item, -1)} disabled={busy}>
                −
              </Button>
            </div>
            <input className="rounded-item border border-line px-2 py-1 text-xs" placeholder={t('order.lineNote')} maxLength={120} value={line.note} onChange={(event) => onNote(line.item.id, event.target.value)} disabled={busy} />
          </div>
        ))}
        <dl className="flex flex-col gap-1 text-sm">
          <div className="flex justify-between"><dt>{t('order.items')}</dt><dd className="tabular-nums">{money(fromCents(itemsCents))}</dd></div>
          <div className="flex justify-between"><dt>{t('order.fee')}</dt><dd className="tabular-nums">{money(fromCents(feeCents))}</dd></div>
          <div className="flex justify-between font-bold"><dt>{t('order.total')}</dt><dd className="tabular-nums">{money(fromCents(itemsCents + feeCents))}</dd></div>
        </dl>
        <p className="text-xs text-ink-muted">{t('order.serviceNote')}</p>
        {below && <Alert tone="warning">{t('order.minOrder', { amount: money(zone.minOrder) })}</Alert>}
      </section>

      <section className="flex flex-col gap-3">
        {shop.zones.length > 0 && (
          <>
            <Select label={t('order.zone')} value={form.zoneCode} onChange={(event) => set({ zoneCode: event.target.value })} options={[{ value: '', label: t('order.zoneChoose') }, ...shop.zones.map((entry) => ({ value: entry.code, label: entry.name }))]} error={fieldErrors.zoneCode} disabled={busy} />
            {zone && <p className="-mt-2 text-xs text-ink-muted">{t('order.zoneInfo', { fee: money(zone.fee), min: money(zone.minOrder), minutes: zone.minutes })}</p>}
          </>
        )}
        <Input label={t('order.name')} autoComplete="name" value={form.customerName} onChange={(event) => set({ customerName: event.target.value })} error={fieldErrors.customerName} maxLength={120} disabled={busy} />
        <Input label={t('order.phone')} type="tel" autoComplete="tel" inputMode="tel" value={form.phone} onChange={(event) => set({ phone: event.target.value })} error={fieldErrors.phone} maxLength={30} disabled={busy} />
        <Textarea label={t('order.address')} autoComplete="street-address" rows={2} value={form.address} onChange={(event) => set({ address: event.target.value })} error={fieldErrors.address} maxLength={300} disabled={busy} />
        <Input label={t('order.addressNote')} value={form.addressNote} onChange={(event) => set({ addressNote: event.target.value })} error={fieldErrors.addressNote} maxLength={200} disabled={busy} />
        <Textarea label={t('order.note')} rows={2} value={form.note} onChange={(event) => set({ note: event.target.value })} error={fieldErrors.note} maxLength={300} disabled={busy} />
        {/* Tuzak alanı: insan görmez, bot doldurur. */}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" value={form.website} onChange={(event) => set({ website: event.target.value })} />
      </section>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold text-ink">{t('order.payment')}</legend>
        {shop.payments.map((payment) => (
          <label key={payment} className={`flex items-center gap-2 rounded-item border p-3 text-sm ${form.payment === payment ? 'border-ink' : 'border-line'}`}>
            <input type="radio" name="payment" value={payment} checked={form.payment === payment} onChange={() => set({ payment })} disabled={busy} />
            {t(`order.pay.${payment}`)}
          </label>
        ))}
        {form.payment === 'DOOR_CASH' && <Input label={t('order.changeFor')} inputMode="decimal" value={form.changeFor} onChange={(event) => set({ changeFor: event.target.value })} error={fieldErrors.changeFor} disabled={busy} />}
        <p className="text-xs text-ink-muted">{form.payment === 'ONLINE' ? t('order.onlineInfo') : t('order.doorConfirm')}</p>
        {form.payment === 'ONLINE' && shop.testPayment && <p className="text-xs font-semibold text-warning-ink">{t('order.testPayment')}</p>}
      </fieldset>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={form.consent} onChange={(event) => set({ consent: event.target.checked })} disabled={busy} className="mt-1" />
        <span>{t('order.consent')}</span>
      </label>

      {error && <Alert tone="danger">{errorText(t, error)}</Alert>}
      <Button type="submit" className="w-full" icon="send" disabled={busy || !lines.length || !form.consent || below || !form.payment || !shop.open}>
        {phase === 'verifying' ? t('order.verifying') : phase === 'sending' ? t('order.sending') : t('order.submit', { total: money(fromCents(itemsCents + feeCents)) })}
      </Button>
    </form>
  );
}
