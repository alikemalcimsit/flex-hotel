import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EDOC_REACHED_STATES,
  EDOC_RESENDABLE_STATES,
  FOREIGN_COMPANY_BUYER_ID,
  INVOICE_BUYER_TYPES,
  invoiceCancelSchema,
  invoiceDraftUpdateSchema,
  isCompanyBuyer,
  isForeignBuyer,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Input, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { addressLabel } from './InvoiceAddressChoice.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { api, apiDelete, apiPost, apiPut } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { EDOC_STATE_TONES, INVOICE_STATUS_TONES, buyerDisplayName, invoiceKeys, invoiceLogLabel, openInvoicePdf, useInvoicesLive } from '../../lib/invoicing.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { actorLabel } from '../../lib/activity.js';
import { formatDateTime } from '../../lib/timeFormat.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { useT } from '../../i18n/index.jsx';
import { ForeignCurrencySelect, ForeignEquivalent, issueErrorText } from './ForeignCurrency.jsx';
import { LinesEditor } from './LinesEditor.jsx';

/**
 * Fatura ekranı (modül 16 / 49). Taslakta alıcı (ve serbest fatura / iptal bedelinde satırlar) düzenlenir, kesimi
 * durduranlar listelenir, yasal süre gösterilir; kesilmişte e-belge durumu, zaman çizelgesi, PDF, tekrar gönderim
 * ve iptal isteği (onay kuyruğu); iptal edilmişten yeni taslak.
 */
