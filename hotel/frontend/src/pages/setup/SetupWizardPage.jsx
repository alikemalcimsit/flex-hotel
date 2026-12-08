import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SETUP_STEPS, SETUP_STEP_SCHEMAS, setupOpensRooms, setupTemplate } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { defaultSetupYear, defaultsFor, hydrateForm, stepPayload, suggestedModulesFor } from '../../lib/setupForm.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { validateWith } from '../../lib/validate.js';
import { useAuthStore } from '../../store/auth.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { SetupDone } from './SetupDone.jsx';
import { SetupHotelStep } from './SetupHotelStep.jsx';
import { SetupModulesStep } from './SetupModulesStep.jsx';
import { SetupRoomsStep } from './SetupRoomsStep.jsx';
import { SetupSeasonsStep } from './SetupSeasonsStep.jsx';
import { SetupSummaryStep } from './SetupSummaryStep.jsx';
import { SetupTypeStep } from './SetupTypeStep.jsx';
import { SetupUsersStep } from './SetupUsersStep.jsx';

export const setupKeys = Object.freeze({ state: ['setup', 'state'] });

/** Kaydedilmiş en son adımdan sonraki adım (hiç tür seçilmediyse ilki). */
function resumeStep(session) {
  if (!session.draft.TYPE) return 0;
  return Math.min(SETUP_STEPS.indexOf(session.step) + 1, SETUP_STEPS.length - 1);
}

/**
 * İlk kurulum sihirbazı (modül 105): tür → bilgiler → odalar → sezonlar → modüller → özet. Her adım sunucuya kaydedilir;
 * sayfa yenilense ya da kapatılsa kaldığı yerden sürer. Kurulum yalnız boş tesiste çalışır.
 */
export function SetupWizardPage() {
  const t = useT();
  const navigate = useNavigate();
  const state = useQuery({ queryKey: setupKeys.state, queryFn: () => api('/setup') });
  // Sonuç sayfa düzeyinde tutulur: kurulumdan sonra durum yenilenince ("tesis kurulu") sonuç kartı kaybolmasın.
  const [done, setDone] = useState(null);

  let body;
  if (done) body = <SetupDone result={done} onNavigate={navigate} />;
  else if (state.isPending) body = <Spinner label={t('setup.page.loading')} className="py-16" />;
  else if (state.isError) {
    body = (
      <Alert tone="danger" title={t('setup.page.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => state.refetch()}>{t('common.retry')}</Button>}>
        {state.error.message}
      </Alert>
    );
  } else if (state.data.session) body = <Wizard session={state.data.session} existing={state.data.hotel} onDone={setDone} />;
  else if (!state.data.isEmpty) body = <NotEmpty />;
  else body = <Start />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('setup.page.title')} description={t('setup.page.description')} />
      {body}
    </div>
  );
}

function NotEmpty() {
  const t = useT();
  return (
    <Card title={t('setup.notEmpty.title')}>
      <p className="mb-4 text-sm text-ink-soft">{t('setup.notEmpty.body')}</p>
      <Link to="/ayarlar" className="text-sm font-semibold text-ink underline">{t('setup.notEmpty.settings')}</Link>
    </Card>
  );
}

function Start() {
  const t = useT();
  const queryClient = useQueryClient();
  const start = useMutation({
    mutationFn: () => apiPost('/setup/sessions'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: setupKeys.state }),
    onError: (error) => toastError(error.message),
  });
  return (
    <Card title={t('setup.start.title')}>
      <p className="mb-4 text-sm text-ink-soft">{t('setup.start.body')}</p>
      <Button icon="arrowRight" onClick={() => start.mutate()} disabled={start.isPending}>{start.isPending ? t('setup.start.starting') : t('setup.start.button')}</Button>
    </Card>
  );
}

