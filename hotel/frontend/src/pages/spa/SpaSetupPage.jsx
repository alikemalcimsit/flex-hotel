import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatAmountInput } from '../../lib/amountInput.js';
import { getCurrentLocale } from '../../i18n/current.js';
import {
  SPA_CATEGORIES,
  SPA_GENDERS,
  SPA_MAX_DAILY_SLICES,
  SPA_ROOM_KINDS,
  SPA_SERVICE_KINDS,
  SPA_TRANSLATION_LANGUAGES,
  SPA_WEEKDAYS,
  spaBlockInputSchema,
  spaRoomInputSchema,
  spaServiceInputSchema,
  spaTherapistInputSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Checkbox, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { MultiChips } from '../../components/MultiChips.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiDelete, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { dayFromToday, spaKeys } from '../../lib/spa.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/** Bölüm (URL değeri) → sözlük anahtarı. */
const SECTIONS = Object.freeze({ hizmetler: 'services', ekip: 'staff', odalar: 'rooms', bloklar: 'blocks' });
/** Sözleşme kodlarından seçenek: etiket `<prefix><kod>` anahtarından. */
const options = (t, values, prefix) => values.map((value) => ({ value, label: t(`${prefix}${value}`) }));
const BLOCK_PAGE_SIZE = 50;

/**
 * Spa tanımları (modül 57): hizmetler (süre, temizlik arası, fiyat, gereken terapist, uygun terapist ve odalar, dört
 * dilde ad), ekip (cinsiyet, haftalık çalışma saatleri, verebildiği hizmetler), odalar ve izin / bakım blokları. Herkes
 * görür; değiştirmek `spa.setup` ister. İleri tarihli işi olan kayıt silinmez (kullanımdan kaldırılır).
 */
export function SpaSetupPage() {
  const t = useT();
  const canSetup = useCan()(PERMISSIONS.SPA_SETUP);
  const [params, setParams] = useSearchParams();
  const section = Object.hasOwn(SECTIONS, params.get('bolum') ?? '') ? params.get('bolum') : 'hizmetler';
  const sections = Object.entries(SECTIONS).map(([value, key]) => ({ value, label: t(`spa.setup.section.${key}`) }));
  const query = useQuery({ queryKey: spaKeys.setup, queryFn: () => api('/spa/setup') });

  return (
    <div className="flex flex-col gap-4">
      <ChoiceChips label={t('spa.setup.sectionLabel')} options={sections} value={section} onChange={(value) => setParams(value === 'hizmetler' ? {} : { bolum: value })} required />
      {query.isPending && <Spinner className="py-10" label={t('spa.setup.loading')} />}
      {query.isError && (
        <Alert tone="danger" action={<Button type="button" size="sm" variant="outline" onClick={() => query.refetch()}>{t('common.retry')}</Button>}>
          {query.error.message}
        </Alert>
      )}
      {query.data && section === 'hizmetler' && <ServicesSection setup={query.data} canSetup={canSetup} />}
      {query.data && section === 'ekip' && <TherapistsSection setup={query.data} canSetup={canSetup} />}
      {query.data && section === 'odalar' && <RoomsSection setup={query.data} canSetup={canSetup} />}
      {query.data && section === 'bloklar' && <BlocksSection setup={query.data} canSetup={canSetup} />}
    </div>
  );
}

/**
 * Kaydet / sil mutasyonlarının ortak kalıbı: tanımlar yenilenir; sürüm bayatsa pencere kapanır ve liste tazelenir.
 * @param {{ onDone: () => void, setErrors?: (errors: Record<string, string>) => void }} options
 */
function useSetupMutation(request, message, { onDone, setErrors }) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: spaKeys.all });
      toastSuccess(message);
      onDone();
    },
    onError: (error) => {
      if (error.fields) setErrors?.(error.fields);
      toastError(error.message);
      if (error.code === 'STALE_WRITE') {
        queryClient.invalidateQueries({ queryKey: spaKeys.setup });
        onDone();
      }
    },
  });
}

