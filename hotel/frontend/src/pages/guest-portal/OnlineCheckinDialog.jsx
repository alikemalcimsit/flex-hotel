import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DOCUMENT_OCR_FIELD_LABELS,
  GUEST_PORTAL_LANGUAGE_LABELS,
  ID_DOCUMENT_TYPE_LABELS,
  ONLINE_CHECKIN_PAYMENT_PREFERENCE_LABELS,
  ONLINE_CHECKIN_STATUS_TONES,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Spinner, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiBlob, apiPost } from '../../lib/api.js';
import { COUNTRY_OPTIONS } from '../../lib/front-desk.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { documentPath, guestPortalKeys, personLabel, signaturePath } from '../../lib/guestPortal.js';
import { useProtectedImage } from '../../lib/lost-items.js';
import { readMrzFromImage } from '../../lib/mrzReader.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { CheckInDialog } from '../front-desk/CheckInDialog.jsx';

const countryName = (code) => COUNTRY_OPTIONS.find((option) => option.value === code)?.label ?? code ?? '—';

/**
 * Online check-in'in incelenmesi (modül 53): kişiler, varsa pasaport fotoğrafı, imza, onaylar. Resepsiyon belgeyi
 * görüp onaylar ya da misafire gidecek sebeple düzeltme ister; giriş günü geldiyse giriş penceresi buradan açılır
 * (bilgiler dolu). Belgeler otelin saklama süresi sonunda silinir.
 *
 * @param {{ onlineCheckinId: string, onClose: () => void }} props
 */