/** @param {{ session: { id: string, step: string, draft: Record<string, any>, updatedAt: string }, existing: Record<string, any> | null, onDone: (result: any) => void }} props */
function Wizard({ session, existing, onDone }) {
  const t = useT();
  const queryClient = useQueryClient();
  const canManageUsers = useCan()(PERMISSIONS.USERS_MANAGE);
  const licensedModules = useAuthStore((auth) => auth.modules);
  const licensed = Array.isArray(licensedModules) ? licensedModules : null;
  const year = useMemo(() => defaultSetupYear(), []);

  const [templateKey, setTemplateKey] = useState(session.draft.TYPE?.templateKey ?? null);
  const savedKey = session.draft.TYPE?.templateKey ?? null;
  const [form, setForm] = useState(() => hydrateForm(setupTemplate(savedKey) ?? setupTemplate('BOUTIQUE'), session.draft, year, existing));
  const [stepIndex, setStepIndex] = useState(() => resumeStep(session));
  const [errors, setErrors] = useState({});

  const step = SETUP_STEPS[stepIndex];
  const template = setupTemplate(templateKey);
  const missing = ['TYPE', 'HOTEL', 'ROOMS'].filter((name) => !session.draft[name]);

  // Adım değişince önceki adımın alan hataları kalmasın.
  useEffect(() => {
    setErrors({});
  }, [stepIndex]);

  const patchForm = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const patchHotel = (key, value) => {
    patchForm('HOTEL', { ...form.HOTEL, [key]: value });
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  };

  const save = useMutation({
    mutationFn: ({ name, payload }) => apiPut(`/setup/sessions/${session.id}/steps/${name}`, { data: payload, expectedUpdatedAt: session.updatedAt }),
    onSuccess: (saved, { name }) => {
      queryClient.setQueryData(setupKeys.state, (current) => ({ ...current, session: saved }));
      if (name === 'TYPE') {
        const picked = setupTemplate(templateKey);
        if (picked && picked.key !== savedKey) setForm((current) => ({ ...defaultsFor(picked, year, existing), HOTEL: { ...defaultsFor(picked, year, existing).HOTEL, ...current.HOTEL, checkInTime: picked.checkInTime, checkOutTime: picked.checkOutTime } }));
      }
      setStepIndex((index) => Math.min(index + 1, SETUP_STEPS.length - 1));
    },
    onError: (error) => {
      if (Object.keys(error.fields ?? {}).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  const complete = useMutation({
    mutationFn: () => apiPost(`/setup/sessions/${session.id}/complete`),
    onSuccess: (result) => {
      onDone(result);
      queryClient.invalidateQueries();
      toastSuccess(t('setup.done.title'));
    },
    onError: (error) => toastError(error.message),
  });

  const cancel = useMutation({
    mutationFn: () => apiPost(`/setup/sessions/${session.id}/cancel`),
    onSuccess: () => {
      toastSuccess(t('setup.cancelled'));
      queryClient.invalidateQueries({ queryKey: setupKeys.state });
    },
    onError: (error) => toastError(error.message),
  });

  const busy = save.isPending || complete.isPending || cancel.isPending;

  function next() {
    if (step === 'TYPE' && !templateKey) {
      setErrors({ templateKey: t('setup.type.legend') });
      return;
    }
    const payload = stepPayload(step, form, templateKey);
    const checked = validateWith(SETUP_STEP_SCHEMAS[step], payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    save.mutate({ name: step, payload });
  }

  return (
    <Card>
      <ol className="mb-6 flex flex-wrap gap-2 text-xs font-semibold" aria-label={t('setup.steps')}>
        {SETUP_STEPS.map((name, index) => (
          <li key={name} aria-current={index === stepIndex ? 'step' : undefined} className={`flex-1 rounded-full px-3 py-1 text-center ${index === stepIndex ? 'bg-ink text-white' : index < stepIndex ? 'bg-success-soft text-success-ink' : 'bg-surface-muted text-ink-muted'}`}>
            {index + 1}. {t(`setup.step.${name}`)}
          </li>
        ))}
      </ol>

      {step === 'TYPE' && <SetupTypeStep value={templateKey} savedKey={savedKey} error={errors.templateKey} disabled={busy} onChange={setTemplateKey} />}
      {step === 'HOTEL' && <SetupHotelStep values={form.HOTEL} errors={errors} disabled={busy} onChange={patchHotel} />}
      {step === 'ROOMS' && <SetupRoomsStep value={form.ROOMS} ownRooms={template && !setupOpensRooms(template.vertical) ? template.vertical : null} errors={errors} disabled={busy} onChange={(value) => patchForm('ROOMS', value)} />}
      {step === 'SEASONS' && <SetupSeasonsStep value={form.SEASONS} errors={errors} disabled={busy} onChange={(value) => patchForm('SEASONS', value)} />}
      {step === 'USERS' && <SetupUsersStep value={form.USERS} errors={errors} canManage={canManageUsers} disabled={busy} onChange={(value) => patchForm('USERS', value)} />}
      {step === 'MODULES' && template && (
        <SetupModulesStep
          vertical={template.vertical}
          selected={form.MODULES.modules}
          recommended={suggestedModulesFor(template, licensed)}
          licensed={licensed}
          error={errors.modules}
          disabled={busy}
          onChange={(modules) => patchForm('MODULES', { modules })}
        />
      )}
      {step === 'SUMMARY' && <SetupSummaryStep templateKey={templateKey} form={form} saved={session.draft} missing={missing} />}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-black/10 pt-5">
        <div className="flex gap-3">
          {stepIndex > 0 && <Button variant="outline" icon="arrowLeft" onClick={() => setStepIndex((index) => index - 1)} disabled={busy}>{t('setup.back')}</Button>}
          <Button variant="ghost" onClick={() => cancel.mutate()} disabled={busy}>{t('setup.cancelSession')}</Button>
        </div>
        {step === 'SUMMARY' ? (
          <Button icon="check" onClick={() => complete.mutate()} disabled={busy || missing.length > 0}>{complete.isPending ? t('setup.summary.completing') : t('setup.summary.complete')}</Button>
        ) : (
          <Button icon="arrowRight" onClick={next} disabled={busy}>{save.isPending ? t('setup.saving') : t('setup.next')}</Button>
        )}
      </div>
    </Card>
  );
}

