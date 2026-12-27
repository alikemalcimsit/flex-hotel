import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FOLIO_REASON_MAX, chargeBlockSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPost, apiPut } from '../../lib/api.js';
import { folioKeys } from '../../lib/folios.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { addDaysIso } from '../../lib/reservations.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Hazır sebepler; metin `folio.block.reason.<anahtar>` sözlükte. */
const BLOCK_REASONS = Object.freeze(['settled', 'guestAsked', 'creditStop', 'agencyOnly']);

/**
 * Misafirin hesabına harcama yazılmasını kapat / aç (paket B): kapalıyken restoran, oda servisi ve spa odaya yazamaz,
 * nakit ya da kart ister. Minibar gibi olup bitmiş tüketim yine işlenir, resepsiyona uyarı düşer.
 *
 * @param {{ stay: any, canEdit: boolean }} props
 */
export function ChargeBlockBar({ stay, canEdit }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const live = stay.status === 'CHECKED_IN' || stay.status === 'CONFIRMED' || stay.status === 'PENDING';
  const refresh = () => queryClient.invalidateQueries({ queryKey: folioKeys.stay(stay.id) });
  const allow = useMutation({
    mutationFn: () => apiPut(`/folios/stays/${stay.id}/charge-block`, { blocked: false }),
    onSuccess: () => {
      toastSuccess(t('folio.block.allowed'));
      refresh();
    },
    onError: (error) => toastError(error.message),
  });
  if (stay.chargesBlocked) {
    return (
      <Alert
        tone="warning"
        title={t('folio.block.activeTitle', { reason: stay.chargesBlocked.reason })}
        action={canEdit && live && <Button size="sm" variant="outline" icon="check" onClick={() => allow.mutate()} disabled={allow.isPending}>{t('folio.block.allow')}</Button>}
      >
        {t('folio.block.activeBody', { user: stay.chargesBlocked.by, date: formatDate(stay.chargesBlocked.at) })}
      </Alert>
    );
  }
  if (!canEdit || !live) return null;
  return (
    <>
      <Button size="sm" variant="outline" icon="lock" onClick={() => setAsking(true)}>{t('folio.block.button')}</Button>
      {asking && (
        <ChargeBlockDialog
          stayId={stay.id}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            refresh();
          }}
        />
      )}
    </>
  );
}

/** @param {{ stayId: string, onClose: () => void, onDone: () => void }} props */
function ChargeBlockDialog({ stayId, onClose, onDone }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: (body) => apiPut(`/folios/stays/${stayId}/charge-block`, body),
    onSuccess: () => {
      toastSuccess(t('folio.block.done'));
      onDone();
    },
    onError: (failure) => setError(failure.message),
  });
  const busy = mutation.isPending;
  function submit(event) {
    event.preventDefault();
    const body = { blocked: true, reason };
    const result = validateWith(chargeBlockSchema, body);
    setError(result.ok ? '' : result.errors.reason);
    if (result.ok) mutation.mutate(body);
  }
  return (
    <Modal
      open
      size="sm"
      title={t('folio.block.title')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="charge-block-form" icon="lock" disabled={busy}>{busy ? t('common.saving') : t('folio.block.submit')}</Button>
        </>
      }
    >
      <form id="charge-block-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <p className="text-sm text-ink-soft">{t('folio.block.hint')}</p>
        <ChoiceChips label={t('folio.quickReasons')} options={BLOCK_REASONS.map((key) => t(`folio.block.reason.${key}`)).map((value) => ({ value, label: value }))} value={reason} onChange={setReason} disabled={busy} />
        <Input label={t('folio.reason')} value={reason} maxLength={FOLIO_REASON_MAX} onChange={(event) => setReason(event.target.value)} error={error} disabled={busy} required />
      </form>
    </Modal>
  );
}

/**
 * Peşin oda ücreti (paket B): misafir kalan gecelerini şimdi ödemek ya da faturasını şimdi almak istiyor. Seçilen
 * geceye kadar olan oda ücretleri bugün yazılır; sonra ödeme alınır, ara hesap kesilir, faturası kesilir.
 *
 * @param {{ stay: any, businessDate: string, onClose: () => void, onDone: () => void }} props
 */
export function AdvanceNightsDialog({ stay, businessDate, onClose, onDone }) {
  const t = useT();
  const lastNight = addDaysIso(stay.checkOut, -1);
  const [throughNight, setThroughNight] = useState(lastNight);
  const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: () => apiPost(`/folios/stays/${stay.id}/advance-room-charges`, { throughNight }),
    onSuccess: (result) => {
      toastSuccess(result.items ? t('folio.stay.nightsPosted', { count: result.items, amount: formatMoney(result.total, stay.currency) }) : t('folio.stay.noNightsToPost'));
      onDone();
      onClose();
    },
    onError: (failure) => setError(failure.message),
  });
  const busy = mutation.isPending;
  return (
    <Modal
      open
      size="sm"
      title={t('folio.advance.title')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button icon="calendar" onClick={() => mutation.mutate()} disabled={busy || !throughNight}>{busy ? t('folio.stay.posting') : t('folio.advance.submit')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger" title={t('common.notSaved')}>{error}</Alert>}
        <p className="text-sm text-ink-soft">{t('folio.advance.hint')}</p>
        <Input label={t('folio.advance.through')} type="date" min={businessDate} max={lastNight} value={throughNight} onChange={(event) => setThroughNight(event.target.value)} disabled={busy} />
        <ol className="list-inside list-decimal text-sm text-ink-soft">
          <li>{t('folio.advance.step1')}</li>
          <li>{t('folio.advance.step2')}</li>
          <li>{t('folio.advance.step3')}</li>
        </ol>
        <Alert tone="info" title={t('folio.advance.earlyTitle')}>{t('folio.advance.earlyBody')}</Alert>
      </div>
    </Modal>
  );
}
