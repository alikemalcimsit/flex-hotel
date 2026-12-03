import { useState } from 'react';
import { MAINTENANCE_CATEGORIES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Input, Select, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { RoomPicker } from '../../components/RoomPicker.jsx';
import { Switch } from '../../components/Switch.jsx';
import { useT } from '../../i18n/index.jsx';
import { toastSuccess } from '../../store/toast.js';
import { categoryLabel, PRIORITY_OPTIONS, priorityLabel, usePlanActions, usePlans } from '../../lib/maintenance.js';

const PAGE_SIZE = 25;
const categoryOptions = () => MAINTENANCE_CATEGORIES.map((v) => ({ value: v, label: categoryLabel(v) }));
const EMPTY = { title: '', description: '', category: 'OTHER', roomId: '', locationText: '', intervalDays: 30, priority: 3, checklist: [], active: true };

/** Periyodik bakım planı (modül 20): aylık kontrol listeleri; zamanlanmış iş bilet üretir. */
export function PlansPage() {
  const t = useT();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const query = usePlans({ page, pageSize: PAGE_SIZE });
  const planActions = usePlanActions();

  const columns = [
    { key: 'title', header: t('maintenance.plans.col.plan'), className: 'font-semibold', render: (row) => row.title },
    { key: 'scope', header: t('maintenance.plans.col.scope'), render: (row) => (row.roomNumber ? t('maintenance.roomNumber', { room: row.roomNumber }) : row.locationText ?? t('maintenance.plans.general')) },
    { key: 'category', header: t('maintenance.col.category'), render: (row) => categoryLabel(row.category) },
    { key: 'interval', header: t('maintenance.plans.col.interval'), render: (row) => t('maintenance.plans.days', { count: row.intervalDays }) },
    { key: 'priority', header: t('maintenance.col.priority'), render: (row) => priorityLabel(row.priority) },
    { key: 'active', header: t('maintenance.col.status'), render: (row) => <Badge tone={row.active ? 'success' : 'neutral'}>{row.active ? t('maintenance.plans.active') : t('maintenance.plans.inactive')}</Badge> },
    { key: 'lastRunOn', header: t('maintenance.plans.col.lastRun'), className: 'text-right', render: (row) => row.lastRunOn ?? '—' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('maintenance.plans.title')}
        description={t('maintenance.plans.description')}
        actions={<Button icon="plus" onClick={() => setEditing(EMPTY)}>{t('maintenance.plans.new')}</Button>}
      />
      <DataTable
        columns={columns}
        rows={query.data?.items ?? []}
        meta={query.data?.meta}
        isLoading={query.isPending}
        isFetching={query.isFetching}
        error={query.error}
        onRetry={() => query.refetch()}
        onPageChange={setPage}
        emptyTitle={t('maintenance.plans.emptyTitle')}
        emptyHint={t('maintenance.plans.emptyHint')}
        rowActions={(row) => (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" icon="pencil" onClick={() => setEditing(row)}>{t('maintenance.plans.edit')}</Button>
            <Button variant="ghost" size="sm" icon="trash" onClick={() => setRemoving(row)}>{t('maintenance.plans.delete')}</Button>
          </div>
        )}
      />

      {editing && (
        <PlanForm
          plan={editing}
          saving={planActions.create.isPending || planActions.update.isPending}
          error={planActions.create.error || planActions.update.error}
          onClose={() => setEditing(null)}
          onSave={(body) => {
            const mutation = editing.id ? planActions.update : planActions.create;
            const args = editing.id ? { id: editing.id, body } : body;
            mutation.mutate(args, { onSuccess: () => { toastSuccess(t('maintenance.plans.saved')); setEditing(null); } });
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        title={t('maintenance.plans.deleteTitle')}
        message={t('maintenance.plans.deleteMessage', { title: removing?.title ?? '' })}
        confirmLabel={t('maintenance.plans.delete')}
        confirmIcon="trash"
        onConfirm={() => planActions.remove.mutate(removing.id, { onSuccess: () => { toastSuccess(t('maintenance.plans.deleted')); setRemoving(null); } })}
        onClose={() => setRemoving(null)}
        isPending={planActions.remove.isPending}
      />
    </div>
  );
}

/** @param {{ plan: any, saving: boolean, error: any, onSave: (body: any) => void, onClose: () => void }} props */
function PlanForm({ plan, saving, error, onSave, onClose }) {
  const t = useT();
  const [form, setForm] = useState(plan);
  const [room, setRoom] = useState(plan.roomId ? { id: plan.roomId, number: plan.roomNumber } : null);
  const [useRoom, setUseRoom] = useState(Boolean(plan.roomId) || !plan.locationText);
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));

  function addItem() {
    set({ checklist: [...form.checklist, ''] });
  }
  function setItem(index, value) {
    set({ checklist: form.checklist.map((item, i) => (i === index ? value : item)) });
  }
  function removeItem(index) {
    set({ checklist: form.checklist.filter((_, i) => i !== index) });
  }

  function submit() {
    const body = {
      title: form.title.trim(),
      description: form.description?.trim() || undefined,
      category: form.category,
      intervalDays: Number(form.intervalDays),
      priority: Number(form.priority),
      checklist: form.checklist.map((s) => s.trim()).filter(Boolean),
      active: form.active,
    };
    if (useRoom) body.roomId = room?.id || undefined;
    else body.locationText = form.locationText?.trim() || undefined;
    onSave(body);
  }

  return (
    <Modal open size="lg" title={plan.id ? t('maintenance.plans.editTitle') : t('maintenance.plans.newTitle')} onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
        <Button icon="check" disabled={saving} onClick={submit}>{saving ? t('common.saving') : t('common.save')}</Button>
      </>}>
      <div className="space-y-4">
        <Input label={t('maintenance.form.title')} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('maintenance.plans.titlePlaceholder')} />
        <div className="flex gap-4">
          <label className="flex items-center gap-2 text-sm font-medium"><input type="radio" checked={useRoom} onChange={() => setUseRoom(true)} /> {t('maintenance.form.room')}</label>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="radio" checked={!useRoom} onChange={() => setUseRoom(false)} /> {t('maintenance.plans.generalLocation')}</label>
        </div>
        {useRoom
          ? <RoomPicker label={t('maintenance.form.room')} value={room} onChange={setRoom} />
          : <Input label={t('maintenance.detail.location')} value={form.locationText} onChange={(e) => set({ locationText: e.target.value })} placeholder={t('maintenance.plans.locationPlaceholder')} />}
        <div className="grid gap-4 sm:grid-cols-3">
          <Select label={t('maintenance.col.category')} value={form.category} onChange={(e) => set({ category: e.target.value })} options={categoryOptions()} />
          <Input label={t('maintenance.plans.intervalDays')} type="number" min={1} value={form.intervalDays} onChange={(e) => set({ intervalDays: e.target.value })} />
          <Select label={t('maintenance.col.priority')} value={String(form.priority)} onChange={(e) => set({ priority: e.target.value })} options={PRIORITY_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))} />
        </div>
        <Textarea label={t('maintenance.plans.descriptionOptional')} value={form.description ?? ''} onChange={(e) => set({ description: e.target.value })} rows={2} />

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-ink">{t('maintenance.plans.checklist')}</span>
            <Button type="button" variant="outline" size="sm" icon="plus" onClick={addItem}>{t('maintenance.plans.addItem')}</Button>
          </div>
          <div className="space-y-2">
            {form.checklist.length === 0 && <p className="text-sm text-ink-muted">{t('maintenance.plans.noItems')}</p>}
            {form.checklist.map((item, index) => (
              <div key={index} className="flex gap-2">
                <Input value={item} onChange={(e) => setItem(index, e.target.value)} placeholder={t('maintenance.plans.itemPlaceholder')} className="flex-1" />
                <Button type="button" variant="ghost" icon="trash" onClick={() => removeItem(index)} aria-label={t('maintenance.plans.removeItem')} />
              </div>
            ))}
          </div>
        </div>

        <Switch checked={form.active} onChange={(v) => set({ active: v })} label={t('maintenance.plans.activeSwitch')} showLabel />
        {error && <Alert tone="danger" title={t('common.notSaved')}>{error.message}</Alert>}
      </div>
    </Modal>
  );
}
