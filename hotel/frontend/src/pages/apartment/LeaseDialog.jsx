import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LEASE_MAX_MONTHS, leaseCreateSchema, leaseEndDate, leasePeriods, periodAmount, rentNights } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { apartmentKeys, comma, formatDay, formatPeriod, newRequestId, toAmount } from '../../lib/apartment.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { EMPTY_GUEST_DRAFT, GuestPicker } from '../reservations/GuestPicker.jsx';

const DEFAULT_MONTHS = '12';
/** @param {(key: string) => string} t */
const durationOptions = (t) => [
  { value: 'months', label: t('apartment.leaseForm.durationMonths') },
  { value: 'endDate', label: t('apartment.leaseForm.durationEndDate') },
];
/** Sunucu bu hatalarda daire listesini tazelemeyi gerektirir (daire bu arada doldu). */
const REFRESH_CODES = Object.freeze(['ROOM_NOT_FREE', 'NO_AVAILABILITY', 'TENANT_ALREADY_LEASED']);
/** Sözleşme şemasının kiracı alan yolları → `GuestPicker`'ın alan adları. */
const TENANT_FIELDS = Object.freeze(['firstName', 'lastName', 'phone', 'email', 'nationality']);
const pickerErrors = (errors) => ({ guestId: errors.guestId, ...Object.fromEntries(TENANT_FIELDS.map((field) => [`guest.${field}`, errors[`tenant.${field}`]])) });

/**
 * Kiracı seçiminden gövde alanları: var olan kart (`guestId`) ya da yeni kiracı bilgisi (`tenant`); hiçbiri seçilmediyse
 * şemanın "kartı seçin ya da bilgi girin" uyarısı için boş `guestId`.
 * @param {{ mode: string, guest: any, draft: Record<string, string> }} guest
 */
function tenantFields(guest) {
  if (guest.mode === 'existing' && guest.guest?.id) return { guestId: guest.guest.id, tenant: null };
  if (guest.mode === 'new') return { guestId: null, tenant: Object.fromEntries(TENANT_FIELDS.map((field) => [field, (guest.draft[field] ?? '').trim()])) };
  return { guestId: '', tenant: null };
}

/**
 * Sözleşmenin dönem önizlemesi: her dönemin kirası / aidatı (kısmi ay orantılı) ve toplam kira. Geçersiz girdide null.
 * @param {{ startDate: string, months: string, endDate: string, mode: string, rent: string | null, dues: string | null }} input
 */
function buildPreview({ startDate, months, endDate, mode, rent, dues }) {
  if (!startDate || !rent) return null;
  const monthCount = Number(months);
  if (mode === 'months' && !(Number.isInteger(monthCount) && monthCount >= 1 && monthCount <= LEASE_MAX_MONTHS)) return null;
  if (mode === 'endDate' && !(endDate && endDate > startDate)) return null;
  const end = leaseEndDate({ startDate, months: mode === 'months' ? monthCount : null, endDate: mode === 'endDate' ? endDate : null });
  const periods = leasePeriods(startDate, end).map((period) => ({ ...period, rent: periodAmount(rent, period), dues: dues ? periodAmount(dues, period) : '0.00' }));
  const duesTotal = periods.reduce((sum, period) => sum + Number(period.dues), 0).toFixed(2);
  return { end, periods, rentTotal: rentNights({ startDate, endDate: end, monthlyRent: rent }).total, duesTotal };
}

/**
 * Yeni kira sözleşmesi (modül 64): daire, kiracı (var olan misafir kartı ya da yeni kiracı — sunucu kartı açar; aynı
 * telefon / e-postada başka ada kart varsa `GUEST_MATCH` seçimi), başlangıç, ay sayısı (en çok 12) ya da bitiş günü,
 * aylık kira (dairenin varsayılanıyla dolar), aidat, depozito, not. Dönem önizlemesi: tam ay = aylık kira, kısmi ay orantılı.
 * Sunucu daireye rezervasyon açar; giriş / çıkış, ödeme ve folyo ön büroda.
 *
 * @param {{ onClose: () => void, onCreated: (lease: any) => void }} props
 */
