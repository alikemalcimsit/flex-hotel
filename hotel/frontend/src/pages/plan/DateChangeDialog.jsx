import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { reservationUpdatePreviewSchema, updateReservationSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPatch, apiPost } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { reservationKeys } from '../../lib/reservations.js';
import { validateWith } from '../../lib/validate.js';
import { PriceDecisionFields, priceBody } from '../reservations/PriceDecisionFields.jsx';
import { errorHint } from '../reservations/reservationTheme.js';
import { nightsBetween } from './dateDrag.js';
import { countText } from './planText.jsx';

const PREVIEW_DEBOUNCE_MS = 250;

/** Kaydetmeyi durduran (düzeltilemeyen) önizleme hataları: kayıt da aynı sebeple reddedilir. */
const BLOCKING_CODES = new Set(['LEASE_MANAGED', 'INVALID_STATUS']);

/**
 * Oda planında sürükle-bırakla tarih değişikliğinin onayı (modül 5).
 *
 * Rezervasyon düzenlemesinin (`PATCH /reservations/:id`) aynısı, yalnızca
 * tarihleri değiştiren dar hâli:
 *
 * - Eski ve yeni tarihler, gece sayıları yan yana; kaydetmeden önce yeni toplam
 *   sunucunun önizleme ucuyla (`POST /reservations/:id/preview`) gösterilir.
 * - Fiyat kararı düzenleme penceresindekiyle aynı alan (`PriceDecisionFields`):
 *   elle fiyatlı rezervasyonda sunucu karar ister (422 `PRICE_DECISION_REQUIRED`),
 *   "koru" seçeneği kalkar; elle fiyat yalnızca yetkiliye görünür.
 * - Sürüm damgası (`expectedUpdatedAt`) gönderilir: bu arada başkası
 *   değiştirdiyse sunucu 409 döner, detay tazelenir ve tekrar denenebilir.
 * - Sunucu hataları (yer yok, kira sözleşmesi `LEASE_MANAGED`, içerideki
 *   misafirin odası dolu…) pencerede okunur; pencere kapanmaz.
 *
 * @param {{
 *   change: {
 *     reservationId: string, mode: 'SHIFT' | 'RESIZE', guestName: string | null, confirmationCode: string,
 *     roomNumber: string | null, fromCheckIn: string, fromCheckOut: string, checkIn: string, checkOut: string,
 *     roomConflict: string | null,
 *   },
 *   onClose: () => void,
 *   onSaved: (updated: object) => void,
 * }} props `roomConflict`: ekranda görünen, yeni tarihlerde aynı odadaki engel (oda ataması kalkabilir).
 */
