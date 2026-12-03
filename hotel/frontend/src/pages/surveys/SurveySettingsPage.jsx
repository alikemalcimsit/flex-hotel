import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SURVEY_SETTING_LIMITS, surveySettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Checkbox, Input, Spinner } from '@hotelos/ui';
import { useT } from '../../i18n/index.jsx';
import { api, apiPut } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { surveyKeys } from '../../lib/surveys.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const NUMBERS = Object.freeze(['postStayDelayDays', 'postStaySendHour', 'midStaySendHour', 'midStayMinNights', 'minDaysBetweenSurveys', 'linkValidDays', 'lowNpsThreshold', 'lowRatingThreshold']);

/** @param {any} data */
const toForm = (data) => ({
  postStayEnabled: data.postStayEnabled,
  midStayEnabled: data.midStayEnabled,
  ...Object.fromEntries(NUMBERS.map((key) => [key, String(data[key])])),
  googleReviewUrl: data.googleReviewUrl ?? '',
  tripadvisorReviewUrl: data.tripadvisorReviewUrl ?? '',
});

/** Alanın altında açıklama. @param {{ hint?: string } & Record<string, any>} props */
function HintedInput({ hint, ...props }) {
  return (
    <div className="flex flex-col gap-1">
      <Input {...props} />
      {hint && <p className="text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

/**
 * Anket ayarları (modül 55): iki anketin açık / kapalı ve gönderim zamanı, aynı misafire sıklık, bağlantının süresi,
 * düşük puan eşikleri (takip açar), yorum bağlantıları. Bağlantının tabanı misafir portalı ayarındaki adres; bildirim
 * kanalı ve AI durumu burada uyarı olarak görünür.
 */
export function SurveySettingsPage() {
  const t = useT();
  const canSetup = useCan()(PERMISSIONS.SURVEYS_SETUP);
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: surveyKeys.settings, queryFn: () => api('/surveys/settings') });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (query.data && !form) setForm(toForm(query.data));
  }, [query.data, form]);
  const save = useMutation({
    mutationFn: (body) => apiPut('/surveys/settings', body),
    onSuccess: (data) => {
      queryClient.setQueryData(surveyKeys.settings, data);
      setForm(toForm(data));
      toastSuccess(t('surveys.settings.saved'));
    },
    onError: (error) => {
      toastError(error.message);
      if (error.code === 'STALE_WRITE') {
        setForm(null);
        queryClient.invalidateQueries({ queryKey: surveyKeys.settings });
      }
    },
  });

  if (query.isPending || (!form && !query.isError)) return <Spinner label={t('surveys.settings.loading')} className="py-10" />;
  if (query.isError) {
    return (
      <Alert tone="danger" action={<Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>{t('surveys.retry')}</Button>}>
        {query.error.message}
      </Alert>
    );
  }
  const data = query.data;
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const limit = (key) => `${SURVEY_SETTING_LIMITS[key].min}–${SURVEY_SETTING_LIMITS[key].max}`;
  const field = (key, label, hint) => <HintedInput label={label} inputMode="numeric" value={form[key]} onChange={set(key)} error={errors[key]} hint={hint ?? limit(key)} disabled={!canSetup} />;
  const submit = (event) => {
    event.preventDefault();
    const body = { ...form, expectedUpdatedAt: data.updatedAt };
    const result = validateWith(surveySettingsSchema, body);
    setErrors(result.ok ? {} : result.errors);
    if (result.ok) save.mutate(body);
  };
  const enabled = form.postStayEnabled || form.midStayEnabled;

  return (
    <form className="flex flex-col gap-5" onSubmit={submit} noValidate>
      {enabled && !data.publicBaseUrl && (
        <Alert tone="warning" title={t('surveys.settings.noUrlTitle')}>
          {t('surveys.settings.noUrlBody')}{' '}
          <Link to="/on-buro/online-check-in/ayarlar" className="font-semibold hover:underline">
            {t('surveys.settings.portalSettings')}
          </Link>
        </Alert>
      )}
      {enabled && !data.channelsEnabled && <Alert tone="warning">{t('surveys.settings.noChannel')}</Alert>}
      {!data.ai.available && <Alert tone="info">{t('surveys.settings.aiOff', { reason: data.ai.reason })}</Alert>}

      <Card title={t('surveys.settings.postStayTitle')} description={t('surveys.settings.postStayDescription')}>
        <div className="flex flex-col gap-4">
          <Checkbox label={t('surveys.settings.postStayEnabled')} checked={form.postStayEnabled} onChange={set('postStayEnabled')} disabled={!canSetup} />
          <div className="grid gap-4 sm:grid-cols-2">
            {field('postStayDelayDays', t('surveys.settings.delayDays'), t('surveys.settings.delayDaysHint', { range: limit('postStayDelayDays') }))}
            {field('postStaySendHour', t('surveys.settings.sendHour'), `${limit('postStaySendHour')}`)}
          </div>
        </div>
      </Card>

      <Card title={t('surveys.settings.midStayTitle')} description={t('surveys.settings.midStayDescription')}>
        <div className="flex flex-col gap-4">
          <Checkbox label={t('surveys.settings.midStayEnabled')} checked={form.midStayEnabled} onChange={set('midStayEnabled')} disabled={!canSetup} />
          <div className="grid gap-4 sm:grid-cols-2">
            {field('midStaySendHour', t('surveys.settings.sendHour'))}
            {field('midStayMinNights', t('surveys.settings.minNights'), t('surveys.settings.minNightsHint', { range: limit('midStayMinNights') }))}
          </div>
        </div>
      </Card>

      <Card title={t('surveys.settings.rulesTitle')} description={t('surveys.settings.rulesDescription')}>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('minDaysBetweenSurveys', t('surveys.settings.minDaysBetween'), t('surveys.settings.minDaysBetweenHint', { range: limit('minDaysBetweenSurveys') }))}
          {field('linkValidDays', t('surveys.settings.linkValidDays'))}
          {field('lowNpsThreshold', t('surveys.settings.lowNps'), t('surveys.settings.lowNpsHint', { range: limit('lowNpsThreshold') }))}
          {field('lowRatingThreshold', t('surveys.settings.lowRating'), t('surveys.settings.lowRatingHint', { range: limit('lowRatingThreshold') }))}
        </div>
      </Card>

      <Card title={t('surveys.settings.reviewLinksTitle')} description={t('surveys.settings.reviewLinksDescription')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <HintedInput label={t('surveys.settings.googleUrl')} value={form.googleReviewUrl} onChange={set('googleReviewUrl')} error={errors.googleReviewUrl} placeholder="https://g.page/r/…/review" disabled={!canSetup} />
          <HintedInput label={t('surveys.settings.tripadvisorUrl')} value={form.tripadvisorReviewUrl} onChange={set('tripadvisorReviewUrl')} error={errors.tripadvisorReviewUrl} placeholder="https://www.tripadvisor.com/…" disabled={!canSetup} />
        </div>
      </Card>

      {canSetup && (
        <div className="flex justify-end">
          <Button type="submit" icon="check" disabled={save.isPending}>
            {save.isPending ? t('common.saving') : t('surveys.settings.save')}
          </Button>
        </div>
      )}
    </form>
  );
}