export function LeaseDialog({ onClose, onCreated }) {
  const t = useT();
  const can = useCan();
  // Varsayılan kira dışında kira (ya da varsayılanı olmayan daire) apart yönetimi / fiyat yetkisi ister (sunucu 403).
  const canSetRent = can(PERMISSIONS.APARTMENT_MANAGE) || can(PERMISSIONS.RESERVATIONS_PRICE_OVERRIDE);
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const today = hotel.data?.today ?? '';
  const currency = hotel.data?.currency;
  const [requestId] = useState(newRequestId);
  const [unitId, setUnitId] = useState('');
  const [guest, setGuest] = useState({ mode: 'search', guest: null, draft: EMPTY_GUEST_DRAFT });
  const [startInput, setStartDate] = useState('');
  const startDate = startInput || today;
  const [mode, setMode] = useState('months');
  const [months, setMonths] = useState(DEFAULT_MONTHS);
  const [endDate, setEndDate] = useState('');
  const [rent, setRent] = useState('');
  const [dues, setDues] = useState('');
  const [deposit, setDeposit] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState({});
  /** Yeni kiracının telefonu / e-postası başka ada kayıtlı kartlarda (`GUEST_MATCH`): aday kartlar. */
  const [candidates, setCandidates] = useState(null);

  const units = useQuery({ queryKey: apartmentKeys.units({}), queryFn: () => api('/apartment/units') });
  const unit = units.data?.find((row) => row.id === unitId) ?? null;
  const preview = useMemo(() => buildPreview({ startDate, months, endDate, mode, rent: toAmount(rent), dues: toAmount(dues) }), [startDate, months, endDate, mode, rent, dues]);

  const clearError = (key) => setErrors((current) => ({ ...current, [key]: undefined }));
  const pickUnit = (id) => {
    setUnitId(id);
    clearError('unitId');
    const picked = units.data?.find((row) => row.id === id);
    setRent(comma(picked?.unit?.defaultRent));
    setDues(comma(picked?.unit?.defaultDues));
  };

  const create = useMutation({
    mutationFn: (body) => apiPost('/apartment/leases', body),
    onSuccess: (lease) => {
      queryClient.invalidateQueries({ queryKey: apartmentKeys.all });
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      toastSuccess(t('apartment.leaseForm.created', { unit: lease.unit, tenant: lease.tenant }));
      onCreated(lease);
    },
    onError: (error) => {
      if (error.code === 'GUEST_MATCH') {
        setCandidates(error.details?.candidates ?? []);
        return;
      }
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      if (REFRESH_CODES.includes(error.code)) queryClient.invalidateQueries({ queryKey: apartmentKeys.all });
      toastError(error.message);
    },
  });

  /** @param {any} event @param {{ guest?: any, forceNewGuest?: boolean }} [override] aday kart seçildiyse / yeni kart onaylandıysa */
  function submit(event, override = {}) {
    event?.preventDefault();
    setCandidates(null);
    const body = {
      requestId,
      unitId,
      ...tenantFields(override.guest ?? guest),
      forceNewGuest: Boolean(override.forceNewGuest),
      startDate,
      months: mode === 'months' ? months : null,
      endDate: mode === 'endDate' ? endDate || null : null,
      monthlyRent: rent,
      monthlyDues: dues || '0',
      depositAmount: deposit || '0',
      notes,
    };
    const checked = validateWith(leaseCreateSchema, body);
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
      title={t('apartment.leaseForm.title')}
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-muted">{preview ? <>{t('apartment.leaseForm.totalRent')} <MoneyText value={preview.rentTotal} currency={currency} /> · {t('apartment.leaseForm.periodCount', { count: preview.periods.length })}</> : t('apartment.leaseForm.fillHint')}</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form="apartment-lease-form" icon="check" disabled={create.isPending}>{create.isPending ? t('common.saving') : t('apartment.leaseForm.submit')}</Button>
          </div>
        </div>
      }
    >
      <form id="apartment-lease-form" onSubmit={submit} noValidate className="flex flex-col gap-6">
        <section className="grid gap-4 md:grid-cols-2">
          {units.isPending ? (
            <Spinner label={t('apartment.leaseForm.unitsLoading')} />
          ) : units.isError ? (
            <Alert tone="danger" title={t('apartment.leaseForm.unitsLoadFailed')}>{units.error.message}</Alert>
          ) : (
            <div className="flex flex-col gap-2">
              <Select
                label={t('apartment.leaseForm.unit')}
                value={unitId}
                onChange={(event) => pickUnit(event.target.value)}
                options={[{ value: '', label: t('apartment.leaseForm.choose') }, ...units.data.map((row) => ({ value: row.id, label: `${row.number}${row.unit?.layout ? ` · ${row.unit.layout}` : ''}${row.current ? t('apartment.leaseForm.occupiedUntil', { date: formatDay(row.current.endDate) }) : ''}` }))]}
                error={errors.unitId}
              />
              {unit?.current && <p className="text-xs text-ink-muted">{t('apartment.leaseForm.currentTenant', { tenant: unit.current.tenant, date: formatDay(unit.current.endDate) })}</p>}
              {unit?.next && <p className="text-xs text-ink-muted">{t('apartment.leaseForm.nextTenant', { tenant: unit.next.tenant, from: formatDay(unit.next.startDate), to: formatDay(unit.next.endDate) })}</p>}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('apartment.leaseForm.tenant')}</span>
            <GuestPicker
              value={guest}
              onChange={(value) => {
                setGuest(value);
                setCandidates(null);
                setErrors((current) => ({ ...current, guestId: undefined, ...Object.fromEntries(TENANT_FIELDS.map((field) => [`tenant.${field}`, undefined])) }));
              }}
              errors={pickerErrors(errors)}
              disabled={create.isPending}
            />
            {candidates && <GuestMatchAlert candidates={candidates} onPick={(candidate) => { const picked = { mode: 'existing', guest: candidate, draft: guest.draft }; setGuest(picked); submit(null, { guest: picked }); }} onForceNew={() => submit(null, { forceNewGuest: true })} disabled={create.isPending} />}
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-4">
          <Input label={t('apartment.leaseForm.start')} type="date" value={startDate} min={today || undefined} onChange={(event) => setStartDate(event.target.value)} error={errors.startDate} required />
          <ChoiceChips label={t('apartment.leaseForm.duration')} options={durationOptions(t)} value={mode} onChange={setMode} />
          {mode === 'months' ? (
            <Input label={t('apartment.leaseForm.months', { max: LEASE_MAX_MONTHS })} type="number" min={1} max={LEASE_MAX_MONTHS} value={months} onChange={(event) => { setMonths(event.target.value); clearError('months'); }} error={errors.months ?? errors.endDate} />
          ) : (
            <Input label={t('apartment.leaseForm.end')} type="date" value={endDate} min={startDate || undefined} onChange={(event) => { setEndDate(event.target.value); clearError('endDate'); }} error={errors.endDate ?? errors.months} />
          )}
          <p className="text-xs text-ink-muted md:pt-7">{preview ? `${formatDay(startDate)} – ${formatDay(preview.end)}` : ' '}</p>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <Input
            label={t('apartment.leaseForm.monthlyRent')}
            inputMode="decimal"
            value={rent}
            onChange={(event) => { setRent(event.target.value); clearError('monthlyRent'); }}
            error={errors.monthlyRent}
            placeholder="15000"
            disabled={!canSetRent && Boolean(unit?.unit?.defaultRent)}
            required
          />
          <Input label={t('apartment.leaseForm.monthlyDues')} inputMode="decimal" value={dues} onChange={(event) => { setDues(event.target.value); clearError('monthlyDues'); }} error={errors.monthlyDues} placeholder="0" />
          <Input label={t('apartment.leaseForm.deposit')} inputMode="decimal" value={deposit} onChange={(event) => { setDeposit(event.target.value); clearError('depositAmount'); }} error={errors.depositAmount} placeholder="0" />
          {!canSetRent && (
            <p className="text-xs text-warning-ink md:col-span-3">
              {t('apartment.leaseForm.rentPermission')}{unit && !unit.unit?.defaultRent ? t('apartment.leaseForm.noDefaultRent') : ''}
            </p>
          )}
          <p className="text-xs text-ink-muted md:col-span-3">
            {t('apartment.leaseForm.depositHintBefore')}<strong>{t('apartment.leaseForm.depositHintStrong')}</strong>{t('apartment.leaseForm.depositHintAfter')}
          </p>
        </section>

        {preview && <PeriodPreview preview={preview} currency={currency} />}

        <Textarea label={t('apartment.leaseForm.notes')} value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} error={errors.notes} />
      </form>
    </Modal>
  );
}