export function OnlineCheckinDialog({ onlineCheckinId, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const can = useCan();
  const { today } = useHotelToday();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const [zoom, setZoom] = useState(null);
  // Belge okuma (modül 59): fotoğraf bu tarayıcıda okunur, yalnız MRZ satırları sunucuya gider.
  const [readingId, setReadingId] = useState(null);
  const [readAllBusy, setReadAllBusy] = useState(false);
  const query = useQuery({ queryKey: guestPortalKeys.detail(onlineCheckinId), queryFn: () => api(`/guest-portal/online-checkins/${onlineCheckinId}`) });
  const detail = query.data;
  const decide = useMutation({
    mutationFn: ({ action, body }) => apiPost(`/guest-portal/online-checkins/${onlineCheckinId}/${action}`, body),
    onSuccess: (data, { action }) => {
      queryClient.setQueryData(guestPortalKeys.detail(onlineCheckinId), data);
      queryClient.invalidateQueries({ queryKey: guestPortalKeys.all });
      toastSuccess(action === 'approve' ? t('guestPortal.dialog.approved') : t('guestPortal.dialog.rejected'));
      setRejecting(false);
    },
    onError: (error) => {
      toastError(error.message);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: guestPortalKeys.detail(onlineCheckinId) });
    },
  });

  if (query.isPending) {
    return (
      <Modal open size="lg" title={t('guestPortal.dialog.title')} onClose={onClose}>
        <Spinner label={t('common.loading')} className="py-10" />
      </Modal>
    );
  }
  if (query.isError) {
    return (
      <Modal open size="md" title={t('guestPortal.dialog.title')} onClose={onClose} footer={<Button type="button" variant="outline" onClick={onClose}>{t('common.close')}</Button>}>
        <Alert tone="danger" action={<Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      </Modal>
    );
  }

  const canManage = can(PERMISSIONS.GUEST_PORTAL_MANAGE);
  const readable = detail.documents.filter((doc) => !doc.purged && doc.person != null);
  const unread = readable.filter((doc) => !doc.ocr);

  /** Bir fotoğrafı okur ve sonucu kaydeder; hata toast olur, sıradaki belgeye geçilir. @param {any} doc */
  async function readDocument(doc) {
    setReadingId(doc.id);
    try {
      const blob = await apiBlob(documentPath(detail.id, doc.id, 'full'));
      const result = await readMrzFromImage(blob, { today });
      const saved = await apiPost(`/guest-portal/online-checkins/${detail.id}/documents/${doc.id}/ocr`, { mrz: result?.text ?? null });
      await queryClient.invalidateQueries({ queryKey: guestPortalKeys.detail(onlineCheckinId) });
      return saved;
    } catch (error) {
      toastError(t('guestPortal.dialog.readFailed', { message: error.message }));
      return null;
    } finally {
      setReadingId(null);
    }
  }
  async function readAll() {
    setReadAllBusy(true);
    let mismatched = 0;
    for (const doc of unread) {
      const saved = await readDocument(doc);
      if (saved && saved.status !== 'MATCH') mismatched += 1;
    }
    setReadAllBusy(false);
    if (mismatched === 0) toastSuccess(t('guestPortal.dialog.allMatch'));
    else toastError(t('guestPortal.dialog.mismatches', { count: mismatched }));
  }
  const open = !['COMPLETED'].includes(detail.status) && ['PENDING', 'CONFIRMED'].includes(detail.reservationStatus);
  const arrivalDue = today && detail.checkIn <= today;
  const people = [{ ...detail.guest, isChild: false }, ...detail.companions];
  const submitReject = () => {
    if (reason.trim().length < 3) {
      setReasonError(t('guestPortal.dialog.reasonRequired'));
      return;
    }
    decide.mutate({ action: 'reject', body: { expectedUpdatedAt: detail.updatedAt, reason: reason.trim() } });
  };

  const footer = (
    <>
      <Button type="button" variant="outline" onClick={onClose} disabled={decide.isPending}>
        {t('common.close')}
      </Button>
      {canManage && open && !rejecting && detail.status !== 'REJECTED' && (
        <Button type="button" variant="outline" icon="pencil" onClick={() => setRejecting(true)} disabled={decide.isPending}>
          {t('guestPortal.dialog.requestFix')}
        </Button>
      )}
      {canManage && open && detail.status !== 'APPROVED' && !rejecting && (
        <Button type="button" icon="check" onClick={() => decide.mutate({ action: 'approve', body: { expectedUpdatedAt: detail.updatedAt } })} disabled={decide.isPending || Boolean(detail.documentsPurgedAt)}>
          {decide.isPending ? t('common.saving') : t('guestPortal.dialog.approve')}
        </Button>
      )}
      {open && arrivalDue && can(PERMISSIONS.STAYS_MANAGE) && !rejecting && (
        <Button type="button" icon="key" onClick={() => setCheckingIn(true)} disabled={decide.isPending}>
          {t('guestPortal.dialog.checkIn')}
        </Button>
      )}
    </>
  );

  return (
    <>
      <Modal open size="lg" title={t('guestPortal.dialog.titleWithGuest', { guest: detail.guestName })} onClose={decide.isPending ? () => {} : onClose} footer={footer}>
        <div className="flex flex-col gap-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={ONLINE_CHECKIN_STATUS_TONES[detail.status]}>{t(`guestPortal.status.${detail.status}`)}</Badge>
            <span className="font-mono text-xs text-ink-muted">{detail.confirmationCode}</span>
            <span className="text-ink-soft">
              {formatDate(detail.checkIn)} – {formatDate(detail.checkOut)} · {detail.roomTypeName ?? '—'}
              {detail.roomNumber ? t('guestPortal.dialog.room', { room: detail.roomNumber }) : ''}
            </span>
          </div>
          {detail.status === 'REJECTED' && (
            <Alert tone="warning" title={t('guestPortal.dialog.fixRequested')}>
              {t('guestPortal.dialog.fixRequestedBody', { reason: detail.rejectReason })}
            </Alert>
          )}
          {detail.documentsPurgedAt && <Alert tone="info">{t('guestPortal.dialog.purged', { date: formatDateTime(detail.documentsPurgedAt) })}</Alert>}
          {detail.status === 'SUBMITTED' && detail.submitCount > 1 && <Alert tone="info">{t('guestPortal.dialog.resubmitted', { count: detail.submitCount })}</Alert>}

          {canManage && readable.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-line bg-surface-muted p-3">
              <p className="text-xs text-ink-soft">
                {t('guestPortal.dialog.mrzHint')}
              </p>
              <Button type="button" size="sm" variant="outline" icon="checkCheck" onClick={readAll} disabled={readAllBusy || Boolean(readingId) || unread.length === 0}>
                {readAllBusy ? t('guestPortal.dialog.reading') : unread.length === 0 ? t('guestPortal.dialog.allRead') : t('guestPortal.dialog.readAll', { count: unread.length })}
              </Button>
            </div>
          )}

          {['SUBMITTED', 'APPROVED'].includes(detail.status) && !detail.documentsPurgedAt && <Alert tone="info">{t('guestPortal.dialog.checkAtDesk')}</Alert>}

          {people.map((person, index) => (
            <PersonCard key={index} person={person} index={index} detail={detail} onZoom={setZoom} onRead={canManage ? readDocument : null} readingId={readingId} busy={readAllBusy} />
          ))}

          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <Row label={t('guestPortal.dialog.arrivalTime')}>{detail.arrivalTime ?? '—'}</Row>
            <Row label={t('guestPortal.dialog.plate')}>{detail.vehiclePlate ?? '—'}</Row>
            <Row label={t('guestPortal.dialog.paymentPreference')}>
              {ONLINE_CHECKIN_PAYMENT_PREFERENCE_LABELS[detail.paymentPreference] ? t(`guestPortal.payment.${detail.paymentPreference}`) : detail.paymentPreference}
            </Row>
            <Row label={t('guestPortal.dialog.portalLanguage')}>{GUEST_PORTAL_LANGUAGE_LABELS[detail.language] ?? detail.language}</Row>
            <Row label={t('guestPortal.dialog.submitted')}>{formatDateTime(detail.submittedAt)}</Row>
            <Row label={t('guestPortal.dialog.reviewed')}>{detail.reviewedAt ? `${formatDateTime(detail.reviewedAt)} · ${detail.reviewedBy}` : '—'}</Row>
            <Row label={t('guestPortal.dialog.consents')}>
              {t(detail.consents.marketing ? 'guestPortal.dialog.consentsWantsMarketing' : 'guestPortal.dialog.consentsNoMarketing', {
                date: formatDateTime(detail.consents.privacyAt),
              })}
              {detail.consents.documentPhotosAt ? ` · ${t('guestPortal.dialog.consentsPhotos')}` : ''}
            </Row>
            {detail.note && <Row label={t('guestPortal.dialog.guestNote')}>{detail.note}</Row>}
          </dl>

          <Signature onlineCheckinId={detail.id} />

          {rejecting && (
            <div className="flex flex-col gap-2 rounded-panel border border-line bg-surface-muted p-4">
              <Textarea
                label={t(detail.language !== 'tr' ? 'guestPortal.dialog.reasonLabelForeign' : 'guestPortal.dialog.reasonLabel', {
                  language: GUEST_PORTAL_LANGUAGE_LABELS[detail.language] ?? detail.language,
                })}
                name="reason"
                rows={3}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setReasonError(null);
                }}
                error={reasonError}
                maxLength={500}
                placeholder={t('guestPortal.dialog.reasonPlaceholder')}
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setRejecting(false)} disabled={decide.isPending}>
                  {t('common.cancel')}
                </Button>
                <Button type="button" size="sm" icon="send" onClick={submitReject} disabled={decide.isPending}>
                  {decide.isPending ? t('guestPortal.dialog.sending') : t('guestPortal.dialog.requestFix')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Modal>
      {zoom && <Zoom onlineCheckinId={detail.id} documentId={zoom} onClose={() => setZoom(null)} />}
      {checkingIn && <CheckInDialog reservationId={detail.reservationId} onClose={() => setCheckingIn(false)} onDone={() => { setCheckingIn(false); onClose(); }} />}
    </>
  );
}

