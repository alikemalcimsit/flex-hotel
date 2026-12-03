import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MARINA_MAX_MONTHS, marinaContractCreateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { contractKindLabel, formatDay, formatMeters, formatMoney, marinaKeys, newRequestId } from '../../lib/marina.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { BoatPicker } from './MarinaShared.jsx';

/** Tutar metni ("1234,50" de olur) → sayı; geçersizse 0. */
const amount = (text) => {
  const value = Number(String(text ?? '').replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : 0;
};

/**
 * Bağlama sözleşmesi formu (modül 67): tekne (verilmediyse aranır), etkin tarife (günlük / aylık / sezonluk), başlangıç
 * ve bitiş ya da ay sayısı, uygun bağlama yeri (tekneye sığan, tarihlerde boş; en küçük uygun yer önce), indirim
 * (marina yönetimi). Fiyat dökümü sunucudan (metre fiyatı × yuvarlanmış boy × birim). Sunucu yere rezervasyon açar;
 * "bağlandı / ayrıldı", ödeme ve folyo ön büroda.
 *
 * @param {{ boat?: { id: string, name: string } | null, onClose: () => void, onCreated: (contract: any) => void }} props
 */
export function ContractDialog({ boat: fixedBoat = null, onClose, onCreated }) {
  const t = useT();
  const can = useCan();
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const canDiscount = can(PERMISSIONS.MARINA_MANAGE);
  const today = hotel.data?.today;
  const [requestId] = useState(newRequestId);
  const [boat, setBoat] = useState(fixedBoat);
  const [tariffId, setTariffId] = useState('');
  const [startInput, setStartDate] = useState('');
  // Tesis bilgisi geç gelirse başlangıç bugüne düşer.
  const startDate = startInput || today || '';
  const [endDate, setEndDate] = useState('');
  const [months, setMonths] = useState('1');
  const [pierId, setPierId] = useState('');
  const [berthId, setBerthId] = useState('');
  const [discount, setDiscount] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState({});

  const tariffs = useQuery({ queryKey: marinaKeys.tariffs({ active: true }), queryFn: () => api(withQuery('/marina/tariffs', { limit: 100 })) });
  const piers = useQuery({ queryKey: marinaKeys.piers(), queryFn: () => api('/marina/piers') });
  const tariff = tariffs.data?.find((row) => row.id === tariffId) ?? null;
  const ready = Boolean(boat?.id && tariff && startDate && (tariff.kind !== 'DAILY' || (endDate && endDate > startDate)));
  const filters = { boatId: boat?.id, tariffId, startDate, endDate: tariff?.kind === 'DAILY' ? endDate : undefined, months: tariff?.kind === 'MONTHLY' ? months : undefined, pierId: pierId || undefined };
  const options = useQuery({
    queryKey: marinaKeys.berthOptions(filters),
    queryFn: () => api(withQuery('/marina/berth-options', { ...filters, limit: 60 })),
    enabled: ready,
    retry: false,
  });
  const offer = options.data;
  const berth = offer?.items.find((row) => row.berthId === berthId) ?? null;
  const total = offer ? Math.max(0, amount(offer.total) - (canDiscount ? amount(discount) : 0)) : 0;
  const currency = offer?.currency ?? hotel.data?.currency;

  const resetBerth = () => {
    setBerthId('');
    setErrors({});
  };

  const create = useMutation({
    mutationFn: (body) => apiPost('/marina/contracts', body),
    onSuccess: (contract) => {
      queryClient.invalidateQueries({ queryKey: marinaKeys.all });
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      toastSuccess(t('marina.contractDialog.created', { boat: contract.boatName, berth: contract.berth ?? '' }));
      onCreated(contract);
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      // Yer bu arada doldu / tekne sözleşmeli: seçenekleri tazele.
      if (['ROOM_NOT_FREE', 'NO_AVAILABILITY', 'BOAT_ALREADY_CONTRACTED', 'BOAT_DOES_NOT_FIT'].includes(error.code)) {
        queryClient.invalidateQueries({ queryKey: ['marina', 'berth-options'] });
        setBerthId('');
      }
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = {
      requestId,
      boatId: boat?.id,
      berthId,
      tariffId,
      startDate,
      endDate: tariff?.kind === 'DAILY' ? endDate : null,
      months: tariff?.kind === 'MONTHLY' ? months : null,
      discountAmount: canDiscount && discount ? discount : '0',
      discountReason: canDiscount ? discountReason : null,
      notes,
    };
    const checked = validateWith(marinaContractCreateSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    create.mutate(checked.data);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('marina.boat.newContract')}
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-muted">{offer ? <>{t('marina.contractDialog.totalLabel')} <MoneyText value={total.toFixed(2)} currency={currency} /></> : t('marina.contractDialog.pickFirst')}</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form="marina-contract-form" icon="check" disabled={create.isPending || !berth}>
              {create.isPending ? t('common.saving') : t('marina.contractDialog.submit')}
            </Button>
          </div>
        </div>
      }
    >
      <form id="marina-contract-form" onSubmit={submit} noValidate className="flex flex-col gap-6">
        <div className="grid gap-4 md:grid-cols-2">
          {boat ? (
            <div>
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('marina.boatPicker.label')}</span>
              <p className="mt-2 flex items-center gap-2 font-semibold text-ink">
                {boat.name}
                {boat.length && <span className="text-xs font-normal text-ink-muted">{formatMeters(boat.length)}</span>}
                {!fixedBoat && <Button size="sm" variant="ghost" onClick={() => { setBoat(null); resetBerth(); }}>{t('marina.contractDialog.change')}</Button>}
              </p>
            </div>
          ) : (
            <BoatPicker onPick={(picked) => { setBoat(picked); resetBerth(); }} error={errors.boatId} />
          )}
          {tariffs.isPending ? (
            <Spinner label={t('marina.contractDialog.tariffsLoading')} />
          ) : tariffs.isError ? (
            <Alert tone="danger" title={t('marina.contractDialog.tariffsFailed')}>{tariffs.error.message}</Alert>
          ) : tariffs.data.length === 0 ? (
            <Alert tone="warning" title={t('marina.contractDialog.noTariffTitle')}>{t('marina.contractDialog.noTariffBody')}</Alert>
          ) : (
            <Select
              label={t('marina.contractDialog.tariff')}
              value={tariffId}
              onChange={(event) => { setTariffId(event.target.value); resetBerth(); }}
              options={[
                { value: '', label: t('marina.common.choose') },
                ...tariffs.data.map((row) => ({
                  value: row.id,
                  label: `${row.name} · ${contractKindLabel(row.kind)} · ${formatMoney(row.ratePerMeter, hotel.data?.currency)} / ${t(`marina.contractKindUnit.${row.kind}`)}${row.roomTypeName ? ` · ${row.roomTypeName}` : ''}`,
                })),
              ]}
              error={errors.tariffId}
            />
          )}
        </div>

        {tariff && (
          <div className="grid gap-4 md:grid-cols-4">
            <Input label={t('marina.contractDialog.start')} type="date" value={startDate} min={today} onChange={(event) => { setStartDate(event.target.value); resetBerth(); }} error={errors.startDate} required />
            {tariff.kind === 'DAILY' && (
              <Input label={t('marina.contractDialog.end')} type="date" value={endDate} min={startDate} onChange={(event) => { setEndDate(event.target.value); resetBerth(); }} error={errors.endDate} required />
            )}
            {tariff.kind === 'MONTHLY' && (
              <Input label={t('marina.contractDialog.months')} type="number" min={1} max={MARINA_MAX_MONTHS} value={months} onChange={(event) => { setMonths(event.target.value); resetBerth(); }} error={errors.months} />
            )}
            {tariff.kind === 'SEASONAL' && (
              <p className="text-sm text-ink-muted md:col-span-1 md:pt-7">{t('marina.contractDialog.season', { start: formatDay(tariff.seasonStart), end: formatDay(tariff.seasonEnd) })}</p>
            )}
            <Select
              label={t('marina.contractDialog.pier')}
              value={pierId}
              onChange={(event) => { setPierId(event.target.value); resetBerth(); }}
              options={[{ value: '', label: t('common.all') }, ...(piers.data ?? []).map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }))]}
            />
          </div>
        )}

        {ready && (
          <section aria-label={t('marina.contractDialog.berthOptions')} className="flex flex-col gap-3">
            <h3 className="text-sm font-bold text-ink">{t('marina.contractDialog.berth')} {errors.berthId && <span className="ml-2 font-normal text-danger-ink">{errors.berthId}</span>}</h3>
            {options.isPending ? (
              <Spinner label={t('marina.contractDialog.searching')} />
            ) : options.isError ? (
              <Alert tone="danger" title={t('marina.contractDialog.optionsFailed')} action={<Button size="sm" variant="outline" onClick={() => options.refetch()}>{t('common.retry')}</Button>}>{options.error.message}</Alert>
            ) : (
              <>
                <p className="text-sm text-ink-muted">
                  {t('marina.contractDialog.period', { start: formatDay(offer.period.startDate), end: formatDay(offer.period.endDate), nights: offer.period.nights, length: formatMeters(offer.billedLength) })}
                </p>
                {offer.items.length === 0 ? (
                  <Alert tone="warning" title={t('marina.contractDialog.noBerthTitle')}>{t('marina.contractDialog.noBerthBody')}</Alert>
                ) : (
                  <div role="radiogroup" className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                    {offer.items.map((row) => (
                      <label key={row.berthId} className={`flex cursor-pointer flex-col gap-1 rounded-control border px-3 py-2.5 text-sm transition ${row.berthId === berthId ? 'border-ink bg-surface-muted' : 'border-line hover:bg-line/50'}`}>
                        <span className="flex items-center gap-2">
                          <input type="radio" name="berth" value={row.berthId} checked={row.berthId === berthId} onChange={() => setBerthId(row.berthId)} />
                          <span className="font-bold">{row.number}</span>
                          <span className="text-xs text-ink-muted">{row.roomTypeName}</span>
                        </span>
                        <span className="text-xs text-ink-muted">{t('marina.contractDialog.maxSize', { length: formatMeters(row.maxLength), beam: formatMeters(row.maxBeam) })}{row.maxDraft ? ` · ${t('marina.contractDialog.depth', { depth: formatMeters(row.maxDraft) })}` : ''}</span>
                        <span className="text-xs text-ink-muted">{row.powerAmps ? `${row.powerAmps} A` : t('marina.contractDialog.noPower')} · {row.hasWater ? t('marina.contractDialog.water') : t('marina.contractDialog.noWater')} · {t('marina.contractDialog.spare', { length: formatMeters(row.spareLength) })}</span>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {offer && berth && (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-bold text-ink">{t('marina.contractDialog.fee')}</h3>
              <p className="text-sm">
                <MoneyText value={offer.ratePerMeter} currency={currency} /> × {formatMeters(offer.billedLength)} × {offer.period.units} {t(`marina.periodUnit.${tariff.kind}`)} ={' '}
                <span className="font-bold"><MoneyText value={offer.total} currency={currency} /></span>
              </p>
              {offer.suggestedProRata && Number(offer.suggestedProRata.discount) > 0 && (
                <Alert tone="info" title={t('marina.contractDialog.proRataTitle')}>
                  {t('marina.contractDialog.proRataBody', { nights: offer.suggestedProRata.nights, total: offer.suggestedProRata.totalNights })} <MoneyText value={offer.suggestedProRata.suggested} currency={currency} />.
                  {canDiscount && (
                    <Button size="sm" variant="outline" className="ml-2" onClick={() => { setDiscount(offer.suggestedProRata.discount); setDiscountReason(t('marina.contractDialog.proRataReason')); }}>
                      {t('marina.contractDialog.applyDiscount')}
                    </Button>
                  )}
                </Alert>
              )}
            </section>
            <section className="flex flex-col gap-3">
              {canDiscount ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label={t('marina.contractDialog.discount')} inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} error={errors.discountAmount} placeholder="0" />
                  <Input label={t('marina.contractDialog.discountReason')} value={discountReason} onChange={(event) => setDiscountReason(event.target.value)} error={errors.discountReason} placeholder={t('marina.contractDialog.discountReasonPlaceholder')} />
                </div>
              ) : (
                <p className="text-xs text-ink-muted">{t('marina.contractDialog.discountByManager')}</p>
              )}
              <Textarea label={t('marina.common.note')} value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} error={errors.notes} />
            </section>
          </div>
        )}
      </form>
    </Modal>
  );
}