export function DateChangeDialog({ change, onClose, onSaved }) {
  const t = useT();
  const queryClient = useQueryClient();
  const can = useCan();
  const canOverridePrice = can(PERMISSIONS.RESERVATIONS_PRICE_OVERRIDE);

  const detailQuery = useQuery({
    queryKey: reservationKeys.detail(change.reservationId),
    queryFn: () => api(`/reservations/${change.reservationId}`),
  });
  const detail = detailQuery.data;

  /** `KEEP` | `CALCULATED` | `MANUAL` | `null` (karar verilmedi) */
  const [priceMode, setPriceMode] = useState('KEEP');
  const [manual, setManual] = useState({ total: '', note: '' });
  const [errors, setErrors] = useState({});
  const [serverDecision, setServerDecision] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const inHouse = detail?.status === 'CHECKED_IN';
  // Elle fiyatlı rezervasyonda konaklama değişince "koru" yoktur; sunucuya sormadan söylenir.
  const decisionRequired = serverDecision || (detail?.priceMode === 'MANUAL' && !detail.splitPrice);
  const effectiveMode = decisionRequired && priceMode === 'KEEP' ? null : priceMode;

  /** Sürüm damgası olmadan gövde: önizleme ve kayıt aynısını kullanır. */
  const changes = () => ({
    ...(change.checkIn !== change.fromCheckIn ? { checkIn: change.checkIn } : {}),
    ...(change.checkOut !== change.fromCheckOut ? { checkOut: change.checkOut } : {}),
    ...priceBody(effectiveMode, manual),
  });

  // Önizleme: elle fiyatta toplam zaten bellidir; karar verilmediyse sorulmaz.
  const previewKey = detail && effectiveMode && effectiveMode !== 'MANUAL' ? JSON.stringify(changes()) : null;
  const [previewInput, setPreviewInput] = useState(null);
  useEffect(() => {
    if (!previewKey) {
      setPreviewInput(null);
      return undefined;
    }
    const body = JSON.parse(previewKey);
    if (!validateWith(reservationUpdatePreviewSchema, body).ok) {
      setPreviewInput(null);
      return undefined;
    }
    const timer = setTimeout(() => setPreviewInput(body), PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [previewKey]);
  const preview = useQuery({
    queryKey: reservationKeys.updatePreview(change.reservationId, previewInput ?? {}),
    queryFn: () => apiPost(`/reservations/${change.reservationId}/preview`, previewInput),
    enabled: Boolean(previewInput),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const plan = previewInput && preview.data && !preview.isPlaceholderData ? preview.data : null;
  const previewError = preview.isError ? preview.error : null;
  useEffect(() => {
    if (previewError?.code === 'PRICE_DECISION_REQUIRED') setServerDecision(true);
  }, [previewError]);
  const blocked = Boolean(previewError && BLOCKING_CODES.has(previewError.code));

  const mutation = useMutation({
    mutationFn: (body) => apiPatch(`/reservations/${change.reservationId}`, body),
    onSuccess: (updated) => onSaved(updated),
    onError: (error) => {
      if (error.code === 'PRICE_DECISION_REQUIRED') {
        setServerDecision(true);
        setSaveError(null);
        return;
      }
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      setSaveError(error);
      // Başkası değiştirdi: yeni sürümü çek, kullanıcı tekrar denesin.
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: reservationKeys.detail(change.reservationId) });
    },
  });

  function submit() {
    const body = { expectedUpdatedAt: detail.updatedAt, ...changes() };
    const result = validateWith(updateReservationSchema, body);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSaveError(null);
    mutation.mutate(body);
  }

  const busy = mutation.isPending;
  const currency = detail?.currency;
  const fromNights = nightsBetween(change.fromCheckIn, change.fromCheckOut);
  const toNights = nightsBetween(change.checkIn, change.checkOut);
  const canSave = Boolean(detail) && effectiveMode !== null && !busy && !blocked;
  const titleKey = change.mode === 'SHIFT' ? 'roomPlan.dateDrag.shiftTitle' : 'roomPlan.dateDrag.resizeTitle';

  return (
    <Modal
      open
      size="md"
      title={t(titleKey, { code: change.confirmationCode })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button icon="check" onClick={submit} disabled={!canSave}>
            {busy ? t('common.saving') : t('roomPlan.dateDrag.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">
          {t('roomPlan.dateDrag.who', {
            guest: change.guestName ?? t('roomPlan.shared.guest'),
            room: change.roomNumber ?? '—',
          })}
        </p>

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-item border border-line bg-canvas p-3 text-sm">
          <dt className="font-semibold text-ink-muted">{t('roomPlan.dateDrag.before')}</dt>
          <dd className="tabular-nums text-ink-soft">
            {formatDate(change.fromCheckIn)} → {formatDate(change.fromCheckOut)} ({countText(t, 'roomPlan.shared.nights', fromNights)})
          </dd>
          <dt className="font-semibold text-ink">{t('roomPlan.dateDrag.after')}</dt>
          <dd className="font-bold tabular-nums text-ink">
            {formatDate(change.checkIn)} → {formatDate(change.checkOut)} ({countText(t, 'roomPlan.shared.nights', toNights)})
          </dd>
        </dl>

        {/* İstemci denetimi hatası; sunucunun alan hatası aşağıdaki kayıt hatasında zaten yazar. */}
        {!saveError && (errors.checkIn || errors.checkOut) && <Alert tone="danger">{errors.checkIn ?? errors.checkOut}</Alert>}

        {change.roomConflict && (
          <Alert tone="warning" title={t('roomPlan.dateDrag.roomConflictTitle')}>
            {inHouse
              ? t('roomPlan.dateDrag.roomConflictInHouse', { room: change.roomNumber, label: change.roomConflict })
              : t('roomPlan.dateDrag.roomConflict', { room: change.roomNumber, label: change.roomConflict })}
          </Alert>
        )}

        {detailQuery.isPending && <Spinner label={t('roomPlan.dateDrag.loading')} className="py-4" />}
        {detailQuery.isError && <Alert tone="danger">{detailQuery.error.message}</Alert>}

        {detail && (
          <>
            {inHouse && <Alert tone="info">{t('roomPlan.dateDrag.inHouseHint')}</Alert>}

            {previewKey && (
              <div className="rounded-item border border-line bg-canvas p-3 text-sm" aria-live="polite">
                {preview.isFetching && !plan && t('reservations.edit.calculating')}
                {previewError && previewError.code !== 'PRICE_DECISION_REQUIRED' && (
                  <span className="text-sec-strong">{previewError.message}</span>
                )}
                {plan && (
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-semibold">{t('reservations.edit.newTotal')}</span>
                      <span className="text-lg font-bold">{formatMoney(plan.after.total, currency)}</span>
                    </div>
                    <p className="text-xs text-ink-muted">
                      {t('reservations.edit.currentTotal', { amount: formatMoney(plan.before.total, currency) })}
                    </p>
                    {plan.discount && <p className="text-xs text-ink-soft">{plan.discount.message}</p>}
                  </div>
                )}
              </div>
            )}

            {!blocked && (
              <PriceDecisionFields
                priceMode={effectiveMode}
                onModeChange={setPriceMode}
                manual={manual}
                onManualChange={setManual}
                currency={currency}
                errors={errors}
                disabled={busy}
                decisionRequired={decisionRequired}
                canOverridePrice={canOverridePrice}
                inHouse={inHouse}
                agency={detail.agency ?? null}
                allowKeep={!decisionRequired}
              />
            )}
          </>
        )}

        {saveError && (
          <Alert tone="danger" title={t('roomPlan.dateDrag.failed')}>
            {[saveError.message, errorHint(saveError.code)].filter(Boolean).join(' ')}
          </Alert>
        )}
      </div>
    </Modal>
  );
}
