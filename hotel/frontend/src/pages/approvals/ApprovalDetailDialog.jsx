import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  approvalDecisionError,
  approvalSelfDecisionError,
  approvalTiming,
  denyApprovalSchema,
  grantApprovalSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Spinner, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { approvalKeys } from '../../lib/approvals.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { formatDateTime, formatMinutes } from '../../lib/timeFormat.js';
import { useNow } from '../../lib/useNow.js';
import { validateWith } from '../../lib/validate.js';
import { useAuthStore } from '../../store/auth.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { STATUS_TONES } from './approvalTheme.js';

/** Kalan süre yazısının tazelenmesi. */
const CLOCK_TICK_MS = 30_000;

/**
 * Tek onayın dökümü: özet, gerekçe, tutar, isteyen, isteyenin verdiği veri,
 * varsa onaylanınca devam edecek aktör; karara bağlandıysa kim, ne zaman,
 * hangi notla.
 *
 * Onay ve ret aynı pencerede sorulur (üst üste pencere açılmaz); ret
 * gerekçe ister. Karar bu arada başkası tarafından verildiyse sunucu 409
 * döner, pencere güncel hâli gösterir.
 *
 * @param {{
 *   approvalId: string,
 *   canDecide: boolean,
 *   timeZone: string,
 *   initialMode?: 'view' | 'grant' | 'deny',
 *   onClose: () => void,
 * }} props
 */
/**
 * Onayın ilgili kaydını açan bağlantılar (kaydın ekranını görme izni olana).
 * Karar verici neyi onayladığını kaydın kendi ekranında da inceleyebilsin.
 */
const ENTITY_LINKS = Object.freeze({
  AgencyBonus: { to: (id) => `/acente-primleri/hak-edis/${id}`, permission: PERMISSIONS.AGENCY_BONUS_VIEW },
  // Etkinlik ödemesi (modül 37): ödemenin etkinliği sorulup dosyanın Ödemeler sekmesine gidilir.
  EventPayment: { to: (id) => `/etkinlikler/odeme/${id}`, permission: PERMISSIONS.BANQUET_VIEW },
  // Restoran (modül 39): ödemenin / düzeltmenin adisyonu sorulup adisyon ekranına gidilir.
  PosPayment: { to: (id) => `/pos/odeme/${id}`, permission: PERMISSIONS.POS_OPERATE },
  PosAdjustment: { to: (id) => `/pos/duzeltme/${id}`, permission: PERMISSIONS.POS_OPERATE },
  // Spa (modül 57): ödemenin randevusu sorulup randevunun sayfasına gidilir.
  SpaPayment: { to: (id) => `/spa-odeme/${id}`, permission: PERMISSIONS.SPA_VIEW },
  // Satın alma (modül 45): eşik üstü sipariş.
  PurchaseOrder: { to: (id) => `/satin-alma/siparisler/${id}`, permission: PERMISSIONS.PURCHASING_VIEW },
  // Ön muhasebe (modül 47): eşik üstü ödeme fişi.
  AccountingVoucher: { to: (id) => `/muhasebe/fisler/${id}`, permission: PERMISSIONS.ACCOUNTING_VIEW },
  Invoice: { to: (id) => `/faturalar/${id}`, permission: PERMISSIONS.INVOICES_VIEW },
});

