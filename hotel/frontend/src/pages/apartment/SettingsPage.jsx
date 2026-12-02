import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { APARTMENT_METER_KINDS, apartmentSettingsSchema } from '@hotelos/hotel-contracts';
import { Button, Checkbox, Input } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { apiPut, api } from '../../lib/api.js';
import { apartmentKeys, comma, formatStamp, meterKindLabel, meterUnit } from '../../lib/apartment.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { ApartmentGuard, QueryState } from './ApartmentShared.jsx';

/** Sunucudaki ayar → form (fiyatlar virgüllü metin). */
const formOf = (settings) => ({
  autoBilling: settings.autoBilling,
  meterPrices: Object.fromEntries(APARTMENT_METER_KINDS.map((kind) => [kind, comma(settings.meterPrices[kind])])),
});

/**
 * Apart ayarı (modül 64; apart yönetimi): otomatik aylık döngü ve sayaç birim fiyatları (4 ondalığa kadar). Fiyat okuma anında
 * okumaya yazılır; değişiklik yalnız sonraki okumaları etkiler.
 */
export function ApartmentSettingsPage() {
  const can = useCan();
  const canManage = can(PERMISSIONS.APARTMENT_MANAGE);
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const currency = hotel.data?.currency ?? '';
  const settings = useQuery({ queryKey: apartmentKeys.settings(), queryFn: () => api('/apartment/settings') });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (settings.data && !form) setForm(formOf(settings.data));
  }, [settings.data, form]);
  const save = useMutation({
    mutationFn: (body) => apiPut('/apartment/settings', body),
    onSuccess: (saved) => {
      queryClient.setQueryData(apartmentKeys.settings(), saved);
      setForm(formOf(saved));
      toastSuccess('Apart ayarı kaydedildi');
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  const pending = QueryState({ query: settings, label: 'Ayar yükleniyor…', errorTitle: 'Ayar alınamadı' });
  const setPrice = (kind, value) => {
    setForm((current) => ({ ...current, meterPrices: { ...current.meterPrices, [kind]: value } }));
    setErrors((current) => ({ ...current, [`meterPrices.${kind}`]: undefined }));
  };
  function submit(event) {
    event.preventDefault();
    const body = { ...form, expectedUpdatedAt: settings.data.updatedAt };
    const checked = validateWith(apartmentSettingsSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(body);
  }

  return (
    <ApartmentGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title="Apart ayarı" description="Aylık kira döngüsünün kendiliğinden çalışması ve sayaç birim fiyatları." />
        {pending ?? (!form ? null : (
          <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-6 rounded-card bg-surface p-6 shadow-card">
            <fieldset className="flex flex-col gap-2" disabled={!canManage}>
              <legend className="mb-3 text-sm font-bold text-ink">Aylık döngü</legend>
              <Checkbox id="apartment-auto-billing" label="Otomatik aylık döngü (30 dakikada bir)" checked={form.autoBilling} onChange={(event) => setForm((current) => ({ ...current, autoBilling: event.target.checked }))} />
              <p className="text-xs text-ink-muted">
                Açıkken dönemi biten sözleşmelerde aidat yazılır, dönem folyosunun bakiyesi kiracının carisine aktarılır, folyo kapanır ve fatura taslağı açılır. Kapalıyken bu iş yalnız sözleşme sayfasındaki "Döngüyü şimdi çalıştır" ile yapılır.
              </p>
            </fieldset>
            <fieldset className="grid gap-4 sm:grid-cols-2" disabled={!canManage}>
              <legend className="mb-3 text-sm font-bold text-ink">Sayaç birim fiyatı</legend>
              {APARTMENT_METER_KINDS.map((kind) => (
                <Input key={kind} label={`${meterKindLabel(kind)} (${currency} / ${meterUnit(kind)})`} inputMode="decimal" value={form.meterPrices[kind]} onChange={(event) => setPrice(kind, event.target.value)} error={errors[`meterPrices.${kind}`]} />
              ))}
              <p className="text-xs text-ink-muted sm:col-span-2">4 ondalığa kadar (3,2000). Fiyat okuma anında okumaya yazılır; değişiklik yalnız sonraki okumaları etkiler.</p>
            </fieldset>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-ink-muted">{settings.data.isDefault ? 'Henüz kaydedilmedi — varsayılanlar geçerli.' : `Son değişiklik ${formatStamp(settings.data.updatedAt, hotel.data?.timezone)}${settings.data.updatedBy ? ` · ${settings.data.updatedBy}` : ''}`}</span>
              {canManage ? (
                <Button type="submit" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
              ) : (
                <span className="text-xs text-ink-muted">Ayarı apart müdürü değiştirir.</span>
              )}
            </div>
          </form>
        ))}
      </div>
    </ApartmentGuard>
  );
}
