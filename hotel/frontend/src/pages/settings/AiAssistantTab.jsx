import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AI_RESERVATION_STATUSES,
  aiSettingsSchema,
  MAX_HOTEL_INFO_LENGTH,
  MAX_REPLIES_PER_CONVERSATION_DAY,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Card, Checkbox, Input, Select, Textarea } from '@hotelos/ui';
import { FormActions } from '../../components/FormActions.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { aiKeys } from '../../lib/concierge.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { AiUsageCard } from './AiUsageCard.jsx';


const EMPTY_PRICE = Object.freeze({ input: '', cachedInput: '', output: '' });

/** @param {object} settings sunucudaki ayar */
function formFrom(settings) {
  return {
    enabled: settings.enabled,
    routerModel: settings.routerModel,
    conciergeModel: settings.conciergeModel,
    prices: settings.prices ?? {},
    dailyBudgetUsd: settings.dailyBudgetUsd === '0' ? '' : settings.dailyBudgetUsd,
    reservationStatus: settings.reservationStatus,
    hotelInfo: settings.hotelInfo ?? '',
    maxRepliesPerConversationDay: String(settings.maxRepliesPerConversationDay),
  };
}

/** Formdaki model adları (boşlar ve tekrar hariç) — fiyatı istenen modeller. */
const modelsOf = (form) => [...new Set([form.routerModel.trim(), form.conciergeModel.trim()].filter(Boolean))];

/**
 * AI asistanı (modül 8): WhatsApp ve web chat'te misafirle konuşup rezervasyon
 * alan asistanın ayarı.
 *
 * - Model **anahtarı** ekrana girilmez: sunucunun ortam dosyasında durur;
 *   ekran yalnızca "tanımlı mı" bilgisini gösterir.
 * - Maliyet kodda değil ayarda: modelin fiyatı (1M token başına USD) buradan
 *   girilir; sağlayıcı fiyat değiştirince kod değişmez. Fiyatı girilmemiş
 *   modelle çağrı yapılmaz.
 * - Günlük bütçe dolunca AI yeni mesaja cevap vermez; konuşmalar personele
 *   düşer ve yönetime zil uyarısı gider.
 */
