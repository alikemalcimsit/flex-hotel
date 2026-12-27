import { FREE_MARKET_SEGMENTS, MARKET_SEGMENTS, PAYMENT_METHODS, VIP_LEVELS } from '@hotelos/hotel-contracts';
import { Input, Select } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { methodLabel } from '../../lib/payments.js';
import { automaticSegment, segmentLabel, vipLabel } from '../../lib/stayProfile.js';

/**
 * Rezervasyon kartının bilgi alanları (paket A): pazar bölümü, bu konaklamaya özel VIP, ödeme şekli, tahmini saatler ve
 * acente satışında voucher ile acentenin numarası. Yeni rezervasyon ve düzenleme aynı alanları kullanır.
 *
 * @param {{
 *   value: typeof import('../../lib/stayProfile.js').EMPTY_STAY_PROFILE,
 *   onChange: (next: any) => void,
 *   errors?: Record<string, string>,
 *   disabled?: boolean,
 *   agency?: { id: string, name: string } | null,
 *   source: string,
 *   isGroup?: boolean,
 *   isFree?: boolean,
 *   guestVipLevel?: number | null,
 *   inHouse?: boolean,
 *   allowAutomatic?: boolean,
 * }} props `guestVipLevel`: misafirin kartındaki kalıcı seviye (bilgi satırı); `inHouse`: cari ödeme artık folyodan
 *   yönetilir; `allowAutomatic`: pazar bölümü boş bırakılabilir (yeni rezervasyon)
 */
export function StayProfileFields({ value, onChange, errors = {}, disabled = false, agency = null, source, isGroup = false, isFree = false, guestVipLevel = null, inHouse = false, allowAutomatic = false }) {
  const t = useT();
  const set = (field) => (event) => onChange({ ...value, [field]: event.target.value });
  const segmentOptions = [
    ...(allowAutomatic ? [{ value: '', label: t('stay.form.segmentAuto', { segment: segmentLabel(automaticSegment({ source, hasAgency: Boolean(agency), isGroup, isFree })) }) }] : []),
    ...MARKET_SEGMENTS.map((segment) => ({ value: segment, label: segmentLabel(segment) })),
  ];
  const vipOptions = [{ value: '', label: t('stay.form.vipNone') }, ...VIP_LEVELS.map((level) => ({ value: String(level), label: vipLabel(level) }))];
  // İçerideki misafirde oda ücretinin sahibi değişmez (folyoda pencereyle yapılır); acentesizde cari ödeme yoktur.
  const accountLocked = inHouse && value.plannedPayment !== 'AGENCY';
  const paymentOptions = [
    { value: '', label: t('stay.form.paymentNone') },
    ...PAYMENT_METHODS.filter((method) => method !== 'AGENCY' || agency).map((method) => ({ value: method, label: methodLabel(method), disabled: method === 'AGENCY' && accountLocked })),
  ];
  const paymentLocked = inHouse && value.plannedPayment === 'AGENCY';
  const hints = [
    value.plannedPayment === 'AGENCY' && agency ? t('stay.form.agencyPaysHint', { agency: agency.name }) : null,
    value.plannedPayment === 'CARD' && !inHouse ? t('stay.form.cardHint') : null,
    paymentLocked || (accountLocked && agency) ? t('stay.form.inHouseAgencyHint') : null,
    FREE_MARKET_SEGMENTS.includes(value.marketSegment) && !isFree ? t('stay.form.freeHint') : null,
    guestVipLevel ? t('stay.form.vipFromCard', { level: vipLabel(guestVipLevel) }) : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Select label={t('stay.field.segment')} name="marketSegment" value={value.marketSegment} onChange={set('marketSegment')} options={segmentOptions} error={errors.marketSegment} disabled={disabled} />
        <Select label={t('stay.field.payment')} name="plannedPayment" value={value.plannedPayment} onChange={set('plannedPayment')} options={paymentOptions} error={errors.plannedPayment} disabled={disabled || paymentLocked} />
        <Select label={t('stay.field.vip')} name="vipLevel" value={value.vipLevel} onChange={set('vipLevel')} options={vipOptions} error={errors.vipLevel} disabled={disabled} />
        <Input label={t('stay.field.arrivalTime')} name="expectedArrivalTime" type="time" value={value.expectedArrivalTime} onChange={set('expectedArrivalTime')} error={errors.expectedArrivalTime} disabled={disabled || inHouse} />
        <Input label={t('stay.field.departureTime')} name="expectedDepartureTime" type="time" value={value.expectedDepartureTime} onChange={set('expectedDepartureTime')} error={errors.expectedDepartureTime} disabled={disabled} />
        {agency && (
          <>
            <Input label={t('stay.field.voucher')} name="voucherNo" value={value.voucherNo} onChange={set('voucherNo')} error={errors.voucherNo} disabled={disabled} autoComplete="off" maxLength={60} />
            <Input label={t('stay.field.agencyNo')} name="agencyReservationNo" value={value.agencyReservationNo} onChange={set('agencyReservationNo')} error={errors.agencyReservationNo} disabled={disabled} autoComplete="off" maxLength={60} />
          </>
        )}
      </div>
      {hints.map((hint) => (
        <p key={hint} className="text-xs text-ink-muted">{hint}</p>
      ))}
    </div>
  );
}
