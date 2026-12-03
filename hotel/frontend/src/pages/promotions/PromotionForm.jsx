import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BOARD_TYPES,
  MAX_FREE_NIGHTS_CYCLE,
  MAX_LEAD_DAYS,
  MAX_PROMOTION_NAME_LENGTH,
  MAX_PROMOTION_NOTES_LENGTH,
  MAX_PROMOTION_PERCENT,
  PROMOTION_DISCOUNT_TYPES,
  PROMOTION_SOURCES,
  createPromotionSchema,
  updatePromotionSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Input, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { MultiChips } from '../../components/MultiChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { apiPatch, apiPost } from '../../lib/api.js';
import { describeRule, formOf, payloadOf } from '../../lib/promotionForm.js';
import { promotionKeys } from '../../lib/promotions.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { usePromotionContext } from './usePromotionContext.js';


/** @param {{ title: string, hint?: string, children: React.ReactNode }} props */
function Section({ title, hint, children }) {
  return (
    <Card>
      <section aria-label={title} className="flex flex-col gap-4 p-1">
        <div>
          <h2 className="text-base font-bold text-ink">{title}</h2>
          {hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}
        </div>
        {children}
      </section>
    </Card>
  );
}

/**
 * Promosyon formu (modül 31): açma ve düzenleme. Kuralın okunur cümlesi
 * yazarken yan panelde canlı görünür (kaydedilecek kuralın aynısı).
 *
 * Yayındaki promosyon düzenlenebilir: yalnızca sonradan açılan rezervasyonları
 * etkiler (açılmış rezervasyon promosyonu koşullarıyla kopyalamıştır).
 *
 * @param {{ promotion?: any, readOnly?: boolean, onSaved: (promotion: any) => void, onCancel?: () => void }} props
 */
