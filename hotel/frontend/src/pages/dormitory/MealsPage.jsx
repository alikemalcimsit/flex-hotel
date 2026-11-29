import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DORM_MEAL_MAX_ITEMS, DORM_MEAL_TYPES, DORM_MEAL_TYPE_LABELS, dormMealUpsertSchema, dormShiftDay, mondayOf } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Spinner, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { dormKeys } from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { DormGuard } from './DormShared.jsx';

const weekdayFormatter = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const rangeFormatter = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (isoDay) => weekdayFormatter.format(new Date(`${isoDay}T00:00:00Z`));

/**
 * Haftalık yemek listesi (modül 65): pazartesiden pazara kahvaltı / öğle / akşam. Mutfak (ya da yurt müdürü) hücreye
 * tıklayıp kalemleri yazar; "Geçen haftayı kopyala" boş öğünleri doldurur. "Yazdır" panoya asılacak listeyi basar.
 */
export function MealsPage() {
  const can = useCan();
  const hotel = useHotelContext();
  const queryClient = useQueryClient();
  const canEdit = can(PERMISSIONS.DORM_MEALS);
  const thisWeek = mondayOf(hotel.data?.today ?? new Date().toISOString().slice(0, 10));
  const [weekStart, setWeekStart] = useState(null);
  const week = weekStart ?? thisWeek;
  const [editing, setEditing] = useState(null);
  const [copyOpen, setCopyOpen] = useState(false);

  const meals = useQuery({ queryKey: dormKeys.meals(week), queryFn: () => api(withQuery('/dormitory/meals', { weekStart: week })), placeholderData: (previous) => previous });
  const days = meals.data?.days ?? [];
  const end = dormShiftDay(week, 6);

  return (
    <DormGuard>
      <div className="flex flex-col gap-6 print:gap-3">
        <PageHeader
          title="Yemek listesi"
          description={`${rangeFormatter.format(new Date(`${week}T00:00:00Z`))} – ${rangeFormatter.format(new Date(`${end}T00:00:00Z`))}`}
          actions={
            <div className="flex flex-wrap gap-2 print:hidden">
              <Button variant="outline" icon="chevronLeft" onClick={() => setWeekStart(dormShiftDay(week, -7))} aria-label="Önceki hafta" />
              <Button variant="outline" onClick={() => setWeekStart(null)} disabled={week === thisWeek}>Bu hafta</Button>
              <Button variant="outline" icon="chevronRight" onClick={() => setWeekStart(dormShiftDay(week, 7))} aria-label="Sonraki hafta" />
              {canEdit && <Button variant="outline" icon="layers" onClick={() => setCopyOpen(true)}>Geçen haftayı kopyala</Button>}
              <Button variant="outline" icon="fileText" onClick={() => window.print()}>Yazdır</Button>
            </div>
          }
        />
        {meals.isPending ? (
          <Spinner label="Yemek listesi yükleniyor…" className="py-12" />
        ) : meals.isError ? (
          <Alert tone="danger" title="Yemek listesi alınamadı" action={<Button size="sm" variant="outline" onClick={() => meals.refetch()}>Tekrar dene</Button>}>{meals.error.message}</Alert>
        ) : (
          <div className={`overflow-x-auto rounded-card bg-surface shadow-card print:shadow-none ${meals.isFetching ? 'opacity-70' : ''}`}>
            <table className="w-full min-w-[56rem] table-fixed text-sm">
              <thead className="border-b border-line bg-surface-muted text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th scope="col" className="w-28 px-4 py-3">Öğün</th>
                  {days.map((day) => (
                    <th key={day.date} scope="col" className={`px-3 py-3 ${day.date === hotel.data?.today ? 'text-ink' : ''}`}>{dayLabel(day.date)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {DORM_MEAL_TYPES.map((meal) => (
                  <tr key={meal} className="align-top">
                    <th scope="row" className="px-4 py-3 text-left font-bold text-ink">{DORM_MEAL_TYPE_LABELS[meal]}</th>
                    {days.map((day) => {
                      const cell = day.meals[meal];
                      const content = cell ? (
                        <span className="flex flex-col gap-0.5 text-left">
                          {cell.items.map((item, index) => <span key={index}>{item}</span>)}
                          {(cell.calories || cell.note) && <span className="mt-1 text-xs text-ink-muted">{[cell.calories ? `${cell.calories} kcal` : null, cell.note].filter(Boolean).join(' · ')}</span>}
                        </span>
                      ) : (
                        <span className="text-xs text-ink-muted print:hidden">{canEdit ? '+ Ekle' : '—'}</span>
                      );
                      return (
                        <td key={day.date} className="px-3 py-3">
                          {canEdit ? (
                            <button type="button" onClick={() => setEditing({ date: day.date, meal, cell })} className="w-full rounded-control p-1 text-left transition hover:bg-line/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink" aria-label={`${dayLabel(day.date)} ${DORM_MEAL_TYPE_LABELS[meal]} düzenle`}>
                              {content}
                            </button>
                          ) : (
                            content
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {editing && <MealDialog key={`${editing.date}-${editing.meal}`} target={editing} onClose={() => setEditing(null)} onSaved={(data) => queryClient.setQueryData(dormKeys.meals(week), data)} />}
      {copyOpen && <CopyWeekDialog toWeekStart={week} onClose={() => setCopyOpen(false)} />}
    </DormGuard>
  );
}

/** @param {{ target: { date: string, meal: string, cell: any }, onClose: () => void, onSaved: (week: any) => void }} props */
function MealDialog({ target, onClose, onSaved }) {
  const queryClient = useQueryClient();
  const [items, setItems] = useState((target.cell?.items ?? []).join('\n'));
  const [calories, setCalories] = useState(target.cell?.calories ? String(target.cell.calories) : '');
  const [note, setNote] = useState(target.cell?.note ?? '');
  const [errors, setErrors] = useState({});
  const save = useMutation({
    mutationFn: (body) => apiPut('/dormitory/meals', body),
    onSuccess: (week) => {
      onSaved(week);
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess('Öğün kaydedildi');
      onClose();
    },
    onError: (error) => {
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: dormKeys.all });
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });
  function submit(event, clear = false) {
    event?.preventDefault();
    const body = {
      date: target.date,
      meal: target.meal,
      items: clear ? [] : items.split('\n').map((line) => line.trim()).filter(Boolean),
      calories: clear ? '' : calories,
      note: clear ? '' : note,
      expectedUpdatedAt: target.cell?.updatedAt ?? null,
    };
    const checked = validateWith(dormMealUpsertSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(body);
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`${dayLabel(target.date)} · ${DORM_MEAL_TYPE_LABELS[target.meal]}`}
      footer={
        <div className="flex flex-wrap justify-between gap-2">
          {target.cell ? <Button variant="dangerSoft" icon="trash" disabled={save.isPending} onClick={() => submit(null, true)}>Öğünü sil</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>Vazgeç</Button>
            <Button type="submit" form="dorm-meal-form" icon="check" disabled={save.isPending}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
          </div>
        </div>
      }
    >
      <form id="dorm-meal-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Textarea label={`Menü (her satıra bir kalem, en fazla ${DORM_MEAL_MAX_ITEMS})`} value={items} onChange={(event) => setItems(event.target.value)} rows={6} error={errors.items ?? Object.entries(errors).find(([key]) => key.startsWith('items.'))?.[1]} placeholder={'Mercimek çorbası\nTavuk sote\nPirinç pilavı\nAyran'} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Kalori (kcal)" type="number" min={0} max={5000} value={calories} onChange={(event) => setCalories(event.target.value)} error={errors.calories} />
          <Input label="Not" value={note} onChange={(event) => setNote(event.target.value)} error={errors.note} placeholder="Vejetaryen seçenek var" />
        </div>
      </form>
    </Modal>
  );
}

/** @param {{ toWeekStart: string, onClose: () => void }} props */
function CopyWeekDialog({ toWeekStart, onClose }) {
  const queryClient = useQueryClient();
  const [overwrite, setOverwrite] = useState(false);
  const fromWeekStart = dormShiftDay(toWeekStart, -7);
  const copy = useMutation({
    mutationFn: () => apiPost('/dormitory/meals/copy-week', { fromWeekStart, toWeekStart, overwrite }),
    onSuccess: (result) => {
      queryClient.setQueryData(dormKeys.meals(toWeekStart), result.week);
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess(result.copied ? `${result.copied} öğün kopyalandı${result.skipped ? `, ${result.skipped} dolu öğün korundu` : ''}` : 'Geçen hafta boş; kopyalanacak öğün yok');
      onClose();
    },
    onError: (error) => toastError(error.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Geçen haftayı kopyala"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button icon="layers" disabled={copy.isPending} onClick={() => copy.mutate()}>{copy.isPending ? 'Kopyalanıyor…' : 'Kopyala'}</Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p>Geçen haftanın her öğünü bu haftanın aynı gününe kopyalanır.</p>
        <Checkbox label="Bu haftada dolu öğünlerin üzerine yaz" hint="İşaretlenmezse yalnız boş öğünler dolar." checked={overwrite} onChange={(event) => setOverwrite(event.target.checked)} />
      </div>
    </Modal>
  );
}