/**
 * Yeni kiracının telefonu / e-postası başka ada kayıtlı kartlarda: aynı kişiyse o kart seçilir (geçmişi birleşik kalır),
 * farklı kişiyse yeni kart onaylanır.
 * @param {{ candidates: any[], onPick: (candidate: any) => void, onForceNew: () => void, disabled: boolean }} props
 */
function GuestMatchAlert({ candidates, onPick, onForceNew, disabled }) {
  const t = useT();
  return (
    <Alert tone="warning" title={t('apartment.leaseForm.matchTitle')}>
      <p className="mb-3">{t('apartment.leaseForm.matchBody')}</p>
      <div className="flex flex-col gap-2">
        {candidates.map((candidate) => (
          <div key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 py-2">
            <span className="text-sm">
              <span className="font-semibold">{candidate.name ?? `${candidate.firstName} ${candidate.lastName}`}</span>
              <span className="ml-2 text-ink-muted">{[candidate.phone, candidate.email].filter(Boolean).join(' · ')}</span>
            </span>
            <Button size="sm" variant="outline" disabled={disabled} onClick={() => onPick(candidate)}>{t('apartment.leaseForm.matchUse')}</Button>
          </div>
        ))}
        <div>
          <Button size="sm" variant="secondary" disabled={disabled} onClick={onForceNew}>{t('apartment.leaseForm.matchNew')}</Button>
        </div>
      </div>
    </Alert>
  );
}

