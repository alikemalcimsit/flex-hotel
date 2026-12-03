import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MAX_EVENT_MENUS,
  MAX_MENU_REASON_LENGTH,
  TAX_APPLIES_TO,
  reopenEventMenuSchema,
  saveEventMenuSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { Modal } from '../../components/Modal.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { SearchPicker } from '../../components/SearchPicker.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { banquetKeys, dayText, wallRange, wallText } from '../../lib/banquet.js';
import { formatMoney, formatPercent } from '../../lib/format.js';
import { useFnbLive } from '../../lib/kitchen.js';
import { allergenText, foodCostTone, pctText, policyPctText, quantityText } from '../../lib/kitchenFormat.js';
import { eventMenuFormOf, eventMenuFromCatalog, eventMenuPayloadOf } from '../../lib/menuForm.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { REQUEST_STATUS_TONES } from '../../lib/purchasingFormat.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { CoursesEditor } from './CoursesEditor.jsx';
import { PurchaseRequestDialog } from './PurchaseRequestDialog.jsx';

const CLOSED_FOR_MENU = Object.freeze(['COMPLETED', 'CANCELLED', 'LOST']);

/**
 * Kesin olmayan dosyada ihtiyacın neden "olası" sayıldığı (talep yalnız kesin dosyadan açılır).
 * @param {(key: string) => string} t @param {string} status
 */
function unplannedText(t, status) {
  if (status === 'COMPLETED') return t('banquet.menu.unplannedCompleted');
  if (status === 'CANCELLED' || status === 'LOST') return t('banquet.menu.unplannedClosed');
  return t('banquet.menu.unplannedTentative');
}

/**
 * Etkinlik dosyasının Menü sekmesi (modül 43): oturumların menüleri (katalogdan kopya, etkinlikte
 * uyarlama), porsiyon planı (fazla hazırlık payıyla), alerjenler, maliyet ve gıda maliyeti
 * (reçete görme izniyle), mutfağa kesinleştirme / gerekçeyle yeniden açma, etkinliğin malzeme
 * ihtiyacı ve satın alma talebine çevirme, açılmış talepler.
 *
 * @param {{ event: any }} props
 */