export function InvoicePage() {
  useInvoicesLive();
  const { invoiceId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const t = useT();
  const can = useCan();
  const canIssue = can(PERMISSIONS.INVOICES_ISSUE);
  const canManage = can(PERMISSIONS.INVOICES_MANAGE);
  const [cancelling, setCancelling] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const timeZone = useHotelContext().data?.timezone;
  /** @param {string | null | undefined} value */
  const at = (value) => formatDateTime(value, timeZone);
  const query = useQuery({ queryKey: invoiceKeys.detail(invoiceId), queryFn: () => api(`/invoices/${invoiceId}`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: invoiceKeys.all });

  const issue = useMutation({
    mutationFn: () => apiPost(`/invoices/${invoiceId}/issue`, { expectedUpdatedAt: query.data?.invoice.updatedAt }),
    onSuccess: (data) => {
      refresh();
      toastSuccess(t('invoices.detail.issued', { number: data.invoice.number, type: t(`invoices.documentType.${data.invoice.documentType}`) }));
    },
    onError: (error) => {
      refresh();
      toastError(issueErrorText(t, error, query.data?.invoice));
    },
  });
  const resend = useMutation({
    mutationFn: () => apiPost(`/invoices/${invoiceId}/resend`, {}),
    onSuccess: () => {
      refresh();
      toastSuccess(t('invoices.detail.resendQueued'));
    },
    onError: (error) => toastError(error.message),
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/invoices/${invoiceId}`),
    onSuccess: () => {
      refresh();
      toastSuccess(t('invoices.detail.draftDeleted'));
      navigate('/faturalar/taslaklar');
    },
    onError: (error) => toastError(error.message),
  });
  const copy = useMutation({
    mutationFn: () => apiPost(`/invoices/${invoiceId}/copy`, {}),
    onSuccess: (data) => {
      refresh();
      navigate(`/faturalar/${data.invoice.id}`);
    },
    onError: (error) => toastError(error.message),
  });

  if (!query.data) return <QueryFallback query={query} errorTitle={t('invoices.detail.loadFailed')} />;
  const { invoice, lines, logs, source, linesEditable, deadline, issueProblems, environment } = query.data;
  const draft = invoice.status === 'DRAFT';
  const currency = invoice.currency;
  const testEnvironment = (invoice.edocEnvironment ?? environment) === 'TEST';
  const [cancelPendingBefore, cancelPendingAfter = ''] = t('invoices.detail.cancelPendingText', {
    by: invoice.cancelRequestedBy,
    reason: invoice.cancelReason,
    reference: invoice.cancelReference ? t('invoices.detail.portalReference', { reference: invoice.cancelReference }) : '',
  }).split('{link}');
  const sourceLink = source.folio ? (
    <Link to={source.folio.path} className="font-semibold hover:underline">
      {source.folio.room ? `${source.folio.room} · ` : ''}
      {source.folio.guest} · {source.folio.confirmationCode}
      {source.folio.window > 1 ? ` · ${t('invoices.detail.folioWindow', { number: source.folio.window })}` : ''}
    </Link>
  ) : source.event ? (
    <Link to={`/etkinlikler/${source.event.id}`} className="font-semibold hover:underline">
      {source.event.code} · {source.event.name}
    </Link>
  ) : source.ledgerAccount ? (
    <Link to={`/muhasebe/cariler/${source.ledgerAccount.id}`} className="font-semibold hover:underline">
      {source.ledgerAccount.code} · {source.ledgerAccount.name}
    </Link>
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={draft ? t('invoices.sourceBox.draft') : `${invoice.number} · ${t(`invoices.documentType.${invoice.documentType}`)}`}
        description={`${t(`invoices.source.${invoice.source}`)} · ${buyerDisplayName(invoice.buyer)} · ${formatMoney(invoice.total, currency)}${invoice.issueDate ? ` · ${formatDate(invoice.issueDate)}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={draft ? '/faturalar/taslaklar' : '/faturalar/liste'} className="text-sm font-semibold text-ink-soft hover:underline">
              ← {draft ? t('invoices.layout.tabDrafts') : t('invoices.layout.title')}
            </Link>
            <Badge tone={INVOICE_STATUS_TONES[invoice.status]}>{t(`invoices.status.${invoice.status}`)}</Badge>
            {invoice.edocState && <Badge tone={EDOC_STATE_TONES[invoice.edocState]}>{t(`invoices.edocState.${invoice.edocState}`)}</Badge>}
            <Button type="button" variant="outline" icon="download" onClick={() => openInvoicePdf(invoice.id, invoice.number ?? 'fatura-taslagi')}>
              PDF
            </Button>
            {draft && (canIssue || canManage) && (
              <Button type="button" variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)} disabled={remove.isPending}>
                {t('invoices.detail.deleteDraft')}
              </Button>
            )}
            {invoice.status === 'ISSUED' && canIssue && EDOC_RESENDABLE_STATES.includes(invoice.edocState) && (
              <Button type="button" variant="outline" icon="send" onClick={() => resend.mutate()} disabled={resend.isPending}>
                {t('invoices.common.resend')}
              </Button>
            )}
            {invoice.status === 'ISSUED' && canManage && (
              <Button type="button" variant="outline" icon="rotateCcw" onClick={() => setCancelling(true)}>
                {t('invoices.detail.requestCancel')}
              </Button>
            )}
            {invoice.status === 'CANCELLED' && (canIssue || canManage) && (
              <Button type="button" icon="plus" onClick={() => copy.mutate()} disabled={copy.isPending}>
                {t('invoices.detail.newDraft')}
              </Button>
            )}
          </div>
        }
      />

      {testEnvironment && (
        <Alert tone="warning" title={t('invoices.common.testEnvironment')}>
          {t('invoices.detail.testText')}
        </Alert>
      )}
      {draft && issueProblems.length > 0 && (
        <Alert tone="warning" title={t('invoices.detail.beforeIssue')}>
          <ul className="list-disc pl-5">
            {issueProblems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </Alert>
      )}
      {draft && query.data.beforeStart && (
        <Alert tone="warning" title={t('invoices.detail.beforeStartTitle')}>
          {t('invoices.detail.beforeStartText', { date: formatDate(query.data.beforeStart) })}
        </Alert>
      )}
      {draft && deadline && (
        <Alert tone={deadline.overdue ? 'danger' : deadline.daysLeft <= 2 ? 'warning' : 'info'} title={t('invoices.invoiceables.deadline')}>
          {deadline.overdue
            ? t('invoices.detail.deadlineOverdue', { date: formatDate(deadline.deadline), days: -deadline.daysLeft })
            : deadline.daysLeft === 0
              ? t('invoices.detail.deadlineToday', { date: formatDate(deadline.deadline) })
              : t('invoices.detail.deadlineLeft', { date: formatDate(deadline.deadline), days: deadline.daysLeft })}
        </Alert>
      )}
      {invoice.status === 'CANCEL_PENDING' && (
        <Alert tone="warning" title={t('invoices.list.cancelPending')}>
          {cancelPendingBefore}
          <Link to={`/onaylar/bekleyen?onay=${invoice.cancelApprovalId}`} className="font-semibold hover:underline">
            {t('invoices.detail.approvalQueueLink')}
          </Link>
          {cancelPendingAfter}
        </Alert>
      )}
      {invoice.status === 'CANCELLED' && (
        <Alert tone="info" title={t('invoices.detail.cancelledTitle')}>
          {t('invoices.detail.cancelledText', {
            at: at(invoice.cancelledAt),
            method: invoice.cancelMethod ? t(`invoices.cancelMethod.${invoice.cancelMethod}`, '') : '',
            reference: invoice.cancelReference ? ` (${invoice.cancelReference})` : '',
            reason: invoice.cancelReason,
          })}
        </Alert>
      )}
      {invoice.status === 'ISSUED' && (invoice.edocState === 'FAILED' || invoice.edocState === 'REJECTED') && (
        <Alert tone="danger" title={invoice.edocState === 'FAILED' ? t('invoices.detail.edocFailedTitle') : t('invoices.detail.edocRejectedTitle')}>
          {invoice.edocMessage && <p>{invoice.edocMessage}</p>}
          <p className={invoice.edocMessage ? 'mt-1' : undefined}>{invoice.edocState === 'FAILED' ? t('invoices.detail.edocFailedText') : t('invoices.detail.edocRejectedText')}</p>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          {draft && (canIssue || canManage) ? (
            <DraftEditor key={invoice.updatedAt} data={query.data} canEditLines={linesEditable && canManage} onIssue={() => issue.mutate()} issuing={issue.isPending} canIssue={canIssue && issueProblems.length === 0} />
          ) : (
            <BuyerCard invoice={invoice} />
          )}
          <Card title={t('invoices.detail.linesTitle')} description={source.folio ? t('invoices.detail.linesFolioDescription') : undefined}>
            <LinesTable lines={lines} currency={currency} />
          </Card>
          <Card title={t('invoices.detail.totalsTitle')} description={t('invoices.detail.totalsDescription')}>
            <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
              <dt className="text-ink-muted">{t('invoices.detail.gross')}</dt>
              <dd className="text-right tabular-nums">{formatMoney(invoice.grossTotal, currency)}</dd>
              {invoice.discountTotal !== '0.00' && (
                <>
                  <dt className="text-ink-muted">{t('invoices.detail.discount')}</dt>
                  <dd className="text-right tabular-nums">−{formatMoney(invoice.discountTotal, currency)}</dd>
                </>
              )}
              <dt className="text-ink-muted">{t('invoices.detail.net')}</dt>
              <dd className="text-right tabular-nums">{formatMoney(invoice.netTotal, currency)}</dd>
              {(invoice.taxes ?? []).map((tax) => (
                <TaxRow key={`${tax.code}-${tax.rate}-${tax.exemptionCode ?? ''}`} tax={tax} currency={currency} />
              ))}
              <dt className="font-semibold text-ink">{t('invoices.detail.payable')}</dt>
              <dd className="text-right font-semibold tabular-nums">{formatMoney(invoice.total, currency)}</dd>
            </dl>
            <ForeignEquivalent foreign={invoice.foreign} hotelCurrency={currency} />
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          <Card title={t('invoices.common.source')}>
            <p className="text-sm">{sourceLink ?? '—'}</p>
            {invoice.serviceFrom && (
              <p className="mt-1 text-xs text-ink-muted">
                {t('invoices.detail.servicePeriod', { from: formatDate(invoice.serviceFrom), to: formatDate(invoice.serviceTo) })}
              </p>
            )}
          </Card>
          {!draft && (
            <Card title={t('invoices.detail.edocTitle')} description={invoice.edocEnvironment === 'TEST' ? t('invoices.common.testEnvironment') : t('invoices.detail.live')}>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-ink-muted">ETTN</dt>
                <dd className="break-all font-mono text-xs">{invoice.uuid}</dd>
                {invoice.receiverAlias && (
                  <>
                    <dt className="text-ink-muted">{t('invoices.detail.mailbox')}</dt>
                    <dd className="break-all text-xs">{invoice.receiverAlias}</dd>
                  </>
                )}
                <dt className="text-ink-muted">{t('invoices.detail.sending')}</dt>
                <dd>{invoice.edocSentAt ? at(invoice.edocSentAt) : invoice.edocAttempts ? t('invoices.detail.attempts', { count: invoice.edocAttempts }) : t('invoices.detail.queued')}</dd>
                {invoice.edocCompletedAt && (
                  <>
                    <dt className="text-ink-muted">{t('invoices.detail.completed')}</dt>
                    <dd>{at(invoice.edocCompletedAt)}</dd>
                  </>
                )}
                {invoice.edocStatusCode && (
                  <>
                    <dt className="text-ink-muted">{t('invoices.detail.lastResponse')}</dt>
                    <dd className="text-xs">
                      {invoice.edocStatusCode} · {invoice.edocMessage}
                    </dd>
                  </>
                )}
                <dt className="text-ink-muted">{t('invoices.detail.issuedBy')}</dt>
                <dd className="text-xs">{invoice.issuedBy}</dd>
              </dl>
            </Card>
          )}
          <Card title={t('invoices.detail.timeline')}>
            <ol className="flex flex-col gap-2 text-sm">
              {logs.map((log) => (
                <li key={log.id} className="border-l-2 border-line pl-3">
                  <span className="block font-semibold text-ink">{invoiceLogLabel(log.kind)}</span>
                  <span className="block text-xs text-ink-muted">
                    {at(log.at)} · {actorLabel(log.actor)}
                    {log.code ? ` · ${log.code}` : ''}
                  </span>
                  {log.message && <span className="block text-xs text-ink-soft">{log.message}</span>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {cancelling && <CancelDialog invoice={invoice} onClose={() => setCancelling(false)} />}
      {confirmDelete && (
        <Modal
          open
          size="sm"
          title={t('invoices.detail.deleteTitle')}
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="button" icon="trash" onClick={() => remove.mutate()} disabled={remove.isPending}>
                {t('invoices.common.delete')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-ink-soft">{t('invoices.detail.deleteText')}</p>
        </Modal>
      )}
    </div>
  );
}

/** @param {{ tax: any, currency: string }} props */
function TaxRow({ tax, currency }) {
  const t = useT();
  return (
    <>
      <dt className="text-ink-muted">
        {tax.name} %{tax.rate} <span className="text-xs">({t('invoices.detail.taxBase', { amount: formatMoney(tax.base, currency) })}
          {tax.exemptionCode ? t('invoices.detail.exemption', { code: tax.exemptionCode }) : ''})</span>
      </dt>
      <dd className="text-right tabular-nums">{formatMoney(tax.amount, currency)}</dd>
    </>
  );
}

/** @param {{ lines: any[], currency: string }} props */
function LinesTable({ lines, currency }) {
  const t = useT();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
          <tr>
            <th className="py-2 pr-3">{t('invoices.lines.description')}</th>
            <th className="px-3 py-2 text-right">{t('invoices.lines.quantity')}</th>
            <th className="px-3 py-2 text-right">{t('invoices.lines.unitPrice')}</th>
            <th className="px-3 py-2 text-right">{t('invoices.lines.discount')}</th>
            <th className="px-3 py-2">{t('invoices.lines.taxes')}</th>
            <th className="py-2 pl-3 text-right">{t('invoices.common.amount')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id} className="border-b border-line align-top">
              <td className="py-2 pr-3">{line.description}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                {line.quantity} {t(`invoices.unit.${line.unitCode}`, line.unitCode)}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(line.discount !== '0.00' ? line.gross : line.unitPrice, currency)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{line.discount !== '0.00' ? formatMoney(line.discount, currency) : '—'}</td>
              <td className="px-3 py-2 text-xs text-ink-soft">{line.taxes.map((tax) => `${tax.name} %${tax.rate}`).join(', ')}</td>
              <td className="whitespace-nowrap py-2 pl-3 text-right font-semibold tabular-nums">{formatMoney(line.net, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Kesilmiş faturanın alıcısı (salt okunur). @param {{ invoice: any }} props */
function BuyerCard({ invoice }) {
  const t = useT();
  const buyer = invoice.buyer ?? {};
  const rows = [
    [t('invoices.common.buyer'), buyerDisplayName(buyer)],
    [t('invoices.buyer.type'), buyer.type ? t(`invoices.buyerType.${buyer.type}`) : undefined],
    buyer.type === 'FOREIGN'
      ? [t('invoices.buyer.nationalityPassport'), `${buyer.nationality ?? '—'} / ${buyer.passportNo ?? '—'}`]
      : buyer.type === 'FOREIGN_COMPANY'
        ? [t('invoices.buyer.foreignTaxNo'), t('invoices.buyer.foreignTaxValue', { taxId: buyer.foreignTaxId || '—', id: FOREIGN_COMPANY_BUYER_ID })]
        : [t('invoices.buyer.taxOrIdNo'), buyer.taxNumber],
    [buyer.type === 'FOREIGN_COMPANY' ? t('invoices.buyer.taxAuthority') : t('invoices.settings.taxOffice'), isCompanyBuyer(buyer) ? buyer.taxOffice : null],
    [t('invoices.settings.street'), [buyer.street, [buyer.district, buyer.city].filter(Boolean).join(' / '), buyer.postalCode, buyer.country].filter(Boolean).join(' · ')],
    [t('invoices.buyer.emailPhone'), [buyer.email, buyer.phone].filter(Boolean).join(' · ')],
  ].filter(([, value]) => value);
  return (
    <Card title={t('invoices.common.buyer')}>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

const BLANK_BUYER = { type: 'PERSON', name: '', firstName: '', lastName: '', taxNumber: '', taxOffice: '', nationality: '', passportNo: '', foreignTaxId: '', street: '', district: '', city: '', postalCode: '', country: 'Türkiye', email: '', phone: '', alias: '' };
/** Kayıtlı alıcı → form (boş alan boş metin). @param {any} buyer */
const buyerForm = (buyer) => ({ ...BLANK_BUYER, ...Object.fromEntries(Object.entries(buyer ?? {}).map(([key, value]) => [key, value ?? ''])) });

/**
 * Taslağın düzenlenmesi: alıcı, not, (izinliyse) elle girilen satırlar; kaydet ve kes.
 * @param {{ data: any, canEditLines: boolean, onIssue: () => void, issuing: boolean, canIssue: boolean }} props
 */
function DraftEditor({ data, canEditLines, onIssue, issuing, canIssue }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { invoice, lines } = data;
  const initialBuyer = buyerForm(invoice.buyer);
  const initialLines = lines.map((line) => ({ description: line.description, quantity: line.quantity, unitCode: line.unitCode, unitAmount: line.unitAmount ?? '', taxCategory: line.taxCategory ?? 'OTHER' }));
  const [buyer, setBuyer] = useState(initialBuyer);
  const [note, setNote] = useState(invoice.note ?? '');
  const [foreignCurrency, setForeignCurrency] = useState(invoice.foreign?.currency ?? '');
  const [editLines, setEditLines] = useState(initialLines);
  const [errors, setErrors] = useState({});
  const [dirty, setDirty] = useState(false);
  useEffect(() => setDirty(false), [invoice.updatedAt]);

  const set = (field) => (event) => {
    setBuyer((current) => ({ ...current, [field]: event.target.value }));
    setDirty(true);
  };
  /** Misafirin kayıtlı adresi alanlara dolar; kaydedene kadar değişiklik ekrandadır (not ve satırlar durur). */
  const fillBuyer = (next) => {
    setBuyer(buyerForm(next));
    setErrors({});
    setDirty(true);
  };
  const save = useMutation({
    mutationFn: (body) => apiPut(`/invoices/${invoice.id}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: invoiceKeys.all });
      toastSuccess(t('invoices.draft.saved'));
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { expectedUpdatedAt: invoice.updatedAt, buyer, note, foreignCurrency: foreignCurrency || null, ...(canEditLines ? { lines: editLines } : {}) };
    const checked = validateWith(invoiceDraftUpdateSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(checked.data);
  }
  const busy = save.isPending || issuing;
  const field = (name, label, props = {}) => <Input label={label} value={buyer[name] ?? ''} onChange={set(name)} error={errors[`buyer.${name}`]} disabled={busy} {...props} />;

  return (
    <Card title={t('invoices.draft.title')} description={t('invoices.draft.description')}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <ChoiceChips
          label={t('invoices.draft.buyerType')}
          options={INVOICE_BUYER_TYPES.map((type) => ({ value: type, label: t(`invoices.buyerType.${type}`) }))}
          value={buyer.type}
          onChange={(value) => {
            if (!value) return;
            setBuyer((current) => ({ ...current, type: value, country: isForeignBuyer({ type: value }) ? (current.country === 'Türkiye' ? '' : current.country) : current.country || 'Türkiye' }));
            setDirty(true);
          }}
          disabled={busy}
        />
        {data.guestAddresses.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-ink">{t('invoices.address.fill')}</span>
            <div className="flex flex-wrap gap-2">
              {data.guestAddresses.map((row) => (
                <Button key={row.id} type="button" size="sm" variant="outline" disabled={busy} title={row.place} onClick={() => fillBuyer(row.buyer)}>
                  {addressLabel(t, row)}
                </Button>
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {buyer.type === 'COMPANY' ? (
            <>
              {field('name', t('invoices.settings.legalName'), { className: 'sm:col-span-2' })}
              {field('taxNumber', t('invoices.settings.taxNumber'), { inputMode: 'numeric' })}
              {field('taxOffice', t('invoices.settings.taxOffice'))}
            </>
          ) : buyer.type === 'FOREIGN_COMPANY' ? (
            <>
              {field('name', t('invoices.settings.legalName'), { className: 'sm:col-span-2' })}
              {field('foreignTaxId', t('invoices.draft.foreignTaxId'))}
              {field('taxOffice', t('invoices.draft.taxAuthorityOptional'))}
              <p className="text-xs text-ink-muted sm:col-span-2">{t('invoices.draft.foreignCompanyNote', { id: FOREIGN_COMPANY_BUYER_ID })}</p>
            </>
          ) : (
            <>
              {field('firstName', t('invoices.draft.firstName'))}
              {field('lastName', t('invoices.draft.lastName'))}
              {buyer.type === 'PERSON' ? (
                field('taxNumber', t('invoices.draft.idNumber'), { inputMode: 'numeric' })
              ) : (
                <>
                  {field('nationality', t('invoices.draft.nationality'), { maxLength: 2 })}
                  {field('passportNo', t('invoices.draft.passportNo'))}
                </>
              )}
            </>
          )}
          {field('street', t('invoices.settings.street'), { className: 'sm:col-span-2' })}
          {field('district', t('invoices.settings.district'))}
          {field('city', t('invoices.draft.cityLong'))}
          {field('postalCode', t('invoices.settings.postalCode'))}
          {field('country', t('invoices.settings.country'))}
          {field('email', t('invoices.draft.emailEarsiv'), { type: 'email' })}
          {field('phone', t('invoices.settings.phone'))}
        </div>
        {canEditLines && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink">{t('invoices.detail.linesTitle')}</span>
            <LinesEditor
              lines={editLines}
              onChange={(next) => {
                setEditLines(next);
                setDirty(true);
              }}
              errors={errors}
              disabled={busy}
            />
          </div>
        )}
        <Textarea
          label={t('invoices.common.note')}
          rows={2}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            setDirty(true);
          }}
          error={errors.note}
          disabled={busy}
        />
        <ForeignCurrencySelect
          value={foreignCurrency}
          hotelCurrency={invoice.currency}
          onChange={(value) => {
            setForeignCurrency(value);
            setDirty(true);
          }}
          error={errors.foreignCurrency}
          disabled={busy}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="outline" icon="check" disabled={busy || !dirty}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
          <Button type="button" icon="send" disabled={busy || dirty || !canIssue} onClick={onIssue}>
            {issuing ? t('invoices.draft.issuing') : t('invoices.draft.issue')}
          </Button>
          {dirty && <span className="text-xs text-ink-muted">{t('invoices.draft.saveFirst')}</span>}
        </div>
      </form>
    </Card>
  );
}

/** İptal isteği (onay kuyruğu). @param {{ invoice: any, onClose: () => void }} props */
function CancelDialog({ invoice, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [portalReference, setPortalReference] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const needsPortal = invoice.documentType === 'E_FATURA' && EDOC_REACHED_STATES.includes(invoice.edocState);
  const save = useMutation({
    mutationFn: (body) => apiPost(`/invoices/${invoice.id}/cancel`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: invoiceKeys.all });
      toastSuccess(t('invoices.cancel.queued'));
      onClose();
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      setServerError(error);
    },
  });
  function submit(event) {
    event.preventDefault();
    const body = { reason, portalReference };
    const checked = validateWith(invoiceCancelSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    if (needsPortal && !portalReference.trim()) return setErrors({ portalReference: t('invoices.cancel.portalRefRequired') });
    setErrors({});
    save.mutate(checked.data);
  }
  const busy = save.isPending;
  const route = !EDOC_REACHED_STATES.includes(invoice.edocState)
    ? t('invoices.cancel.routeLocal')
    : invoice.documentType === 'E_ARSIV'
      ? t('invoices.cancel.routeEarsiv')
      : t('invoices.cancel.routeEfatura');
  return (
    <Modal
      open
      size="md"
      title={t('invoices.cancel.title', { number: invoice.number })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="invoice-cancel-form" icon="rotateCcw" disabled={busy}>
            {busy ? t('invoices.cancel.sending') : t('invoices.detail.requestCancel')}
          </Button>
        </>
      }
    >
      <form id="invoice-cancel-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {serverError && (
          <Alert tone="danger" title={t('invoices.cancel.failed')}>
            {serverError.message}
          </Alert>
        )}
        <p className="text-sm text-ink-soft">{route} {t('invoices.cancel.info')}</p>
        <Textarea label={t('invoices.cancel.reason')} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} error={errors.reason} disabled={busy} />
        {needsPortal && <Input label={t('invoices.cancel.portalReference')} value={portalReference} onChange={(event) => setPortalReference(event.target.value)} error={errors.portalReference} disabled={busy} />}
      </form>
    </Modal>
  );
}