/** Silme onayı (iyimser kilit sorgu parametresinde). */
function DeleteDialog({ target, path, kind, onClose }) {
  const t = useT();
  const [error, setError] = useState(null);
  useEffect(() => setError(null), [target?.id]);
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => apiDelete(withQuery(`${path}/${target.id}`, { expectedUpdatedAt: target.updatedAt })),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: spaKeys.all });
      toastSuccess(t(`spa.setup.deleted.${kind}`));
      onClose();
    },
    onError: setError,
  });
  return (
    <ConfirmDialog
      open={Boolean(target)}
      title={t(`spa.setup.deleteTitle.${kind}`)}
      message={target ? t('spa.setup.deleteMessage', { name: target.name }) : ''}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
      isPending={remove.isPending}
      error={error}
    />
  );
}

function SectionHeader({ title, description, canSetup, onAdd, addLabel }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="text-base font-bold text-ink">{title}</h3>
        <p className="text-sm text-ink-soft">{description}</p>
      </div>
      {canSetup && (
        <Button type="button" icon="plus" onClick={onAdd}>
          {addLabel}
        </Button>
      )}
    </div>
  );
}

const rowActions = (t, canSetup, onEdit, onDelete) =>
  canSetup
    ? (row) => (
        <span className="flex justify-end gap-1">
          <Button type="button" size="sm" variant="ghost" icon="pencil" aria-label={t('spa.setup.editRow', { name: row.name })} onClick={() => onEdit(row)} />
          <Button type="button" size="sm" variant="ghost" icon="trash" aria-label={t('spa.setup.deleteRow', { name: row.name })} onClick={() => onDelete(row)} />
        </span>
      )
    : undefined;

/* ══════════════════ Hizmetler ══════════════════ */

function ServicesSection({ setup, canSetup }) {
  const t = useT();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const names = (ids, rows) => rows.filter((row) => ids.includes(row.id)).map((row) => row.name);
  const columns = [
    {
      key: 'name',
      header: t('spa.common.service'),
      render: (row) => (
        <>
          <span className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
            {row.name}
            {!row.isActive && <Badge tone="neutral">{t('spa.common.inactive')}</Badge>}
            {row.staffingIssue && row.isActive && <Badge tone="danger">{t('spa.setup.understaffed')}</Badge>}
          </span>
          <span className="block text-xs text-ink-muted">
            {t(`spa.category.${row.category}`)} · {t(`spa.serviceKind.${row.kind}`)}
            {row.kind === 'GROUP' ? ` · ${t('spa.setup.capacityLower', { capacity: row.capacity })}` : ''}
            {row.missingTranslations.length ? ` · ${t('spa.setup.missingTranslations', { languages: row.missingTranslations.join(', ').toUpperCase() })}` : ''}
          </span>
        </>
      ),
    },
    { key: 'time', header: t('spa.report.colDuration'), className: 'whitespace-nowrap', render: (row) => `${t('spa.common.minutes', { minutes: row.durationMinutes })}${row.bufferMinutes ? ` + ${t('spa.setup.bufferShort', { minutes: row.bufferMinutes })}` : ''}` },
    {
      key: 'price',
      header: t('spa.appointment.price'),
      className: 'text-right whitespace-nowrap',
      render: (row) => (
        <>
          <span className="block tabular-nums">{formatMoney(row.bookingTotal, setup.currency)}</span>
          {row.guestCount > 1 && <span className="block text-xs text-ink-muted">{t('spa.common.guests', { count: row.guestCount })}</span>}
          {row.kind === 'GROUP' && <span className="block text-xs text-ink-muted">{t('spa.setup.perPersonLower')}</span>}
        </>
      ),
    },
    {
      key: 'staff',
      header: t('spa.setup.colStaffRoom'),
      render: (row) => (
        <span className="block max-w-xs text-xs text-ink-soft">
          {row.therapistCount > 1 ? `${t('spa.setup.therapistsTogether', { count: row.therapistCount })} · ` : ''}
          {names(row.therapistIds, setup.therapists).join(', ') || (row.therapistCount ? t('spa.setup.noTherapistSelected') : t('spa.appointment.noTherapistLower'))}
          <span className="block text-ink-muted">{row.requiresRoom ? names(row.roomIds, setup.rooms).join(', ') || t('spa.setup.noRoomSelected') : t('spa.setup.noRoomNeeded')}</span>
        </span>
      ),
    },
    { key: 'portal', header: t('spa.setup.colPortal'), render: (row) => (row.portalBookable ? <Badge tone="sky">{t('spa.setup.portalOn')}</Badge> : <span className="text-xs text-ink-muted">{t('spa.setup.portalOff')}</span>) },
  ];
  return (
    <>
      <SectionHeader title={t('spa.setup.section.services')} description={t('spa.setup.servicesDescription')} canSetup={canSetup} onAdd={() => setEditing({})} addLabel={t('spa.setup.newService')} />
      <DataTable columns={columns} rows={setup.services} emptyTitle={t('spa.setup.servicesEmpty')} emptyHint={t('spa.setup.servicesEmptyHint')} rowActions={rowActions(t, canSetup, setEditing, setDeleting)} />
      <ServiceDialog target={editing} setup={setup} onClose={() => setEditing(null)} />
      <DeleteDialog target={deleting} path="/spa/services" kind="service" onClose={() => setDeleting(null)} />
    </>
  );
}

