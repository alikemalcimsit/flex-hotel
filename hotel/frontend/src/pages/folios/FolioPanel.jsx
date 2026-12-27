import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FOLIO_ITEMS_PAGE_SIZE, PAYMENTS_PAGE_SIZE, folioActionError } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Icon, Spinner } from '@hotelos/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { MoneyText } from '../../components/MoneyText.jsx';
import { useI18n, useT } from '../../i18n/index.jsx';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { FOLIO_STATUS_TONES, balanceTone, folioKeys, taxLabel } from '../../lib/folios.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { absolute, cashKeys } from '../../lib/payments.js';
import { openPdf } from '../../lib/pdf.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { toastSuccess } from '../../store/toast.js';
import { SourceInvoice } from '../invoicing/SourceInvoice.jsx';
import { EditPayerDialog, PostChargeDialog, ReopenFolioDialog, VoidItemDialog } from './FolioDialogs.jsx';
import { FolioItemsTable } from './FolioItemsTable.jsx';
import { MergeDialog, SplitDialog, TransferDialog } from './FolioMoveDialogs.jsx';
import { FolioPayments } from './FolioPayments.jsx';
import { folioStatusText, itemTypeText } from './labels.js';
import { PaidOutDialog } from './PaidOutDialog.jsx';
import { PaymentDialog, VoidPaymentDialog } from './PaymentDialogs.jsx';
import { SplitItemDialog } from './SplitItemDialog.jsx';

/**
 * Pencereler: folyo adı, durum, bakiye.
 * @param {{ folios: object[], selectedId?: string, onSelect: (id: string) => void }} props
 */
