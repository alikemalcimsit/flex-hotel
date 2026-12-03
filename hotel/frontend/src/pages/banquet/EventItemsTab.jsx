import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EVENT_ITEM_CATEGORIES,
  EVENT_ITEM_UNITS,
  MAX_EVENT_ITEMS,
  TAX_APPLIES_TO,
  saveEventItemsSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Card, EmptyState, Icon } from '@hotelos/ui';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api, withQuery } from '../../lib/api.js';
import { banquetKeys } from '../../lib/banquet.js';
import { changeItemRow, itemErrorsByRow, itemRowOf, itemsPayloadOf, linePreview, newItemRow, previewTotal } from '../../lib/banquetForm.js';
import { formatMoney, formatPercent } from '../../lib/format.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { validateWith } from '../../lib/validate.js';

/** Ekipman seçicinin bir seferde getirdiği en fazla kayıt (otelin ekipman sınırı 500; çoğu otelde bu kadarı yeter). */
const EQUIPMENT_PAGE = 200;

const CELL = 'w-full rounded-item border bg-surface px-2 py-1.5 text-sm text-ink outline-none focus:border-ink disabled:opacity-60';
const cellClass = (error) => `${CELL} ${error ? 'border-sec-strong' : 'border-line-strong'}`;

/**
 * Fiyat kalemleri (modül 37): kategori, açıklama, oturum, ekipman, kişi başı, miktar,
 * birim, birim fiyat (vergi dahil), indirim ve vergi kategorisi. Tablo bütün olarak
 * kaydedilir (sürümlü). Satırın tutarı ekranda kuruş hassasiyetiyle önizlenir; kesin
 * tutar ve vergi kayıtta sunucuda hesaplanır. Kesin etkinlikte ekipman stoğu
 * kayıtta denetlenir. Menüden gelen kalemler (modül 43) tabloda yok: üstte salt okunur
 * durur, Menü sekmesinde düzenlenir (kalem kaydı onlara dokunmaz).
 *
 * @param {{ event: any, canManage: boolean }} props
 */
