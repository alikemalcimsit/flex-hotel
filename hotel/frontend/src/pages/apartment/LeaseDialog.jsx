import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LEASE_MAX_MONTHS, leaseCreateSchema, leaseEndDate, leasePeriods, periodAmount, rentNights } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { api, apiPost } from '../../lib/api.js';
import { apartmentKeys, comma, formatDay, formatPeriod, newRequestId, toAmount } from '../../lib/apartment.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { EMPTY_GUEST_DRAFT, GuestPicker } from '../reservations/GuestPicker.jsx';

const DEFAULT_MONTHS = '12';
const DURATION_OPTIONS = Object.freeze([
  { value: 'months', label: 'Ay sayısı' },
  { value: 'endDate', label: 'Bitiş günü' },
]);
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
      toastSuccess(`${lease.unit} için ${lease.tenant} adına kira sözleşmesi açıldı`);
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
      title="Yeni kira sözleşmesi"
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-muted">{preview ? <>Toplam kira: <MoneyText value={preview.rentTotal} currency={currency} /> · {preview.periods.length} dönem</> : 'Daire, kiracı, tarih ve kirayı girin'}</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>Vazgeç</Button>
            <Button type="submit" form="apartment-lease-form" icon="check" disabled={create.isPending}>{create.isPending ? 'Kaydediliyor…' : 'Sözleşmeyi aç'}</Button>
          </div>
        </div>
      }
    >
      <form id="apartment-lease-form" onSubmit={submit} noValidate className="flex flex-col gap-6">
        <section className="grid gap-4 md:grid-cols-2">
          {units.isPending ? (
            <Spinner label="Daireler yükleniyor…" />
          ) : units.isError ? (
            <Alert tone="danger" title="Daireler alınamadı">{units.error.message}</Alert>
          ) : (
            <div className="flex flex-col gap-2">
              <Select
                label="Daire"
                value={unitId}
                onChange={(event) => pickUnit(event.target.value)}
                options={[{ value: '', label: 'Seçin' }, ...units.data.map((row) => ({ value: row.id, label: `${row.number}${row.unit?.layout ? ` · ${row.unit.layout}` : ''}${row.current ? ` · dolu (${formatDay(row.current.endDate)} bitiş)` : ''}` }))]}
                error={errors.unitId}
              />
              {unit?.current && <p className="text-xs text-ink-muted">Şu an {unit.current.tenant} oturuyor ({formatDay(unit.current.endDate)} çıkış). Yeni sözleşme o günden ya da sonra başlamalı.</p>}
              {unit?.next && <p className="text-xs text-ink-muted">Sıradaki: {unit.next.tenant}, {formatDay(unit.next.startDate)} – {formatDay(unit.next.endDate)}.</p>}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">Kiracı</span>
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
          <Input label="Başlangıç (giriş)" type="date" value={startDate} min={today || undefined} onChange={(event) => setStartDate(event.target.value)} error={errors.startDate} required />
          <ChoiceChips label="Süre" options={DURATION_OPTIONS} value={mode} onChange={setMode} />
          {mode === 'months' ? (
            <Input label={`Ay sayısı (en çok ${LEASE_MAX_MONTHS})`} type="number" min={1} max={LEASE_MAX_MONTHS} value={months} onChange={(event) => { setMonths(event.target.value); clearError('months'); }} error={errors.months ?? errors.endDate} />
          ) : (
            <Input label="Bitiş (çıkış günü)" type="date" value={endDate} min={startDate || undefined} onChange={(event) => { setEndDate(event.target.value); clearError('endDate'); }} error={errors.endDate ?? errors.months} />
          )}
          <p className="text-xs text-ink-muted md:pt-7">{preview ? `${formatDay(startDate)} – ${formatDay(preview.end)}` : ' '}</p>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <Input
            label="Aylık kira"
            inputMode="decimal"
            value={rent}
            onChange={(event) => { setRent(event.target.value); clearError('monthlyRent'); }}
            error={errors.monthlyRent}
            placeholder="15000"
            disabled={!canSetRent && Boolean(unit?.unit?.defaultRent)}
            required
          />
          <Input label="Aylık aidat" inputMode="decimal" value={dues} onChange={(event) => { setDues(event.target.value); clearError('monthlyDues'); }} error={errors.monthlyDues} placeholder="0" />
          <Input label="Depozito" inputMode="decimal" value={deposit} onChange={(event) => { setDeposit(event.target.value); clearError('depositAmount'); }} error={errors.depositAmount} placeholder="0" />
          {!canSetRent && (
            <p className="text-xs text-warning-ink md:col-span-3">
              Varsayılan kira dışında kira için apart yönetimi ya da fiyat yetkisi gerekir.{unit && !unit.unit?.defaultRent ? ' Bu dairenin varsayılan kirası girilmemiş: önce yönetici girmeli (Apart → Daireler → daire bilgisi).' : ''}
            </p>
          )}
          <p className="text-xs text-ink-muted md:col-span-3">
            Depozito sözleşmeye bilgi olarak yazılır; folyoya ödeme olarak <strong>alınmaz</strong> (dönem folyosu fazla ödemeyle kapanamaz). Depozitoyu ön muhasebede (Fişler) tahsilat olarak işleyin; ayrıntı Kılavuz → Apart / rezidans.
          </p>
        </section>

        {preview && <PeriodPreview preview={preview} currency={currency} />}

        <Textarea label="Not" value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} error={errors.notes} />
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
  return (
    <Alert tone="warning" title="Bu telefon / e-posta başka bir misafir kartında var">
      <p className="mb-3">Aynı kişiyse o kartı kiracı seçin (konaklama, folyo ve cari geçmişi birleşik kalır); farklı kişiyse (aile, şirket telefonu) yeni kart açın.</p>
      <div className="flex flex-col gap-2">
        {candidates.map((candidate) => (
          <div key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 py-2">
            <span className="text-sm">
              <span className="font-semibold">{candidate.name ?? `${candidate.firstName} ${candidate.lastName}`}</span>
              <span className="ml-2 text-ink-muted">{[candidate.phone, candidate.email].filter(Boolean).join(' · ')}</span>
            </span>
            <Button size="sm" variant="outline" disabled={disabled} onClick={() => onPick(candidate)}>Aynı kişi, bu kartı kullan</Button>
          </div>
        ))}
        <div>
          <Button size="sm" variant="secondary" disabled={disabled} onClick={onForceNew}>Farklı kişi, yeni kart aç</Button>
        </div>
      </div>
    </Alert>
  );
}