/** @param {{ label: string, children: any }} props */
function Row({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

/** Kişinin kimliği ve varsa pasaport fotoğrafı (okuma sonucuyla). */
function PersonCard({ person, index, detail, onZoom, onRead, readingId, busy }) {
  const t = useT();
  const photos = detail.documents.filter((doc) => doc.person === index);
  return (
    <section className="rounded-panel border border-line p-4">
      <h3 className="mb-2 font-bold text-ink">
        {personLabel(index, detail)} <span className="font-normal text-ink-muted">{index === 0 ? t('guestPortal.dialog.holder') : person.isChild ? t('guestPortal.dialog.child') : t('guestPortal.dialog.companion')}</span>
      </h3>
      {person.idType ? (
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-4">
          <Row label={t('guestPortal.dialog.document')}>{ID_DOCUMENT_TYPE_LABELS[person.idType] ? t(`guestPortal.idType.${person.idType}`) : person.idType}</Row>
          <Row label={t('guestPortal.dialog.number')}>
            <span className="font-mono">{person.idNumber ?? t('guestPortal.dialog.purgedKvkk')}</span>
          </Row>
          <Row label={t('guestPortal.dialog.nationality')}>{countryName(person.nationality)}</Row>
          <Row label={t('guestPortal.dialog.birthDate')}>{person.birthDate ? formatDate(person.birthDate) : '—'}</Row>
        </dl>
      ) : (
        <p className="text-ink-muted">{t('guestPortal.dialog.noDocument')}</p>
      )}
      {photos.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {photos.map((doc) => (
            <div key={doc.id} className="flex w-40 flex-col gap-1">
              <Thumb onlineCheckinId={detail.id} doc={doc} onZoom={onZoom} />
              <OcrResult doc={doc} />
              {onRead && !doc.purged && (
                <Button type="button" size="sm" variant="ghost" icon="eye" onClick={() => onRead(doc)} disabled={busy || Boolean(readingId)}>
                  {readingId === doc.id ? t('guestPortal.dialog.reading') : doc.ocr ? t('guestPortal.dialog.reread') : t('guestPortal.dialog.readDocument')}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Okumanın sonucu (misafirin son gönderiminden sonraki okuma; yeniden gönderimde eskir). */
function OcrResult({ doc }) {
  const t = useT();
  if (!doc.ocr) return null;
  const { status, mismatch, expired } = doc.ocr;
  return (
    <div className="flex flex-col gap-1 text-xs">
      {status === 'MATCH' && <Badge tone="success">{t('guestPortal.dialog.match')}</Badge>}
      {status === 'MISMATCH' && (
        <span className="font-semibold text-sec-strong">
          {t('guestPortal.dialog.mismatch', {
            fields: mismatch.map((field) => (DOCUMENT_OCR_FIELD_LABELS[field] ? t(`guestPortal.ocrField.${field}`) : field)).join(', '),
          })}
        </span>
      )}
      {status === 'UNREADABLE' && <Badge tone="warning">{t('guestPortal.dialog.unreadable')}</Badge>}
      {expired && <Badge tone="danger">{t('guestPortal.dialog.expired')}</Badge>}
    </div>
  );
}

function Thumb({ onlineCheckinId, doc, onZoom }) {
  const t = useT();
  const image = useProtectedImage(doc.purged ? null : documentPath(onlineCheckinId, doc.id, 'thumb'));
  if (doc.purged) return <span className="rounded-item border border-dashed border-line px-3 py-6 text-xs text-ink-muted">{t('guestPortal.dialog.deleted')}</span>;
  return (
    <button type="button" onClick={() => onZoom(doc.id)} className="overflow-hidden rounded-item border border-line hover:border-line-strong" aria-label={t('guestPortal.dialog.zoomPhoto')}>
      {image.url ? (
        <img src={image.url} alt={t('guestPortal.dialog.photo')} className="h-28 w-40 object-cover" />
      ) : (
        <span className="grid h-28 w-40 place-items-center text-xs text-ink-muted">{image.isError ? t('guestPortal.dialog.openFailed') : t('common.loading')}</span>
      )}
    </button>
  );
}

function Zoom({ onlineCheckinId, documentId, onClose }) {
  const t = useT();
  const image = useProtectedImage(documentPath(onlineCheckinId, documentId, 'full'));
  return (
    <Modal open size="lg" title={t('guestPortal.dialog.photo')} onClose={onClose} footer={<Button type="button" variant="outline" onClick={onClose}>{t('common.close')}</Button>}>
      {image.url ? (
        <img src={image.url} alt={t('guestPortal.dialog.photo')} className="mx-auto max-h-[70vh] w-auto" />
      ) : (
        <Spinner label={image.isError ? t('guestPortal.dialog.openFailed') : t('common.loading')} className="py-10" />
      )}
    </Modal>
  );
}

function Signature({ onlineCheckinId }) {
  const t = useT();
  const image = useProtectedImage(signaturePath(onlineCheckinId));
  return (
    <div>
      <p className="mb-1 text-xs text-ink-muted">{t('guestPortal.dialog.signature')}</p>
      <div className="inline-block rounded-item border border-line bg-white p-2">
        {image.url ? (
          <img src={image.url} alt={t('guestPortal.dialog.signatureAlt')} className="h-24 w-auto" />
        ) : (
          <span className="text-xs text-ink-muted">{image.isError ? t('guestPortal.dialog.signatureFailed') : t('common.loading')}</span>
        )}
      </div>
    </div>
  );
}