/** Dönem önizleme tablosu. @param {{ preview: NonNullable<ReturnType<typeof buildPreview>>, currency?: string }} props */
function PeriodPreview({ preview, currency }) {
  const t = useT();
  return (
    <section aria-label={t('apartment.leaseForm.periods')} className="flex flex-col gap-2">
      <h3 className="text-sm font-bold text-ink">{t('apartment.leaseForm.periods')}</h3>
      <p className="text-xs text-ink-muted">{t('apartment.leaseForm.periodsHint')}</p>
      <div className="max-h-64 overflow-auto rounded-control border border-line">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-left text-xs uppercase tracking-[0.06em] text-ink-muted">
            <tr><th className="px-3 py-2">{t('apartment.leaseForm.colPeriod')}</th><th className="px-3 py-2">{t('apartment.leaseForm.colDates')}</th><th className="px-3 py-2 text-right">{t('apartment.leaseForm.colDays')}</th><th className="px-3 py-2 text-right">{t('apartment.leaseForm.colRent')}</th><th className="px-3 py-2 text-right">{t('apartment.leaseForm.colDues')}</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {preview.periods.map((period) => (
              <tr key={period.period}>
                <td className="px-3 py-2 font-semibold">{formatPeriod(period.period)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-ink-muted">{formatDay(period.from)} – {formatDay(period.to)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{period.days === period.monthDays ? t('apartment.leaseForm.fullMonth') : `${period.days} / ${period.monthDays}`}</td>
                <td className="px-3 py-2 text-right"><MoneyText value={period.rent} currency={currency} /></td>
                <td className="px-3 py-2 text-right"><MoneyText value={period.dues} currency={currency} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-line font-semibold">
            <tr>
              <td className="px-3 py-2" colSpan={3}>{t('apartment.leaseForm.total')}</td>
              <td className="px-3 py-2 text-right"><MoneyText value={preview.rentTotal} currency={currency} /></td>
              <td className="px-3 py-2 text-right"><MoneyText value={preview.duesTotal} currency={currency} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
