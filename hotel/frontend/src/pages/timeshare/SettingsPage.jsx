import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TIMESHARE_DUES_FREQUENCIES, TIMESHARE_MODES, TIMESHARE_SEASONS, TIMESHARE_WEEKDAY_LABELS, timeshareSettingsSchema, timeshareUsesPoints } from '@hotelos/hotel-contracts';
import { Button, Checkbox, Input, Select } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiPost, apiPut } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { comma, formatStamp, frequencyLabel, modeLabel, seasonLabel, timeshareKeys } from '../../lib/timeshare.js';
import { useHotelContext, useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { QueryState, TimeshareGuard, fieldErrorsOf } from './TimeshareShared.jsx';

const NEXT_SEASON = Object.freeze({ BLUE: 'WHITE', WHITE: 'RED', RED: 'BLUE' });
const SEASON_CELL = Object.freeze({ RED: 'bg-danger-soft text-danger-ink', WHITE: 'bg-line text-ink', BLUE: 'bg-info-soft text-info-ink' });

/** Sunucudaki ayar → form (tutarlar virgüllü metin, puanlar metin). */
const formOf = (settings) => ({
  mode: settings.mode,
  weekStartDay: String(settings.weekStartDay),
  weekSeasons: [...settings.weekSeasons],
  pointsChart: Object.fromEntries(settings.roomTypes.map((type) => [type.id, Object.fromEntries(TIMESHARE_SEASONS.map((season) => [season, String(settings.pointsChart[type.id]?.[season] ?? '')]))])),
  pointsValidityYears: String(settings.pointsValidityYears),
  pointsRefundMinDays: String(settings.pointsRefundMinDays),
  rentalSharePercent: comma(settings.rentalSharePercent),
  duesRates: Object.fromEntries(TIMESHARE_SEASONS.map((season) => [season, comma(settings.duesRates[season])])),
  duesFrequency: settings.duesFrequency,
  duesBlocksUsage: settings.duesBlocksUsage,
  autoAllocate: settings.autoAllocate,
});

/** Formdan gövde: puan tablosunda üç sezonu da dolu olan daire tipleri gider (boş satır = puanla satılmaz). */
function bodyOf(form, settings) {
  const chart = Object.fromEntries(
    Object.entries(form.pointsChart)
      .filter(([, row]) => TIMESHARE_SEASONS.every((season) => String(row[season]).trim() !== ''))
      .map(([typeId, row]) => [typeId, Object.fromEntries(TIMESHARE_SEASONS.map((season) => [season, row[season]]))]),
  );
  return { ...form, pointsChart: chart, expectedUpdatedAt: settings.updatedAt };
}

/**
 * Devremülk ayarı (modül 66): hak modeli (sabit hafta / ikisi / yalnız puan), hafta giriş günü, 53 haftalık sezon takvimi,
 * puan tablosu (daire tipi × sezon, gece başına) ve puan kuralları, kiralama payı, aidat (sezona göre yıllık tutar, sıklık,
 * kullanım engeli), otomatik dağıtım.
 */
export function TimeshareSettingsPage() {
  const can = useCan();
  const canManage = can(PERMISSIONS.TIMESHARE_MANAGE);
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const { today } = useHotelToday();
  const settings = useQuery({ queryKey: timeshareKeys.settings(), queryFn: () => api('/timeshare/settings') });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (settings.data && !form) setForm(formOf(settings.data));
  }, [settings.data, form]);
  const save = useMutation({
    mutationFn: (body) => apiPut('/timeshare/settings', body),
    onSuccess: (saved) => {
      queryClient.setQueryData(timeshareKeys.settings(), saved);
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      setForm(formOf(saved));
      toastSuccess('Devremülk ayarı kaydedildi');
    },
    onError: (error) => {
      setErrors(fieldErrorsOf(error));
      toastError(error.message);
    },
  });
  const allocatePoints = useMutation({
    mutationFn: () => apiPost('/timeshare/points/allocate', { year: Number(today.slice(0, 4)) }),
    onSuccess: (result) => toastSuccess(`${result.year}: ${result.allocated} malike ${result.points} puan yazıldı`),
    onError: (error) => toastError(error.message),
  });
  const pending = QueryState({ query: settings, label: 'Ayar yükleniyor…', errorTitle: 'Ayar alınamadı' });
  const set = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const setNested = (key, inner, value) => setForm((current) => ({ ...current, [key]: { ...current[key], [inner]: value } }));
  const setChart = (typeId, season, value) => setForm((current) => ({ ...current, pointsChart: { ...current.pointsChart, [typeId]: { ...current.pointsChart[typeId], [season]: value } } }));
  const cycleWeek = (index) => setForm((current) => ({ ...current, weekSeasons: current.weekSeasons.map((season, position) => (position === index ? NEXT_SEASON[season] : season)) }));
  function submit(event) {
    event.preventDefault();
    const body = bodyOf(form, settings.data);
    const checked = validateWith(timeshareSettingsSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(body);
  }

  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <PageHeader title="Devremülk ayarı" description="Hak modeli, devremülk haftası, sezon takvimi, puan tablosu, kiralama payı ve aidat." />
        {pending ?? (!form ? null : (
          <form onSubmit={submit} noValidate className="flex max-w-5xl flex-col gap-6 rounded-card bg-surface p-6 shadow-card">
            <fieldset className="grid gap-4 sm:grid-cols-2" disabled={!canManage}>
              <legend className="mb-3 text-sm font-bold text-ink">Hak modeli ve hafta</legend>
              <Select label="Hak modeli" value={form.mode} onChange={(event) => set('mode', event.target.value)} options={TIMESHARE_MODES.map((value) => ({ value, label: modeLabel(value) }))} error={errors.mode} />
              <Select label="Devremülk haftasının giriş günü" value={form.weekStartDay} onChange={(event) => set('weekStartDay', event.target.value)} options={TIMESHARE_WEEKDAY_LABELS.map((label, value) => ({ value: String(value), label }))} error={errors.weekStartDay} />
              <p className="text-xs text-ink-muted sm:col-span-2">1. hafta yılın ilk giriş günüdür (1 Ocak'tan sonraki ilk {TIMESHARE_WEEKDAY_LABELS[Number(form.weekStartDay)]?.toLocaleLowerCase('tr')}); giriş günü yılda 53 kez geçiyorsa 53. hafta vardır. Giriş günü değişirse gelecek dağıtımların tarihleri değişir; açılmış rezervasyonlar değişmez.</p>
              <Checkbox id="timeshare-auto-allocate" label="Yıllık dağıtım otomatik (saatte bir: bu yıl ve gelecek yıl)" checked={form.autoAllocate} onChange={(event) => set('autoAllocate', event.target.checked)} />
            </fieldset>

            <fieldset disabled={!canManage}>
              <legend className="mb-3 text-sm font-bold text-ink">Sezon takvimi (hafta hücresine tıklayınca Mavi → Beyaz → Kırmızı)</legend>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1">
                {form.weekSeasons.map((season, index) => (
                  <button key={index} type="button" onClick={() => cycleWeek(index)} title={`${index + 1}. hafta: ${seasonLabel(season)}`} className={`rounded px-1 py-1 text-xs font-bold ${SEASON_CELL[season]}`}>{index + 1}</button>
                ))}
              </div>
            </fieldset>

            {timeshareUsesPoints(form.mode) && (
              <fieldset className="flex flex-col gap-3" disabled={!canManage}>
                <legend className="mb-3 text-sm font-bold text-ink">Puan tablosu (gece başına puan) ve kurallar</legend>
                <div className="overflow-x-auto">
                  <table className="text-sm">
                    <thead><tr><th className="pr-3 text-left text-xs text-ink-muted">Daire tipi</th>{TIMESHARE_SEASONS.map((season) => <th key={season} className="pr-3 text-left text-xs text-ink-muted">{seasonLabel(season)}</th>)}</tr></thead>
                    <tbody>
                      {settings.data.roomTypes.map((type) => (
                        <tr key={type.id}>
                          <td className="pr-3 font-semibold">{type.name}</td>
                          {TIMESHARE_SEASONS.map((season) => (
                            <td key={season} className="py-1 pr-3"><Input aria-label={`${type.name} ${seasonLabel(season)} puanı`} inputMode="numeric" value={form.pointsChart[type.id]?.[season] ?? ''} onChange={(event) => setChart(type.id, season, event.target.value)} className="w-24" /></td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {errors.pointsChart && <p className="text-xs text-danger-ink">{errors.pointsChart}</p>}
                <div className="grid gap-4 sm:grid-cols-3">
                  <Input label="Puan geçerliliği (yıl)" inputMode="numeric" value={form.pointsValidityYears} onChange={(event) => set('pointsValidityYears', event.target.value)} error={errors.pointsValidityYears} />
                  <Input label="İptalde iade için en az (gün)" inputMode="numeric" value={form.pointsRefundMinDays} onChange={(event) => set('pointsRefundMinDays', event.target.value)} error={errors.pointsRefundMinDays} />
                  {canManage && <Button type="button" variant="outline" icon="star" disabled={allocatePoints.isPending} onClick={() => allocatePoints.mutate()}>Yılın puanlarını yaz</Button>}
                </div>
                <p className="text-xs text-ink-muted">Geçerlilik 2 ise 2027 puanı 2028 sonuna kadar kullanılır (bir yıl devir). Harcama en eski geçerli yıldan başlar. Satırı boş daire tipi puanla satılmaz.</p>
              </fieldset>
            )}

            <fieldset className="grid gap-4 sm:grid-cols-3" disabled={!canManage}>
              <legend className="mb-3 text-sm font-bold text-ink">Kiralama ve aidat</legend>
              <Input label="Kiralama gelirinden malik payı (%)" inputMode="decimal" value={form.rentalSharePercent} onChange={(event) => set('rentalSharePercent', event.target.value)} error={errors.rentalSharePercent} />
              <Select label="Aidat sıklığı" value={form.duesFrequency} onChange={(event) => set('duesFrequency', event.target.value)} options={TIMESHARE_DUES_FREQUENCIES.map((value) => ({ value, label: frequencyLabel(value) }))} error={errors.duesFrequency} />
              <div />
              {TIMESHARE_SEASONS.map((season) => (
                <Input key={season} label={`Yıllık aidat — ${seasonLabel(season)} (${hotel.data?.currency ?? ''})`} inputMode="decimal" value={form.duesRates[season]} onChange={(event) => setNested('duesRates', season, event.target.value)} error={errors[`duesRates.${season}`]} />
              ))}
              <div className="sm:col-span-3">
                <Checkbox id="timeshare-dues-block" label="Aidat borcu (vadesi geçmiş) varken kullanım engellensin (dağıtım, takas, puanla konaklama)" checked={form.duesBlocksUsage} onChange={(event) => set('duesBlocksUsage', event.target.checked)} />
              </div>
            </fieldset>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-ink-muted">{settings.data.isDefault ? 'Henüz kaydedilmedi — varsayılanlar geçerli.' : `Son değişiklik ${formatStamp(settings.data.updatedAt, hotel.data?.timezone)}${settings.data.updatedBy ? ` · ${settings.data.updatedBy}` : ''}`}</span>
              {canManage ? <Button type="submit" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button> : <span className="text-xs text-ink-muted">Ayarı devremülk yönetimi değiştirir.</span>}
            </div>
          </form>
        ))}
      </div>
    </TimeshareGuard>
  );
}
