import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Card, Icon } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { apiPost } from '../../lib/api.js';
import { EVENT_STATUS_TONES, banquetKeys, cancellationTiersText, dayText, eventPath, useBanquetEvent, useBanquetLive, wallRange } from '../../lib/banquet.js';
import { formatMoney, formatPercent } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { EventDocumentsTab } from './EventDocumentsTab.jsx';
import { EventHeaderDialog } from './EventFormPage.jsx';
import { EventItemsTab } from './EventItemsTab.jsx';
import { EventMenuTab } from './EventMenuTab.jsx';
import { EventPaymentsTab } from './EventPaymentsTab.jsx';
import { EventProgramTab } from './EventProgramTab.jsx';
import { CompleteDialog, ConfirmEventDialog, EventReasonDialog, TentativeDialog } from './EventStatusDialogs.jsx';
import { SourceInvoice } from '../invoicing/SourceInvoice.jsx';

/** Sekme adı sözlükte: `banquet.event.tab.<key>`. */
const TABS = Object.freeze([
  { key: 'genel', icon: 'info' },
  { key: 'program', icon: 'calendar' },
  { key: 'menu', icon: 'utensils' },
  { key: 'kalemler', icon: 'list' },
  { key: 'odemeler', icon: 'wallet' },
  { key: 'belgeler', icon: 'fileText' },
]);

/** @param {string | null | undefined} value ISO */
const stampText = (value) => new Date(value).toLocaleString(getIntlLocale());

/**
 * Etkinlik dosyası (modül 37): başlıkta durum, opsiyon sırası ve durum eylemleri
 * (opsiyonla / uzat, bırak, kesinleştir, gerçekleşti, iptal, kaybedildi); sekmeler
 * genel bilgi, program (salon × saat), fiyat kalemleri, ödeme planı ve ödemeler,
 * belgeler. Sekme adresteki `?sekme=` ile paylaşılabilir.
 */
