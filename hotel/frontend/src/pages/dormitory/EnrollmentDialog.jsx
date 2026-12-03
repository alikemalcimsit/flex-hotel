import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { buildInstallmentPlan, dormEnrollmentCreateSchema, proRataFee } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { dormKeys, formatDay, newRequestId } from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { StudentPicker } from './DormShared.jsx';

/** Tutar metni ("1234,50" de olur) → sayı; geçersizse 0. */
const amount = (text) => {
  const value = Number(String(text ?? '').replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : 0;
};

/**
 * Dönemlik kayıt formu (modül 65): öğrenci (verilmediyse aranır), açık dönem, uygun yatak (cinsiyet, ücreti olan tip,
 * tarihlerde boş; oda arkadaşlarıyla), yerleşme günü, indirim (yurt yönetimi), taksit planı (önizlemeli). Sunucu
 * yatağa rezervasyon açar; yerleşme ön büroda (KBS, folyo) olur.
 *
 * @param {{ open: boolean, onClose: () => void, onCreated: (enrollment: any) => void, student?: { id: string, name: string } | null }} props
 */
export function EnrollmentDialog({ open, onClose, onCreated, student: fixedStudent = null }) {
  const t = useT();
  const can = useCan();
  const queryClient = useQueryClient();
  const hotel = useHotelContext();
  const canDiscount = can(PERMISSIONS.DORM_MANAGE);
  const [requestId] = useState(newRequestId);
  const [student, setStudent] = useState(fixedStudent);
  const [termId, setTermId] = useState('');
  const [bedId, setBedId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [discount, setDiscount] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [plan, setPlan] = useState(null);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState({});

  const terms = useQuery({ queryKey: dormKeys.terms({ status: 'OPEN' }), queryFn: () => api(withQuery('/dormitory/terms', { status: 'OPEN', limit: 50 })) });
  const term = terms.data?.items.find((row) => row.id === termId) ?? null;
  const beds = useQuery({
    queryKey: dormKeys.bedOptions({ termId, studentId: student?.id, startDate }),
    queryFn: () => api(withQuery('/dormitory/bed-options', { termId, studentId: student.id, startDate: startDate || undefined, limit: 200 })),
    enabled: Boolean(termId && student?.id),
  });
  const bed = beds.data?.items.find((row) => row.bedId === bedId) ?? null;

  const effectivePlan = plan ?? (term ? { installmentCount: String(term.installmentCount), firstDueDate: term.firstDueDate, intervalMonths: String(term.intervalMonths) } : null);
  const total = bed ? Math.max(0, amount(bed.fee) - (canDiscount ? amount(discount) : 0)) : 0;
  const today = hotel.data?.today;
  const from = beds.data?.from;
  const prorata = bed && term && from && from > term.startDate ? proRataFee({ fee: bed.fee, termStart: term.startDate, termEnd: term.endDate, from }) : null;

  const preview = useMemo(() => {
    if (!bed || !effectivePlan?.firstDueDate) return [];
    try {
      return buildInstallmentPlan({ total: total.toFixed(2), count: Number(effectivePlan.installmentCount) || 1, firstDueDate: effectivePlan.firstDueDate, intervalMonths: Number(effectivePlan.intervalMonths) || 1, today });
    } catch {
      return [];
    }
  }, [bed, total, effectivePlan?.installmentCount, effectivePlan?.firstDueDate, effectivePlan?.intervalMonths, today]);

  const create = useMutation({
    mutationFn: (body) => apiPost('/dormitory/enrollments', body),
    onSuccess: (enrollment) => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      toastSuccess(t('dormitory.enrollForm.created', { name: enrollment.student.name, bed: enrollment.bed?.number ?? '' }));
      onCreated(enrollment);
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      // Yatak bu arada doldu: seçenekleri tazele.
      if (error.code === 'NO_AVAILABILITY' || error.code === 'ROOM_UNAVAILABLE') queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = {
      requestId,
      studentId: student?.id,
      termId,
      bedId,
      startDate: startDate || null,
      discountAmount: canDiscount && discount ? discount : '0',
      discountReason: canDiscount ? discountReason : null,
      installmentCount: effectivePlan?.installmentCount,
      firstDueDate: effectivePlan?.firstDueDate,
      intervalMonths: effectivePlan?.intervalMonths,
      notes,
    };
    const checked = validateWith(dormEnrollmentCreateSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    create.mutate(checked.data);
  }

  const setPlanField = (key, value) => setPlan((current) => ({ ...(current ?? effectivePlan), [key]: value }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('dormitory.enrollForm.title')}
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-muted">{bed ? <>{t('dormitory.enrollForm.totalPrefix')} <MoneyText value={total.toFixed(2)} currency={hotel.data?.currency} /></> : t('dormitory.enrollForm.pickBed')}</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form="dorm-enrollment-form" icon="check" disabled={create.isPending || !bed}>
              {create.isPending ? t('common.saving') : t('dormitory.enrollForm.submit')}
            </Button>
          </div>
        </div>
      }
    >
      <form id="dorm-enrollment-form" onSubmit={submit} noValidate className="flex flex-col gap-6">
        <div className="grid gap-4 md:grid-cols-2">
          {fixedStudent ? (
            <div>
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('dormitory.picker.label')}</span>
              <p className="mt-2 font-semibold text-ink">{fixedStudent.name}</p>
            </div>
          ) : student ? (
            <div>
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('dormitory.picker.label')}</span>
              <p className="mt-2 flex items-center gap-2 font-semibold text-ink">
                {student.name}
                <Button size="sm" variant="ghost" onClick={() => { setStudent(null); setBedId(''); }}>{t('dormitory.common.change')}</Button>
              </p>
            </div>
          ) : (
            <StudentPicker onPick={(picked) => { setStudent(picked); setBedId(''); setErrors({}); }} error={errors.studentId} />
          )}
          {terms.isPending ? (
            <Spinner label={t('dormitory.terms.loading')} />
          ) : terms.isError ? (
            <Alert tone="danger" title={t('dormitory.terms.loadFailed')}>{terms.error.message}</Alert>
          ) : terms.data.items.length === 0 ? (
            <Alert tone="warning" title={t('dormitory.enrollForm.noOpenTermTitle')}>{t('dormitory.enrollForm.noOpenTermBody')}</Alert>
          ) : (
            <Select
              label={t('dormitory.common.term')}
              value={termId}
              onChange={(event) => { setTermId(event.target.value); setBedId(''); setPlan(null); setErrors({}); }}
              options={[{ value: '', label: t('dormitory.common.choose') }, ...terms.data.items.map((row) => ({ value: row.id, label: `${row.name} (${formatDay(row.startDate)} – ${formatDay(row.endDate)})` }))]}
              error={errors.termId}
            />
          )}
        </div>

        {term && student && (
          <div className="grid gap-4 md:grid-cols-3">
            <Input label={t('dormitory.enrollForm.startDate')} type="date" value={startDate} min={today} max={term.endDate} onChange={(event) => { setStartDate(event.target.value); setBedId(''); }} error={errors.startDate} />
            <div className="md:col-span-2 text-sm text-ink-muted md:pt-7">
              {t('dormitory.enrollForm.startDateHint', { start: formatDay(term.startDate), end: formatDay(term.endDate) })}
            </div>
          </div>
        )}

        {term && student && (
          <section aria-label={t('dormitory.enrollForm.bedsLabel')} className="flex flex-col gap-3">
            <h3 className="text-sm font-bold text-ink">{t('dormitory.common.bed')} {errors.bedId && <span className="ml-2 font-normal text-danger-ink">{errors.bedId}</span>}</h3>
            {beds.isPending ? (
              <Spinner label={t('dormitory.enrollForm.bedsLoading')} />
            ) : beds.isError ? (
              <Alert tone="danger" title={t('dormitory.enrollForm.bedsFailed')} action={<Button size="sm" variant="outline" onClick={() => beds.refetch()}>{t('common.retry')}</Button>}>{beds.error.message}</Alert>
            ) : beds.data.items.length === 0 ? (
              <Alert tone="warning" title={t('dormitory.enrollForm.noBedsTitle')}>{t('dormitory.enrollForm.noBedsBody')}</Alert>
            ) : (
              <div role="radiogroup" className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {beds.data.items.map((row) => (
                  <label key={row.bedId} className={`flex cursor-pointer flex-col gap-1 rounded-control border px-3 py-2.5 text-sm transition ${row.bedId === bedId ? 'border-ink bg-surface-muted' : 'border-line hover:bg-line/50'}`}>
                    <span className="flex items-center gap-2">
                      <input type="radio" name="bed" value={row.bedId} checked={row.bedId === bedId} onChange={() => setBedId(row.bedId)} />
                      <span className="font-bold">{row.number}</span>
                      <span className="text-xs text-ink-muted">{t(`dormitory.roomGender.${row.gender}`)} · {t('dormitory.common.floor', { floor: row.floor })}{row.block ? ` · ${row.block}` : ''}</span>
                    </span>
                    <span className="text-xs text-ink-muted">{row.roomTypeName} · <MoneyText value={row.fee} currency={hotel.data?.currency} /></span>
                    <span className="truncate text-xs text-ink-muted">{row.roommates.length ? t('dormitory.enrollForm.roommates', { names: row.roommates.join(', ') }) : t('dormitory.enrollForm.noRoommates')}</span>
                  </label>
                ))}
              </div>
            )}
          </section>
        )}

        {bed && (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="flex flex-col gap-4">
              <h3 className="text-sm font-bold text-ink">{t('dormitory.enrollForm.fee')}</h3>
              <p className="text-sm">{t('dormitory.enrollForm.termFeePrefix')} <MoneyText value={bed.fee} currency={hotel.data?.currency} /></p>
              {prorata && Number(prorata.discount) > 0 && (
                <Alert tone="info" title={t('dormitory.enrollForm.lateTitle')}>
                  {t('dormitory.enrollForm.lateBody', { nights: prorata.nights, total: prorata.totalNights })} <MoneyText value={prorata.suggested} currency={hotel.data?.currency} />.
                  {canDiscount && (
                    <Button size="sm" variant="outline" className="ml-2" onClick={() => { setDiscount(prorata.discount); setDiscountReason(t('dormitory.enrollForm.lateReason')); }}>
                      {t('dormitory.enrollForm.applyDiscount')}
                    </Button>
                  )}
                </Alert>
              )}
              {canDiscount ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label={t('dormitory.enrollForm.discount')} inputMode="decimal" value={discount} onChange={(event) => setDiscount(event.target.value)} error={errors.discountAmount} placeholder="0" />
                  <Input label={t('dormitory.enrollForm.discountReason')} value={discountReason} onChange={(event) => setDiscountReason(event.target.value)} error={errors.discountReason} placeholder={t('dormitory.enrollForm.discountReasonPlaceholder')} />
                </div>
              ) : (
                <p className="text-xs text-ink-muted">{t('dormitory.enrollForm.discountByManager')}</p>
              )}
              <Textarea label={t('dormitory.common.note')} value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} error={errors.notes} />
            </section>
            <section className="flex flex-col gap-4">
              <h3 className="text-sm font-bold text-ink">{t('dormitory.plan.title')}</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <Input label={t('dormitory.plan.count')} type="number" min={1} max={12} value={effectivePlan.installmentCount} onChange={(event) => setPlanField('installmentCount', event.target.value)} error={errors.installmentCount} />
                <Input label={t('dormitory.plan.firstDue')} type="date" value={effectivePlan.firstDueDate} max={term.endDate} onChange={(event) => setPlanField('firstDueDate', event.target.value)} error={errors.firstDueDate} />
                <Input label={t('dormitory.plan.interval')} type="number" min={1} max={6} value={effectivePlan.intervalMonths} onChange={(event) => setPlanField('intervalMonths', event.target.value)} error={errors.intervalMonths} />
              </div>
              <ol className="divide-y divide-line rounded-control border border-line text-sm">
                {preview.map((row) => (
                  <li key={row.seq} className="flex justify-between px-3 py-2">
                    <span>{t('dormitory.plan.previewRow', { seq: row.seq, date: formatDay(row.dueDate) })}</span>
                    <MoneyText value={row.amount} currency={hotel.data?.currency} />
                  </li>
                ))}
              </ol>
              <p className="text-xs text-ink-muted">{t('dormitory.enrollForm.planHint')}</p>
            </section>
          </div>
        )}
      </form>
    </Modal>
  );
}