export function ApprovalDetailDialog({ approvalId, canDecide, timeZone, initialMode = 'view', onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const can = useCan();
  const now = useNow(CLOCK_TICK_MS);
  const me = useAuthStore((state) => state.user?.email);
  /** `view` | `grant` (not isteğe bağlı) | `deny` (gerekçe zorunlu) */
  const [mode, setMode] = useState(canDecide ? initialMode : 'view');
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');

  const query = useQuery({
    queryKey: approvalKeys.detail(approvalId),
    queryFn: () => api(`/approvals/${approvalId}`),
  });
  const item = query.data;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: approvalKeys.lists });
    queryClient.invalidateQueries({ queryKey: approvalKeys.summary });
  };

  const decideMutation = useMutation({
    mutationFn: ({ decision, input }) => apiPost(`/approvals/${approvalId}/${decision}`, input),
    onSuccess: (updated, { decision }) => {
      queryClient.setQueryData(approvalKeys.detail(approvalId), (current) => ({ ...(current ?? {}), ...updated }));
      refresh();
      setMode('view');
      toastSuccess(decision === 'grant' ? t('approvals.detail.granted') : t('approvals.detail.denied'));
    },
    onError: (error) => {
      toastError(error.message);
      if (error.code === 'NOT_PENDING' || error.code === 'NOT_FOUND') {
        setMode('view');
        queryClient.invalidateQueries({ queryKey: approvalKeys.detail(approvalId) });
        refresh();
      }
    },
  });

  function submit(event) {
    event.preventDefault();
    const schema = mode === 'deny' ? denyApprovalSchema : grantApprovalSchema;
    const result = validateWith(schema, { note });
    if (!result.ok) {
      setNoteError(result.errors.note ?? t('approvals.detail.noteInvalid'));
      return;
    }
    setNoteError('');
    decideMutation.mutate({ decision: mode, input: result.data });
  }

  const timing = item ? approvalTiming(item, now) : null;
  const decidable = canDecide && item && approvalDecisionError(item, now) === null;
  // Dört göz: kendi kalem iptali isteğini onaylayamaz, reddedip geri çekebilir.
  const selfBlocked = item ? approvalSelfDecisionError(item, me) : null;
  const busy = decideMutation.isPending;

  // Satırdan "Onayla" ile açıldı ama kayıt bu arada karara bağlanmış ya da
  // süresi dolmuşsa form gösterilmez; pencere yalnızca dökümü gösterir.
  useEffect(() => {
    if (item && !decidable) setMode('view');
  }, [item, decidable]);

  const back = (
    <Button variant="outline" onClick={() => setMode('view')} disabled={busy}>
      {t('common.cancel')}
    </Button>
  );
  const footer =
    item &&
    (mode === 'deny' ? (
      <>
        {back}
        <Button type="submit" form="approval-decision-form" variant="danger" icon="close" disabled={busy}>
          {busy ? t('approvals.detail.denying') : t('approvals.common.deny')}
        </Button>
      </>
    ) : mode === 'grant' ? (
      <>
        {back}
        <Button type="submit" form="approval-decision-form" icon="check" disabled={busy}>
          {busy ? t('approvals.detail.granting') : t('approvals.detail.confirmGrant')}
        </Button>
      </>
    ) : (
      <>
        {decidable && (
          <Button variant="dangerSoft" icon="close" onClick={() => setMode('deny')}>
            {t('approvals.common.deny')}
          </Button>
        )}
        {decidable && (
          <Button icon="check" disabled={Boolean(selfBlocked)} title={selfBlocked ?? undefined} onClick={() => setMode('grant')}>
            {t('approvals.common.grant')}
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          {t('common.close')}
        </Button>
      </>
    ));

  return (
    <Modal open size="lg" title={item ? t('approvals.detail.title', { type: t(`approvals.type.${item.type}`, item.typeLabel) }) : t('approvals.detail.titleFallback')} onClose={busy ? () => {} : onClose} footer={footer}>
      {query.isPending && <Spinner className="py-10" />}
      {query.isError && (
        <Alert
          tone="danger"
          title={t('approvals.detail.loadFailed')}
          action={
            <Button variant="outline" size="sm" icon="refresh" onClick={() => query.refetch()}>
              {t('common.retry')}
            </Button>
          }
        >
          {query.error.message}
        </Alert>
      )}
      {item && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONES[item.status]}>{t(`approvals.status.${item.status}`, item.status)}</Badge>
            {item.status === 'PENDING' && (
              <Badge tone={timing.expired ? 'neutral' : timing.expiringSoon ? 'danger' : 'info'}>
                {timing.expired
                  ? t('approvals.common.expired')
                  : timing.minutesLeft === null
                    ? t('approvals.common.noExpiry')
                    : t('approvals.common.remaining', { time: formatMinutes(timing.minutesLeft) })}
              </Badge>
            )}
          </div>

          {item.status === 'PENDING' && timing.expired && (
            <Alert tone="warning" title={t('approvals.detail.expiredTitle')}>
              {t('approvals.detail.expiredBody')}
            </Alert>
          )}

          <h3 className="text-lg font-bold text-ink">{item.summary}</h3>
          {item.reason && <p className="text-sm text-ink">{item.reason}</p>}

          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <Field label={t('approvals.detail.amount')}>{item.amount !== null ? formatMoney(item.amount, item.currency ?? '') : '—'}</Field>
            <Field label={t('approvals.detail.requester')}>{item.actorName ? t('approvals.common.actorRequester', { name: item.actorName }) : item.requestedBy}</Field>
            <Field label={t('approvals.detail.requestedAt')}>{formatDateTime(item.createdAt, timeZone)}</Field>
            <Field label={t('approvals.detail.deadline')}>{item.expiresAt ? formatDateTime(item.expiresAt, timeZone) : t('approvals.common.noExpiry')}</Field>
            {/* Dosya indirme isteğinin kaydı yukarıdaki tabloda adıyla yazar; iç kimliği gösterilmez. */}
            {item.entityType && item.entityType !== 'DataExport' && (
              <Field label={t('approvals.detail.record')}>
                {ENTITY_LINKS[item.entityType] && can(ENTITY_LINKS[item.entityType].permission) ? (
                  <Link to={ENTITY_LINKS[item.entityType].to(item.entityId)} className="font-semibold text-info-ink hover:underline">
                    {t('approvals.detail.openRecord', { entity: t(`activity.entity.${item.entityType}`, item.entityType) })}
                  </Link>
                ) : (
                  <>
                    {t(`activity.entity.${item.entityType}`, item.entityType)} · <span className="font-mono text-xs">{item.entityId}</span>
                  </>
                )}
              </Field>
            )}
            {item.pendingAction && (
              <Field label={t('approvals.detail.continues')}>
                {item.pendingAction.actorName}
                {item.pendingAction.eventName && (
                  <span className="text-ink-muted"> · {item.pendingAction.eventName}</span>
                )}
                {item.pendingAction.resumedAt && <span className="text-ink-muted">{t('approvals.detail.resumed')}</span>}
              </Field>
            )}
            {item.status !== 'PENDING' && (
              <Field label={t('approvals.detail.decision')}>
                {item.decidedBy ?? t('approvals.detail.system')} · {formatDateTime(item.decidedAt, timeZone)}
              </Field>
            )}
            {item.note && <Field label={t('approvals.detail.decisionNote')}>{item.note}</Field>}
          </dl>

          {visibleData(item.data).length > 0 && (
            <section aria-label={t('approvals.detail.data')} className="rounded-item border border-line bg-canvas p-3">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">{t('approvals.detail.data')}</h4>
              <dl className="grid grid-cols-1 gap-y-1 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                {visibleData(item.data).map(([key, value]) => (
                  <div key={key} className="contents">
                    <dt className="truncate text-ink-muted">{key}</dt>
                    <dd className="break-words font-mono text-xs text-ink">{describeValue(value)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {mode !== 'view' && (
            <form id="approval-decision-form" onSubmit={submit} className="flex flex-col gap-3">
              <Alert tone={mode === 'deny' ? 'warning' : 'info'} title={mode === 'deny' ? t('approvals.detail.denyTitle') : t('approvals.detail.grantTitle')}>
                {mode === 'deny' ? t('approvals.detail.denyBody') : t('approvals.detail.grantBody')}
              </Alert>
              <Textarea
                label={mode === 'deny' ? t('approvals.detail.denyReason') : t('approvals.detail.grantNote')}
                name="note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                error={noteError}
                rows={3}
                autoFocus
              />
            </form>
          )}
        </div>
      )}
    </Modal>
  );
}

/** @param {{ label: string, children: React.ReactNode }} props */
function Field({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

/**
 * İsteyenin ekranda gösterilecek verisi. Anahtarı "_" ile başlayanlar iç
 * veridir (ör. onaylanınca yeniden işlenecek ham istek) ve gösterilmez.
 * @param {Record<string, unknown> | null | undefined} data
 */
function visibleData(data) {
  return Object.entries(data ?? {}).filter(([key]) => !key.startsWith('_'));
}

/** @param {unknown} value */
function describeValue(value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