/** Dönem önizleme tablosu. @param {{ preview: NonNullable<ReturnType<typeof buildPreview>>, currency?: string }} props */
function PeriodPreview({ preview, currency }) {
  return (
    <section aria-label="Dönemler" className="flex flex-col gap-2">
      <h3 className="text-sm font-bold text-ink">Dönemler</h3>
      <p className="text-xs text-ink-muted">Tam ay = aylık tutar; kısmi ay = aylık tutar × gün / ayın günü. Her dönem bitince aidat yazılır, bakiye kiracının carisine aktarılır ve dönem faturalanır.</p>
      <div className="max-h-64 overflow-auto rounded-control border border-line">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-left text-xs uppercase tracking-[0.06em] text-ink-muted">
            <tr><th className="px-3 py-2">Dönem</th><th className="px-3 py-2">Tarih</th><th className="px-3 py-2 text-right">Gün</th><th className="px-3 py-2 text-right">Kira</th><th className="px-3 py-2 text-right">Aidat</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {preview.periods.map((period) => (
              <tr key={period.period}>
                <td className="px-3 py-2 font-semibold">{formatPeriod(period.period)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-ink-muted">{formatDay(period.from)} – {formatDay(period.to)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{period.days === period.monthDays ? 'tam ay' : `${period.days} / ${period.monthDays}`}</td>
                <td className="px-3 py-2 text-right"><MoneyText value={period.rent} currency={currency} /></td>
                <td className="px-3 py-2 text-right"><MoneyText value={period.dues} currency={currency} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-line font-semibold">
            <tr>
              <td className="px-3 py-2" colSpan={3}>Toplam</td>
              <td className="px-3 py-2 text-right"><MoneyText value={preview.rentTotal} currency={currency} /></td>
              <td className="px-3 py-2 text-right"><MoneyText value={preview.duesTotal} currency={currency} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