export function AiAssistantTab() {
  const t = useT();
  const statusOptions = AI_RESERVATION_STATUSES.map((value) => ({ value, label: t(`settings.aiReservationStatus.${value}`) }));
  const queryClient = useQueryClient();
  const can = useCan();
  const canManage = can(PERMISSIONS.SETTINGS_MANAGE);
  const query = useQuery({ queryKey: aiKeys.settings, queryFn: () => api('/ai/settings') });
  const settings = query.data;
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!settings) return;
    setForm(formFrom(settings));
    setErrors({});
  }, [settings]);

  const mutation = useMutation({
    mutationFn: (values) => apiPut('/ai/settings', values),
    onSuccess: (saved) => {
      queryClient.setQueryData(aiKeys.settings, saved);
      queryClient.invalidateQueries({ queryKey: aiKeys.usageAll });
      toastSuccess(saved.enabled ? t('settings.ai.savedOn') : t('settings.ai.savedOff'));
    },
    onError: (error) => {
      toastError(error.message);
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: aiKeys.settings });
    },
  });

  if (!settings || !form) return <QueryFallback query={query} errorTitle={t('settings.ai.loadFailed')} />;

  const models = modelsOf(form);
  const setField = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };
  const setPrice = (model, key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({
      ...current,
      prices: { ...current.prices, [model]: { ...EMPTY_PRICE, ...current.prices[model], [key]: value } },
    }));
    setErrors((current) => ({ ...current, [`prices.${model}`]: undefined, [`prices.${model}.${key}`]: undefined }));
  };

  function handleSubmit(event) {
    event.preventDefault();
    const payload = {
      ...form,
      routerModel: form.routerModel.trim(),
      conciergeModel: form.conciergeModel.trim(),
      // Yalnızca seçili modellerin fiyatı gider (eski modelin fiyatı birikmesin).
      prices: Object.fromEntries(models.filter((model) => form.prices[model]).map((model) => [model, form.prices[model]])),
      dailyBudgetUsd: form.dailyBudgetUsd || '0',
      expectedUpdatedAt: settings.updatedAt,
    };
    const result = validateWith(aiSettingsSchema, payload);
    if (!result.ok) {
      setErrors(result.errors);
      toastError(t('settings.ai.formErrors'));
      return;
    }
    setErrors({});
    mutation.mutate(payload);
  }

  const status = !settings.keyConfigured
    ? { tone: 'neutral', label: t('settings.ai.statusNoKey') }
    : !settings.agentRunning
      ? { tone: 'warning', label: t('settings.ai.statusNotRunning') }
      : !settings.agentsEnabled
        ? { tone: 'warning', label: t('settings.ai.statusAgentsOff') }
        : settings.enabled
          ? { tone: 'success', label: t('settings.common.on') }
          : { tone: 'neutral', label: t('settings.common.off') };

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      {!settings.keyConfigured && (
        <Alert tone="warning" title={t('settings.ai.noKeyTitle')}>
          {t('settings.ai.noKeyBefore')}
          <code className="mx-1 rounded bg-black/[0.06] px-1">OPENAI_API_KEY</code>
          {t('settings.ai.noKeyAfter')}
        </Alert>
      )}
      {settings.keyConfigured && !settings.agentRunning && (
        <Alert tone="warning" title={t('settings.ai.notRunningTitle')}>
          {t('settings.ai.notRunningBody')}
        </Alert>
      )}
      {settings.agentsEnabled === false && (
        <Alert tone="warning" title={t('settings.ai.agentsOffTitle')}>
          {t('settings.ai.agentsOffBody')}
        </Alert>
      )}
      {!canManage && (
        <Alert tone="info">{t('settings.ai.readOnly')}</Alert>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <fieldset disabled={!canManage || mutation.isPending} className="flex flex-col gap-6">
          <Card
            title={t('settings.ai.title')}
            description={t('settings.ai.description')}
            actions={<Badge tone={status.tone}>{status.label}</Badge>}
          >
            <div className="flex flex-col gap-5">
              <Checkbox
                id="ai-enabled"
                label={t('settings.ai.enabled')}
                hint={t('settings.ai.enabledHint')}
                checked={form.enabled}
                onChange={setField('enabled')}
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <Input
                  label={t('settings.ai.routerModel')}
                  name="routerModel"
                  autoComplete="off"
                  placeholder={t('settings.ai.modelPlaceholder')}
                  value={form.routerModel}
                  error={errors.routerModel}
                  onChange={setField('routerModel')}
                />
                <Input
                  label={t('settings.ai.conciergeModel')}
                  name="conciergeModel"
                  autoComplete="off"
                  placeholder={t('settings.ai.modelPlaceholder')}
                  value={form.conciergeModel}
                  error={errors.conciergeModel}
                  onChange={setField('conciergeModel')}
                />
              </div>
              <p className="text-xs text-ink-muted">
                {t('settings.ai.modelsHint')}
              </p>
            </div>
          </Card>

          <Card
            title={t('settings.ai.pricesTitle')}
            description={t('settings.ai.pricesDescription')}
          >
            {models.length === 0 ? (
              <p className="text-sm text-ink-muted">{t('settings.ai.noModels')}</p>
            ) : (
              <div className="flex flex-col gap-5">
                {models.map((model) => {
                  const price = { ...EMPTY_PRICE, ...form.prices[model] };
                  const groupError = errors[`prices.${model}`];
                  return (
                    <fieldset key={model} className="flex flex-col gap-3">
                      <legend className="mb-1 text-sm font-bold text-ink">{model}</legend>
                      <div className="grid gap-5 sm:grid-cols-3">
                        <Input
                          label={t('settings.ai.priceInput')}
                          name={`price-${model}-input`}
                          inputMode="decimal"
                          placeholder="0.40"
                          value={price.input}
                          error={errors[`prices.${model}.input`]}
                          onChange={setPrice(model, 'input')}
                        />
                        <Input
                          label={t('settings.ai.priceCached')}
                          name={`price-${model}-cached`}
                          inputMode="decimal"
                          placeholder="0.10"
                          value={price.cachedInput}
                          error={errors[`prices.${model}.cachedInput`]}
                          onChange={setPrice(model, 'cachedInput')}
                        />
                        <Input
                          label={t('settings.ai.priceOutput')}
                          name={`price-${model}-output`}
                          inputMode="decimal"
                          placeholder="1.60"
                          value={price.output}
                          error={errors[`prices.${model}.output`]}
                          onChange={setPrice(model, 'output')}
                        />
                      </div>
                      {groupError && (
                        <p role="alert" className="text-xs font-semibold text-sec-strong">
                          {groupError}
                        </p>
                      )}
                    </fieldset>
                  );
                })}
              </div>
            )}
          </Card>

          <Card title={t('settings.ai.limitsTitle')} description={t('settings.ai.limitsDescription')}>
            <div className="grid gap-5 sm:grid-cols-3">
              <Input
                label={t('settings.ai.dailyBudget')}
                name="dailyBudgetUsd"
                inputMode="decimal"
                placeholder="5.00"
                value={form.dailyBudgetUsd}
                error={errors.dailyBudgetUsd}
                onChange={setField('dailyBudgetUsd')}
              />
              <Input
                label={t('settings.ai.maxReplies')}
                name="maxRepliesPerConversationDay"
                type="number"
                min="1"
                max={MAX_REPLIES_PER_CONVERSATION_DAY}
                value={form.maxRepliesPerConversationDay}
                error={errors.maxRepliesPerConversationDay}
                onChange={setField('maxRepliesPerConversationDay')}
              />
              <Select
                label={t('settings.ai.reservationStatus')}
                name="reservationStatus"
                value={form.reservationStatus}
                options={statusOptions}
                error={errors.reservationStatus}
                onChange={setField('reservationStatus')}
              />
            </div>
            <Alert tone="info" className="mt-5">
              {form.reservationStatus === 'PENDING' ? t('settings.ai.pendingInfo') : t('settings.ai.confirmedInfo')}{' '}
              {t('settings.ai.limitInfo')}
            </Alert>
          </Card>

          <Card
            title={t('settings.ai.infoTitle')}
            description={t('settings.ai.infoDescription')}
          >
            <Textarea
              label={t('settings.ai.hotelInfo')}
              name="hotelInfo"
              rows={8}
              maxLength={MAX_HOTEL_INFO_LENGTH}
              placeholder={t('settings.ai.hotelInfoPlaceholder')}
              value={form.hotelInfo}
              error={errors.hotelInfo}
              onChange={setField('hotelInfo')}
            />
            <p className="mt-2 text-right text-xs text-ink-muted">
              {form.hotelInfo.length} / {MAX_HOTEL_INFO_LENGTH}
            </p>
          </Card>
        </fieldset>

        {canManage && <FormActions isPending={mutation.isPending} updatedAt={settings.updatedAt ?? undefined} />}
      </form>

      <AiUsageCard />
    </div>
  );
}
