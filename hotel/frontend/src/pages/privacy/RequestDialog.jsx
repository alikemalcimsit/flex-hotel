import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { PRIVACY_ANSWER_MAX, PRIVACY_REQUEST_KIND_LABELS, privacyRequestAnswerSchema, privacyRequestVerifySchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Icon, Input, Spinner, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { openFileInTab } from '../../lib/openFile.js';
import { REQUEST_STATUS_TONES, contactMatches, dueBadge, mailtoLink, privacyKeys } from '../../lib/privacy.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ErasePanel } from './ErasePanel.jsx';
import { GuestPicker, guestContact } from './GuestPicker.jsx';

/**
 * Bir başvurunun baştan sona yürütüldüğü pencere: kim → kimliğini doğrula → dökümü ver / sil / düzelt → cevapla ve kapat.
 * Sonraki adım, öncekiler bitmeden açılmaz (sunucu da aynı sırayı ister).
 *
 * @param {{ requestId: string, canManage: boolean, onClose: () => void }} props
 */
export function RequestDialog({ requestId, canManage, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: privacyKeys.request(requestId), queryFn: () => api(`/privacy/requests/${requestId}`) });

  /** Sunucu her işlemden sonra başvurunun son hâlini döner; liste ve özet ayrıca tazelenir. */
  const onDone = (message) => (data) => {
    queryClient.setQueryData(privacyKeys.request(requestId), data);
    queryClient.invalidateQueries({ queryKey: privacyKeys.requests });
    toastSuccess(t(message));
  };
  const onError = (error) => {
    toastError(error.message);
    // Arada başka biri ilerletmiş ya da silmenin kapsamı değişmiş olabilir: ekran doğru hâline otursun.
    if (error.status === 409) queryClient.invalidateQueries({ queryKey: privacyKeys.request(requestId) });
  };

  const data = query.data;
  return (
    <Modal open size="lg" title={data ? t('privacy.request.title', { reference: data.request.reference }) : t('privacy.page.title')} onClose={onClose}>
      {query.isPending ? (
        <Spinner className="justify-center py-14" />
      ) : !data ? (
        <Alert
          tone="danger"
          title={t('privacy.request.loadFailed')}
          action={
            <Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {query.error.message}
        </Alert>
      ) : (
        <div className="flex flex-col gap-6">
          <RequestSummary request={data.request} />
          {data.request.status === 'OPEN' ? <OpenRequest data={data} canManage={canManage} onDone={onDone} onError={onError} /> : <ClosedRequest request={data.request} />}
        </div>
      )}
    </Modal>
  );
}

function RequestSummary({ request }) {
  const t = useT();
  const due = request.status === 'OPEN' ? dueBadge(t, request.daysLeft) : null;
  return (
    <section className="rounded-control border border-line bg-surface-muted p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-bold text-ink">{request.name}</p>
          <p className="text-sm font-semibold text-ink-soft">{t(`privacy.kind.${request.kind}`)}</p>
        </div>
        {due ? <Badge tone={due.tone}>{due.text}</Badge> : <Badge tone={REQUEST_STATUS_TONES[request.status]}>{t(`privacy.status.${request.status}`)}</Badge>}
      </div>
      {/* Misafir portalda açıklama yazmadıysa mesaj isteğin adıdır; aynı cümle iki kez yazılmaz. */}
      {request.message !== PRIVACY_REQUEST_KIND_LABELS[request.kind] && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-ink">{request.message}</p>}
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span>{t('privacy.request.received', { date: formatDate(request.receivedOn), channel: t(`privacy.channel.${request.channel}`) })}</span>
        <span>{t('privacy.request.due', { date: formatDate(request.dueOn) })}</span>
        <span className="break-all">
          {t('privacy.request.contact')}: <span className="font-semibold text-ink">{request.contact}</span>
        </span>
        {request.channel !== 'PORTAL' && <span>{t('privacy.request.recordedBy', { who: request.createdBy })}</span>}
      </p>
    </section>
  );
}

/** Numaralı adım: biten adımda onay işareti, sırası gelmeyende soluk numara. */
function Step({ number, title, done = false, waiting = false, children }) {
  return (
    <section className="flex gap-4">
      <span
        aria-hidden="true"
        className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${done ? 'bg-success-soft text-success-ink' : waiting ? 'bg-surface-muted text-ink-muted' : 'bg-ink text-white'}`}
      >
        {done ? <Icon name="check" className="size-4" /> : number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3 pt-1">
        <h3 className={`font-bold ${waiting ? 'text-ink-muted' : 'text-ink'}`}>{title}</h3>
        {children}
      </div>
    </section>
  );
}

const Hint = ({ children }) => <p className="text-sm text-ink-muted">{children}</p>;

function OpenRequest({ data, canManage, onDone, onError }) {
  const t = useT();
  const { request, erasure, draft } = data;
  const base = `/privacy/requests/${request.id}`;
  const erased = Boolean(request.erasedAt);
  const identified = Boolean(request.guest && request.verifiedAt);
  const link = useMutation({
    mutationFn: (guestId) => apiPut(`${base}/guest`, { guestId }),
    onSuccess: (next) => onDone(next.request.guest ? 'privacy.toast.linked' : 'privacy.toast.unlinked')(next),
    onError,
  });

  return (
    <div className="flex flex-col gap-7">
      <Step number={1} title={t('privacy.step.guest')} done={erased || Boolean(request.guest)}>
        <GuestStep key={request.guest?.id ?? 'none'} request={request} erased={erased} link={link} canManage={canManage} />
      </Step>

      <Step number={2} title={t('privacy.step.verify')} done={Boolean(request.verifiedAt)} waiting={!request.guest && !erased}>
        <VerifyStep key={request.guest?.id ?? 'none'} request={request} base={base} canManage={canManage} onDone={onDone} onError={onError} />
      </Step>

      <Step number={3} title={t(`privacy.step.${{ ACCESS: 'access', ERASE: 'erase', CORRECT: 'correct', OBJECT: 'object' }[request.kind]}`)} done={erased} waiting={!identified && !erased}>
        {request.kind === 'ERASE' ? (
          <ErasePanel request={request} erasure={erasure} identified={identified} canManage={canManage} base={base} onDone={onDone} onError={onError} />
        ) : !identified ? (
          <Hint>{t('privacy.step.needVerify')}</Hint>
        ) : (
          <>
            <Hint>{t(`privacy.step.${{ ACCESS: 'accessHint', CORRECT: 'correctHint', OBJECT: 'objectHint' }[request.kind]}`)}</Hint>
            {request.kind !== 'ACCESS' ? (
              <GuestCardLink guestId={request.guest.id} />
            ) : (
              canManage && (
                <Button type="button" variant="outline" icon="fileText" className="self-start" onClick={() => openFileInTab(`${base}/report.pdf`, `${request.reference}.pdf`)}>
                  {t('privacy.step.accessDownload')}
                </Button>
              )
            )}
          </>
        )}
      </Step>

      <Step number={4} title={t('privacy.step.answer')}>
        {/* Taslak silmeden sonra değişir; elle yazılan metin ise korunur. */}
        <AnswerStep request={request} draft={draft} base={base} canManage={canManage} onDone={onDone} onError={onError} />
      </Step>
    </div>
  );
}

function GuestCardLink({ guestId }) {
  const t = useT();
  return (
    <Link to={`/misafirler/${guestId}`} target="_blank" className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-ink underline underline-offset-4">
      <Icon name="user" className="size-4" />
      {t('privacy.step.guestCard')}
    </Link>
  );
}

function GuestStep({ request, erased, link, canManage }) {
  const t = useT();
  const [changing, setChanging] = useState(false);
  const { guest } = request;
  if (!guest && erased) return <Hint>{t('privacy.step.guestErased')}</Hint>;
  if (!guest || changing) {
    return (
      <>
        <Hint>{t('privacy.step.guestHint')}</Hint>
        {canManage && <GuestPicker label={t('privacy.create.guest')} disabled={link.isPending} onPick={(picked) => link.mutate(picked.id)} />}
        {changing ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setChanging(false)}>
              {t('privacy.step.guestCancel')}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={link.isPending} onClick={() => link.mutate(null)}>
              {t('privacy.step.guestRemove')}
            </Button>
          </div>
        ) : (
          <Hint>{t('privacy.step.guestNone')}</Hint>
        )}
      </>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line px-4 py-3">
      <span className="min-w-0">
        <span className="block text-sm font-bold text-ink">{guest.name}</span>
        <span className="block break-all text-xs text-ink-muted">{guest.privacyState === 'LIMITED' && !guestContact(guest) ? t('privacy.step.guestLimited') : guestContact(guest) || t('privacy.guest.noContact')}</span>
      </span>
      <span className="flex items-center gap-4">
        <GuestCardLink guestId={guest.id} />
        {canManage && !erased && (
          <Button type="button" variant="outline" size="sm" onClick={() => setChanging(true)}>
            {t('privacy.step.guestChange')}
          </Button>
        )}
      </span>
    </div>
  );
}

function VerifyStep({ request, base, canManage, onDone, onError }) {
  const t = useT();
  const matches = contactMatches(request, request.guest?.email);
  // Adres karttakiyle aynıysa kanıt ortadadır: not hazır gelir, personel okuyup onaylar.
  const [note, setNote] = useState(() => (matches ? [request.channel === 'PORTAL' && t('privacy.step.verifyPortal'), t('privacy.step.verifyMatch')].filter(Boolean).join(' ') : ''));
  const [error, setError] = useState('');
  const verify = useMutation({ mutationFn: (values) => apiPost(`${base}/verify`, values), onSuccess: onDone('privacy.toast.verified'), onError });

  if (request.verifiedAt) {
    return (
      <div className="text-sm">
        <p className="text-ink">{request.verifyNote}</p>
        <p className="mt-0.5 text-xs text-ink-muted">{t('privacy.step.verified', { who: request.verifiedBy, date: formatDateTime(request.verifiedAt) })}</p>
      </div>
    );
  }
  if (!request.guest) return <Hint>{t('privacy.step.verifyWait')}</Hint>;

  function submit(event) {
    event.preventDefault();
    const result = validateWith(privacyRequestVerifySchema, { note });
    setError(result.ok ? '' : result.errors.note);
    if (result.ok) verify.mutate(result.data);
  }
  return (
    <>
      <Hint>{t('privacy.step.verifyHint')}</Hint>
      {request.channel === 'PORTAL' && <Alert tone="success">{t('privacy.step.verifyPortal')}</Alert>}
      {matches !== null && <Alert tone={matches ? 'success' : 'warning'}>{t(matches ? 'privacy.step.verifyMatch' : 'privacy.step.verifyMismatch')}</Alert>}
      {canManage && (
        <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
          <Input
            label={t('privacy.step.verifyNote')}
            name="verifyNote"
            autoComplete="off"
            maxLength={300}
            className="min-w-0 flex-1 basis-64"
            placeholder={t('privacy.step.verifyPlaceholder')}
            value={note}
            error={error}
            onChange={(event) => {
              setNote(event.target.value);
              setError('');
            }}
          />
          <Button type="submit" variant="outline" icon="check" disabled={verify.isPending}>
            {t('privacy.step.verifySubmit')}
          </Button>
        </form>
      )}
    </>
  );
}

function AnswerStep({ request, draft, base, canManage, onDone, onError }) {
  const t = useT();
  const [edited, setEdited] = useState(/** @type {string | null} */ (null));
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(/** @type {null | 'ANSWERED' | 'REJECTED' | 'WITHDRAWN'} */ (null));
  const answer = edited ?? draft;
  const close = useMutation({
    mutationFn: (outcome) => (outcome === 'WITHDRAWN' ? apiPost(`${base}/withdraw`, { note: null }) : apiPost(`${base}/answer`, { outcome, answer })),
    onSuccess: onDone('privacy.toast.closed'),
    onError: (failure) => {
      setClosing(null);
      onError(failure);
    },
  });
  if (!canManage) return <p className="whitespace-pre-wrap text-sm text-ink-soft">{answer}</p>;

  const needsErase = request.kind === 'ERASE' && !request.erasedAt;
  const mail = mailtoLink({ contact: request.contact, subject: t('privacy.step.answerMailSubject', { reference: request.reference }), body: answer });
  const ask = (outcome) => {
    const result = validateWith(privacyRequestAnswerSchema, { outcome, answer });
    // Taslak ret gerekçesini ve itirazın sonucunu bilemez; o iki cevap olduğu gibi kapatılamaz.
    const unwritten = answer === draft && (outcome === 'REJECTED' || request.kind === 'OBJECT');
    const problem = result.ok ? (unwritten ? t(outcome === 'REJECTED' ? 'privacy.step.answerReason' : 'privacy.step.answerOutcome') : '') : (result.errors.answer ?? '');
    setError(problem);
    if (!problem) setClosing(outcome);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(answer);
      toastSuccess(t('privacy.step.answerCopied'));
    } catch {
      toastError(t('privacy.step.answerCopyFailed'));
    }
  };

  return (
    <>
      <Hint>{t('privacy.step.answerHint')}</Hint>
      <Textarea label={t('privacy.step.answerLabel')} name="answer" rows={12} maxLength={PRIVACY_ANSWER_MAX} value={answer} error={error} onChange={(event) => setEdited(event.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" icon="clipboard" onClick={copy}>
          {t('privacy.step.answerCopy')}
        </Button>
        {mail && (
          <Button type="button" variant="outline" size="sm" icon="mail" onClick={() => window.location.assign(mail)}>
            {t('privacy.step.answerMail')}
          </Button>
        )}
        {edited !== null && edited !== draft && (
          <Button type="button" variant="ghost" size="sm" icon="rotateCcw" onClick={() => setEdited(null)}>
            {t('privacy.step.answerReset')}
          </Button>
        )}
      </div>
      {!request.erasedAt && <p className="text-xs text-ink-muted">{t(needsErase ? 'privacy.step.answerNeedErase' : 'privacy.step.answerRejectNote')}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        {/* Veri silindiyse istek yapılmıştır: geri çekilemez, reddedilemez. */}
        {!request.erasedAt && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setClosing('WITHDRAWN')}>
            {t('privacy.step.withdraw')}
          </Button>
        )}
        <span className="ml-auto flex flex-wrap gap-2">
          {!request.erasedAt && (
            <Button type="button" variant="outline" onClick={() => ask('REJECTED')}>
              {t('privacy.step.answerReject')}
            </Button>
          )}
          <Button type="button" icon="check" disabled={needsErase} onClick={() => ask('ANSWERED')}>
            {t('privacy.step.answerDone')}
          </Button>
        </span>
      </div>
      {closing && (
        <ConfirmDialog
          open
          title={t(`privacy.confirm.${closing}`)}
          message={t(`privacy.confirm.${closing}Text`)}
          confirmLabel={t(`privacy.confirm.${closing}Yes`)}
          confirmVariant={closing === 'REJECTED' ? 'danger' : 'primary'}
          confirmIcon="check"
          isPending={close.isPending}
          onConfirm={() => close.mutate(closing)}
          onClose={() => setClosing(null)}
        />
      )}
    </>
  );
}

function ClosedRequest({ request }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-4 text-sm">
      {request.erasedAt && (
        <Alert tone="success" title={t('privacy.step.erased')}>
          {t(`privacy.step.erased${request.eraseLevel}`)} {t('privacy.step.erasedBy', { who: request.erasedBy, date: formatDateTime(request.erasedAt) })}
        </Alert>
      )}
      {request.guest && <GuestCardLink guestId={request.guest.id} />}
      {request.answer && (
        <section>
          <h3 className="font-bold text-ink">{t(request.status === 'WITHDRAWN' ? 'privacy.request.closedNote' : 'privacy.request.closedAnswer')}</h3>
          <p className="mt-2 whitespace-pre-wrap break-words rounded-control border border-line p-4 text-ink">{request.answer}</p>
        </section>
      )}
      {request.answeredAt && <p className="text-xs text-ink-muted">{t('privacy.request.closedBy', { who: request.answeredBy, date: formatDateTime(request.answeredAt) })}</p>}
    </div>
  );
}
