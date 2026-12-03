import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_PHONE_COUNTRY_CODE,
  IDENTITY_POLICIES,
  OVERBOOKING_POLICIES,
  STAY_FEE_MODES,
  generalSettingsSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Card, Input, Select } from '@hotelos/ui';
import { FormActions } from '../../components/FormActions.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { HOTEL_CONTEXT_KEY, HOTEL_QUERY_KEY } from '../../lib/useHotel.js';
import { BOARD_TYPE_LABELS } from '../../lib/format.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const BOARD_CODES = Object.keys(BOARD_TYPE_LABELS);

/**
 * Ücret politikasının cümlesi ("Giriş saatinden önce: ilk gecenin %50'si").
 * @param {(key: string, vars?: object) => string} t
 * @param {string} mode @param {string} value @param {string} when @param {string} night @param {string} currency
 */
function feeSummary(t, mode, value, when, night, currency) {
  if (mode === 'FIXED') return t('settings.general.feeFixed', { when, value: value || '…', currency });
  if (mode === 'PERCENT_OF_NIGHT') return t('settings.general.feePercent', { when, night, value: (value || '…').replace('.', ',') });
  return t('settings.general.feeNone', { when });
}

export function GeneralTab() {
  const t = useT();
  const boardOptions = BOARD_CODES.map((value) => ({ value, label: t(`settings.board.${value}`) }));
  const feeModeOptions = STAY_FEE_MODES.map((value) => ({ value, label: t(`settings.feeMode.${value}`) }));
  const identityOptions = IDENTITY_POLICIES.map((value) => ({ value, label: t(`settings.identityPolicy.${value}`) }));
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    defaultBoardType: 'BB',
    cancellationPolicyDays: '0',
    cancellationPolicyPenaltyPct: '0',
    phoneCountryCode: DEFAULT_PHONE_COUNTRY_CODE,
    overbookingPolicy: 'REJECT',
    earlyCheckInFeeMode: 'NONE',
    earlyCheckInFeeValue: '0',
    lateCheckOutFeeMode: 'NONE',
    lateCheckOutFeeValue: '0',
    checkInIdentityPolicy: 'PRIMARY_GUEST',
    largePaymentThreshold: '0',
  });
  const [errors, setErrors] = useState({});

  const hotelQuery = useQuery({ queryKey: HOTEL_QUERY_KEY, queryFn: () => api('/settings/hotel') });
  const hotel = hotelQuery.data;

  useEffect(() => {
    if (!hotel) return;
    setForm({
      defaultBoardType: hotel.defaultBoardType ?? 'BB',
      cancellationPolicyDays: String(hotel.cancellationPolicyDays ?? 0),
      cancellationPolicyPenaltyPct: hotel.cancellationPolicyPenaltyPct ?? '0',
      phoneCountryCode: hotel.phoneCountryCode ?? DEFAULT_PHONE_COUNTRY_CODE,
      overbookingPolicy: hotel.overbookingPolicy ?? 'REJECT',
      earlyCheckInFeeMode: hotel.earlyCheckInFeeMode ?? 'NONE',
      earlyCheckInFeeValue: hotel.earlyCheckInFeeValue ?? '0',
      lateCheckOutFeeMode: hotel.lateCheckOutFeeMode ?? 'NONE',
      lateCheckOutFeeValue: hotel.lateCheckOutFeeValue ?? '0',
      checkInIdentityPolicy: hotel.checkInIdentityPolicy ?? 'PRIMARY_GUEST',
      largePaymentThreshold: hotel.largePaymentThreshold ?? '0',
    });
    setErrors({});
  }, [hotel]);

  const saveMutation = useMutation({
    mutationFn: (values) => apiPut('/settings/general', values),
    onSuccess: (updated) => {
      queryClient.setQueryData(HOTEL_QUERY_KEY, updated);
      queryClient.invalidateQueries({ queryKey: HOTEL_CONTEXT_KEY });
      toastSuccess(t('settings.general.saved'));
    },
    onError: (error) => {
      toastError(error.message);
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: HOTEL_QUERY_KEY });
    },
  });

  const setField = (key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    const result = validateWith(generalSettingsSchema, form);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    saveMutation.mutate({ ...result.data, expectedUpdatedAt: hotel.updatedAt });
  }

  if (!hotel) return <QueryFallback query={hotelQuery} errorTitle={t('settings.general.loadFailed')} />;

  const days = Number(form.cancellationPolicyDays);
  const penalty = Number(form.cancellationPolicyPenaltyPct);
  const hasPolicy = !(days === 0 && penalty === 0);
  const policySummary = hasPolicy
    ? t('settings.general.policyActive', { days, penalty: String(penalty).replace('.', ',') })
    : t('settings.general.policyNone');

  return (
    <form onSubmit={handleSubmit} className="flex max-w-4xl flex-col gap-6">
      <Card
        title={t('settings.general.defaultsTitle')}
        description={t('settings.general.defaultsDescription')}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Select
            label={t('settings.general.defaultBoard')}
            name="defaultBoardType"
            value={form.defaultBoardType}
            onChange={setField('defaultBoardType')}
            options={boardOptions}
            error={errors.defaultBoardType}
          />
          <Input
            label={t('settings.common.currency')}
            name="currency"
            value={hotel.currency}
            disabled
            title={t('settings.general.currencyLocked')}
          />
        </div>
      </Card>

      <Card title={t('settings.general.cancellationTitle')} description={t('settings.general.cancellationDescription')}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label={t('settings.general.freeCancelDays')}
            name="cancellationPolicyDays"
            type="number"
            min="0"
            max="365"
            value={form.cancellationPolicyDays}
            onChange={setField('cancellationPolicyDays')}
            error={errors.cancellationPolicyDays}
          />
          <Input
            label={t('settings.general.penaltyPct')}
            name="cancellationPolicyPenaltyPct"
            inputMode="decimal"
            value={form.cancellationPolicyPenaltyPct}
            onChange={setField('cancellationPolicyPenaltyPct')}
            error={errors.cancellationPolicyPenaltyPct}
            placeholder="50"
          />
        </div>
        <Alert tone="info" title={t('settings.common.summary')} className="mt-5">
          {policySummary}
        </Alert>
      </Card>

      <Card
        title={t('settings.general.guestContactTitle')}
        description={t('settings.general.guestContactDescription')}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label={t('settings.general.phoneCountryCode')}
            name="phoneCountryCode"
            inputMode="numeric"
            maxLength={4}
            value={form.phoneCountryCode}
            onChange={setField('phoneCountryCode')}
            error={errors.phoneCountryCode}
            placeholder={DEFAULT_PHONE_COUNTRY_CODE}
          />
        </div>
        <Alert tone="info" className="mt-5">
          {t('settings.general.phoneHint', { code: form.phoneCountryCode.replace(/^\+/, '') || '…' })}
        </Alert>
      </Card>

      <Card
        title={t('settings.general.overbookingTitle')}
        description={t('settings.general.overbookingDescription')}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Select
            label={t('settings.general.policy')}
            name="overbookingPolicy"
            value={form.overbookingPolicy}
            onChange={setField('overbookingPolicy')}
            options={OVERBOOKING_POLICIES.map((value) => ({ value, label: t(`settings.overbooking.${value}`) }))}
            error={errors.overbookingPolicy}
          />
        </div>
        <Alert tone="info" className="mt-5">
          {t('settings.general.overbookingHint')}
        </Alert>
      </Card>

      <Card
        title={t('settings.general.stayTitle')}
        description={t('settings.general.stayDescription', { checkIn: hotel.checkInTime, checkOut: hotel.checkOutTime })}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Select
            label={t('settings.general.earlyFee')}
            name="earlyCheckInFeeMode"
            value={form.earlyCheckInFeeMode}
            onChange={setField('earlyCheckInFeeMode')}
            options={feeModeOptions}
            error={errors.earlyCheckInFeeMode}
          />
          {form.earlyCheckInFeeMode !== 'NONE' && (
            <Input
              label={form.earlyCheckInFeeMode === 'FIXED' ? t('settings.general.amount', { currency: hotel.currency }) : t('settings.general.percent')}
              name="earlyCheckInFeeValue"
              inputMode="decimal"
              value={form.earlyCheckInFeeValue}
              onChange={setField('earlyCheckInFeeValue')}
              error={errors.earlyCheckInFeeValue}
              placeholder={form.earlyCheckInFeeMode === 'FIXED' ? '500' : '50'}
            />
          )}
          <Select
            label={t('settings.general.lateFee')}
            name="lateCheckOutFeeMode"
            value={form.lateCheckOutFeeMode}
            onChange={setField('lateCheckOutFeeMode')}
            options={feeModeOptions}
            error={errors.lateCheckOutFeeMode}
          />
          {form.lateCheckOutFeeMode !== 'NONE' && (
            <Input
              label={form.lateCheckOutFeeMode === 'FIXED' ? t('settings.general.amount', { currency: hotel.currency }) : t('settings.general.percent')}
              name="lateCheckOutFeeValue"
              inputMode="decimal"
              value={form.lateCheckOutFeeValue}
              onChange={setField('lateCheckOutFeeValue')}
              error={errors.lateCheckOutFeeValue}
              placeholder={form.lateCheckOutFeeMode === 'FIXED' ? '500' : '50'}
            />
          )}
          <Select
            label={t('settings.general.identityPolicy')}
            name="checkInIdentityPolicy"
            value={form.checkInIdentityPolicy}
            onChange={setField('checkInIdentityPolicy')}
            options={identityOptions}
            error={errors.checkInIdentityPolicy}
          />
        </div>
        <Alert tone="info" title={t('settings.common.summary')} className="mt-5">
          {feeSummary(t, form.earlyCheckInFeeMode, form.earlyCheckInFeeValue, t('settings.general.earlyWhen', { time: hotel.checkInTime }), t('settings.general.earlyNight'), hotel.currency)}{' '}
          {feeSummary(t, form.lateCheckOutFeeMode, form.lateCheckOutFeeValue, t('settings.general.lateWhen', { time: hotel.checkOutTime }), t('settings.general.lateNight'), hotel.currency)}{' '}
          {t('settings.general.identitySummary', {
            who: form.checkInIdentityPolicy === 'ALL_ADULTS' ? t('settings.general.whoAllAdults') : t('settings.general.whoPrimary'),
          })}
        </Alert>
      </Card>

      <Card
        title={t('settings.general.paymentTitle')}
        description={t('settings.general.paymentDescription')}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label={t('settings.general.threshold', { currency: hotel.currency })}
            name="largePaymentThreshold"
            inputMode="decimal"
            value={form.largePaymentThreshold}
            onChange={setField('largePaymentThreshold')}
            error={errors.largePaymentThreshold}
          />
        </div>
        <Alert tone="info" title={t('settings.common.summary')} className="mt-5">
          {Number(form.largePaymentThreshold) > 0
            ? t('settings.general.thresholdActive', { amount: form.largePaymentThreshold.replace('.', ','), currency: hotel.currency })
            : t('settings.general.thresholdNone')}
        </Alert>
      </Card>

      <FormActions isPending={saveMutation.isPending} updatedAt={hotel.updatedAt} />
    </form>
  );
}
