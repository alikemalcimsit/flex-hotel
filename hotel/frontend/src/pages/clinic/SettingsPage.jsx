import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_SLOT_MINUTES, clinicSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { clinicKeys, formatDay, formatStamp } from '../../lib/clinic.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ClinicGuard, QueryState, Section } from './ClinicShared.jsx';

const comma = (value) => String(value ?? '').replace('.', ',');
const dot = (value) => String(value ?? '').trim().replace(',', '.');

/** Sunucudaki ayar → form. */
const formOf = (settings) => ({
  slotMinutes: String(settings.slotMinutes),
  dayStart: settings.dayStart,
  dayEnd: settings.dayEnd === '24:00' ? '23:59' : settings.dayEnd,
  reminderHours: String(settings.reminderHours),
  noShowGraceMinutes: String(settings.noShowGraceMinutes),
  noShowFee: comma(settings.noShowFee),
  depositPct: comma(settings.depositPct),
  quoteValidDays: String(settings.quoteValidDays),
  retentionYears: String(settings.retentionYears),
  consentNoticeText: settings.consentNoticeText,
  consentExplicitText: settings.consentExplicitText,
});

/**
 * Klinik ayarı (modül 68; klinik yönetimi): takvim adımı ve saatleri, hatırlatma, gelmedi süresi ve bedeli, depozito ve teklif
 * geçerliliği, KVKK metinleri (değişince sürüm artar; hastalardan yeni onay istenir), klinik verinin saklama süresi ve süresi
 * dolan verinin imhası.
 */
