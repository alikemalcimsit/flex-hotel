import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CALL_DIRECTION_LABELS, CALL_OUTCOMES, createCallLogSchema, leadStatusSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { formatDate, formatDateTime, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { openQuotePdf, salesKeys } from '../../lib/sales.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { LeadFormModal } from './LeadFormModal.jsx';
import { QuoteFormModal } from './QuoteFormModal.jsx';
import { SendQuoteDialog } from './SendQuoteDialog.jsx';

const STATUS_TONES = Object.freeze({ NEW: 'info', QUOTED: 'warning', WAITING: 'neutral', WON: 'success', LOST: 'neutral' });
const QUOTE_TONES = Object.freeze({ DRAFT: 'neutral', SENT: 'warning', ACCEPTED: 'success', REJECTED: 'neutral', EXPIRED: 'neutral' });
/** Panodan elle gidilebilen durumlar (WON yalnız teklif kabulüyle — sunucu da reddeder). */
const MANUAL_TARGETS = Object.freeze({ NEW: ['QUOTED', 'WAITING'], QUOTED: ['WAITING'], WAITING: ['QUOTED'] });

/**
 * Fırsat dosyası (modül 36): kart + arama günlüğü + teklifler. Teklif kabulü
 * rezervasyonu teklifin kilitli fiyatıyla açar ve fırsatı "kazanıldı" yapar.
 */
export function SalesLeadPage() {
  const t = useT();
  const { leadId } = useParams();
  const can = useCan();
  const canManage = can(PERMISSIONS.SALES_MANAGE);
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState(false);
  const [addingCall, setAddingCall] = useState(false);
  const [quoteModal, setQuoteModal] = useState(null); // { quote? } — null kapalı, {} yeni
  const [losing, setLosing] = useState(false);

  const query = useQuery({ queryKey: salesKeys.lead(leadId), queryFn: () => api(`/sales/leads/${leadId}`) });
  const lead = query.data;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: salesKeys.all });
  };

  const statusMutation = useMutation({
    mutationFn: (values) => apiPost(`/sales/leads/${leadId}/status`, values),
    onSuccess: () => {
      toastSuccess(t('agencies.sales.file.statusUpdated'));
      setLosing(false);
      refresh();
    },
    onError: (error) => {
      toastError(error.message);
      if (error.code === 'STALE_WRITE') refresh();
    },
  });

  if (query.isPending) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (query.error) return <QueryFallback query={query} errorTitle={t('agencies.sales.file.loadFailed')} />;

  const open = ['NEW', 'QUOTED', 'WAITING'].includes(lead.status);
  const targets = MANUAL_TARGETS[lead.status] ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={lead.name}
        description={lead.company ?? t('agencies.sales.file.description')}
        actions={
          <div className="flex flex-wrap gap-2">
            {canManage && open && (
              <Button variant="outline" icon="pencil" onClick={() => setEditing(true)}>
                {t('agencies.sales.edit')}
              </Button>
            )}
            {canManage && open && (
              <Button icon="plus" onClick={() => setQuoteModal({})}>
                {t('agencies.sales.file.prepareQuote')}
              </Button>
            )}
          </div>
        }
      />

      {/* Kimlik kartı */}
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONES[lead.status]} dot={false}>
            {t(`agencies.sales.leadStatus.${lead.status}`)}
          </Badge>
          <Badge tone="neutral" dot={false}>
            {t(`agencies.sales.leadSource.${lead.source}`, lead.source)}
          </Badge>
          {lead.followUpAt && (
            <Badge tone="info" dot={false}>
              {t('agencies.sales.file.followUp', { date: formatDate(lead.followUpAt) })}
            </Badge>
          )}
          {canManage &&
            targets.map((target) => (
              <Button
                key={target}
                variant="outline"
                size="sm"
                disabled={statusMutation.isPending}
                onClick={() => statusMutation.mutate({ status: target, lostReason: null, expectedUpdatedAt: lead.updatedAt })}
              >
                → {t(`agencies.sales.leadStatus.${target}`)}
              </Button>
            ))}
          {canManage && open && (
            <Button variant="dangerSoft" size="sm" icon="close" disabled={statusMutation.isPending} onClick={() => setLosing(true)}>
              {t('agencies.sales.file.markLost')}
            </Button>
          )}
        </div>

        <dl className="mt-4 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <Pair label={t('agencies.sales.file.phone')} value={lead.phone} mono />
          <Pair label={t('agencies.sales.file.email')} value={lead.email} mono />
          <Pair label={t('agencies.sales.file.guestCard')} value={lead.guestName} />
          <Pair
            label={t('agencies.sales.file.stayRequest')}
            value={lead.checkIn ? `${formatDate(lead.checkIn)} – ${formatDate(lead.checkOut)}` : null}
          />
          <Pair label={t('agencies.sales.file.roomType')} value={lead.roomTypeName} />
          <Pair
            label={t('agencies.sales.file.party')}
            value={lead.adults ? `${t('agencies.sales.file.adults', { count: lead.adults })}${lead.children ? t('agencies.sales.file.children', { count: lead.children }) : ''}` : null}
          />
          <Pair label={t('agencies.sales.file.createdBy')} value={lead.createdBy} />
          <Pair label={t('agencies.sales.file.createdAt')} value={formatDateTime(lead.createdAt)} />
        </dl>

        {lead.notes && (
          <Alert tone="info" title={t('agencies.sales.file.note')} className="mt-4">
            {lead.notes}
          </Alert>
        )}
        {lead.status === 'WON' && lead.wonReservationId && (
          <Alert tone="success" title={t('agencies.sales.file.won')} className="mt-4">
            <Link to={`/rezervasyonlar/${lead.wonReservationId}`} className="font-semibold underline">
              {t('agencies.sales.goToReservation')}
            </Link>
          </Alert>
        )}
        {lead.status === 'LOST' && (
          <Alert tone="warning" title={t('agencies.sales.file.lost')} className="mt-4">
            {lead.lostReason}
          </Alert>
        )}
      </Card>

      {/* Teklifler */}
      <Card
        title={t('agencies.sales.file.quotes', { count: lead.quotes.length })}
        actions={
          canManage &&
          open && (
            <Button variant="outline" size="sm" icon="plus" onClick={() => setQuoteModal({})}>
              {t('agencies.sales.file.prepareQuote')}
            </Button>
          )
        }
      >
        {lead.quotes.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('agencies.sales.file.noQuotes')}</p>
        ) : (
          <div className="flex flex-col gap-3">
            {lead.quotes.map((quote) => (
              <QuoteRow
                key={quote.id}
                quote={quote}
                canManage={canManage}
                leadOpen={open}
                leadEmail={lead.email ?? null}
                onEdit={() => setQuoteModal({ quote })}
                onChanged={refresh}
              />
            ))}
          </div>
        )}
      </Card>

      {/* Arama günlüğü */}
      <Card
        title={t('agencies.sales.file.calls', { count: lead.calls.length })}
        actions={
          canManage && (
            <Button variant="outline" size="sm" icon="phone" onClick={() => setAddingCall(true)}>
              {t('agencies.sales.file.addCall')}
            </Button>
          )
        }
      >
        {lead.calls.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('agencies.sales.file.noCalls')}</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {lead.calls.map((call) => (
              <li key={call.id} className="rounded-control border border-line p-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone={call.direction === 'INBOUND' ? 'info' : 'neutral'} dot={false}>
                    {t(`agencies.sales.callDirection.${call.direction}`)}
                  </Badge>
                  <Badge tone={call.channel === 'VOICE_AI' ? 'violet' : 'neutral'} dot={false}>
                    {t(`agencies.sales.callChannel.${call.channel}`)}
                  </Badge>
                  <Badge tone="warning" dot={false}>
                    {t(`agencies.sales.callOutcome.${call.outcome}`, call.outcome)}
                  </Badge>
                  <span className="ml-auto text-ink-muted">
                    {formatDateTime(call.calledAt)} · {call.createdBy}
                  </span>
                </div>
                <p className="mt-2 text-sm text-ink">{call.summary}</p>
                {call.recordingRef && <p className="mt-1 font-mono text-xs text-ink-muted">{t('agencies.sales.file.recording', { ref: call.recordingRef })}</p>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      {editing && (
        <LeadFormModal
          lead={lead}
          onSaved={() => {
            setEditing(false);
            refresh();
          }}
          onClose={() => setEditing(false)}
        />
      )}

      {addingCall && (
        <CallFormModal
          leadId={lead.id}
          defaultPhone={lead.phone}
          onSaved={() => {
            setAddingCall(false);
            refresh();
          }}
          onClose={() => setAddingCall(false)}
        />
      )}

      {quoteModal && (
        <QuoteFormModal
          lead={lead}
          quote={quoteModal.quote ?? null}
          onSaved={() => {
            setQuoteModal(null);
            refresh();
          }}
          onClose={() => setQuoteModal(null)}
        />
      )}

      {losing && (
        <LostReasonModal
          isPending={statusMutation.isPending}
          onConfirm={(reason) => statusMutation.mutate({ status: 'LOST', lostReason: reason, expectedUpdatedAt: lead.updatedAt })}
          onClose={() => setLosing(false)}
        />
      )}
    </div>
  );
}

function Pair({ label, value, mono = false }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className={`text-ink ${mono ? 'font-mono' : ''}`}>{value ?? '—'}</dd>
    </div>
  );
}

/** Teklif satırı: duruma göre Gönder / Kabul / Reddet / PDF aksiyonları. */
function QuoteRow({ quote, canManage, leadOpen, leadEmail, onEdit, onChanged }) {
  const t = useT();
  const [confirming, setConfirming] = useState(null); // 'send' | 'accept'
  const [rejecting, setRejecting] = useState(false);

  const act = useMutation({
    mutationFn: ({ action, body }) => apiPost(`/sales/quotes/${quote.id}/${action}`, body),
    onSuccess: (saved, { action, body }) => {
      if (action === 'accept') {
        toastSuccess(t('agencies.sales.quoteRow.reservationOpened', { code: saved.reservation?.confirmationCode ?? '' }));
      } else {
        const sentText = body.emailTo ? t('agencies.sales.quoteRow.emailed', { email: body.emailTo }) : t('agencies.sales.quoteRow.sent');
        toastSuccess(action === 'send' ? sentText : t('agencies.sales.quoteRow.rejected'));
      }
      setConfirming(null);
      setRejecting(false);
      onChanged();
    },
    onError: (error) => {
      toastError(error.message);
      if (error.code === 'STALE_WRITE') onChanged();
    },
  });

  return (
    <div className="rounded-control border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-semibold text-ink">{quote.code}</span>
        <Badge tone={QUOTE_TONES[quote.status]} dot={false}>
          {t(`agencies.sales.quoteStatus.${quote.status}`)}
        </Badge>
        <span className="text-sm text-ink-muted">
          {formatDate(quote.checkIn)} – {formatDate(quote.checkOut)} · {quote.roomTypeName} · {quote.adults}+{quote.children}
        </span>
        <span className="ml-auto text-sm font-bold tabular-nums text-ink">{formatMoney(quote.total, quote.currency)}</span>
        {Number(quote.discountTotal) > 0 && (
          <span className="basis-full text-right text-xs text-success-ink">{t('agencies.sales.quote.discountShort', { name: quote.promotionName, amount: formatMoney(quote.discountTotal, quote.currency) })}</span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <span>{t('agencies.sales.quoteRow.validity', { date: formatDate(quote.validUntil) })}</span>
        {quote.sentAt && <span>{t('agencies.sales.quoteRow.sentAt', { date: formatDateTime(quote.sentAt) })}</span>}
        {quote.rejectReason && <span>{t('agencies.sales.quoteRow.reason', { reason: quote.rejectReason })}</span>}
        {quote.status === 'ACCEPTED' && quote.reservationId && (
          <Link to={`/rezervasyonlar/${quote.reservationId}`} className="font-semibold text-ink underline">
            {t('agencies.sales.goToReservation')}
          </Link>
        )}
        <span className="ml-auto flex gap-2">
          {canManage && quote.status === 'DRAFT' && (
            <>
              <Button variant="outline" size="sm" icon="pencil" onClick={onEdit}>
                {t('agencies.sales.edit')}
              </Button>
              <Button size="sm" icon="check" disabled={act.isPending} onClick={() => setConfirming('send')}>
                {t('agencies.sales.quoteRow.send')}
              </Button>
            </>
          )}
          {canManage && leadOpen && quote.status === 'SENT' && (
            <>
              <Button size="sm" icon="check" disabled={act.isPending} onClick={() => setConfirming('accept')}>
                {t('agencies.sales.quoteRow.accept')}
              </Button>
              <Button variant="dangerSoft" size="sm" icon="close" disabled={act.isPending} onClick={() => setRejecting(true)}>
                {t('agencies.sales.quoteRow.reject')}
              </Button>
            </>
          )}
          <Button variant="outline" size="sm" icon="download" onClick={() => openQuotePdf(quote.id, quote.code)}>
            {t('agencies.sales.quoteRow.pdf')}
          </Button>
        </span>
      </div>

      {confirming === 'send' && (
        <SendQuoteDialog
          open
          quote={quote}
          leadEmail={leadEmail}
          isPending={act.isPending}
          onSend={(body) => act.mutate({ action: 'send', body })}
          onClose={() => setConfirming(null)}
        />
      )}
      <ConfirmDialog
        open={confirming === 'accept'}
        title={t('agencies.sales.quoteRow.acceptTitle')}
        message={t('agencies.sales.quoteRow.acceptMessage', { total: formatMoney(quote.total, quote.currency) })}
        confirmLabel={t('agencies.sales.quoteRow.acceptConfirm')}
        confirmVariant="primary"
        confirmIcon="check"
        isPending={act.isPending}
        onConfirm={() => act.mutate({ action: 'accept', body: { expectedUpdatedAt: quote.updatedAt } })}
        onClose={() => setConfirming(null)}
      />

      {rejecting && (
        <RejectQuoteModal
          isPending={act.isPending}
          onConfirm={(reason) => act.mutate({ action: 'reject', body: { expectedUpdatedAt: quote.updatedAt, reason } })}
          onClose={() => setRejecting(false)}
        />
      )}
    </div>
  );
}

/** Arama kaydı ekleme (FOLLOW_UP seçilince takip tarihi alanı açılır). */
function CallFormModal({ leadId, defaultPhone, onSaved, onClose }) {
  const t = useT();
  const [form, setForm] = useState({
    channel: 'STAFF',
    direction: 'INBOUND',
    phone: defaultPhone ?? '',
    outcome: 'INFO',
    summary: '',
    recordingRef: '',
    followUpAt: '',
  });
  const [errors, setErrors] = useState({});

  const mutation = useMutation({
    mutationFn: (values) => apiPost(`/sales/leads/${leadId}/calls`, values),
    onSuccess: () => {
      toastSuccess(t('agencies.sales.call.saved'));
      onSaved();
    },
    onError: (error) => toastError(error.message),
  });

  const setField = (name) => (event) => setForm((current) => ({ ...current, [name]: event.target.value }));

  function save() {
    const body = {
      channel: form.channel,
      direction: form.direction,
      phone: form.phone,
      outcome: form.outcome,
      summary: form.summary,
      recordingRef: form.recordingRef,
      followUpAt: form.outcome === 'FOLLOW_UP' && form.followUpAt ? form.followUpAt : null,
    };
    const result = validateWith(createCallLogSchema, body);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    mutation.mutate(result.data);
  }

  return (
    <Modal
      open
      title={t('agencies.sales.call.title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button icon="check" disabled={mutation.isPending} onClick={save}>
            {mutation.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label={t('agencies.sales.call.direction')}
            name="direction"
            value={form.direction}
            onChange={setField('direction')}
            options={Object.keys(CALL_DIRECTION_LABELS).map((value) => ({ value, label: t(`agencies.sales.callDirection.${value}`) }))}
          />
          <Select
            label={t('agencies.sales.call.outcome')}
            name="outcome"
            value={form.outcome}
            onChange={setField('outcome')}
            options={CALL_OUTCOMES.map((value) => ({ value, label: t(`agencies.sales.callOutcome.${value}`) }))}
          />
        </div>
        {form.outcome === 'FOLLOW_UP' && (
          <Input
            label={t('agencies.sales.call.followUp')}
            name="followUpAt"
            type="date"
            value={form.followUpAt}
            error={errors.followUpAt}
            onChange={setField('followUpAt')}
          />
        )}
        <Input label={t('agencies.sales.call.phone')} name="phone" value={form.phone} error={errors.phone} onChange={setField('phone')} />
        <Textarea
          label={t('agencies.sales.call.summary')}
          name="summary"
          rows={3}
          placeholder={t('agencies.sales.call.summaryPlaceholder')}
          value={form.summary}
          error={errors.summary}
          onChange={setField('summary')}
        />
      </div>
    </Modal>
  );
}

function LostReasonModal({ isPending, onConfirm, onClose }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  function save() {
    const result = validateWith(leadStatusSchema, { status: 'LOST', lostReason: reason, expectedUpdatedAt: new Date().toISOString() });
    if (!result.ok) {
      setError(result.errors.lostReason ?? t('agencies.sales.lost.invalid'));
      return;
    }
    setError('');
    onConfirm(result.data.lostReason);
  }

  return (
    <Modal
      open
      title={t('agencies.sales.lost.title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" icon="close" disabled={isPending} onClick={save}>
            {isPending ? t('common.saving') : t('agencies.sales.lost.confirm')}
          </Button>
        </>
      }
    >
      <Textarea
        label={t('agencies.sales.lost.reason')}
        name="lostReason"
        rows={3}
        placeholder={t('agencies.sales.lost.placeholder')}
        value={reason}
        error={error}
        onChange={(event) => setReason(event.target.value)}
      />
    </Modal>
  );
}

function RejectQuoteModal({ isPending, onConfirm, onClose }) {
  const t = useT();
  const [reason, setReason] = useState('');
  return (
    <Modal
      open
      title={t('agencies.sales.reject.title')}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" icon="close" disabled={isPending} onClick={() => onConfirm(reason)}>
            {isPending ? t('common.saving') : t('agencies.sales.reject.confirm')}
          </Button>
        </>
      }
    >
      <Textarea
        label={t('agencies.sales.reject.reason')}
        name="reason"
        rows={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </Modal>
  );
}
