import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MANUAL_STOCK_MOVEMENT_KINDS, MAX_STOCK_MOVEMENT_LINES, manualStockMovementSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { Modal } from '../../components/Modal.jsx';
import { SearchPicker } from '../../components/SearchPicker.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { recipeKeys, stockKeys, useWarehouses } from '../../lib/kitchen.js';
import { quantityText, unitText } from '../../lib/kitchenFormat.js';
import { quantityStep } from '../../lib/purchasingFormat.js';
import { toastError, toastSuccess } from '../../store/toast.js';


/**
 * Elle stok hareketi (modül 44): çıkış, fire, depolar arası transfer. Satırlar malzeme arama seçicisiyle eklenir;
 * miktar stok biriminde ("2,5" de olur). Formun ürettiği istek kimliği çift gönderimi tek harekete indirir.
 * Depoda yetersiz stok sunucudan satır hatasıyla döner.
 *
 * @param {{ onClose: () => void }} props
 */
export function ManualMovementDialog({ onClose }) {
  const t = useT();
  const kindOptions = MANUAL_STOCK_MOVEMENT_KINDS.map((value) => ({ value, label: t(`stock.manualKind.${value}`) }));
  const queryClient = useQueryClient();
  const warehouses = useWarehouses();
  const [requestId] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState('ISSUE');
  const [warehouseId, setWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]);
  const [errors, setErrors] = useState({});

  const warehouseOptions = useMemo(() => [{ value: '', label: t('stock.manual.pickWarehouse') }, ...(warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name }))], [warehouses.data, t]);
  const effectiveWarehouseId = warehouseId || (warehouses.data ?? []).find((row) => row.isDefault)?.id || '';

  const save = useMutation({
    mutationFn: (body) => apiPost('/stock/movements', body),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: stockKeys.all });
      toastSuccess(result.duplicate ? t('stock.manual.duplicate') : t('stock.manual.saved', { kind: t(`stock.manualKind.${result.kind}`), count: result.lines.length }));
      onClose();
    },
    onError: (failure) => {
      if (failure.fields) setErrors(failure.fields);
      toastError(failure.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const body = {
      requestId,
      kind,
      warehouseId: effectiveWarehouseId || undefined,
      toWarehouseId: kind === 'TRANSFER' ? toWarehouseId || null : null,
      lines: lines.map((line) => ({ stockItemId: line.id, quantity: String(line.quantity).trim() })),
      note: note.trim() || null,
    };
    const checked = validate(body);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    save.mutate(body);
  }
  function validate(body) {
    const result = manualStockMovementSchema.safeParse(body);
    if (result.success) return { ok: true };
    /** @type {Record<string, string>} */
    const fieldErrors = {};
    for (const issue of result.error.issues) fieldErrors[issue.path.join('.')] = issue.message;
    return { ok: false, errors: fieldErrors };
  }
  const addLine = (item) => setLines((current) => (current.some((line) => line.id === item.id) ? current : [...current, { id: item.id, name: item.name, unit: item.unit, onHand: item.onHand, quantity: '' }]));
  const setQuantity = (id, quantity) => setLines((current) => current.map((line) => (line.id === id ? { ...line, quantity } : line)));
  const removeLine = (id) => setLines((current) => current.filter((line) => line.id !== id));
  const busy = save.isPending;
  const lineError = (index, field) => errors[`lines.${index}.${field}`];

  return (
    <Modal
      open
      size="lg"
      title={t('stock.manual.title')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="manual-movement-form" icon="check" disabled={busy || lines.length === 0}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="manual-movement-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-ink-soft">{t('stock.manual.kind')}</span>
          <ChoiceChips label={t('stock.manual.kind')} options={kindOptions} value={kind} onChange={setKind} disabled={busy} />
          <p className="text-xs text-ink-muted">{t(`stock.manual.hint.${kind}`)}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label={kind === 'TRANSFER' ? t('stock.manual.fromWarehouse') : t('stock.manual.warehouse')} name="movement-warehouse" options={warehouseOptions} value={effectiveWarehouseId} onChange={(event) => setWarehouseId(event.target.value)} error={errors.warehouseId} disabled={busy} />
          {kind === 'TRANSFER' && (
            <Select
              label={t('stock.manual.toWarehouse')}
              name="movement-to-warehouse"
              options={warehouseOptions.filter((option) => option.value !== effectiveWarehouseId)}
              value={toWarehouseId}
              onChange={(event) => setToWarehouseId(event.target.value)}
              error={errors.toWarehouseId}
              disabled={busy}
            />
          )}
        </div>
        <div className="flex flex-col gap-2">
          <SearchPicker
            label={t('kitchen.stockItems.add')}
            placeholder={t('stock.manual.itemSearch')}
            queryOf={(search) => ({ queryKey: recipeKeys.stock({ search, picker: true }), queryFn: () => api(withQuery('/recipes/stock-items', { search: search || undefined, page: 1, pageSize: 30 })) })}
            itemsOf={(data) => data?.items ?? []}
            renderItem={(entry) => (
              <span className="flex items-center justify-between gap-3">
                <span className="font-semibold">{entry.name}</span>
                <span className="text-xs text-ink-muted">{t('stock.manual.totalShort', { quantity: quantityText(entry.onHand, entry.unit) })}</span>
              </span>
            )}
            isDisabled={(entry) => (lines.some((line) => line.id === entry.id) ? t('stock.manual.inList') : lines.length >= MAX_STOCK_MOVEMENT_LINES ? t('stock.manual.maxLines', { max: MAX_STOCK_MOVEMENT_LINES }) : null)}
            onPick={addLine}
            emptyText={t('stock.manual.noItems')}
            disabled={busy}
          />
          {errors.lines && <p className="text-xs text-sec-strong">{errors.lines}</p>}
          {lines.length > 0 && (
            <ul className="divide-y divide-line rounded-item border border-line">
              {lines.map((line, index) => (
                <li key={line.id} className="flex flex-wrap items-end gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{line.name}</span>
                    <span className="block text-xs text-ink-muted">{t('stock.manual.totalOnHand', { quantity: quantityText(line.onHand, line.unit) })}</span>
                    {lineError(index, 'stockItemId') && <span className="block text-xs text-sec-strong">{lineError(index, 'stockItemId')}</span>}
                  </span>
                  <Input
                    label={t('stock.manual.quantity', { unit: unitText(line.unit) })}
                    name={`movement-qty-${line.id}`}
                    inputMode="decimal"
                    step={quantityStep(line.unit)}
                    value={line.quantity}
                    onChange={(event) => setQuantity(line.id, event.target.value)}
                    error={lineError(index, 'quantity')}
                    className="w-40"
                    disabled={busy}
                  />
                  <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => removeLine(line.id)} disabled={busy}>
                    {t('stock.manual.remove')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Textarea label={kind === 'WASTE' ? t('stock.manual.wasteReason') : t('stock.manual.note')} name="movement-note" rows={2} value={note} onChange={(event) => setNote(event.target.value)} error={errors.note} required={kind === 'WASTE'} disabled={busy} />
        {Object.keys(errors).some((key) => key.startsWith('lines.') && key.endsWith('quantity') && errors[key]?.includes('çıkılamaz')) && (
          <Alert tone="warning" title={t('stock.manual.insufficientTitle')}>
            {t('stock.manual.insufficient')}
          </Alert>
        )}
      </form>
    </Modal>
  );
}
