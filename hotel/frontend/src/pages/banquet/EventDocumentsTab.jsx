import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { decideEventDocumentSchema, issueEventDocumentSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Input, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { apiBlob, apiPost } from '../../lib/api.js';
import { DOCUMENT_STATUS_TONES, banquetKeys, dayText } from '../../lib/banquet.js';
import { formatMoney } from '../../lib/format.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { validateWith } from '../../lib/validate.js';

/** Hangi durumda hangi belge üretilebilir (sunucu aynı kuralı denetler: `documentIssueError`). */
const ISSUABLE = Object.freeze({
  OFFER: ['INQUIRY', 'TENTATIVE'],
  CONTRACT: ['INQUIRY', 'TENTATIVE', 'DEFINITE'],
  PROFORMA: ['COMPLETED', 'CANCELLED'],
});

/** Karar etiketi belge durumunun adıdır: `banquet.documentStatus.<decision>`. */
const DECISIONS = Object.freeze({
  OFFER: [
    { decision: 'ACCEPTED', icon: 'checkCircle' },
    { decision: 'DECLINED', icon: 'close' },
  ],
  CONTRACT: [{ decision: 'SIGNED', icon: 'pencil' }],
  PROFORMA: [],
});

/** @param {(key: string) => string} t @param {{ kind: string }} document */
const kindText = (t, document) => t(`banquet.documentKind.${document.kind}`);

/**
 * Belgeler (modül 37): teklif → sözleşme → proforma. Her tür yeni sürümle
 * güncellenir (öncekisi "yenisiyle değişti"); PDF üretildiği anın görüntüsüdür.
 * Teklif kabul / ret, sözleşme imza tarihiyle işaretlenir.
 *
 * @param {{ event: any, canManage: boolean }} props
 */
export function EventDocumentsTab({ event, canManage }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [issuing, setIssuing] = useState(null);
  const [deciding, setDeciding] = useState(null);
  const [opening, setOpening] = useState(null);
  const ready = event.sessions.length > 0 && event.items.length > 0;
  const proformaAllowed = event.status === 'COMPLETED' || (event.status === 'CANCELLED' && Number(event.cancellationFee) > 0);
  const can = (kind) => canManage && ISSUABLE[kind].includes(event.status) && (kind === 'PROFORMA' ? proformaAllowed : ready);

  async function open(document) {
    setOpening(document.id);
    // Sekme tıklamayla açılır (açılır pencere engeline takılmasın); PDF gelince adresi verilir.
    const tab = window.open('', '_blank');
    try {
      const blob = await apiBlob(`/banquet/events/${event.id}/documents/${document.id}/file`);
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.href = url;
      else {
        // Açılır pencere engellendi: uygulamadan çıkmadan dosya indirilir.
        const link = window.document.createElement('a');
        link.href = url;
        link.download = `${kindText(t, document)}-${document.number.replace(/\//g, '-')}.pdf`;
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      tab?.close();
      toastError(error.message);
    } finally {
      setOpening(null);
    }
  }

  const refresh = () => queryClient.invalidateQueries({ queryKey: banquetKeys.all });
  return (
    <Card
      title={t('banquet.event.tab.belgeler')}
      description={t('banquet.docs.description')}
      actions={
        canManage && (
          <div className="flex flex-wrap gap-2">
            {['OFFER', 'CONTRACT', 'PROFORMA'].map((kind) => (
              <Button key={kind} type="button" size="sm" variant={kind === 'CONTRACT' && event.status !== 'INQUIRY' ? 'primary' : 'outline'} icon="fileText" onClick={() => setIssuing(kind)} disabled={!can(kind)}>
                {t('banquet.docs.issue', { kind: t(`banquet.documentKind.${kind}`) })}
              </Button>
            ))}
          </div>
        )
      }
    >
      {canManage && !ready && ['INQUIRY', 'TENTATIVE', 'DEFINITE'].includes(event.status) && (
        <Alert tone="info" title={t('banquet.docs.needTitle')} className="mb-3">
          {t('banquet.docs.need')}
        </Alert>
      )}
      {event.documents.length === 0 ? (
        <EmptyState icon="fileText" title={t('banquet.docs.empty')} description={t('banquet.docs.emptyHint')} />
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-bold">{t('banquet.docs.colDocument')}</th>
                <th scope="col" className="px-3 py-2 font-bold">{t('kitchen.common.status')}</th>
                <th scope="col" className="px-3 py-2 text-right font-bold">{t('stock.movements.total')}</th>
                <th scope="col" className="px-3 py-2 font-bold">{t('banquet.docs.colIssuedBy')}</th>
                <th scope="col" className="px-3 py-2"><span className="sr-only">{t('banquet.docs.colActions')}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {event.documents.map((document) => {
                const current = document.status !== 'SUPERSEDED';
                return (
                  <tr key={document.id} className={current ? '' : 'text-ink-muted'}>
                    <td className="px-3 py-2">
                      <span className="block font-semibold">
                        {kindText(t, document)} <span className="font-mono text-xs">{document.number}</span>
                      </span>
                      <span className="block text-xs text-ink-muted">
                        {new Date(document.createdAt).toLocaleString(getIntlLocale(), { dateStyle: 'short', timeStyle: 'short' })}
                        {document.validUntil ? t('banquet.docs.validUntil', { date: dayText(document.validUntil) }) : ''}
                      </span>
                      {document.note && <span className="block text-xs text-ink-muted">{document.note}</span>}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={DOCUMENT_STATUS_TONES[document.status]}>{t(`banquet.documentStatus.${document.status}`)}</Badge>
                      {document.decisionDate && (
                        <span className="block text-xs text-ink-muted">
                          {dayText(document.decisionDate)} · {document.decidedBy}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(document.grandTotal, event.currency)}</td>
                    <td className="px-3 py-2 text-xs">{document.issuedBy}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <Button type="button" size="sm" variant="ghost" icon="download" onClick={() => open(document)} disabled={opening === document.id}>
                        {opening === document.id ? t('stock.counts.opening') : 'PDF'}
                      </Button>
                      {canManage &&
                        current &&
                        document.status === 'ISSUED' &&
                        DECISIONS[document.kind].map((entry) => (
                          <Button key={entry.decision} type="button" size="sm" variant="ghost" icon={entry.icon} onClick={() => setDeciding({ document, ...entry })}>
                            {t(`banquet.documentStatus.${entry.decision}`)}
                          </Button>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {issuing && (
        <IssueDialog
          event={event}
          kind={issuing}
          onClose={() => setIssuing(null)}
          onDone={(document) => {
            setIssuing(null);
            refresh();
            toastSuccess(t('banquet.docs.issued', { kind: kindText(t, document), number: document.number }));
            open(document);
          }}
        />
      )}
      {deciding && (
        <DecisionDialog
          event={event}
          choice={deciding}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            refresh();
            toastSuccess(t('banquet.docs.decided', { kind: kindText(t, deciding.document), decision: t(`banquet.documentStatus.${deciding.decision}`).toLocaleLowerCase(getIntlLocale()) }));
          }}
        />
      )}
    </Card>
  );
}

/** @param {{ event: any, kind: string, onClose: () => void, onDone: (document: any) => void }} props */
function IssueDialog({ event, kind, onClose, onDone }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const current = event.documents.find((document) => document.kind === kind && document.status !== 'SUPERSEDED');
  const issue = useMutation({
    mutationFn: (body) => apiPost(`/banquet/events/${event.id}/documents`, body),
    onSuccess: onDone,
    onError: (failure) => {
      if (failure.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: banquetKeys.event(event.id) });
      setError(failure.fields?.note ?? null);
      toastError(failure.code === 'STALE_WRITE' ? t('banquet.docs.stale') : failure.message);
    },
  });

  function submit(submitEvent) {
    submitEvent.preventDefault();
    const body = { expectedUpdatedAt: event.updatedAt, kind, note };
    const checked = validateWith(issueEventDocumentSchema, body);
    if (!checked.ok) return setError(checked.errors.note ?? t('banquet.docs.invalid'));
    issue.mutate(body);
  }

  const busy = issue.isPending;
  return (
    <Modal
      open
      size="sm"
      title={t('banquet.docs.issue', { kind: t(`banquet.documentKind.${kind}`) })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="event-issue-form" icon="fileText" disabled={busy}>
            {busy ? t('banquet.docs.issuing') : t('banquet.docs.issueShort')}
          </Button>
        </>
      }
    >
      <form id="event-issue-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">
          {t('banquet.docs.fromFile', { amount: formatMoney(event.status === 'CANCELLED' ? event.cancellationFee : event.grandTotal, event.currency) })}
          {current ? ` ${t('banquet.docs.supersedes', { number: current.number })}${current.status !== 'ISSUED' ? t('banquet.docs.currentStatus', { status: t(`banquet.documentStatus.${current.status}`).toLocaleLowerCase(getIntlLocale()) }) : ''}.` : ''}
          {kind === 'CONTRACT' && event.requireSignedContract ? t('banquet.docs.mustSign') : ''}
        </p>
        <Textarea label={t('banquet.docs.note')} name="event-issue-note" rows={3} value={note} onChange={(changeEvent) => setNote(changeEvent.target.value)} error={error ?? undefined} disabled={busy} />
      </form>
    </Modal>
  );
}

/** @param {{ event: any, choice: { document: any, decision: string, label: string }, onClose: () => void, onDone: () => void }} props */
function DecisionDialog({ event, choice, onClose, onDone }) {
  const t = useT();
  const decisionLabel = t(`banquet.documentStatus.${choice.decision}`);
  const { today } = useHotelToday();
  const [values, setValues] = useState({ date: today, note: '' });
  const [errors, setErrors] = useState({});
  const decide = useMutation({
    mutationFn: (body) => apiPost(`/banquet/events/${event.id}/documents/${choice.document.id}/decision`, body),
    onSuccess: onDone,
    onError: (failure) => {
      if (failure.fields) setErrors(failure.fields);
      toastError(failure.message);
    },
  });

  function submit(submitEvent) {
    submitEvent.preventDefault();
    const body = { decision: choice.decision, date: values.date, note: values.note };
    const checked = validateWith(decideEventDocumentSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    if (values.date > today) return setErrors({ date: t('banquet.docs.futureDate') });
    setErrors({});
    decide.mutate(body);
  }

  const busy = decide.isPending;
  const issuedDay = choice.document.createdAt.slice(0, 10);
  return (
    <Modal
      open
      size="sm"
      title={`${kindText(t, choice.document)} ${choice.document.number}: ${decisionLabel.toLocaleLowerCase(getIntlLocale())}`}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="event-decision-form" icon={choice.icon} variant={choice.decision === 'DECLINED' ? 'danger' : 'primary'} disabled={busy}>
            {busy ? t('common.saving') : decisionLabel}
          </Button>
        </>
      }
    >
      <form id="event-decision-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {choice.document.validUntil && choice.decision === 'ACCEPTED' && (
          <p className="text-sm text-ink-soft">{t('banquet.docs.offerValid', { date: dayText(choice.document.validUntil) })}</p>
        )}
        <Input label={t('banquet.docs.day')} name="decision-date" type="date" value={values.date} min={issuedDay} max={today} onChange={(changeEvent) => setValues((current) => ({ ...current, date: changeEvent.target.value }))} error={errors.date} required disabled={busy} />
        <Textarea label={t('kitchen.editor.colNote')} name="decision-note" rows={2} value={values.note} onChange={(changeEvent) => setValues((current) => ({ ...current, note: changeEvent.target.value }))} error={errors.note} disabled={busy} />
      </form>
    </Modal>
  );
}