export function EventPage() {
  const t = useT();
  const { eventId } = useParams();
  const can = useCan();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((entry) => entry.key === params.get('sekme')) ? params.get('sekme') : 'genel';
  const query = useBanquetEvent(eventId);
  useBanquetLive();
  const [dialog, setDialog] = useState(null);

  const action = useMutation({
    mutationFn: ({ kind, body }) => apiPost(`/banquet/events/${eventId}/${kind}`, body),
    onSuccess: (result, { kind }) => {
      setDialog(null);
      queryClient.setQueryData(banquetKeys.event(eventId), result);
      queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      const messages = {
        tentative: result.status === 'TENTATIVE' && query.data?.status === 'TENTATIVE' ? t('banquet.event.optionUpdated') : t('banquet.event.optioned', { rank: result.optionRank }),
        release: t('banquet.event.released'),
        confirm: t('banquet.event.confirmed'),
        complete: t('banquet.event.completed'),
        cancel: t('banquet.event.cancelled'),
        lose: t('banquet.event.lost'),
      };
      toastSuccess(messages[kind]);
    },
    onError: (error) => {
      toastError(error.code === 'STALE_WRITE' ? t('banquet.event.stale') : error.message);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: banquetKeys.event(eventId) });
    },
  });

  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        <QueryFallback query={query} errorTitle={t('banquet.event.loadFailed')} />
      </div>
    );
  }

  const event = query.data;
  const canManage = can(PERMISSIONS.BANQUET_MANAGE);
  const busy = action.isPending;
  const run = (kind, body) => action.mutate({ kind, body: { expectedUpdatedAt: event.updatedAt, ...body } });
  const open = ['INQUIRY', 'TENTATIVE'].includes(event.status);
  const ended = event.lastEndAt && new Date(event.lastEndAt).getTime() < Date.now();

  const actions = canManage && (
    <div className="flex flex-wrap gap-2">
      {open && (
        <Button type="button" variant={event.status === 'TENTATIVE' ? 'outline' : 'primary'} icon="clock" onClick={() => setDialog('tentative')} disabled={busy}>
          {event.status === 'TENTATIVE' ? t('banquet.status.extendTitle') : t('banquet.status.tentative')}
        </Button>
      )}
      {open && (
        <Button type="button" icon="checkCircle" onClick={() => setDialog('confirm')} disabled={busy}>
          {t('banquet.status.confirm')}
        </Button>
      )}
      {event.status === 'TENTATIVE' && (
        <Button type="button" variant="ghost" icon="rotateCcw" onClick={() => setDialog('release')} disabled={busy}>
          {t('banquet.event.release')}
        </Button>
      )}
      {event.status === 'DEFINITE' && ended && (
        <Button type="button" icon="checkCheck" onClick={() => setDialog('complete')} disabled={busy}>
          {t('banquet.eventStatus.COMPLETED')}
        </Button>
      )}
      {event.status === 'DEFINITE' && (
        <Button type="button" variant="dangerSoft" icon="close" onClick={() => setDialog('cancel')} disabled={busy}>
          {t('stock.count.cancel')}
        </Button>
      )}
      {open && (
        <Button type="button" variant="ghost" icon="close" onClick={() => setDialog('lose')} disabled={busy}>
          {t('banquet.eventStatus.LOST')}
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <PageHeader
        title={event.name}
        description={`${event.code} · ${event.client.name} · ${t(`banquet.eventType.${event.type}`)}${event.firstStartLocal ? ` · ${wallRange(event.firstStartLocal, event.lastEndLocal)}` : ''}`}
        actions={actions}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={EVENT_STATUS_TONES[event.status]}>{t(`banquet.eventStatus.${event.status}`)}</Badge>
        {event.status === 'TENTATIVE' && (
          <Badge tone={event.optionRank === 1 ? 'warning' : 'danger'}>
            {t('banquet.event.optionBadge', { rank: event.optionRank, date: dayText(event.optionUntil) })}
          </Badge>
        )}
        {event.requireSignedContract && open && <Badge tone={event.contractSigned ? 'success' : 'neutral'}>{event.contractSigned ? t('banquet.event.contractSigned') : t('banquet.event.contractPending')}</Badge>}
        {event.invoiceReady && <Badge tone={event.proformaIssued ? 'success' : 'info'}>{event.proformaIssued ? t('banquet.event.proformaIssued') : t('banquet.event.invoiceReady')}</Badge>}
        {event.invoiceReady && <SourceInvoice kind="event" id={event.id} />}
      </div>
      {event.status === 'TENTATIVE' && event.optionRank > 1 && (
        <Alert tone="warning" title={t('banquet.event.rankTitle', { rank: event.optionRank })}>
          {t('banquet.event.ahead')} {event.blockingEvents.map((entry) => (
            <Link key={entry.id} to={eventPath(entry.id)} className="mr-2 font-semibold underline-offset-2 hover:underline">
              {entry.name} ({entry.code}, {t(`banquet.eventStatus.${entry.status}`).toLocaleLowerCase(getIntlLocale())})
            </Link>
          ))}
          {t('banquet.event.aheadHint')}
        </Alert>
      )}
      {event.equipmentShortages.length > 0 && (
        <Alert tone={event.status === 'DEFINITE' ? 'danger' : 'warning'} title={t('banquet.event.equipmentShort')}>
          {event.equipmentShortages.map((entry) => t('banquet.event.equipmentLine', { name: entry.name, peak: entry.peak, stock: entry.stock })).join(' · ')}. {t('banquet.event.equipmentHint')}
        </Alert>
      )}

      <nav aria-label={t('banquet.event.tabs')} className="flex flex-wrap gap-1 border-b border-line">
        {TABS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            aria-current={tab === entry.key ? 'page' : undefined}
            onClick={() => setParams(entry.key === 'genel' ? {} : { sekme: entry.key }, { replace: true })}
            className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold ${tab === entry.key ? 'border-ink text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}
          >
            <Icon name={entry.icon} className="size-4" />
            {t(`banquet.event.tab.${entry.key}`)}
          </button>
        ))}
      </nav>

      {tab === 'genel' && <OverviewTab event={event} canManage={canManage} onEdit={() => setDialog('header')} />}
      {tab === 'program' && <EventProgramTab event={event} canManage={canManage} />}
      {tab === 'menu' && <EventMenuTab event={event} />}
      {tab === 'kalemler' && <EventItemsTab event={event} canManage={canManage} />}
      {tab === 'odemeler' && <EventPaymentsTab event={event} />}
      {tab === 'belgeler' && <EventDocumentsTab event={event} canManage={canManage} />}

      {dialog === 'header' && <EventHeaderDialog event={event} onClose={() => setDialog(null)} />}
      {dialog === 'tentative' && <TentativeDialog event={event} busy={busy} onConfirm={(body) => run('tentative', body)} onClose={() => setDialog(null)} />}
      {dialog === 'confirm' && <ConfirmEventDialog event={event} busy={busy} onConfirm={() => run('confirm')} onClose={() => setDialog(null)} />}
      {dialog === 'complete' && <CompleteDialog event={event} busy={busy} onConfirm={(body) => run('complete', body)} onClose={() => setDialog(null)} />}
      {dialog === 'release' && (
        <EventReasonDialog
          title={t('banquet.event.release')}
          intro={t('banquet.event.releaseIntro')}
          label={t('banquet.event.releaseReason')}
          confirmLabel={t('banquet.event.release')}
          busy={busy}
          onConfirm={(body) => run('release', body)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'cancel' && (
        <EventReasonDialog
          title={t('banquet.event.cancelTitle')}
          intro={
            <>
              {t('banquet.event.cancelIntro')} <strong>{formatPercent(event.cancellationPreview?.feePct ?? '0')}</strong> ·{' '}
              <strong>{formatMoney(event.cancellationPreview?.fee ?? '0', event.currency)}</strong>. {t('banquet.event.cancelRefund')}
            </>
          }
          label={t('banquet.event.cancelReason')}
          confirmLabel={t('stock.count.cancel')}
          busy={busy}
          onConfirm={(body) => run('cancel', body)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'lose' && (
        <EventReasonDialog
          title={t('banquet.event.loseTitle')}
          intro={t('banquet.event.loseIntro')}
          label={t('banquet.event.loseReason')}
          confirmLabel={t('common.close')}
          busy={busy}
          onConfirm={(body) => run('lose', body)}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link to="/etkinlikler" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
      <Icon name="arrowLeft" className="size-4" /> {t('banquet.page.title')}
    </Link>
  );
}

/** @param {{ label: string, children: React.ReactNode }} props */
function Row({ label, children }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-semibold text-ink">{children}</dd>
    </div>
  );
}

/**
 * Genel: müşteri, kişi, tutarlar, iptal koşulu ve dosyanın izi.
 * @param {{ event: any, canManage: boolean, onEdit: () => void }} props
 */
function OverviewTab({ event, canManage, onEdit }) {
  const t = useT();
  const money = (value) => formatMoney(value, event.currency);
  const editable = !['CANCELLED', 'LOST'].includes(event.status);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card
        title={t('banquet.form.file')}
        actions={
          canManage &&
          editable && (
            <Button type="button" size="sm" variant="outline" icon="pencil" onClick={onEdit}>
              {t('kitchen.common.edit')}
            </Button>
          )
        }
      >
        <dl className="divide-y divide-line">
          <Row label={t('banquet.client.label')}>{event.client.name}</Row>
          {event.client.contactName && <Row label={t('purchasing.supplier.contact')}>{event.client.contactName}</Row>}
          {event.client.phone && <Row label={t('purchasing.supplier.phone')}>{event.client.phone}</Row>}
          <Row label={t('banquet.event.owner')}>{event.ownerEmail}</Row>
          <Row label={t('banquet.event.expectedGuaranteed')}>
            {event.expectedPax} / {event.guaranteedPax ?? '—'}
          </Row>
          {event.actualPax !== null && <Row label={t('banquet.event.actual')}>{event.actualPax}</Row>}
          <Row label={t('banquet.event.billablePax')}>{event.billablePax}</Row>
        </dl>
        {event.notes && <p className="mt-3 whitespace-pre-line text-sm text-ink-soft">{event.notes}</p>}
      </Card>
      <Card title={t('stock.movements.total')}>
        <dl className="divide-y divide-line">
          <Row label={t('banquet.event.net')}>{money(event.netTotal)}</Row>
          <Row label={t('banquet.event.tax')}>{money(event.taxTotal)}</Row>
          <Row label={t('purchasing.openLines.total')}>{money(event.grandTotal)}</Row>
          {event.status === 'CANCELLED' && <Row label={t('banquet.event.cancelFee')}>{money(event.cancellationFee)}</Row>}
          <Row label={t('banquet.event.paid')}>{money(event.paidTotal)}</Row>
          <Row label={Number(event.balance) < 0 ? t('banquet.event.overpaid') : t('purchasing.order.colRemaining')}>
            <span className={Number(event.balance) > 0 ? 'text-warning-ink' : Number(event.balance) < 0 ? 'text-info-ink' : ''}>{money(Math.abs(Number(event.balance)))}</span>
          </Row>
        </dl>
        {Number(event.paymentSummary.pendingPayments) > 0 && <p className="mt-2 text-xs text-ink-muted">{t('banquet.event.pendingPayments', { amount: money(event.paymentSummary.pendingPayments) })}</p>}
      </Card>
      <Card title={t('banquet.event.cancelTerms')}>
        {event.cancellationTiers.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('banquet.event.noCancelFee')}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {cancellationTiersText(event.cancellationTiers).map((tier) => (
              <li key={tier.daysBefore} className="flex justify-between gap-3">
                <span className="text-ink-soft">{tier.label}</span>
                <span className="font-semibold">{formatPercent(tier.feePct)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-ink-muted">
          {event.cancellationTiersSnapshot ? t('banquet.event.tiersSnapshot') : t('banquet.event.tiersCurrent')}
        </p>
        {event.cancellationPreview && (
          <p className="mt-2 text-sm">
            {t('banquet.event.cancelToday')} <strong>{formatPercent(event.cancellationPreview.feePct)}</strong> · <strong>{money(event.cancellationPreview.fee)}</strong>
          </p>
        )}
      </Card>
      <Card title={t('banquet.event.trail')} className="lg:col-span-3">
        <ol className="flex flex-col gap-1 text-sm text-ink-soft">
          <li>{t('banquet.event.trailCreated')} {stampText(event.trail.createdAt)} · {event.trail.createdBy}</li>
          {event.optionedAt && <li>{t('banquet.event.trailOptioned')} {stampText(event.optionedAt)}</li>}
          {event.trail.definiteAt && <li>{t('banquet.event.trailDefinite')} {stampText(event.trail.definiteAt)} · {event.trail.definiteBy}</li>}
          {event.trail.completedAt && <li>{t('banquet.event.trailCompleted')} {stampText(event.trail.completedAt)} · {event.trail.completedBy}</li>}
          {event.trail.cancelledAt && (
            <li>
              {t('banquet.event.trailCancelled')} {stampText(event.trail.cancelledAt)} · {event.trail.cancelledBy} — {event.trail.cancelReason}
            </li>
          )}
          {event.trail.lostAt && (
            <li>
              {t('banquet.event.trailLost')} {stampText(event.trail.lostAt)} · {event.trail.lostBy} — {event.trail.lostReason}
            </li>
          )}
        </ol>
      </Card>
    </div>
  );
}