export function EventMenuTab({ event }) {
  const t = useT();
  const can = useCan();
  const queryClient = useQueryClient();
  useFnbLive();
  const query = useQuery({ queryKey: banquetKeys.fnb(event.id), queryFn: () => api(`/banquet/events/${event.id}/fnb`) });
  const [dialog, setDialog] = useState(null);

  const action = useMutation({
    mutationFn: ({ method, path, body }) => api(`/banquet/events/${event.id}/menus${path}`, { method, body: JSON.stringify(body) }),
    onSuccess: (result, { success }) => {
      queryClient.setQueryData(banquetKeys.fnb(event.id), result);
      queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      setDialog(null);
      toastSuccess(success);
    },
    onError: (error) => {
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      toastError(error.code === 'STALE_WRITE' ? t('banquet.event.stale') : error.message);
    },
  });

  if (query.isPending || query.isError) return <QueryFallback query={query} errorTitle={t('banquet.menu.loadFailed')} />;
  const fnb = query.data;
  const canManage = can(PERMISSIONS.BANQUET_MANAGE) && !CLOSED_FOR_MENU.includes(event.status);
  const canRequest = can(PERMISSIONS.PURCHASING_REQUEST) && fnb.planned;
  const version = fnb.event.updatedAt;
  const run = (method, path, body, success) => action.mutate({ method, path, body: { expectedUpdatedAt: version, ...body }, success });
  const busy = action.isPending;
  const shortfalls = fnb.needs.filter((row) => Number(row.shortfall) > 0);

  return (
    <div className="flex flex-col gap-4">
      <MenuSummary event={event} fnb={fnb} canManage={canManage} onAdd={() => setDialog({ kind: 'edit', menu: null })} />

      {fnb.menus.length === 0 ? (
        <Card>
          <EmptyState
            icon="utensils"
            title={t('banquet.menu.empty')}
            description={event.sessions.length ? t('banquet.menu.emptyHint') : t('banquet.menu.emptyNoSessions')}
          />
        </Card>
      ) : (
        fnb.menus.map((menu) => (
          <MenuCard
            key={menu.id}
            menu={menu}
            currency={event.currency}
            canManage={canManage}
            canFinalize={canManage && event.status === 'DEFINITE'}
            busy={busy}
            onEdit={() => setDialog({ kind: 'edit', menu })}
            onDelete={() => setDialog({ kind: 'delete', menu })}
            onFinalize={() => setDialog({ kind: 'finalize', menu })}
            onReopen={() => setDialog({ kind: 'reopen', menu })}
          />
        ))
      )}

      {fnb.menus.length > 0 && (
        <NeedsCard
          fnb={fnb}
          currency={event.currency}
          canRequest={canRequest && shortfalls.length > 0}
          onRequest={() => setDialog({ kind: 'request' })}
        />
      )}
      {fnb.requests.length > 0 && <RequestsCard requests={fnb.requests} />}

      {dialog?.kind === 'edit' && <EventMenuDialog event={event} fnb={fnb} menu={dialog.menu} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          open
          title={t('banquet.menu.removeTitle')}
          message={t('banquet.menu.removeMessage', { name: dialog.menu.name })}
          confirmLabel={t('banquet.items.remove')}
          isPending={busy}
          onConfirm={() => run('DELETE', `/${dialog.menu.id}`, {}, t('banquet.menu.removed'))}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'finalize' && (
        <ConfirmDialog
          open
          title={t('banquet.menu.finalizeTitle')}
          message={t('banquet.menu.finalizeMessage', { name: dialog.menu.name, guests: dialog.menu.guests, production: dialog.menu.productionGuests })}
          confirmLabel={t('banquet.status.confirm')}
          confirmVariant="primary"
          confirmIcon="lock"
          isPending={busy}
          onConfirm={() => run('POST', `/${dialog.menu.id}/finalize`, {}, t('banquet.menu.finalized'))}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'reopen' && <ReopenDialog menu={dialog.menu} busy={busy} onConfirm={(reason) => run('POST', `/${dialog.menu.id}/reopen`, { reason }, t('banquet.menu.reopened'))} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'request' && <PurchaseRequestDialog scope={{ eventId: event.id }} rows={shortfalls} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** @param {{ event: any, fnb: any, canManage: boolean, onAdd: () => void }} props */
function MenuSummary({ event, fnb, canManage, onAdd }) {
  const t = useT();
  const { today } = useHotelToday();
  const overdue = fnb.finalizeDueDay && fnb.finalizeDueDay <= today;
  return (
    <Card
      title={t('banquet.menu.summaryTitle')}
      description={t('banquet.menu.summaryDescription', { pax: fnb.event.billablePax.toLocaleString(getIntlLocale()), basis: fnb.event.guaranteedPax ? t('banquet.events.guaranteed') : t('banquet.events.expected'), pct: policyPctText(fnb.overproductionPct) })}
      actions={
        canManage && (
          <Button type="button" icon="plus" onClick={onAdd} disabled={!event.sessions.length || fnb.menus.length >= MAX_EVENT_MENUS}>
            {t('banquet.menu.add')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3">
        {fnb.finalizeDueDay && (
          <Alert tone={overdue ? 'warning' : 'info'} title={overdue ? t('banquet.menu.finalizeDueTitle') : t('banquet.menu.finalizeTitleShort')}>
            {t('banquet.menu.finalizeDue', { date: dayText(fnb.finalizeDueDay) })}
          </Alert>
        )}
        {!fnb.planned && fnb.menus.length > 0 && <Alert tone="info">{unplannedText(t, fnb.event.status)}</Alert>}
        {fnb.totals && fnb.menus.length > 0 && (
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('banquet.menu.revenue')}</dt>
              <dd className="font-semibold tabular-nums">{formatMoney(fnb.totals.netRevenue, event.currency)}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('kitchen.editor.foodCost')}</dt>
              <dd className="font-semibold tabular-nums">{formatMoney(fnb.totals.cost, event.currency)}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('banquet.menu.foodCostPct')}</dt>
              <dd>
                <Badge tone={foodCostTone(fnb.totals.foodCostPct)}>{pctText(fnb.totals.foodCostPct)}</Badge>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('banquet.menu.menus')}</dt>
              <dd className="font-semibold">
                {fnb.menus.length} · {t('banquet.menu.finalCount', { count: fnb.menus.filter((menu) => menu.finalizedAt).length })}
              </dd>
            </div>
          </dl>
        )}
      </div>
    </Card>
  );
}

/**
 * @param {{ menu: any, currency: string, canManage: boolean, canFinalize: boolean, busy: boolean, onEdit: () => void, onDelete: () => void, onFinalize: () => void, onReopen: () => void }} props
 */
function MenuCard({ menu, currency, canManage, canFinalize, busy, onEdit, onDelete, onFinalize, onReopen }) {
  const t = useT();
  const finalized = Boolean(menu.finalizedAt);
  return (
    <Card
      title={`${menu.name} · ${menu.session.title}`}
      description={t('banquet.menu.cardMeta', { serve: wallText(menu.serveLocal), venue: menu.session.venueName, guests: menu.guests.toLocaleString(getIntlLocale()), fixed: menu.guestsFixed ? t('banquet.menu.fixedGuests') : '', production: menu.productionGuests.toLocaleString(getIntlLocale()) })}
      actions={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Badge tone={finalized ? 'success' : 'warning'}>{finalized ? t('banquet.menu.final') : t('banquet.menu.draft')}</Badge>
          {canManage && !finalized && (
            <>
              <Button type="button" size="sm" variant="outline" icon="pencil" onClick={onEdit} disabled={busy}>
                {t('kitchen.common.edit')}
              </Button>
              <Button type="button" size="sm" variant="ghost" icon="trash" onClick={onDelete} disabled={busy}>
                {t('banquet.items.remove')}
              </Button>
            </>
          )}
          {canFinalize && !finalized && (
            <Button type="button" size="sm" icon="lock" onClick={onFinalize} disabled={busy || menu.issues.length > 0}>
              {t('banquet.menu.finalizeTitle')}
            </Button>
          )}
          {canManage && finalized && (
            <Button type="button" size="sm" variant="outline" icon="rotateCcw" onClick={onReopen} disabled={busy}>
              {t('banquet.menu.reopen')}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {menu.issues.length > 0 && (
          <Alert tone="warning" title={t('banquet.menu.issues')}>
            {menu.issues.join(' · ')}
          </Alert>
        )}
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink-soft">
          <span>
            {t('banquet.items.perPerson')} <strong className="text-ink">{formatMoney(menu.pricePerPerson, currency)}</strong>
            {Number(menu.discountPct) > 0 ? ` (${t('banquet.items.discountOf', { pct: formatPercent(menu.discountPct) })})` : ''}
          </span>
          {menu.item && (
            <span>
              {t('banquet.items.colItem')} <strong className="text-ink">{formatMoney(menu.item.total, currency)}</strong>
            </span>
          )}
          {menu.sourceMenu && <span>{t('banquet.menu.catalog', { name: menu.sourceMenu.name })}</span>}
          {finalized && <span>{t('banquet.menu.finalizedBy', { name: menu.finalizedBy })}</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th className="py-2 pr-2">{t('banquet.menu.colCourseDish')}</th>
                <th className="py-2 pr-2 text-right">{t('banquet.courses.served')}</th>
                <th className="py-2 pr-2 text-right">{t('banquet.menu.colToPrepare')}</th>
                {menu.cost && <th className="py-2 pr-2 text-right">{t('kitchen.editor.portionCost')}</th>}
                <th className="py-2">{t('kitchen.stockItems.colAllergens')}</th>
              </tr>
            </thead>
            <tbody>
              {menu.courses.map((course) =>
                course.dishes.map((dish, index) => (
                  <tr key={dish.id} className="border-b border-line last:border-0">
                    <td className="py-2 pr-2">
                      {index === 0 && (
                        <span className="block text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
                          {course.name} · {t(`banquet.courseMode.${course.mode}`)}
                        </span>
                      )}
                      <span className="font-semibold text-ink">{dish.label ?? dish.recipe.name}</span>
                      {dish.label && <span className="ml-1 text-xs text-ink-muted">({dish.recipe.name})</span>}
                      {!dish.recipe.isActive && <span className="ml-1 text-xs font-semibold text-warning-ink">{t('banquet.menu.recipeInactive')}</span>}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">{t('banquet.common.pax', { count: dish.servedGuests.toLocaleString(getIntlLocale()) })}</td>
                    <td className="py-2 pr-2 text-right font-semibold tabular-nums">{t('banquet.menu.portions', { count: dish.portions.toLocaleString(getIntlLocale()) })}</td>
                    {menu.cost && <td className="py-2 pr-2 text-right tabular-nums">{formatMoney(dish.costPerPortion, currency)}</td>}
                    <td className="py-2 text-xs text-ink-soft">{allergenText(dish.allergens)}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
          <span className="text-ink-soft">
            {t('banquet.menu.allergens')} <strong className="text-ink">{allergenText(menu.allergens)}</strong>
          </span>
          {menu.cost && (
            <>
              <span className="text-ink-soft">
                {t('kitchen.recipes.colCost')} <strong className="text-ink">{formatMoney(menu.cost.total, currency)}</strong> {t('banquet.menu.perGuest', { amount: formatMoney(menu.cost.perGuest, currency) })}
              </span>
              <Badge tone={foodCostTone(menu.cost.foodCostPct)}>{t('banquet.menu.foodCostBadge', { pct: pctText(menu.cost.foodCostPct) })}</Badge>
              {menu.cost.missing > 0 && <span className="text-xs font-semibold text-warning-ink">{t('banquet.menu.missingCost', { count: menu.cost.missing })}</span>}
            </>
          )}
        </div>
        {menu.notes && <p className="rounded-item bg-surface-muted px-3 py-2 text-sm text-ink-soft">{t('banquet.menu.kitchenNoteValue', { note: menu.notes })}</p>}
      </div>
    </Card>
  );
}

/** @param {{ fnb: any, currency: string, canRequest: boolean, onRequest: () => void }} props */
function NeedsCard({ fnb, currency, canRequest, onRequest }) {
  const t = useT();
  const groups = new Map();
  for (const row of fnb.needs) {
    if (!groups.has(row.group)) groups.set(row.group, []);
    groups.get(row.group).push(row);
  }
  return (
    <Card
      title={t('banquet.page.needs')}
      description={fnb.planned ? t('banquet.menu.needsHint') : unplannedText(t, fnb.event.status)}
      actions={
        canRequest && (
          <Button type="button" icon="send" onClick={onRequest}>
            {t('banquet.menu.toRequest')}
          </Button>
        )
      }
    >
      {fnb.needs.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('banquet.menu.noNeeds')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-line text-left text-[0.7rem] uppercase tracking-[0.08em] text-ink-muted">
              <tr>
                <th className="py-2 pr-2">{t('kitchen.stockItems.colItem')}</th>
                <th className="py-2 pr-2 text-right">{t('kitchen.print.colNeed')}</th>
                {fnb.planned && <th className="py-2 pr-2 text-right">{t('kitchen.print.colRequested')}</th>}
                {fnb.planned && <th className="py-2 pr-2 text-right">{t('kitchen.print.colShortfall')}</th>}
                <th className="py-2 pr-2">{t('banquet.menu.colInKitchen')}</th>
                {fnb.totals && <th className="py-2 text-right">{t('banquet.menu.colEstCost')}</th>}
              </tr>
            </thead>
            {[...groups].map(([group, rows]) => (
              <tbody key={group}>
                <tr>
                  <th colSpan={6} className="pb-1 pt-3 text-left text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
                    {t(`kitchen.stockGroup.${group}`)}
                  </th>
                </tr>
                {rows.map((row) => (
                  <tr key={row.stockItemId} className="border-b border-line last:border-0">
                    <td className="py-1.5 pr-2">
                      <span className="font-semibold text-ink">{row.name}</span>
                      {!row.isActive && <span className="ml-1 text-xs text-warning-ink">{t('stock.levels.inactive')}</span>}
                    </td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{quantityText(row.needed, row.unit)}</td>
                    {fnb.planned && <td className="py-1.5 pr-2 text-right tabular-nums text-ink-soft">{quantityText(row.requested, row.unit)}</td>}
                    {fnb.planned && (
                      <td className={`py-1.5 pr-2 text-right font-semibold tabular-nums ${Number(row.shortfall) > 0 ? 'text-warning-ink' : 'text-success-ink'}`}>
                        {Number(row.shortfall) > 0 ? quantityText(row.shortfall, row.unit) : t('banquet.menu.none')}
                      </td>
                    )}
                    <td className="py-1.5 pr-2 text-ink-soft">{dayText(row.needDay)}</td>
                    {fnb.totals && <td className="py-1.5 text-right tabular-nums">{formatMoney(row.possibleCost, currency)}</td>}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </Card>
  );
}

/** @param {{ requests: any[] }} props */
function RequestsCard({ requests }) {
  const t = useT();
  return (
    <Card title={t('banquet.menu.requests')} description={t('banquet.menu.requestsHint')}>
      <ul className="flex flex-col divide-y divide-line text-sm">
        {requests.map((request) => (
          <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <Link to={`/satin-alma/talepler/${request.id}`} className="font-mono font-semibold text-ink hover:underline">
              {request.number}
            </Link>
            <span className="text-ink-soft">
              {t('banquet.menu.requestMeta', { lines: request.lines, date: dayText(request.neededBy), by: request.requestedBy })}
            </span>
            <Badge tone={REQUEST_STATUS_TONES[request.status]}>{t(`purchasing.requestStatus.${request.status}`)}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** @param {{ menu: any, busy: boolean, onConfirm: (reason: string) => void, onClose: () => void }} props */
function ReopenDialog({ menu, busy, onConfirm, onClose }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(reopenEventMenuSchema, { expectedUpdatedAt: new Date().toISOString(), reason });
    if (!checked.ok) return setError(checked.errors.reason ?? t('purchasing.reason.invalid'));
    setError(null);
    onConfirm(reason.trim());
  }
  return (
    <Modal
      open
      size="sm"
      title={t('banquet.menu.reopenTitle')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="menu-reopen-form" icon="rotateCcw" disabled={busy}>
            {busy ? t('stock.counts.opening') : t('banquet.menu.reopen')}
          </Button>
        </>
      }
    >
      <form id="menu-reopen-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">{t('banquet.menu.reopenHint', { name: menu.name })}</p>
        <Textarea label={t('purchasing.reason.label')} name="menu-reopen-reason" rows={3} maxLength={MAX_MENU_REASON_LENGTH} value={reason} onChange={(event) => setReason(event.target.value)} error={error ?? undefined} required disabled={busy} />
      </form>
    </Modal>
  );
}

/**
 * Etkinlik menüsü ekle / düzenle: oturum, katalogdan kopya (yalnız eklerken), ad, servis günü ve
 * saati, öğünün kendi kişisi (boş: etkinliğin kişisi), fiyat, indirim, vergi, mutfak notu, kurslar.
 * @param {{ event: any, fnb: any, menu: any | null, onClose: () => void }} props
 */
function EventMenuDialog({ event, fnb, menu, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => (menu ? eventMenuFormOf(menu) : eventMenuFromCatalog(event.sessions[0], null)));
  const [errors, setErrors] = useState({});
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const set = (key) => (changeEvent) => setForm((current) => ({ ...current, [key]: changeEvent.target.value }));

  const save = useMutation({
    mutationFn: (body) => (menu ? api(`/banquet/events/${event.id}/menus/${menu.id}`, { method: 'PUT', body: JSON.stringify(body) }) : apiPost(`/banquet/events/${event.id}/menus`, body)),
    onSuccess: (result) => {
      queryClient.setQueryData(banquetKeys.fnb(event.id), result);
      queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      toastSuccess(menu ? t('banquet.menu.saved') : t('banquet.menu.added'));
      onClose();
    },
    onError: (error) => {
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: banquetKeys.all });
      toastError(error.code === 'STALE_WRITE' ? t('banquet.event.stale') : error.message);
    },
  });

  async function pickCatalog(entry) {
    setLoadingCatalog(true);
    try {
      const catalog = await queryClient.fetchQuery({ queryKey: banquetKeys.menu(entry.id), queryFn: () => api(`/banquet/menus/${entry.id}`) });
      const session = event.sessions.find((candidate) => candidate.id === form.sessionId) ?? event.sessions[0];
      setForm((current) => ({ ...eventMenuFromCatalog(session, catalog), serveAt: current.serveAt, sessionId: current.sessionId, guests: current.guests, notes: current.notes }));
      if (catalog.minGuests && fnb.event.billablePax < catalog.minGuests) toastError(t('banquet.menu.minGuests', { name: catalog.name, min: catalog.minGuests, pax: fnb.event.billablePax }));
    } catch (error) {
      toastError(error.message);
    } finally {
      setLoadingCatalog(false);
    }
  }

  function changeSession(sessionId) {
    const session = event.sessions.find((candidate) => candidate.id === sessionId);
    setForm((current) => ({ ...current, sessionId, serveAt: session ? session.startLocal : current.serveAt }));
  }

  function submit(submitEvent) {
    submitEvent.preventDefault();
    const body = eventMenuPayloadOf(form, fnb.event.updatedAt);
    const checked = validateWith(saveEventMenuSchema, body);
    if (!checked.ok) {
      setErrors(checked.errors);
      toastError(t('banquet.menu.formErrors'));
      return;
    }
    setErrors({});
    save.mutate(body);
  }

  const busy = save.isPending || loadingCatalog;
  const session = event.sessions.find((candidate) => candidate.id === form.sessionId);
  const guests = Number(String(form.guests).trim()) || fnb.event.billablePax;
  return (
    <Modal
      open
      size="xl"
      title={menu ? t('banquet.menu.editTitle', { name: menu.name }) : t('banquet.menu.add')}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="event-menu-form" icon="check" disabled={busy}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="event-menu-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
        {!menu && (
          <div className="flex flex-col gap-2">
            <SearchPicker
              label={t('banquet.menu.fromCatalog')}
              placeholder={t('banquet.menu.catalogSearch')}
              queryOf={(search) => ({ queryKey: banquetKeys.menus({ search, active: 'true', picker: true }), queryFn: () => api(withQuery('/banquet/menus', { search: search || undefined, active: 'true', page: 1, pageSize: 30 })) })}
              itemsOf={(data) => data?.items ?? []}
              renderItem={(entry) => (
                <span>
                  <span className="font-semibold">{entry.name}</span>{' '}
                  <span className="text-xs text-ink-muted">
                    · {t('banquet.menu.catalogMeta', { price: formatMoney(entry.pricePerPerson, event.currency), courses: entry.courseCount })}{entry.minGuests ? t('banquet.menu.catalogMin', { min: entry.minGuests }) : ''}
                  </span>
                </span>
              )}
              onPick={pickCatalog}
              emptyText={t('banquet.menu.noCatalog')}
              disabled={busy}
            />
            {loadingCatalog && <Spinner label={t('banquet.menu.loadingCatalog')} className="justify-start" />}
            {form.sourceMenuId && <p className="text-xs text-ink-muted">{t('banquet.menu.copied')}</p>}
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <Select
            label={t('banquet.menu.session')}
            name="event-menu-session"
            options={event.sessions.map((entry) => ({ value: entry.id, label: `${entry.title} · ${wallRange(entry.startLocal, entry.endLocal)}` }))}
            value={form.sessionId}
            onChange={(changeEvent) => changeSession(changeEvent.target.value)}
            error={errors.sessionId}
            disabled={busy}
            className="md:col-span-2"
          />
          <Input
            label={t('banquet.menu.serveDay')}
            name="event-menu-day"
            type="date"
            value={form.serveAt.slice(0, 10)}
            onChange={(changeEvent) => setForm((current) => ({ ...current, serveAt: `${changeEvent.target.value}T${current.serveAt.slice(11, 16)}` }))}
            error={errors.serveAt}
            disabled={busy}
          />
          <Input
            label={t('banquet.menu.serveTime')}
            name="event-menu-time"
            type="time"
            value={form.serveAt.slice(11, 16)}
            onChange={(changeEvent) => setForm((current) => ({ ...current, serveAt: `${current.serveAt.slice(0, 10)}T${changeEvent.target.value}` }))}
            disabled={busy}
          />
          <Input label={t('banquet.menu.name')} name="event-menu-name" value={form.name} onChange={set('name')} error={errors.name} required disabled={busy} className="md:col-span-2" />
          <div className="flex flex-col gap-1">
            <Input label={t('banquet.menu.guestsLabel')} name="event-menu-guests" type="number" min={1} placeholder={String(fnb.event.billablePax)} value={form.guests} onChange={set('guests')} error={errors.guests} disabled={busy} />
            <p className="text-xs text-ink-muted">{t('banquet.menu.guestsHint', { pax: fnb.event.billablePax })}</p>
          </div>
          <Input label={t('banquet.menu.priceLabel', { currency: event.currency })} name="event-menu-price" inputMode="decimal" value={form.pricePerPerson} onChange={set('pricePerPerson')} error={errors.pricePerPerson} required disabled={busy} />
          <Input label={t('banquet.menu.discount')} name="event-menu-discount" inputMode="decimal" value={form.discountPct} onChange={set('discountPct')} error={errors.discountPct} disabled={busy} />
          <Select label={t('banquet.menu.taxCategory')} name="event-menu-tax" options={TAX_APPLIES_TO.map((value) => ({ value, label: t(`pos.taxAppliesTo.${value}`) }))} value={form.taxCategory} onChange={set('taxCategory')} error={errors.taxCategory} disabled={busy} />
          <Textarea label={t('banquet.menu.kitchenNote')} name="event-menu-notes" rows={2} placeholder={t('banquet.menu.kitchenNotePlaceholder')} value={form.notes} onChange={set('notes')} error={errors.notes} disabled={busy} className="md:col-span-2" />
        </div>
        {session && <p className="text-xs text-ink-muted">{t('banquet.menu.serveWithin', { range: wallRange(session.startLocal, session.endLocal) })}</p>}
        <CoursesEditor courses={form.courses} onChange={(courses) => setForm((current) => ({ ...current, courses }))} withCounts guests={guests} errors={errors} disabled={busy} currency={event.currency} />
      </form>
    </Modal>
  );
}