export function FolioTabs({ folios, selectedId, onSelect }) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('folio.stay.tabs')}>
      {folios.map((folio) => {
        const active = folio.id === selectedId;
        return (
          <button
            key={folio.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(folio.id)}
            className={`flex min-w-[10rem] flex-col items-start gap-1 rounded-card border px-4 py-3 text-left transition-colors ${
              active ? 'border-ink bg-surface shadow-card' : 'border-line bg-surface-muted hover:border-line-strong'
            }`}
          >
            <span className="flex items-center gap-2 text-sm font-bold text-ink">
              {folio.name}
              {(folio.pendingVoids > 0 || folio.pendingPayments > 0) && (
                <Icon name="clock" className="size-3.5 text-warning-ink" title={t('folio.stay.tabPending')} />
              )}
            </span>
            <span className="flex items-center gap-2">
              <Badge tone={FOLIO_STATUS_TONES[folio.status]}>{folioStatusText(folio.status)}</Badge>
              <span className="text-xs font-semibold tabular-nums text-ink-soft">{formatMoney(folio.balance, folio.currency)}</span>
            </span>
            {folio.payerAgencyId && <span className="text-xs text-info-ink">{t('stay.folio.agencyWindow')}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Seçili folyo: toplamlar, işlemler, döküm, vergi özeti, ödemeler. Konaklamanın ve müşteri hesabının (paket B)
 * ekranı aynı parçayı kullanır; farkları `owner` söyler.
 *
 * - `inHouse`: misafir içeride; son açık folyosu kapanmaz, ama ara hesap kesilebilir (yeni folyo açılır).
 * - `ended`: konaklama bitti; kapanışta fatura hatırlatılır.
 * - `activeRoutes`: harcamaları bu folyoya düşen oda sayısı (grup hesabı).
 * - `canAdvance`: açık hesapta ara hesap anlamlı mı (içerideki misafir, müşteri hesabı).
 *
 * @param {{
 *   folio: object,
 *   owner: { account?: boolean, inHouse: boolean, ended: boolean, activeRoutes: number, canAdvance: boolean, readOnly?: boolean },
 *   siblings: object[], onChanged: () => void, onSelect: (id: string) => void,
 * }} props
 */
export function FolioPanel({ folio, owner, siblings, onChanged, onSelect }) {
  const t = useT();
  const can = useCan();
  const canPost = can(PERMISSIONS.FOLIO_POST);
  const canAdjust = can(PERMISSIONS.FOLIO_ADJUST);
  const canReceive = can(PERMISSIONS.PAYMENT_RECEIVE);
  const canRefund = can(PERMISSIONS.PAYMENT_REFUND);
  const queryClient = useQueryClient();
  const [includeVoided, setIncludeVoided] = useState(true);
  const [selected, setSelected] = useState(() => new Set());
  const [dialog, setDialog] = useState(null);

  const detail = useQuery({ queryKey: folioKeys.folio(folio.id), queryFn: () => api(`/folios/${folio.id}`) });
  const items = useInfiniteQuery({
    queryKey: folioKeys.items(folio.id, includeVoided),
    queryFn: ({ pageParam }) =>
      api(withQuery(`/folios/${folio.id}/items`, { cursor: pageParam ?? undefined, limit: FOLIO_ITEMS_PAGE_SIZE, includeVoided })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const payments = useInfiniteQuery({
    queryKey: folioKeys.payments(folio.id),
    queryFn: ({ pageParam }) => api(withQuery(`/folios/${folio.id}/payments`, { cursor: pageParam ?? undefined, limit: PAYMENTS_PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const refundable = payments.data?.pages[0]?.refundable ?? null;

  // Seçili kalem artık bu folyoda değilse (aktarıldı, iptal edildi) seçimden düşer.
  const loadedIds = items.data?.pages.flatMap((page) => page.items.map((item) => item.id)).join(',') ?? '';
  useEffect(() => {
    const present = new Set(loadedIds.split(',').filter(Boolean));
    setSelected((current) => new Set([...current].filter((id) => present.has(id))));
  }, [loadedIds]);

  const close = useMutation({
    mutationFn: ({ openNext }) => apiPost(`/folios/${folio.id}/close`, { openNext }),
    onSuccess: (_result, { openNext }) => {
      toastSuccess(t(openNext ? 'folio.interim.done' : 'folio.panel.closed', { name: folio.name }));
      setDialog(null);
      // Ara hesapta kapanan folyoda kalınır: döküm ve fatura düğmesi onda.
      if (openNext) onSelect?.(folio.id);
      onChanged();
    },
  });

  const open = folio.status === 'OPEN';
  // Sunucunun kuralıyla aynı: düğme neden kapalı olduğunu söyler (sunucu yine denetler).
  const balanceState = { balanceZero: Number(folio.balance) === 0, pendingVoids: folio.pendingVoids, pendingPayments: folio.pendingPayments };
  const closeBlocked = folioActionError(folio, 'close', {
    ...balanceState,
    activeRoutes: owner.activeRoutes,
    lastOpenOfInHouseStay: owner.inHouse && !siblings.some((row) => row.id !== folio.id && row.status === 'OPEN'),
  });
  // Ara hesapta yeni folyo açıldığı için yapısal engeller düşer; bakiye ve onaylar yine aranır.
  const interimBlocked = folioActionError(folio, 'close', balanceState) ?? (Number(folio.chargesTotal) === 0 ? t('folio.interim.nothing') : null);
  const selectedIds = [...selected];
  const done = () => {
    setSelected(new Set());
    onChanged();
  };
  const paymentDone = () => {
    onChanged();
    queryClient.invalidateQueries({ queryKey: cashKeys.all });
  };
  const paymentTarget = { folioId: folio.id, name: folio.name, currency: folio.currency, balance: folio.balance, refundable };
  const interim = dialog?.kind === 'interim';

  return (
    <section className="flex flex-col gap-5 rounded-card bg-surface p-5 shadow-card" aria-label={folio.name}>
      {folio.status === 'TRANSFERRED' && folio.mergedInto && (
        <Alert tone="info" title={t('folio.panel.mergedTitle')}>
          {t('folio.panel.mergedPrefix')}{' '}
          <Link className="font-semibold underline-offset-2 hover:underline" to={folio.mergedInto.path}>
            {folio.mergedInto.houseAccountId
              ? t('folio.panel.mergedAccount', { code: folio.mergedInto.confirmationCode, name: folio.mergedInto.guestName })
              : t('folio.panel.mergedTarget', { room: folio.mergedInto.roomNumber ?? '—', guest: folio.mergedInto.guestName, name: folio.mergedInto.name })}
          </Link>{' '}
          {t('folio.panel.mergedSuffix', { date: formatDate(folio.mergedAt), user: folio.mergedBy })}
        </Alert>
      )}
      {folio.status === 'CLOSED' && (
        <Alert tone="info" title={t('folio.panel.closedTitle', { date: formatDate(folio.closedAt), user: folio.closedBy ?? '' })}>
          {t('folio.panel.closedHint')}
        </Alert>
      )}
      {folio.status === 'CLOSED' && Number(folio.chargesTotal) > 0 && <SourceInvoice kind="folio" id={folio.id} />}

      <Totals folio={folio} detail={detail} />

      {open && !owner.readOnly && (canReceive || canRefund) && (
        <div className="flex flex-wrap items-center gap-2">
          {canReceive && (
            <Button icon="wallet" onClick={() => setDialog({ kind: 'payment' })}>{t('folio.panel.takePayment')}</Button>
          )}
          {canRefund && (
            <span title={refundable !== null && Number(refundable) <= 0 ? t('folio.panel.nothingToRefund') : undefined}>
              <Button variant="outline" icon="rotateCcw" disabled={refundable === null || Number(refundable) <= 0} onClick={() => setDialog({ kind: 'refund' })}>
                {t(owner.account ? 'folio.panel.refundCustomer' : 'folio.panel.refund')}
              </Button>
            </span>
          )}
          {canReceive && (
            <Button variant="outline" icon="banknote" onClick={() => setDialog({ kind: 'paidOut' })}>{t(owner.account ? 'folio.paidOut.customer' : 'folio.paidOut.button')}</Button>
          )}
          {Number(folio.balance) < 0 && (
            <span className="text-sm text-warning-ink">{t('folio.panel.guestCredit', { amount: formatMoney(absolute(folio.balance), folio.currency) })}</span>
          )}
        </div>
      )}

      {open && !owner.readOnly && canPost && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" icon="plus" onClick={() => setDialog({ kind: 'charge' })}>{t('folio.panel.addCharge')}</Button>
          <Button variant="outline" icon="arrowRight" disabled={selectedIds.length === 0} onClick={() => setDialog({ kind: 'transfer' })}>
            {selectedIds.length ? t('folio.panel.transferCount', { count: selectedIds.length }) : t('folio.panel.transfer')}
          </Button>
          <Button variant="outline" icon="layers" onClick={() => setDialog({ kind: 'split' })}>
            {selectedIds.length ? t('folio.panel.splitSelected', { count: selectedIds.length }) : t('folio.panel.newFolio')}
          </Button>
          <Button variant="outline" icon="link" onClick={() => setDialog({ kind: 'merge' })}>{t('folio.panel.merge')}</Button>
          <Button variant="ghost" icon="pencil" onClick={() => setDialog({ kind: 'payer' })}>{t('folio.panel.payer')}</Button>
          <span className="flex flex-wrap gap-2 sm:ml-auto">
            {owner.canAdvance && (
              <span title={interimBlocked ?? t('folio.interim.hint')}>
                <Button variant="outline" icon="fileText" disabled={Boolean(interimBlocked)} onClick={() => setDialog({ kind: 'interim' })}>
                  {t('folio.interim.button')}
                </Button>
              </span>
            )}
            <span title={closeBlocked ?? undefined}>
              <Button variant="outline" icon="lock" disabled={Boolean(closeBlocked)} onClick={() => setDialog({ kind: 'close' })}>
                {t('folio.panel.closeFolio')}
              </Button>
            </span>
          </span>
        </div>
      )}
      {open && !owner.readOnly && canPost && closeBlocked && <p className="-mt-3 text-xs text-ink-muted">{t('folio.panel.cannotClose', { reason: closeBlocked })}</p>}
      {folio.status === 'CLOSED' && !owner.readOnly && canAdjust && (
        <div>
          <Button variant="outline" icon="rotateCcw" onClick={() => setDialog({ kind: 'reopen' })}>{t('folio.panel.reopen')}</Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-ink">{t('folio.panel.statement')}</h2>
        <span className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            <input
              type="checkbox"
              aria-label={t('folio.panel.showVoided')}
              checked={includeVoided}
              onChange={(event) => setIncludeVoided(event.target.checked)}
              className="size-4 accent-[var(--color-ink)]"
            />
            {t('folio.panel.showVoided')}
          </label>
          <StatementButtons folio={folio} />
        </span>
      </div>
      <FolioItemsTable
        query={items}
        currency={folio.currency}
        emptyText={owner.account ? t('folio.items.emptyAccount') : undefined}
        selectable={open && !owner.readOnly && canPost}
        selected={selected}
        onToggle={(id) =>
          setSelected((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
        onToggleAll={(ids) => setSelected(new Set(ids))}
        onVoid={open && !owner.readOnly && canPost ? (item) => setDialog({ kind: 'void', item }) : undefined}
        onSplit={open && !owner.readOnly && canPost ? (item) => setDialog({ kind: 'splitItem', item }) : undefined}
      />

      <FolioPayments
        query={payments}
        currency={folio.currency}
        onVoid={open && !owner.readOnly && canRefund ? (payment) => setDialog({ kind: 'voidPayment', payment }) : undefined}
      />

      {dialog?.kind === 'charge' && <PostChargeDialog folio={folio} canDiscount={canAdjust} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'void' && <VoidItemDialog folio={folio} item={dialog.item} currency={folio.currency} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'splitItem' && <SplitItemDialog folio={folio} item={dialog.item} siblings={siblings} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'transfer' && <TransferDialog folio={folio} siblings={siblings} itemIds={selectedIds} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'split' && (
        <SplitDialog
          folio={folio}
          itemIds={selectedIds}
          onClose={() => setDialog(null)}
          onDone={(folioId) => {
            done();
            onSelect(folioId);
          }}
        />
      )}
      {dialog?.kind === 'merge' && <MergeDialog folio={folio} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'payer' && <EditPayerDialog folio={folio} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'reopen' && <ReopenFolioDialog folio={folio} onClose={() => setDialog(null)} onDone={done} />}
      {(dialog?.kind === 'payment' || dialog?.kind === 'refund') && (
        <PaymentDialog mode={dialog.kind} target={paymentTarget} onClose={() => setDialog(null)} onDone={paymentDone} />
      )}
      {dialog?.kind === 'paidOut' && <PaidOutDialog folio={folio} onClose={() => setDialog(null)} onDone={paymentDone} />}
      {dialog?.kind === 'voidPayment' && (
        <VoidPaymentDialog payment={dialog.payment} folioCurrency={folio.currency} onClose={() => setDialog(null)} onDone={paymentDone} />
      )}
      <ConfirmDialog
        open={dialog?.kind === 'close' || interim}
        title={t(interim ? 'folio.interim.confirmTitle' : 'folio.panel.closeConfirmTitle', { name: folio.name })}
        message={t(interim ? 'folio.interim.confirm' : owner.ended ? 'folio.panel.closeConfirmInvoice' : 'folio.panel.closeConfirm')}
        confirmLabel={interim ? t('folio.interim.button') : t('common.close')}
        confirmVariant="primary"
        confirmIcon={interim ? 'fileText' : 'lock'}
        onConfirm={() => close.mutate({ openNext: interim })}
        onClose={() => {
          close.reset();
          setDialog(null);
        }}
        isPending={close.isPending}
        error={close.error}
      />
    </section>
  );
}

/**
 * Hesap dökümünü yazdır: Türkçe ya da misafire İngilizce.
 * @param {{ folio: { id: string, name: string } }} props
 */
export function StatementButtons({ folio }) {
  const t = useT();
  const { locale } = useI18n();
  const languages = locale === 'tr' ? ['tr', 'en'] : ['en', 'tr'];
  return (
    <span className="flex gap-1.5">
      {languages.map((lang) => (
        <Button
          key={lang}
          size="sm"
          variant="outline"
          icon="fileText"
          title={t(`folio.print.${lang}`)}
          onClick={() => openPdf(withQuery(`/folios/${folio.id}/statement`, { lang }), t('folio.print.fileName', { name: folio.name }))}
        >
          {t(`folio.print.short.${lang}`)}
        </Button>
      ))}
    </span>
  );
}

/**
 * Harcama / ödenen / bakiye, türüne göre toplam ve vergi özeti.
 * @param {{ folio: object, detail: import('@tanstack/react-query').UseQueryResult }} props
 */
function Totals({ folio, detail }) {
  const t = useT();
  const tone = balanceTone(folio.balance);
  const types = detail.data?.typeTotals ?? [];
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_minmax(0,22rem)]">
      <div className="flex flex-col gap-3">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label={t('folio.totals.charges')} value={<MoneyText value={folio.chargesTotal} currency={folio.currency} block />} />
          <Stat
            label={t('folio.totals.paid')}
            value={<MoneyText value={detail.data?.receivedTotal ?? folio.paymentsTotal} currency={folio.currency} block />}
            hint={Number(detail.data?.paidOutTotal ?? 0) > 0 ? t('folio.totals.paidOut', { amount: formatMoney(detail.data.paidOutTotal, folio.currency) }) : null}
          />
          <Stat
            label={Number(folio.balance) < 0 ? t('folio.totals.toRefund') : t('folio.totals.balance')}
            value={<MoneyText value={String(folio.balance).replace('-', '')} currency={folio.currency} block />}
            tone={tone}
          />
        </dl>
        {types.length > 0 && (
          <dl className="flex flex-wrap gap-2" aria-label={t('folio.totals.byType')}>
            {types.map((row) => (
              <div key={row.type} className="flex items-baseline gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs">
                <dt className="text-ink-muted">{t('folio.totals.typeCount', { type: itemTypeText(row.type), count: row.items })}</dt>
                <dd className="font-bold tabular-nums text-ink">{formatMoney(row.total, folio.currency)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="rounded-item border border-line px-4 py-3 text-sm">
        <p className="mb-1 text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{t('folio.totals.taxSummary')}</p>
        {detail.isPending ? (
          <Spinner className="py-1" />
        ) : detail.isError ? (
          <p className="text-xs text-sec-strong">{detail.error.message}</p>
        ) : (
          <dl className="grid grid-cols-2 gap-y-0.5">
            <dt className="text-ink-muted">{t('folio.totals.net')}</dt>
            <dd className="text-right tabular-nums">{formatMoney(detail.data.netTotal, folio.currency)}</dd>
            {detail.data.taxSummary.map((tax) => (
              <FragmentPair
                key={`${tax.name}-${tax.rate}-${tax.included}`}
                label={tax.included ? taxLabel(tax) : t('folio.totals.taxAdded', { tax: taxLabel(tax) })}
                value={formatMoney(tax.amount, folio.currency)}
              />
            ))}
            {detail.data.taxSummary.length === 0 && <FragmentPair label={t('folio.totals.tax')} value="—" />}
          </dl>
        )}
      </div>
    </div>
  );
}

/** @param {{ label: string, value: React.ReactNode, tone?: string, hint?: string | null }} props */
function Stat({ label, value, tone, hint = null }) {
  const color = tone === 'danger' ? 'text-sec-strong' : tone === 'warning' ? 'text-warning-ink' : tone === 'success' ? 'text-success-ink' : 'text-ink';
  return (
    <div className="rounded-item bg-surface-muted px-4 py-3">
      <dt className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">{label}</dt>
      <dd className={`mt-1 text-lg font-bold tabular-nums sm:text-xl ${color}`}>{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-ink-muted">{hint}</dd>}
    </div>
  );
}

/** @param {{ label: string, value: string }} props */
function FragmentPair({ label, value }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </>
  );
}
