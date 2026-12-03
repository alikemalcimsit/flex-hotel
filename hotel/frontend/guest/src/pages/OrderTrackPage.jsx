import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Alert, Badge, Button, Icon, Spinner } from '@hotelos/ui';
import { guestApi, onlineTrackPath } from '../api.js';
import { FullPageMessage, LanguageSwitch } from '../App.jsx';
import { errorText, useI18n } from '../i18n.jsx';
import { TRACK_STEPS, stepIndex } from '../onlineOrder.js';
import { useLoad } from '../useLoad.js';

/** Takip sayfası bu aralıkla tazelenir (sekme görünürken). */
const REFRESH_MS = 20_000;
const STATUS_TONES = Object.freeze({ CANCELLED: 'danger', DELIVERED: 'success', ON_THE_WAY: 'info', PENDING_PAYMENT: 'warning', PENDING_CONFIRMATION: 'warning' });
const RESULT_TONES = Object.freeze({ odendi: 'success', basarisiz: 'danger', yarida: 'warning', bekliyor: 'info', hata: 'warning' });

/**
 * Online siparişin takip sayfası (modül 42'nin public sayfası): `/misafir/siparis/takip/<imzalı bağlantı>`. Durum
 * çizgisi (alındı → mutfakta → hazırlanıyor → yolda → teslim), kalemler ve toplam, ödeme bekleyen siparişte "Kartla
 * öde", ödeme / onay öncesi "İptal et", restoranı ara. Sanal POS'tan dönüşte (`?sonuc=`) sonuç iletisi.
 */
export function OrderTrackPage() {
  const { token } = useParams();
  const [params] = useSearchParams();
  const result = params.get('sonuc');
  const { t, fmt, language } = useI18n();
  const order = useLoad(onlineTrackPath(token), { intervalMs: REFRESH_MS });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const data = order.data;
  useEffect(() => {
    if (data?.hotel?.name) document.title = `${data.hotel.name} · ${t('track.title', { number: data.number })}`;
  }, [data?.hotel?.name, data?.number, t]);

  if (order.loading && !data) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <Spinner label={t('common.loading')} />
      </main>
    );
  }
  if (order.error && !data) return <FullPageMessage code={order.error.code} error={order.error} onRetry={['NETWORK', 'RATE_LIMIT', 'UNKNOWN'].includes(order.error.code) ? () => order.reload() : null} />;

  const money = (value) => fmt.money(value, data.currency);
  const clock = (value) => (value ? new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', timeZone: data.hotel.timezone }).format(new Date(value)) : '');
  const step = stepIndex(data.status);

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const started = await guestApi(onlineTrackPath(token, '/pay'), { method: 'POST', body: {} });
      window.location.assign(started.redirectUrl);
    } catch (caught) {
      setError(caught);
      setBusy(false);
    }
  };
  const cancel = async () => {
    if (!window.confirm(t('track.cancelConfirm'))) return;
    setBusy(true);
    setError(null);
    try {
      order.setData(await guestApi(onlineTrackPath(token, '/cancel'), { method: 'POST', body: {} }));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-5 py-3 backdrop-blur">
        <span className="min-w-0">
          <span className="block truncate font-brand text-lg font-bold text-ink">{data.hotel.name}</span>
          <span className="block font-mono text-xs text-ink-muted">{t('track.title', { number: data.number })}</span>
        </span>
        <LanguageSwitch />
      </header>
      <main className="flex flex-1 flex-col gap-5 px-5 py-5">
        {result && RESULT_TONES[result] && data.status !== 'CANCELLED' && <Alert tone={RESULT_TONES[result]}>{t(`track.result.${result}`)}</Alert>}
        <section className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4">
          <Badge tone={STATUS_TONES[data.status] ?? 'info'}>{t(`track.status.${data.status}`)}</Badge>
          {step >= 0 && (
            <ol className="grid grid-cols-5 gap-1 text-center text-[11px]">
              {TRACK_STEPS.map((key, index) => (
                <li key={key} className="flex flex-col items-center gap-1">
                  <span className={`h-1.5 w-full rounded-full ${index <= step ? 'bg-success' : 'bg-surface-muted'}`} />
                  <span className={index <= step ? 'font-semibold text-ink' : 'text-ink-muted'}>{t(`track.step.${key}`)}</span>
                </li>
              ))}
            </ol>
          )}
          {data.cancelKind && <p className="text-sm text-ink">{t(`track.cancel.${data.cancelKind}`)}</p>}
          {data.dueAt && step > 0 && step < 4 && <p className="text-sm font-semibold text-ink">{t('track.due', { time: clock(data.dueAt) })}</p>}
          {data.expiresAt && <p className="text-xs text-ink-muted">{t(data.status === 'PENDING_PAYMENT' ? 'track.expiresPay' : 'track.expiresConfirm', { time: clock(data.expiresAt) })}</p>}
          {data.paymentFailed && <p className="text-sm text-warning-ink">{t('track.paymentFailed')}</p>}
          {error && <Alert tone="danger">{errorText(t, error)}</Alert>}
          <div className="flex flex-wrap gap-2">
            {data.canPay && (
              <Button type="button" icon="creditCard" onClick={pay} disabled={busy}>
                {t('track.pay')} · {money(data.grandTotal)}
              </Button>
            )}
            {data.canCancel && (
              <Button type="button" variant="outline" icon="close" onClick={cancel} disabled={busy}>
                {t('track.cancelOrder')}
              </Button>
            )}
            {data.hotel.phone && (
              <a href={`tel:${data.hotel.phone}`} className="inline-flex items-center gap-1 rounded-item border border-line px-3 py-2 text-sm font-semibold text-ink">
                <Icon name="phone" className="size-4" /> {t('track.call')}
              </a>
            )}
          </div>
        </section>
        <section className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4 text-sm">
          <ul className="flex flex-col gap-1">
            {data.items.map((item, index) => (
              <li key={`${item.name}:${index}`} className="flex justify-between gap-2">
                <span>
                  <strong className="tabular-nums">{item.quantity}×</strong> {item.name}
                  {item.note && <span className="ml-1 text-xs italic text-ink-soft">“{item.note}”</span>}
                </span>
                <span className="tabular-nums">{money((Number(item.unitPrice) * item.quantity).toFixed(2))}</span>
              </li>
            ))}
          </ul>
          <dl className="flex flex-col gap-1 border-t border-line pt-2">
            <div className="flex justify-between"><dt>{t('order.fee')}</dt><dd className="tabular-nums">{money(data.deliveryFee)}</dd></div>
            <div className="flex justify-between font-bold"><dt>{t('order.total')}</dt><dd className="tabular-nums">{money(data.grandTotal)}</dd></div>
          </dl>
          <p className="text-xs text-ink-muted">
            {t(`order.pay.${data.payment}`)} · {data.customerName} · {data.address}
            {data.zoneName && ` (${data.zoneName})`}
          </p>
        </section>
        <p className="text-xs text-ink-muted">{t('track.saveLink')}</p>
      </main>
    </div>
  );
}