function ServiceDialog({ target, setup, onClose }) {
  const t = useT();
  const isNew = target && !target.id;
  const toForm = (row) => ({
    name: row.name ?? '',
    description: row.description ?? '',
    translations: Object.fromEntries(SPA_TRANSLATION_LANGUAGES.map((language) => [language, { name: row.translations?.[language]?.name ?? '', description: row.translations?.[language]?.description ?? '' }])),
    category: row.category ?? 'MASSAGE',
    kind: row.kind ?? 'PRIVATE',
    durationMinutes: String(row.durationMinutes ?? 60),
    bufferMinutes: String(row.bufferMinutes ?? 15),
    price: formatAmountInput(row.price, getCurrentLocale()),
    therapistCount: String(row.therapistCount ?? 1),
    guestCount: String(row.guestCount ?? 1),
    capacity: row.capacity ? String(row.capacity) : '',
    requiresRoom: row.requiresRoom ?? true,
    portalBookable: row.portalBookable ?? true,
    isActive: row.isActive ?? true,
    sortOrder: String(row.sortOrder ?? 0),
    therapistIds: row.therapistIds ?? [],
    roomIds: row.roomIds ?? [],
  });
  const [form, setForm] = useState(() => toForm({}));
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (target) {
      setForm(toForm(target));
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  const save = useSetupMutation((body) => (isNew ? apiPost('/spa/services', body) : apiPut(`/spa/services/${target.id}`, { ...body, expectedUpdatedAt: target.updatedAt })), t('spa.setup.serviceSaved'), { onDone: onClose, setErrors });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const group = form.kind === 'GROUP';
  function submit(event) {
    event.preventDefault();
    const body = { ...form, capacity: group ? form.capacity : null, guestCount: group ? 1 : form.guestCount, therapistCount: group ? Math.min(Number(form.therapistCount), 1) : form.therapistCount, roomIds: form.requiresRoom ? form.roomIds : [] };
    const checked = validateWith(spaServiceInputSchema, body);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) save.mutate(body);
  }
  const busy = save.isPending;
  const active = (rows) => rows.filter((row) => row.isActive || form.therapistIds.includes(row.id) || form.roomIds.includes(row.id));
  return (
    <Modal
      open={Boolean(target)}
      title={isNew ? t('spa.setup.newService') : t('spa.setup.editService')}
      onClose={busy ? () => {} : onClose}
      size="xl"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="spa-service-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="spa-service-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <Input label={t('spa.setup.serviceName')} value={form.name} onChange={set('name')} error={errors.name} disabled={busy} />
          <Select label={t('spa.report.colCategory')} value={form.category} onChange={set('category')} error={errors.category} disabled={busy} options={options(t, SPA_CATEGORIES, 'spa.category.')} />
          <Select label={t('spa.appointment.colKind')} value={form.kind} onChange={set('kind')} error={errors.kind} disabled={busy} options={options(t, SPA_SERVICE_KINDS, 'spa.serviceKind.')} />
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Input label={t('spa.setup.durationMinutes')} inputMode="numeric" value={form.durationMinutes} onChange={set('durationMinutes')} error={errors.durationMinutes} disabled={busy} />
          <Input label={t('spa.setup.bufferMinutes')} inputMode="numeric" value={form.bufferMinutes} onChange={set('bufferMinutes')} error={errors.bufferMinutes} disabled={busy} />
          <Input label={t('spa.common.pricePerPerson', { currency: setup.currency })} inputMode="decimal" value={form.price} onChange={set('price')} error={errors.price} disabled={busy} />
          {group ? (
            <Input label={t('spa.common.capacity')} inputMode="numeric" value={form.capacity} onChange={set('capacity')} error={errors.capacity} disabled={busy} />
          ) : (
            <Select label={t('spa.setup.guestsPerBooking')} value={form.guestCount} onChange={set('guestCount')} error={errors.guestCount} disabled={busy} options={[1, 2, 3, 4].map((count) => ({ value: String(count), label: count === 2 ? t('spa.setup.couple') : t('spa.common.guests', { count }) }))} />
          )}
        </div>
        <p className="-mt-2 text-xs text-ink-muted">{t('spa.setup.priceHint')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label={group ? t('spa.common.instructor') : t('spa.setup.therapistsNeeded')}
            value={form.therapistCount}
            onChange={set('therapistCount')}
            error={errors.therapistCount}
            disabled={busy}
            options={(group ? [0, 1] : [0, 1, 2, 3, 4]).map((count) => ({ value: String(count), label: count === 0 ? t('spa.setup.notNeeded') : group ? t('spa.setup.oneInstructor') : count > 1 ? t('spa.setup.therapistsTogether', { count }) : t('spa.common.therapists', { count }) }))}
          />
          <Input label={t('spa.setup.sortOrder')} inputMode="numeric" value={form.sortOrder} onChange={set('sortOrder')} error={errors.sortOrder} disabled={busy} />
        </div>
        {Number(form.therapistCount) > 0 && (
          <MultiChips label={group ? t('spa.setup.classInstructors') : t('spa.setup.serviceTherapists')} options={active(setup.therapists).map((row) => ({ value: row.id, label: row.name }))} values={form.therapistIds} onChange={(therapistIds) => setForm((current) => ({ ...current, therapistIds }))} disabled={busy} error={errors.therapistIds} />
        )}
        <Checkbox label={group ? t('spa.setup.usesStudio') : t('spa.setup.usesRoom')} hint={t('spa.setup.usesRoomHint')} checked={form.requiresRoom} onChange={set('requiresRoom')} disabled={busy} />
        {form.requiresRoom && <MultiChips label={t('spa.setup.serviceRooms')} options={active(setup.rooms).map((row) => ({ value: row.id, label: row.name }))} values={form.roomIds} onChange={(roomIds) => setForm((current) => ({ ...current, roomIds }))} disabled={busy} error={errors.roomIds} />}
        <Textarea label={t('spa.setup.description')} rows={2} value={form.description} onChange={set('description')} error={errors.description} disabled={busy} />
        <div className="grid gap-3 sm:grid-cols-3">
          {SPA_TRANSLATION_LANGUAGES.map((language) => (
            <Input
              key={language}
              label={t(`spa.setup.translationName.${language}`)}
              value={form.translations[language].name}
              onChange={(event) => setForm((current) => ({ ...current, translations: { ...current.translations, [language]: { ...current.translations[language], name: event.target.value } } }))}
              error={errors[`translations.${language}.name`]}
              disabled={busy}
              placeholder={t('spa.setup.translationPlaceholder')}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-6">
          <Checkbox label={t('spa.setup.portalBookable')} checked={form.portalBookable} onChange={set('portalBookable')} disabled={busy} />
          <Checkbox label={t('spa.setup.active')} hint={t('spa.setup.activeHint')} checked={form.isActive} onChange={set('isActive')} disabled={busy} />
        </div>
      </form>
    </Modal>
  );
}

/* ══════════════════ Ekip ══════════════════ */

/** @param {(key: string) => string} t */
const hoursText = (t, hours) => {
  if (!hours.length) return t('spa.setup.noHours');
  return SPA_WEEKDAYS.filter((weekday) => hours.some((row) => row.weekday === weekday))
    .map((weekday) => `${t(`spa.weekdayShort.${weekday}`)} ${hours.filter((row) => row.weekday === weekday).map((row) => `${row.start}–${row.end}`).join(', ')}`)
    .join(' · ');
};

function TherapistsSection({ setup, canSetup }) {
  const t = useT();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const columns = [
    {
      key: 'name',
      header: t('spa.setup.colName'),
      render: (row) => (
        <>
          <span className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
            {row.name}
            {!row.isActive && <Badge tone="neutral">{t('spa.common.inactive')}</Badge>}
          </span>
          <span className="block text-xs text-ink-muted">
            {[row.title, row.gender ? t(`spa.gender.${row.gender}`) : null, row.phone].filter(Boolean).join(' · ') || '—'}
          </span>
        </>
      ),
    },
    { key: 'hours', header: t('spa.setup.colHours'), render: (row) => <span className={`block max-w-md text-xs ${row.hours.length ? 'text-ink-soft' : 'font-semibold text-warning-ink'}`}>{hoursText(t, row.hours)}</span> },
    { key: 'services', header: t('spa.setup.section.services'), render: (row) => <span className="block max-w-xs text-xs text-ink-soft">{setup.services.filter((service) => row.serviceIds.includes(service.id)).map((service) => service.name).join(', ') || t('spa.setup.noServices')}</span> },
  ];
  return (
    <>
      <SectionHeader title={t('spa.setup.section.staff')} description={t('spa.setup.staffDescription')} canSetup={canSetup} onAdd={() => setEditing({})} addLabel={t('spa.setup.newPerson')} />
      <DataTable columns={columns} rows={setup.therapists} emptyTitle={t('spa.setup.staffEmpty')} emptyHint={t('spa.setup.staffEmptyHint')} rowActions={rowActions(t, canSetup, setEditing, setDeleting)} />
      <TherapistDialog target={editing} setup={setup} onClose={() => setEditing(null)} />
      <DeleteDialog target={deleting} path="/spa/therapists" kind="therapist" onClose={() => setDeleting(null)} />
    </>
  );
}

/** Yeni kişinin varsayılan saatleri: açılıştan kapanışa değil, yaygın tek vardiya. */
const DEFAULT_HOURS = SPA_WEEKDAYS.slice(0, 6).map((weekday) => ({ weekday, start: '09:00', end: '18:00' }));

function TherapistDialog({ target, setup, onClose }) {
  const t = useT();
  const isNew = target && !target.id;
  const toForm = (row) => ({
    name: row.name ?? '',
    title: row.title ?? '',
    gender: row.gender ?? '',
    phone: row.phone ?? '',
    isActive: row.isActive ?? true,
    sortOrder: String(row.sortOrder ?? 0),
    hours: (row.hours ?? DEFAULT_HOURS).map((hour, index) => ({ ...hour, key: `${index}-${hour.weekday}-${hour.start}` })),
    serviceIds: row.serviceIds ?? [],
  });
  const [form, setForm] = useState(() => toForm({}));
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (target) {
      setForm(toForm(target));
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  const save = useSetupMutation((body) => (isNew ? apiPost('/spa/therapists', body) : apiPut(`/spa/therapists/${target.id}`, { ...body, expectedUpdatedAt: target.updatedAt })), t('spa.setup.personSaved'), { onDone: onClose, setErrors });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const setHour = (key, field) => (event) => setForm((current) => ({ ...current, hours: current.hours.map((hour) => (hour.key === key ? { ...hour, [field]: event.target.value } : hour)) }));
  const addSlice = (weekday) => setForm((current) => ({ ...current, hours: [...current.hours, { weekday, start: '09:00', end: '18:00', key: `new-${Date.now()}-${weekday}` }] }));
  const removeSlice = (key) => setForm((current) => ({ ...current, hours: current.hours.filter((hour) => hour.key !== key) }));
  function submit(event) {
    event.preventDefault();
    const body = { ...form, gender: form.gender || null, hours: form.hours.map(({ weekday, start, end }) => ({ weekday, start, end })) };
    const checked = validateWith(spaTherapistInputSchema, body);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) save.mutate(body);
  }
  const busy = save.isPending;
  const hourError = Object.entries(errors).find(([key]) => key.startsWith('hours'))?.[1];
  return (
    <Modal
      open={Boolean(target)}
      title={isNew ? t('spa.setup.newPerson') : t('spa.setup.editPerson')}
      onClose={busy ? () => {} : onClose}
      size="xl"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="spa-therapist-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="spa-therapist-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={t('spa.shared.fullName')} value={form.name} onChange={set('name')} error={errors.name} disabled={busy} />
          <Input label={t('spa.setup.titleOptional')} value={form.title} onChange={set('title')} error={errors.title} disabled={busy} placeholder={t('spa.setup.titlePlaceholder')} />
          <Select label={t('spa.setup.gender')} value={form.gender} onChange={set('gender')} error={errors.gender} disabled={busy} options={[{ value: '', label: t('spa.setup.genderUnspecified') }, ...options(t, SPA_GENDERS, 'spa.gender.')]} />
          <Input label={t('spa.shared.phoneOptional')} inputMode="tel" value={form.phone} onChange={set('phone')} error={errors.phone} disabled={busy} />
        </div>
        <p className="-mt-2 text-xs text-ink-muted">{t('spa.setup.genderHint')}</p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('spa.setup.weeklyHours')}</legend>
          {SPA_WEEKDAYS.map((weekday) => {
            const slices = form.hours.filter((hour) => hour.weekday === weekday);
            return (
              <div key={weekday} className="flex flex-wrap items-center gap-2 border-b border-line pb-2 last:border-b-0">
                <span className="w-24 text-sm font-semibold text-ink">{t(`spa.weekday.${weekday}`)}</span>
                {slices.length === 0 && <span className="text-sm text-ink-muted">{t('spa.setup.dayOff')}</span>}
                {slices.map((slice) => (
                  <span key={slice.key} className="flex items-center gap-1">
                    <Input type="time" step={300} aria-label={t('spa.setup.sliceStart', { day: t(`spa.weekday.${weekday}`) })} value={slice.start} onChange={setHour(slice.key, 'start')} disabled={busy} className="w-28" />
                    <span className="text-ink-muted">–</span>
                    <Input type="time" step={300} aria-label={t('spa.setup.sliceEnd', { day: t(`spa.weekday.${weekday}`) })} value={slice.end} onChange={setHour(slice.key, 'end')} disabled={busy} className="w-28" />
                    <Button type="button" size="sm" variant="ghost" icon="close" aria-label={t('spa.setup.sliceRemove', { day: t(`spa.weekday.${weekday}`) })} onClick={() => removeSlice(slice.key)} disabled={busy} />
                  </span>
                ))}
                {slices.length < SPA_MAX_DAILY_SLICES && (
                  <Button type="button" size="sm" variant="ghost" icon="plus" onClick={() => addSlice(weekday)} disabled={busy}>
                    {slices.length ? t('spa.setup.addSlice') : t('spa.setup.addHours')}
                  </Button>
                )}
              </div>
            );
          })}
          {hourError && <p className="text-xs font-semibold text-sec-strong">{hourError}</p>}
        </fieldset>
        <MultiChips label={t('spa.setup.therapistServices')} options={setup.services.map((service) => ({ value: service.id, label: service.name }))} values={form.serviceIds} onChange={(serviceIds) => setForm((current) => ({ ...current, serviceIds }))} disabled={busy} error={errors.serviceIds} />
        <div className="flex flex-wrap items-end gap-6">
          <Input label={t('spa.setup.sortOrder')} inputMode="numeric" value={form.sortOrder} onChange={set('sortOrder')} error={errors.sortOrder} disabled={busy} className="w-28" />
          <Checkbox label={t('spa.setup.active')} hint={t('spa.setup.activeHintTherapist')} checked={form.isActive} onChange={set('isActive')} disabled={busy} />
        </div>
      </form>
    </Modal>
  );
}

/* ══════════════════ Odalar ══════════════════ */

function RoomsSection({ setup, canSetup }) {
  const t = useT();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const columns = [
    {
      key: 'name',
      header: t('spa.calendar.room'),
      render: (row) => (
        <span className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
          {row.name}
          {!row.isActive && <Badge tone="neutral">{t('spa.common.inactive')}</Badge>}
        </span>
      ),
    },
    { key: 'kind', header: t('spa.appointment.colKind'), render: (row) => t(`spa.roomKind.${row.kind}`, row.kind) },
    { key: 'services', header: t('spa.setup.colRoomServices'), render: (row) => <span className="block max-w-md text-xs text-ink-soft">{setup.services.filter((service) => service.roomIds.includes(row.id)).map((service) => service.name).join(', ') || t('spa.setup.noServices')}</span> },
  ];
  return (
    <>
      <SectionHeader title={t('spa.setup.section.rooms')} description={t('spa.setup.roomsDescription')} canSetup={canSetup} onAdd={() => setEditing({})} addLabel={t('spa.setup.newRoom')} />
      <DataTable columns={columns} rows={setup.rooms} emptyTitle={t('spa.calendar.noRooms')} emptyHint={t('spa.setup.roomsEmptyHint')} rowActions={rowActions(t, canSetup, setEditing, setDeleting)} />
      <RoomDialog target={editing} onClose={() => setEditing(null)} />
      <DeleteDialog target={deleting} path="/spa/rooms" kind="room" onClose={() => setDeleting(null)} />
    </>
  );
}

function RoomDialog({ target, onClose }) {
  const t = useT();
  const isNew = target && !target.id;
  const toForm = (row) => ({ name: row.name ?? '', kind: row.kind ?? 'TREATMENT', isActive: row.isActive ?? true, sortOrder: String(row.sortOrder ?? 0) });
  const [form, setForm] = useState(() => toForm({}));
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (target) {
      setForm(toForm(target));
      setErrors({});
    }
  }, [target]);
  const save = useSetupMutation((body) => (isNew ? apiPost('/spa/rooms', body) : apiPut(`/spa/rooms/${target.id}`, { ...body, expectedUpdatedAt: target.updatedAt })), t('spa.setup.roomSaved'), { onDone: onClose, setErrors });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(spaRoomInputSchema, form);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) save.mutate(form);
  }
  const busy = save.isPending;
  return (
    <Modal
      open={Boolean(target)}
      title={isNew ? t('spa.setup.newRoom') : t('spa.setup.editRoom')}
      onClose={busy ? () => {} : onClose}
      size="sm"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="spa-room-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="spa-room-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Input label={t('spa.setup.roomName')} value={form.name} onChange={set('name')} error={errors.name} disabled={busy} />
        <Select label={t('spa.appointment.colKind')} value={form.kind} onChange={set('kind')} error={errors.kind} disabled={busy} options={options(t, SPA_ROOM_KINDS, 'spa.roomKind.')} />
        <Input label={t('spa.setup.sortOrder')} inputMode="numeric" value={form.sortOrder} onChange={set('sortOrder')} error={errors.sortOrder} disabled={busy} />
        <Checkbox label={t('spa.setup.active')} checked={form.isActive} onChange={set('isActive')} disabled={busy} />
      </form>
    </Modal>
  );
}