export function ClinicSettingsPage() {
  const can = useCan();
  const canManage = can(PERMISSIONS.CLINIC_MANAGE);
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const settings = useQuery({ queryKey: clinicKeys.settings(), queryFn: () => api('/clinic/settings') });
  const retention = useQuery({ queryKey: clinicKeys.retention(), queryFn: () => api('/clinic/retention'), enabled: canManage });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [confirmPurge, setConfirmPurge] = useState(false);
  useEffect(() => {
    if (settings.data && !form) setForm(formOf(settings.data));
  }, [settings.data, form]);
  const save = useMutation({
    mutationFn: (body) => apiPut('/clinic/settings', body),
    onSuccess: (saved) => {
      const bumped = saved.consentVersion !== settings.data.consentVersion;
      queryClient.setQueryData(clinicKeys.settings(), saved);
      setForm(formOf(saved));
      toastSuccess(bumped ? `Kaydedildi; KVKK metni sürüm ${saved.consentVersion} — hastalardan yeni onay alınmalı` : 'Klinik ayarı kaydedildi');
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });
  const purge = useMutation({
    mutationFn: () => apiPost('/clinic/retention/purge', {}),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: clinicKeys.retention() });
      toastSuccess(`${result.purged} hastanın klinik verisi imha edildi`);
      setConfirmPurge(false);
    },
    onError: (error) => toastError(error.message),
  });
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  function submit(event) {
    event.preventDefault();
    const body = {
      ...form,
      expectedUpdatedAt: settings.data.updatedAt,
      slotMinutes: Number(form.slotMinutes),
      reminderHours: Number(form.reminderHours),
      noShowGraceMinutes: Number(form.noShowGraceMinutes),
      noShowFee: dot(form.noShowFee) || '0',
      depositPct: dot(form.depositPct) || '0',
      quoteValidDays: Number(form.quoteValidDays),
      retentionYears: Number(form.retentionYears),
    };
    const checked = validateWith(clinicSettingsSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    return save.mutate(body);
  }
  const pending = QueryState({ query: settings, label: 'Ayar yükleniyor…', errorTitle: 'Ayar alınamadı' });
  return (
    <ClinicGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title="Klinik ayarı" description="Takvim, hatırlatma, gelmedi, depozito, KVKK metinleri ve klinik verinin saklama süresi." />
        {pending ?? (!form ? null : (
          <form onSubmit={submit} noValidate className="flex max-w-4xl flex-col gap-6">
            <Section title="Takvim ve randevu">
              <fieldset className="grid gap-4 sm:grid-cols-3" disabled={!canManage}>
                <Select label="Takvim adımı (dakika)" value={form.slotMinutes} onChange={(event) => set('slotMinutes', event.target.value)} options={CLINIC_SLOT_MINUTES.map((value) => ({ value: String(value), label: `${value} dk` }))} error={errors.slotMinutes} />
                <Input label="Takvim başlangıcı" type="time" value={form.dayStart} onChange={(event) => set('dayStart', event.target.value)} error={errors.dayStart} />
                <Input label="Takvim bitişi" type="time" value={form.dayEnd} onChange={(event) => set('dayEnd', event.target.value)} error={errors.dayEnd} />
                <Input label="Hatırlatma (saat önce; 0 = yok)" inputMode="numeric" value={form.reminderHours} onChange={(event) => set('reminderHours', event.target.value)} error={errors.reminderHours} />
                <Input label="Gelmedi için bekleme (dk; 0 = elle)" inputMode="numeric" value={form.noShowGraceMinutes} onChange={(event) => set('noShowGraceMinutes', event.target.value)} error={errors.noShowGraceMinutes} />
                <Input label={`Gelmedi bedeli (${hotel.data?.currency ?? ''}; 0 = yok)`} inputMode="decimal" value={form.noShowFee} onChange={(event) => set('noShowFee', event.target.value)} error={errors.noShowFee} />
              </fieldset>
            </Section>
            <Section title="Tedavi planı">
              <fieldset className="grid gap-4 sm:grid-cols-3" disabled={!canManage}>
                <Input label="Varsayılan depozito %" inputMode="decimal" value={form.depositPct} onChange={(event) => set('depositPct', event.target.value)} error={errors.depositPct} />
                <Input label="Teklif geçerliliği (gün)" inputMode="numeric" value={form.quoteValidDays} onChange={(event) => set('quoteValidDays', event.target.value)} error={errors.quoteValidDays} />
              </fieldset>
            </Section>
            <Section title={`KVKK metinleri (sürüm ${settings.data.consentVersion})`}>
              <Alert tone="info" title="Metin değişirse sürüm artar">Hastaların önceki sürümde verdiği onay klinik veri yazmaya yetmez; yeni sürüm için onay alınır. Metni hukuk danışmanınızla hazırlayın.</Alert>
              <fieldset className="flex flex-col gap-4" disabled={!canManage}>
                <Textarea label="Aydınlatma metni" rows={6} value={form.consentNoticeText} onChange={(event) => set('consentNoticeText', event.target.value)} error={errors.consentNoticeText} />
                <Textarea label="Açık rıza metni (sağlık verisi)" rows={4} value={form.consentExplicitText} onChange={(event) => set('consentExplicitText', event.target.value)} error={errors.consentExplicitText} />
              </fieldset>
            </Section>
            <Section title="Saklama süresi">
              <fieldset className="grid gap-4 sm:grid-cols-3" disabled={!canManage}>
                <Input label="Klinik veri saklama (yıl, son işlemden)" inputMode="numeric" value={form.retentionYears} onChange={(event) => set('retentionYears', event.target.value)} error={errors.retentionYears} />
              </fieldset>
              {canManage && retention.data && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-item bg-surface-muted px-3 py-2 text-sm">
                  <span>{retention.data.length ? `${retention.data.length} hastanın klinik verisinin saklama süresi doldu (ilk: ${retention.data[0].fileNo}, ${formatDay(retention.data[0].retentionUntil)}).` : 'Saklama süresi dolan klinik veri yok.'}</span>
                  {retention.data.length > 0 && <Button type="button" size="sm" variant="danger" onClick={() => setConfirmPurge(true)}>Süresi dolanları imha et</Button>}
                </div>
              )}
              <p className="text-xs text-ink-muted">İmha: şifreli klinik bilgi ve not içerikleri silinir; kimlik, randevu, folyo ve fatura (yasal muhasebe kaydı) kalır. Geri alınamaz; erişim izine yazılır.</p>
            </Section>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-ink-muted">{settings.data.isDefault ? 'Henüz kaydedilmedi — varsayılanlar geçerli.' : `Son değişiklik ${formatStamp(settings.data.updatedAt, hotel.data?.timezone)}${settings.data.updatedBy ? ` · ${settings.data.updatedBy}` : ''}`}</span>
              {canManage ? <Button type="submit" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button> : <span className="text-xs text-ink-muted">Ayarı klinik yönetimi değiştirir.</span>}
            </div>
          </form>
        ))}
      </div>
      <ConfirmDialog
        open={confirmPurge}
        title="Klinik veriyi imha et"
        message="Saklama süresi dolan hastaların şifreli klinik bilgisi ve muayene notları kalıcı olarak silinecek. Geri alınamaz."
        confirmLabel="İmha et"
        onConfirm={() => purge.mutate()}
        onClose={() => setConfirmPurge(false)}
        isPending={purge.isPending}
        error={purge.error}
      />
    </ClinicGuard>
  );
}
