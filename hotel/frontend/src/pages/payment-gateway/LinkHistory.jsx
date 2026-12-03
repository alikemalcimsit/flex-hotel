import { Badge, Card } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { formatDateTime, formatMoney } from '../../lib/format.js';
import { refundStatusTone } from '../../lib/paymentGateway.js';

/** Kodu gizli olay türleri: ödeme oturumunun kodu sağlayıcının token'ıdır. */
const HIDDEN_CODE_KINDS = Object.freeze(['SESSION']);

const HEAD = 'border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted';

/**
 * Linkin iadeleri (modül 50).
 * @param {{ refunds: Array<any>, currency: string }} props
 */
export function RefundsCard({ refunds, currency }) {
  const t = useT();
  if (refunds.length === 0) return null;
  return (
    <Card title={t('paymentGateway.refunds.title')} description={t('paymentGateway.refunds.description')}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={HEAD}>
            <tr>
              <th className="py-2 pr-3">{t('paymentGateway.col.time')}</th>
              <th className="py-2 pr-3 text-right">{t('paymentGateway.col.amount')}</th>
              <th className="py-2 pr-3">{t('paymentGateway.col.status')}</th>
              <th className="py-2 pr-3">{t('paymentGateway.col.reason')}</th>
              <th className="py-2">{t('paymentGateway.col.requestedBy')}</th>
            </tr>
          </thead>
          <tbody>
            {refunds.map((row) => (
              <tr key={row.id} className="border-b border-line align-top">
                <td className="whitespace-nowrap py-2 pr-3 text-xs">{formatDateTime(row.createdAt)}</td>
                <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{formatMoney(row.amount, currency)}</td>
                <td className="py-2 pr-3">
                  <Badge tone={refundStatusTone(row.status)}>{t(`paymentGateway.refundStatus.${row.status}`, row.status)}</Badge>
                  {row.failureMessage && <span className="mt-1 block text-xs text-danger-ink">{row.failureMessage}</span>}
                </td>
                <td className="py-2 pr-3 text-ink-soft">{row.reason}</td>
                <td className="py-2 text-xs text-ink-muted">
                  {row.requestedBy ?? '—'}
                  {row.decidedBy && <span className="block">{row.decidedBy}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/**
 * Linkin izi (modül 50): oluşturma, gönderim, denemeler, ödeme, iade.
 * @param {{ events: Array<any> }} props
 */
export function EventsCard({ events }) {
  const t = useT();
  return (
    <Card title={t('paymentGateway.events.title')} description={t('paymentGateway.events.description')}>
      {events.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('paymentGateway.events.empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={HEAD}>
              <tr>
                <th className="py-2 pr-3">{t('paymentGateway.col.time')}</th>
                <th className="py-2 pr-3">{t('paymentGateway.col.step')}</th>
                <th className="py-2 pr-3">{t('paymentGateway.col.result')}</th>
                <th className="py-2 pr-3">{t('paymentGateway.col.message')}</th>
                <th className="py-2">{t('paymentGateway.col.actor')}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((row) => (
                <tr key={row.id} className="border-b border-line align-top">
                  <td className="whitespace-nowrap py-2 pr-3 text-xs">{formatDateTime(row.createdAt)}</td>
                  <td className="whitespace-nowrap py-2 pr-3">{t(`paymentGateway.event.${row.kind}`, row.kind)}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={row.ok ? 'success' : 'danger'}>{row.ok ? t('paymentGateway.events.ok') : t('paymentGateway.events.error')}</Badge>
                    {row.code && !HIDDEN_CODE_KINDS.includes(row.kind) && <span className="mt-1 block font-mono text-xs text-ink-muted">{row.code}</span>}
                  </td>
                  <td className="py-2 pr-3 text-ink-soft">{row.message ?? '—'}</td>
                  <td className="py-2 text-xs text-ink-muted">{row.actor ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