/* ══════════════════ İzin ve bakım blokları ══════════════════ */

const blockTime = (wall) => `${wall.slice(8, 10)}.${wall.slice(5, 7)}.${wall.slice(0, 4)} ${wall.slice(11)}`;

function BlocksSection({ setup, canSetup }) {
  const t = useT();
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const filters = { from: dayFromToday(0), to: dayFromToday(180), page, pageSize: BLOCK_PAGE_SIZE };
  const list = useQuery({ queryKey: spaKeys.blocks(filters), queryFn: () => api(withQuery('/spa/blocks', filters)), placeholderData: keepPreviousData });
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (block) => apiDelete(`/spa/blocks/${block.id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: spaKeys.all });
      toastSuccess(t('spa.setup.blockRemoved'));
      setDeleting(null);
    },
  });
  const columns = [
    { key: 'resource', header: t('spa.setup.colResource'), render: (row) => <span className="font-semibold text-ink">{row.resourceName}</span> },
    { key: 'range', header: t('spa.setup.colRange'), className: 'whitespace-nowrap tabular-nums', render: (row) => `${blockTime(row.startsAtWall)} – ${blockTime(row.endsAtWall)}` },
    { key: 'reason', header: t('spa.setup.colReason'), render: (row) => row.reason },
    { key: 'by', header: t('spa.setup.colBy'), render: (row) => <span className="text-xs text-ink-muted">{row.createdBy}</span> },
  ];
  return (
    <>
      <SectionHeader title={t('spa.setup.section.blocks')} description={t('spa.setup.blocksDescription')} canSetup={canSetup} onAdd={() => setAdding(true)} addLabel={t('spa.setup.newBlock')} />
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={t('spa.setup.blocksEmpty')}
        emptyHint={t('spa.setup.blocksEmptyHint')}
        rowActions={canSetup ? (row) => <Button type="button" size="sm" variant="ghost" icon="trash" aria-label={t('spa.setup.blockRemoveRow', { name: row.resourceName })} onClick={() => setDeleting(row)} /> : undefined}
      />
      <BlockDialog open={adding} setup={setup} onClose={() => setAdding(false)} />
      <ConfirmDialog
        open={Boolean(deleting)}
        title={t('spa.setup.blockRemoveTitle')}
        message={deleting ? t('spa.setup.blockRemoveMessage', { name: deleting.resourceName, from: blockTime(deleting.startsAtWall), to: blockTime(deleting.endsAtWall) }) : ''}
        confirmLabel={t('spa.setup.remove')}
        onConfirm={() => remove.mutate(deleting)}
        onClose={() => setDeleting(null)}
        isPending={remove.isPending}
        error={remove.error}
      />
    </>
  );
}

function BlockDialog({ open, setup, onClose }) {
  const t = useT();
  const blank = () => ({ target: 'THERAPIST', therapistId: '', roomId: '', startsAt: `${setup.today}T09:00`, endsAt: `${setup.today}T18:00`, reason: '' });
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (open) {
      setForm(blank());
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = useSetupMutation((body) => apiPost('/spa/blocks', body), t('spa.setup.blockCreated'), { onDone: onClose, setErrors });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  function submit(event) {
    event.preventDefault();
    const body = { therapistId: form.target === 'THERAPIST' ? form.therapistId || null : null, roomId: form.target === 'ROOM' ? form.roomId || null : null, startsAt: form.startsAt, endsAt: form.endsAt, reason: form.reason };
    const checked = validateWith(spaBlockInputSchema, body);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) save.mutate(body);
  }
  const busy = save.isPending;
  return (
    <Modal
      open={open}
      title={t('spa.setup.newBlock')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="spa-block-form" icon="check" disabled={busy}>
            {busy ? t('spa.common.opening') : t('spa.setup.blockSubmit')}
          </Button>
        </>
      }
    >
      <form id="spa-block-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        <ChoiceChips
          label={t('spa.setup.blockTarget')}
          options={[
            { value: 'THERAPIST', label: t('spa.setup.blockTherapist') },
            { value: 'ROOM', label: t('spa.setup.blockRoom') },
          ]}
          value={form.target}
          onChange={(target) => setForm((current) => ({ ...current, target }))}
          required
          disabled={busy}
        />
        {form.target === 'THERAPIST' ? (
          <Select label={t('spa.common.therapist')} value={form.therapistId} onChange={set('therapistId')} error={errors.therapistId} disabled={busy} options={[{ value: '', label: t('spa.setup.select') }, ...setup.therapists.map((row) => ({ value: row.id, label: row.name }))]} />
        ) : (
          <Select label={t('spa.calendar.room')} value={form.roomId} onChange={set('roomId')} error={errors.roomId ?? errors.therapistId} disabled={busy} options={[{ value: '', label: t('spa.setup.select') }, ...setup.rooms.map((row) => ({ value: row.id, label: row.name }))]} />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={t('spa.setup.start')} type="datetime-local" value={form.startsAt} onChange={set('startsAt')} error={errors.startsAt} disabled={busy} />
          <Input label={t('spa.setup.end')} type="datetime-local" value={form.endsAt} onChange={set('endsAt')} error={errors.endsAt} disabled={busy} />
        </div>
        <Input label={t('spa.setup.colReason')} value={form.reason} onChange={set('reason')} error={errors.reason} disabled={busy} placeholder={t('spa.setup.reasonPlaceholder')} />
      </form>
    </Modal>
  );
}
