import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BOARD_TYPES, createQuoteSchema, updateQuoteSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { addDaysIso } from '../../lib/reservations.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const QUOTE_VALID_DAYS = 7;

/** Varsayılan geçerlilik: otelin bugününden 7 gün sonrası. @param {string} today "YYYY-AA-GG" */
const defaultValidUntil = (today) => addDaysIso(today, QUOTE_VALID_DAYS);

/**
 * Teklif hazırla / taslak düzenle (modül 36). Fırsatın istenen konaklaması
 * formu önceden doldurur. Fiyat sunucuda kilitlenir; kaydedince dönen gece
 * dökümü ve toplam önizlemede gösterilir.
 *
 * @param {{ lead: object, quote?: object | null, onSaved: () => void, onClose: () => void }} props
 */
export function QuoteFormModal({ lead, quote = null, onSaved, onClose }) {
  const t = useT();
  const { today } = useHotelToday();
  const boardOptions = BOARD_TYPES.map((value) => ({ value, label: t(`reservations.board.${value}`) }));
  const [form, setForm] = useState(() => ({
    checkIn: quote?.checkIn ?? lead.checkIn ?? '',
    checkOut: quote?.checkOut ?? lead.checkOut ?? '',
    roomTypeId: quote?.roomTypeId ?? lead.roomTypeId ?? '',
    boardType: quote?.boardType ?? 'BB',
    adults: String(quote?.adults ?? lead.adults ?? 2),
    children: String(quote?.children ?? lead.children ?? 0),
    validUntil: quote?.validUntil ?? defaultValidUntil(today),
    notes: quote?.notes ?? '',
  }));
  const [errors, setErrors] = useState({});
  const [saved, setSaved] = useState(null);

  const roomTypes = useQuery({ queryKey: ['settings', 'room-types', 'all'], queryFn: () => api('/settings/room-types?pageSize=200') });

  const mutation = useMutation({
    mutationFn: (values) => (quote ? apiPut(`/sales/quotes/${quote.id}`, values) : apiPost(`/sales/leads/${lead.id}/quotes`, values)),
    onSuccess: (result) => {
      toastSuccess(quote ? t('agencies.sales.quote.draftUpdated') : t('agencies.sales.quote.created', { code: result.code }));
      setSaved(result);
    },
    onError: (error) => toastError(error.message),
  });

  const setField = (name) => (event) => setForm((current) => ({ ...current, [name]: event.target.value }));

  function save() {
    const body = {
      checkIn: form.checkIn,
      checkOut: form.checkOut,
      roomTypeId: form.roomTypeId,
      boardType: form.boardType,
      adults: form.adults,
      children: form.children,
      validUntil: form.validUntil,
      notes: form.notes,
      ...(quote ? { expectedUpdatedAt: quote.updatedAt } : {}),
    };
    const result = validateWith(quote ? updateQuoteSchema : createQuoteSchema, body);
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
      title={quote ? t('agencies.sales.quote.editTitle', { code: quote.code }) : t('agencies.sales.quote.newTitle')}
      onClose={() => (saved ? onSaved() : onClose())}
      size="lg"
      footer={
        saved ? (
          <Button icon="check" onClick={onSaved}>
            {t('agencies.sales.quote.ok')}
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button icon="check" disabled={mutation.isPending} onClick={save}>
              {mutation.isPending ? t('agencies.sales.quote.calculating') : t('agencies.sales.quote.lockAndSave')}
            </Button>
          </>
        )
      }
    >
      {saved ? (
        <div className="flex flex-col gap-4">
          <Alert tone="success" title={t('agencies.sales.quote.savedTitle', { code: saved.code, total: formatMoney(saved.total, saved.currency) })}>
            {t('agencies.sales.quote.savedBody')}
          </Alert>
          <div className="overflow-x-auto rounded-control border border-line">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-left text-xs text-ink-muted">
                <tr>
                  <th className="px-3 py-2">{t('agencies.sales.quote.night')}</th>
                  <th className="px-3 py-2 text-right">{t('agencies.sales.quote.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {saved.nights.map((night) => (
                  <tr key={night.date} className="border-t border-line tabular-nums">
                    <td className="px-3 py-1.5">{formatDate(night.date)}</td>
                    <td className="px-3 py-1.5 text-right">{formatMoney(night.amount, saved.currency)}</td>
                  </tr>
                ))}
                {Number(saved.discountTotal) > 0 && (
                  <tr className="border-t border-line tabular-nums text-success-ink">
                    <td className="px-3 py-1.5">{t('agencies.sales.quote.discount', { name: saved.promotionName })}</td>
                    <td className="px-3 py-1.5 text-right">−{formatMoney(saved.discountTotal, saved.currency)}</td>
                  </tr>
                )}
                <tr className="border-t border-line font-bold tabular-nums">
                  <td className="px-3 py-1.5">{t('agencies.sales.quote.total')}</td>
                  <td className="px-3 py-1.5 text-right">{formatMoney(saved.total, saved.currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-ink-muted">{t('agencies.sales.quote.validity', { date: formatDate(saved.validUntil) })}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t('agencies.sales.lead.checkIn')} name="checkIn" type="date" value={form.checkIn} error={errors.checkIn} onChange={setField('checkIn')} />
            <Input label={t('agencies.sales.lead.checkOut')} name="checkOut" type="date" value={form.checkOut} error={errors.checkOut} onChange={setField('checkOut')} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label={t('agencies.sales.lead.roomType')}
              name="roomTypeId"
              value={form.roomTypeId}
              error={errors.roomTypeId}
              onChange={setField('roomTypeId')}
              options={[{ value: '', label: t('agencies.sales.quote.select') }, ...(roomTypes.data?.items ?? []).map((type) => ({ value: type.id, label: type.name }))]}
            />
            <Select label={t('agencies.sales.quote.board')} name="boardType" value={form.boardType} error={errors.boardType} onChange={setField('boardType')} options={boardOptions} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label={t('agencies.sales.lead.adults')} name="adults" type="number" min="1" value={form.adults} error={errors.adults} onChange={setField('adults')} />
            <Input label={t('agencies.sales.lead.children')} name="children" type="number" min="0" value={form.children} error={errors.children} onChange={setField('children')} />
            <Input
              label={t('agencies.sales.quote.validUntil')}
              name="validUntil"
              type="date"
              value={form.validUntil}
              error={errors.validUntil}
              onChange={setField('validUntil')}
            />
          </div>
          <Input label={t('agencies.sales.quote.note')} name="notes" value={form.notes} error={errors.notes} onChange={setField('notes')} />
          <p className="text-xs text-ink-muted">
            {t('agencies.sales.quote.lockHint')}
          </p>
        </div>
      )}
    </Modal>
  );
}