export function EventItemsTab({ event, canManage }) {
  const t = useT();
  const queryClient = useQueryClient();
  const editable = canManage && !['CANCELLED', 'LOST'].includes(event.status);
  const saved = useMemo(() => event.items.filter((item) => !item.eventMenuId).map(itemRowOf), [event.items]);
  const menuItems = useMemo(() => event.items.filter((item) => item.eventMenuId), [event.items]);
  const [rows, setRows] = useState(saved);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState({});

  // Başkasının kaydı canlı gelince, düzenlenmemiş tablo tazelenir; düzenleniyorsa kullanıcının satırları korunur.
  useEffect(() => {
    if (!dirty) setRows(saved);
  }, [saved, dirty]);

  const equipment = useQuery({
    queryKey: banquetKeys.equipment({ active: 'true', pageSize: EQUIPMENT_PAGE }),
    queryFn: () => api(withQuery('/banquet/equipment', { active: 'true', page: 1, pageSize: EQUIPMENT_PAGE })),
    enabled: editable,
    staleTime: 30_000,
  });

  const save = useMutation({
    mutationFn: (body) => api(`/banquet/events/${event.id}/items`, { method: 'PUT', body: JSON.stringify(body) }),
    onSuccess: (result) => {
      queryClient.setQueryData(banquetKeys.event(event.id), result);
      queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      setDirty(false);
      setErrors({});
      toastSuccess(t('banquet.items.saved', { total: formatMoney(result.grandTotal, result.currency) }));
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(itemErrorsByRow(error.fields, rows));
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: banquetKeys.event(event.id) });
      toastError(error.message);
    },
  });

  const update = (key, field, value) => {
    setRows((current) => current.map((row) => (row.key === key ? changeItemRow(row, field, value) : row)));
    setDirty(true);
  };
  const add = (category) => {
    setRows((current) => [...current, newItemRow(category)]);
    setDirty(true);
  };
  const remove = (key) => {
    setRows((current) => current.filter((row) => row.key !== key));
    setDirty(true);
  };
  const discard = () => {
    setRows(saved);
    setDirty(false);
    setErrors({});
  };

  function submit(submitEvent) {
    submitEvent.preventDefault();
    const body = itemsPayloadOf(rows, event.updatedAt);
    const checked = validateWith(saveEventItemsSchema, body);
    if (!checked.ok) {
      setErrors(itemErrorsByRow(checked.errors, rows));
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  if (!editable) return <ReadOnlyItems event={event} />;

  const previews = rows.map((row) => linePreview(row, event.billablePax));
  const equipmentOptions = equipment.data?.items ?? [];
  const busy = save.isPending;
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Card
        title={t('banquet.event.tab.kalemler')}
        description={t('banquet.items.description', { pax: event.billablePax.toLocaleString(getIntlLocale()), basis: event.guaranteedPax ? t('banquet.events.guaranteed') : t('banquet.events.expected') })}
      >
        {errors._ && (
          <Alert tone="danger" title={t('common.notSaved')} className="mb-3">
            {Object.values(errors._).join(' · ')}
          </Alert>
        )}
        {menuItems.length > 0 && <MenuItems items={menuItems} event={event} />}
        {rows.length === 0 ? (
          <EmptyState icon="list" title={t('banquet.items.empty')} description={t('banquet.items.emptyHint')} />
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[76rem] text-sm">
              <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.06em] text-ink-muted">
                <tr>
                  <th scope="col" className="w-36 px-1.5 py-2 font-bold">{t('kitchen.recipes.kind')}</th>
                  <th scope="col" className="min-w-56 px-1.5 py-2 font-bold">{t('stock.manual.note')}</th>
                  <th scope="col" className="w-40 px-1.5 py-2 font-bold">{t('banquet.items.sessionEquipment')}</th>
                  <th scope="col" className="w-16 px-1.5 py-2 text-center font-bold">{t('banquet.items.perPerson')}</th>
                  <th scope="col" className="w-20 px-1.5 py-2 font-bold">{t('kitchen.print.colQuantity')}</th>
                  <th scope="col" className="w-24 px-1.5 py-2 font-bold">{t('kitchen.editor.unit')}</th>
                  <th scope="col" className="w-28 px-1.5 py-2 font-bold">{t('purchasing.common.unitPrice')}</th>
                  <th scope="col" className="w-16 px-1.5 py-2 font-bold">{t('banquet.items.discountPct')}</th>
                  <th scope="col" className="w-28 px-1.5 py-2 font-bold">{t('banquet.event.tax')}</th>
                  <th scope="col" className="w-28 px-1.5 py-2 text-right font-bold">{t('stock.movements.total')}</th>
                  <th scope="col" className="w-10 px-1.5 py-2"><span className="sr-only">{t('banquet.items.remove')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row, index) => {
                  const rowErrors = errors[row.key] ?? {};
                  const label = (field) => t('banquet.items.rowLabel', { number: index + 1, field: t(`banquet.items.field.${field}`) });
                  const selected = event.items.find((item) => item.equipmentId && item.equipmentId === row.equipmentId)?.equipment;
                  return (
                    <tr key={row.key} className="align-top">
                      <td className="px-1.5 py-2">
                        <select aria-label={label('category')} className={cellClass(rowErrors.category)} value={row.category} onChange={(changeEvent) => update(row.key, 'category', changeEvent.target.value)} disabled={busy}>
                          {EVENT_ITEM_CATEGORIES.map((value) => (
                            <option key={value} value={value}>
                              {t(`banquet.itemCategory.${value}`)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1.5 py-2">
                        <input aria-label={label('description')} className={cellClass(rowErrors.description)} value={row.description} maxLength={200} onChange={(changeEvent) => update(row.key, 'description', changeEvent.target.value)} disabled={busy} />
                        {rowErrors.description && <p className="mt-0.5 text-xs text-sec-strong">{rowErrors.description}</p>}
                      </td>
                      <td className="px-1.5 py-2">
                        <select aria-label={label('session')} className={cellClass(rowErrors.sessionId)} value={row.sessionId} onChange={(changeEvent) => update(row.key, 'sessionId', changeEvent.target.value)} disabled={busy}>
                          <option value="">{row.category === 'EQUIPMENT' ? t('banquet.items.pickSession') : t('banquet.items.wholeEvent')}</option>
                          {event.sessions.map((session) => (
                            <option key={session.id} value={session.id}>
                              {session.title}
                            </option>
                          ))}
                        </select>
                        {rowErrors.sessionId && <p className="mt-0.5 text-xs text-sec-strong">{rowErrors.sessionId}</p>}
                        {row.category === 'EQUIPMENT' && (
                          <>
                            <select aria-label={label('equipment')} className={`mt-1 ${cellClass(rowErrors.equipmentId)}`} value={row.equipmentId} onChange={(changeEvent) => update(row.key, 'equipmentId', changeEvent.target.value)} disabled={busy || equipment.isPending}>
                              <option value="">{equipment.isPending ? t('common.loading') : t('banquet.items.pickEquipment')}</option>
                              {selected && !equipmentOptions.some((entry) => entry.id === row.equipmentId) && <option value={row.equipmentId}>{t('banquet.items.inactiveOption', { name: selected.name })}</option>}
                              {equipmentOptions.map((entry) => (
                                <option key={entry.id} value={entry.id}>
                                  {t('banquet.items.equipmentOption', { name: entry.name, stock: entry.stockQuantity })}
                                </option>
                              ))}
                            </select>
                            {rowErrors.equipmentId && <p className="mt-0.5 text-xs text-sec-strong">{rowErrors.equipmentId}</p>}
                            {equipment.isError && <p className="mt-0.5 text-xs text-sec-strong">{t('banquet.items.equipmentFailed')}</p>}
                          </>
                        )}
                      </td>
                      <td className="px-1.5 py-2 text-center">
                        <input type="checkbox" aria-label={label('perPerson')} className="mt-2 size-4" checked={row.perPerson} onChange={(changeEvent) => update(row.key, 'perPerson', changeEvent.target.checked)} disabled={busy || row.category === 'EQUIPMENT'} />
                      </td>
                      <td className="px-1.5 py-2">
                        {row.perPerson ? (
                          <span className="block px-2 py-1.5 tabular-nums text-ink-muted" title={t('banquet.items.billablePax')}>
                            {event.billablePax}
                          </span>
                        ) : (
                          <input aria-label={label('quantity')} inputMode="decimal" className={cellClass(rowErrors.quantity)} value={row.quantity} onChange={(changeEvent) => update(row.key, 'quantity', changeEvent.target.value)} disabled={busy} />
                        )}
                        {rowErrors.quantity && <p className="mt-0.5 text-xs text-sec-strong">{rowErrors.quantity}</p>}
                      </td>
                      <td className="px-1.5 py-2">
                        <select aria-label={label('unit')} className={cellClass(rowErrors.unit)} value={row.unit} onChange={(changeEvent) => update(row.key, 'unit', changeEvent.target.value)} disabled={busy || row.perPerson}>
                          {EVENT_ITEM_UNITS.map((value) => (
                            <option key={value} value={value}>
                              {t(`banquet.itemUnit.${value}`)}
                            </option>
                          ))}
                        </select>
                        {rowErrors.unit && <p className="mt-0.5 text-xs text-sec-strong">{rowErrors.unit}</p>}
                      </td>
                      <td className="px-1.5 py-2">
                        <input aria-label={label('unitPrice')} inputMode="decimal" className={cellClass(rowErrors.unitPrice)} value={row.unitPrice} onChange={(changeEvent) => update(row.key, 'unitPrice', changeEvent.target.value)} disabled={busy} />
                        {rowErrors.unitPrice && <p className="mt-0.5 text-xs text-sec-strong">{rowErrors.unitPrice}</p>}
                      </td>
                      <td className="px-1.5 py-2">
                        <input aria-label={label('discount')} inputMode="decimal" className={cellClass(rowErrors.discountPct)} value={row.discountPct} onChange={(changeEvent) => update(row.key, 'discountPct', changeEvent.target.value)} disabled={busy} />
                        {rowErrors.discountPct && <p className="mt-0.5 text-xs text-sec-strong">{rowErrors.discountPct}</p>}
                      </td>
                      <td className="px-1.5 py-2">
                        <select aria-label={label('taxCategory')} className={cellClass(rowErrors.taxCategory)} value={row.taxCategory} onChange={(changeEvent) => update(row.key, 'taxCategory', changeEvent.target.value)} disabled={busy}>
                          {TAX_APPLIES_TO.map((value) => (
                            <option key={value} value={value}>
                              {t(`pos.taxAppliesTo.${value}`)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-1.5 py-2 pt-3.5 text-right font-semibold tabular-nums">{previews[index] === null ? '—' : formatMoney(previews[index])}</td>
                      <td className="px-1.5 py-2">
                        <button type="button" aria-label={t('banquet.items.removeRow', { number: index + 1 })} onClick={() => remove(row.key)} disabled={busy} className="mt-1 grid size-7 place-items-center rounded-item text-ink-muted hover:bg-black/[0.05] hover:text-sec-strong">
                          <Icon name="trash" className="size-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('banquet.items.add')}</span>
          {EVENT_ITEM_CATEGORIES.map((category) => (
            <Button key={category} type="button" size="sm" variant="outline" icon="plus" onClick={() => add(category)} disabled={busy || rows.length + menuItems.length >= MAX_EVENT_ITEMS}>
              {t(`banquet.itemCategory.${category}`)}
            </Button>
          ))}
        </div>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-card bg-surface px-6 py-4 shadow-card">
        <p className="text-sm text-ink-soft">
          {dirty ? (
            <>
              {t('banquet.items.preview')} <strong className="tabular-nums">{formatMoney(previewTotal([...previews, ...menuItems.map((item) => item.total)]), event.currency)}</strong> · {t('banquet.items.previewHint')}
            </>
          ) : (
            <>
              {t('banquet.items.savedTotal')} <strong className="tabular-nums">{formatMoney(event.grandTotal, event.currency)}</strong> {t('banquet.items.taxPart', { tax: formatMoney(event.taxTotal, event.currency) })}
            </>
          )}
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={discard} disabled={busy || !dirty}>
            {t('kitchen.editor.discard')}
          </Button>
          <Button type="submit" icon="check" disabled={busy || !dirty}>
            {busy ? t('common.saving') : t('banquet.items.save')}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** Menüden gelen kalemler (salt okunur; Menü sekmesinde düzenlenir). @param {{ items: any[], event: any }} props */
function MenuItems({ items, event }) {
  const t = useT();
  return (
    <div className="mb-4 rounded-panel border border-line bg-surface-muted px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('banquet.items.fromMenu')}</span>
        <Link to={`/etkinlikler/${event.id}?sekme=menu`} className="text-xs font-semibold text-ink hover:underline">
          {t('banquet.items.editInMenu')}
        </Link>
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-ink">{item.description}</span>
            <span className="tabular-nums text-ink-soft">
              {Number(item.billedQuantity).toLocaleString(getIntlLocale())} {t(`banquet.itemUnit.${item.unit}`)} × {formatMoney(item.unitPrice, event.currency)}
              {Number(item.discountPct) > 0 ? ` (${t('banquet.items.discountOf', { pct: formatPercent(item.discountPct) })})` : ''} = <strong className="text-ink">{formatMoney(item.total, event.currency)}</strong>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Kapanmış dosya ya da yetkisiz kişi: kayıtlı kalemler, sunucunun tutarlarıyla. @param {{ event: any }} props */
function ReadOnlyItems({ event }) {
  const t = useT();
  const money = (value) => formatMoney(value, event.currency);
  return (
    <Card title={t('banquet.event.tab.kalemler')}>
      {event.items.length === 0 ? (
        <EmptyState icon="list" title={t('banquet.items.empty')} description={t('banquet.items.emptyReadOnly')} />
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-bold">{t('banquet.items.colItem')}</th>
                <th scope="col" className="px-3 py-2 text-right font-bold">{t('kitchen.print.colQuantity')}</th>
                <th scope="col" className="px-3 py-2 text-right font-bold">{t('purchasing.common.unitPrice')}</th>
                <th scope="col" className="px-3 py-2 text-right font-bold">{t('banquet.event.tax')}</th>
                <th scope="col" className="px-3 py-2 text-right font-bold">{t('stock.movements.total')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {event.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-3 py-2">
                    <span className="block font-semibold">{item.description}</span>
                    <span className="block text-xs text-ink-muted">
                      {t(`banquet.itemCategory.${item.category}`)}
                      {item.equipment ? ` · ${item.equipment.name}` : ''}
                      {Number(item.discountPct) > 0 ? ` · ${t('banquet.items.discountOf', { pct: formatPercent(item.discountPct) })}` : ''}
                      {item.eventMenuId ? t('banquet.items.fromMenuShort') : ''}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    {Number(item.billedQuantity).toLocaleString(getIntlLocale())} {t(`banquet.itemUnit.${item.unit}`)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(item.unitPrice)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-muted">{money(item.taxAmount)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{money(item.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-line">
              <tr>
                <th scope="row" colSpan={3} className="px-3 py-2 text-left">
                  {t('purchasing.openLines.total')}
                </th>
                <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{money(event.taxTotal)}</td>
                <td className="px-3 py-2 text-right font-bold tabular-nums">{money(event.grandTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}