export function PromotionForm({ promotion, readOnly = false, onSaved, onCancel }) {
  const t = useT();
  const queryClient = useQueryClient();
  const context = usePromotionContext();
  const typeOptions = PROMOTION_DISCOUNT_TYPES.map((value) => ({ value, label: t(`promotions.discountType.${value}`) }));
  const applyOptions = [
    { value: 'AUTO', label: t('promotions.form.applyAuto') },
    { value: 'COUPON', label: t('promotions.form.applyCoupon') },
  ];
  // Formun dayandığı sürüm: canlı tazeleme yeni sürümü getirse de kayıt bu sürümle gider (başkasının
  // değişikliği sessizce ezilmez; sunucu eski sürümü reddeder).
  const [base, setBase] = useState(promotion ?? null);
  const [form, setForm] = useState(() => formOf(promotion));
  const [errors, setErrors] = useState({});
  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(base));
  const serverChanged = Boolean(promotion && base && promotion.updatedAt !== base.updatedAt);
  // Değiştirilmemiş form sunucudaki yeni hâle sessizce geçer (ör. yayına alındı).
  useEffect(() => {
    if (serverChanged && !dirty) {
      setBase(promotion);
      setForm(formOf(promotion));
    }
  }, [serverChanged, dirty, promotion]);
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const setValue = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const save = useMutation({
    mutationFn: (payload) => (promotion ? apiPatch(`/promotions/${promotion.id}`, payload) : apiPost('/promotions', payload)),
    onSuccess: (saved) => {
      // Kendi kaydımız yeni dayanaktır (sonraki canlı tazeleme "başkası değiştirdi" sanmasın).
      setBase(saved);
      setForm(formOf(saved));
      toastSuccess(promotion ? t('promotions.form.updated') : t('promotions.form.created'));
      queryClient.invalidateQueries({ queryKey: promotionKeys.all });
      onSaved(saved);
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.code === 'STALE_WRITE' ? t('promotions.form.stale') : error.message);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: promotionKeys.all });
    },
  });

  function submit(event) {
    event.preventDefault();
    const payload = payloadOf(form, base?.updatedAt ?? null);
    const checked = validateWith(promotion ? updatePromotionSchema : createPromotionSchema, payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      toastError(t('promotions.form.invalid'));
      return;
    }
    setErrors({});
    save.mutate(payload);
  }

  const busy = save.isPending;
  const disabled = busy || readOnly;
  const rule = describeRule(form, context);
  const freeNights = form.discountType === 'FREE_NIGHTS';
  const roomTypeOptions = context.roomTypes.map((type) => ({ value: type.id, label: type.name }));
  // Silinmiş oda tipi seçili kaldıysa görünsün (kaldırılabilsin).
  for (const id of form.roomTypeIds) if (!roomTypeOptions.some((option) => option.value === id)) roomTypeOptions.push({ value: id, label: t('promotions.deletedRoomType') });

  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-5">
        {serverChanged && dirty && (
          <Alert
            tone="warning"
            title={t('promotions.form.changedTitle')}
            action={
              <Button type="button" size="sm" variant="outline" icon="refresh" onClick={() => { setBase(promotion); setForm(formOf(promotion)); setErrors({}); }}>
                {t('promotions.form.loadCurrent')}
              </Button>
            }
          >
            {t('promotions.form.changedBody')}
          </Alert>
        )}
        <Section title={t('promotions.form.sectionPromotion')}>
          <Input label={t('promotions.form.name')} name="promotion-name" value={form.name} onChange={set('name')} error={errors.name} maxLength={MAX_PROMOTION_NAME_LENGTH} placeholder={t('promotions.form.namePlaceholder')} disabled={disabled} required />
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('promotions.form.apply')}</span>
            <ChoiceChips label={t('promotions.form.apply')} options={applyOptions} value={form.requiresCoupon ? 'COUPON' : 'AUTO'} onChange={(value) => setValue('requiresCoupon', value === 'COUPON')} disabled={disabled} required />
            {errors.requiresCoupon && <p className="text-xs font-semibold text-sec-strong">{errors.requiresCoupon}</p>}
            <p className="text-xs text-ink-muted">
              {form.requiresCoupon
                ? t('promotions.form.applyCouponHint')
                : t('promotions.form.applyAutoHint')}
            </p>
          </div>
          <Textarea label={t('promotions.form.notes')} name="promotion-notes" rows={2} maxLength={MAX_PROMOTION_NOTES_LENGTH} value={form.notes} onChange={set('notes')} error={errors.notes} disabled={disabled} />
        </Section>

        <Section title={t('promotions.form.sectionDiscount')} hint={t('promotions.form.discountHint')}>
          <ChoiceChips label={t('promotions.form.discountType')} options={typeOptions} value={form.discountType} onChange={(value) => setValue('discountType', value)} disabled={disabled} required />
          {freeNights ? (
            <div className="flex flex-wrap items-end gap-3">
              <Input label={t('promotions.form.stayNights')} name="promotion-stay-nights" type="number" inputMode="numeric" min={2} max={MAX_FREE_NIGHTS_CYCLE} value={form.stayNights} onChange={set('stayNights')} error={errors.stayNights} disabled={disabled} className="w-36" />
              <Input label={t('promotions.form.payNights')} name="promotion-pay-nights" type="number" inputMode="numeric" min={1} max={MAX_FREE_NIGHTS_CYCLE - 1} value={form.payNights} onChange={set('payNights')} error={errors.payNights} disabled={disabled} className="w-36" />
              <p className="pb-2 text-xs text-ink-muted">
                {t('promotions.form.freeNightsHint', {
                  stay: form.stayNights || 'X',
                  free: form.stayNights && form.payNights ? Number(form.stayNights) - Number(form.payNights) : '(X − Y)',
                })}
              </p>
            </div>
          ) : (
            <Input
              label={form.discountType === 'PERCENT' ? t('promotions.form.discountPercent') : t('promotions.form.discountAmount', { currency: context.currency })}
              name="promotion-discount-value"
              inputMode="decimal"
              value={form.discountValue}
              onChange={set('discountValue')}
              error={errors.discountValue}
              placeholder={form.discountType === 'PERCENT' ? `1–${MAX_PROMOTION_PERCENT}` : t('promotions.form.amountPlaceholder')}
              disabled={disabled}
              className="w-full sm:w-64"
            />
          )}
          {form.discountType === 'AMOUNT' && <p className="text-xs text-ink-muted">{t('promotions.form.amountHint')}</p>}
        </Section>

        <Section title={t('promotions.form.sectionConditions')} hint={t('promotions.form.conditionsHint')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-semibold text-ink">{t('promotions.form.bookingPeriod')}</legend>
              <div className="flex flex-wrap gap-2">
                <Input label={t('promotions.form.from')} name="promotion-book-from" type="date" value={form.bookFrom} max={form.bookTo || undefined} onChange={set('bookFrom')} error={errors.bookFrom} disabled={disabled} className="w-full sm:w-40" />
                <Input label={t('promotions.form.to')} name="promotion-book-to" type="date" value={form.bookTo} min={form.bookFrom || undefined} onChange={set('bookTo')} error={errors.bookTo} disabled={disabled} className="w-full sm:w-40" />
              </div>
            </fieldset>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-semibold text-ink">{t('promotions.form.stayPeriod')}</legend>
              <div className="flex flex-wrap gap-2">
                <Input label={t('promotions.form.firstNight')} name="promotion-stay-from" type="date" value={form.stayFrom} max={form.stayTo || undefined} onChange={set('stayFrom')} error={errors.stayFrom} disabled={disabled} className="w-full sm:w-40" />
                <Input label={t('promotions.form.lastNight')} name="promotion-stay-to" type="date" value={form.stayTo} min={form.stayFrom || undefined} onChange={set('stayTo')} error={errors.stayTo} disabled={disabled} className="w-full sm:w-40" />
              </div>
            </fieldset>
          </div>
          <div className="flex flex-wrap gap-3">
            <Input label={t('promotions.form.minNights')} name="promotion-min-nights" type="number" inputMode="numeric" min={1} value={form.minNights} onChange={set('minNights')} error={errors.minNights} disabled={disabled} className="w-32" />
            <Input label={t('promotions.form.maxNights')} name="promotion-max-nights" type="number" inputMode="numeric" min={1} value={form.maxNights} onChange={set('maxNights')} error={errors.maxNights} disabled={disabled} className="w-32" />
            <Input label={t('promotions.form.minLead')} name="promotion-min-lead" type="number" inputMode="numeric" min={0} max={MAX_LEAD_DAYS} value={form.minLeadDays} onChange={set('minLeadDays')} error={errors.minLeadDays} disabled={disabled} className="w-full sm:w-64" />
            <Input label={t('promotions.form.maxLead')} name="promotion-max-lead" type="number" inputMode="numeric" min={0} max={MAX_LEAD_DAYS} value={form.maxLeadDays} onChange={set('maxLeadDays')} error={errors.maxLeadDays} disabled={disabled} className="w-full sm:w-64" />
          </div>
          <MultiChips label={t('promotions.form.roomTypes')} allLabel={t('promotions.form.allRoomTypes')} options={roomTypeOptions} values={form.roomTypeIds} onChange={(values) => setValue('roomTypeIds', values)} disabled={disabled} error={errors.roomTypeIds} />
          <MultiChips
            label={t('promotions.form.boards')}
            allLabel={t('promotions.form.allBoards')}
            options={BOARD_TYPES.map((board) => ({ value: board, label: context.boardLabel(board) }))}
            values={form.boardTypes}
            onChange={(values) => setValue('boardTypes', values)}
            disabled={disabled}
            error={errors.boardTypes}
          />
          <MultiChips
            label={t('promotions.form.sources')}
            options={PROMOTION_SOURCES.map((source) => ({ value: source, label: t(`reservations.source.${source}`) }))}
            values={form.sources}
            onChange={(values) => setValue('sources', values)}
            disabled={disabled}
            error={errors.sources}
          />
          {form.sources.includes('OTA') && <p className="text-xs text-warning-ink">{t('promotions.form.otaWarning')}</p>}
        </Section>
      </div>

      <aside className="flex flex-col gap-4 xl:sticky xl:top-28 xl:self-start">
        <Card>
          <section aria-label={t('promotions.form.rule')} className="flex flex-col gap-2 p-1">
            <h2 className="text-base font-bold text-ink">{t('promotions.form.rule')}</h2>
            <p className="text-lg font-bold text-success-ink">{rule.headline}</p>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink-soft">
              {rule.conditions.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {promotion?.status === 'ACTIVE' && !readOnly && (
              <Alert tone="info" title={t('promotions.form.liveTitle')}>
                {t('promotions.form.liveBody')}
              </Alert>
            )}
          </section>
        </Card>
        {!readOnly && (
          <div className="flex gap-2">
            {onCancel && (
              <Button type="button" variant="outline" onClick={onCancel} disabled={busy} className="flex-1">
                {t('common.cancel')}
              </Button>
            )}
            <Button type="submit" icon="check" disabled={busy} className="flex-1">
              {busy ? t('common.saving') : promotion ? t('promotions.form.saveChanges') : t('promotions.form.saveDraft')}
            </Button>
          </div>
        )}
      </aside>
    </form>
  );
}
