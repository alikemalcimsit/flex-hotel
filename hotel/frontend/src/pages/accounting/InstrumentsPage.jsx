import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  INSTRUMENT_DIRECTIONS,
  INSTRUMENT_KINDS,
  INSTRUMENT_STATUSES,
  instrumentActionSchema,
  instrumentTransition,
} from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Input, Select, Spinner, Textarea } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { getCurrentLocale } from '../../i18n/current.js';
import { useT } from '../../i18n/index.jsx';
import { accountingKeys } from '../../lib/accounting.js';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useDebounced } from '../../lib/pos.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastSuccess } from '../../store/toast.js';

const PAGE_SIZE = 25;
const STATUS_TONES = { PORTFOLIO: 'sky', AT_BANK: 'violet', OUTSTANDING: 'warning', COLLECTED: 'success', PAID: 'success', ENDORSED: 'neutral', BOUNCED: 'danger', RETURNED: 'neutral', CANCELLED: 'neutral' };

/**
 * Çek / senet portföyü (modül 47): alınan ve verilen, durum ve vade süzgeci, vadesi geçmiş / bu hafta özetleri.
 * Satırdaki işlemler durum makinesinden; her işlem tarihli ve geçmişe yazılır.
 */
export function InstrumentsPage() {
  const t = useT();
  const can = useCan();
  const canManage = can(PERMISSIONS.ACCOUNTING_MANAGE);
  const { today } = useHotelToday();
  const [params] = useSearchParams();
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [direction, setDirection] = useState('');
  const [status, setStatus] = useState('OPEN');
  const [kind, setKind] = useState('');
  const [due, setDue] = useState({ from: '', to: '' });
  const [page, setPage] = useState(1);
  const [acting, setActing] = useState(null);
  const [history, setHistory] = useState(null);
  const ledgerAccountId = params.get('ledgerAccountId') ?? undefined;
  useEffect(() => setPage(1), [search, direction, status, kind, due.from, due.to, ledgerAccountId]);

  const filters = { search: search || undefined, direction: direction || undefined, status: status || undefined, kind: kind || undefined, dueFrom: due.from || undefined, dueTo: due.to || undefined, ledgerAccountId, page, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: accountingKeys.instruments(filters), queryFn: () => api(withQuery('/accounting/instruments', filters)), placeholderData: keepPreviousData });
  const currency = list.data?.currency ?? '';
  const summary = Object.fromEntries((list.data?.summary ?? []).map((row) => [row.direction, row]));

  const columns = [
    {
      key: 'number',
      header: t('accounting.instruments.instrument'),
      render: (row) => (
        <button type="button" className="block text-left hover:underline" onClick={() => setHistory(row)}>
          <span className="block font-semibold text-ink">
            {t(`accounting.instrumentKind.${row.kind}`)} {row.number}
          </span>
          <span className="block text-xs text-ink-muted">{[t(`accounting.instrumentDirection.${row.direction}`), row.bankName, row.branch, row.drawer].filter(Boolean).join(' · ')}</span>
        </button>
      ),
    },
    {
      key: 'account',
      header: t('accounting.common.account'),
      render: (row) => (
        <Link to={`/muhasebe/cariler/${row.account.id}`} className="hover:underline">
          {row.account.name}
          {row.endorsedTo && <span className="block text-xs text-ink-muted">{t('accounting.instruments.endorsedTo', { name: row.endorsedTo.name })}</span>}
        </Link>
      ),
    },
    {
      key: 'due',
      header: t('accounting.common.due'),
      render: (row) => (
        <span className={row.overdue ? 'font-semibold text-sec-strong' : row.dueSoon ? 'font-semibold text-warning-ink' : ''}>
          {formatDate(row.dueDate)}
          {row.overdue && <span className="block text-xs">{t('accounting.instruments.overdueShort')}</span>}
        </span>
      ),
    },
    { key: 'amount', header: t('accounting.common.amount'), className: 'text-right tabular-nums font-semibold', render: (row) => formatMoney(row.amount, row.currency) },
    {
      key: 'status',
      header: t('accounting.common.status'),
      render: (row) => (
        <span className="flex flex-col gap-0.5">
          <Badge tone={STATUS_TONES[row.status]}>{t(`accounting.instrumentStatus.${row.status}`)}</Badge>
          {row.treasury && <span className="text-xs text-ink-muted">{row.treasury.name}</span>}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryTile label={t('accounting.instruments.receivedOpen')} value={summary.RECEIVED ? formatMoney(summary.RECEIVED.amount, currency) : formatMoney('0', currency)} hint={t('accounting.instruments.receivedHint', { count: summary.RECEIVED?.count ?? 0 })} icon="fileText" />
        <SummaryTile label={t('accounting.instruments.issuedOpen')} value={summary.ISSUED ? formatMoney(summary.ISSUED.amount, currency) : formatMoney('0', currency)} hint={t('accounting.instruments.issuedHint', { count: summary.ISSUED?.count ?? 0 })} icon="coins" tone="warning" />
        <SummaryTile
          label={t('accounting.instruments.overdue')}
          value={formatMoney(String(Number(summary.RECEIVED?.overdue.amount ?? 0) + Number(summary.ISSUED?.overdue.amount ?? 0)), currency)}
          hint={t('accounting.instruments.overdueHint', { count: (summary.RECEIVED?.overdue.count ?? 0) + (summary.ISSUED?.overdue.count ?? 0) })}
          icon="alertTriangle"
          tone="danger"
          selected={due.to === today && !due.from}
          onClick={() => setDue(due.to === today && !due.from ? { from: '', to: '' } : { from: '', to: today })}
        />
        <SummaryTile
          label={t('accounting.instruments.dueSoon')}
          value={formatMoney(String(Number(summary.RECEIVED?.dueSoon.amount ?? 0) + Number(summary.ISSUED?.dueSoon.amount ?? 0)), currency)}
          hint={t('accounting.instruments.dueSoonHint', { count: (summary.RECEIVED?.dueSoon.count ?? 0) + (summary.ISSUED?.dueSoon.count ?? 0) })}
          icon="clock"
          tone="warning"
        />
      </div>
      <Toolbar>
        <Input label={t('accounting.common.search')} name="instrument-search" placeholder={t('accounting.instruments.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:w-56" />
        <Select label={t('accounting.instruments.direction')} options={[{ value: '', label: t('accounting.common.all') }, ...INSTRUMENT_DIRECTIONS.map((value) => ({ value, label: t(`accounting.instrumentDirection.${value}`) }))]} value={direction} onChange={(event) => setDirection(event.target.value)} className="w-full sm:w-32" />
        <Select
          label={t('accounting.common.status')}
          options={[{ value: 'OPEN', label: t('accounting.instruments.statusOpen') }, { value: '', label: t('accounting.common.all') }, ...INSTRUMENT_STATUSES.map((value) => ({ value, label: t(`accounting.instrumentStatus.${value}`) }))]}
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="w-full sm:w-64"
        />
        <Select label={t('accounting.common.type')} options={[{ value: '', label: t('accounting.common.all') }, ...INSTRUMENT_KINDS.map((value) => ({ value, label: t(`accounting.instrumentKind.${value}`) }))]} value={kind} onChange={(event) => setKind(event.target.value)} className="w-full sm:w-28" />
        <Input label={t('accounting.instruments.dueFrom')} type="date" value={due.from} onChange={(event) => setDue((current) => ({ ...current, from: event.target.value }))} className="w-full sm:w-40" />
        <Input label={t('accounting.instruments.dueTo')} type="date" value={due.to} onChange={(event) => setDue((current) => ({ ...current, to: event.target.value }))} className="w-full sm:w-40" />
      </Toolbar>
      {ledgerAccountId && (
        <Alert tone="info" title={t('accounting.instruments.singleAccount')}>
          <Link to="/muhasebe/cek-senet" className="font-semibold hover:underline">
            {t('accounting.instruments.clearFilter')}
          </Link>
        </Alert>
      )}
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={t('accounting.instruments.empty')}
        emptyHint={t('accounting.instruments.emptyHint')}
        rowActions={
          canManage
            ? (row) => (
                <span className="flex flex-wrap justify-end gap-1">
                  {row.actions.map((action) => (
                    <Button key={action} type="button" size="sm" variant={action === 'BOUNCE' ? 'ghost' : 'outline'} onClick={() => setActing({ instrument: row, action })}>
                      {t(`accounting.instrumentActionShort.${action}`)}
                    </Button>
                  ))}
                </span>
              )
            : undefined
        }
      />
      {acting && <InstrumentActionDialog instrument={acting.instrument} action={acting.action} onClose={() => setActing(null)} />}
      {history && <InstrumentHistory instrument={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

/** @param {{ instrument: any, action: string, onClose: () => void }} props */
function InstrumentActionDialog({ instrument, action, onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { today } = useHotelToday();
  const transition = instrumentTransition(instrument.direction, instrument.status, action);
  // Bankadaki çek tahsile verildiği bankaya, verilen çek ödeneceği bankadan: hesap seçilmez.
  const fixedTreasury = (action === 'COLLECT' && instrument.status === 'AT_BANK') || (action === 'PAY' && instrument.treasury);
  const needsTreasury = (transition.treasury !== 0 || transition.needsTreasury) && !fixedTreasury;
  const treasury = useQuery({ queryKey: accountingKeys.treasury({}), queryFn: () => api('/accounting/treasury'), enabled: needsTreasury });
  const [date, setDate] = useState(today);
  const [treasuryAccountId, setTreasuryAccountId] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const save = useMutation({
    mutationFn: (body) => apiPost(`/accounting/instruments/${instrument.id}/actions`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: accountingKeys.all });
      toastSuccess(`${t(`accounting.instrumentKind.${instrument.kind}`)} ${instrument.number}: ${t(`accounting.instrumentAction.${action}`).toLocaleLowerCase(getCurrentLocale())}`);
      onClose();
    },
    onError: (error) => {
      setServerError(error);
      if (error.fields) setErrors(error.fields);
      if (error.code === 'STALE_WRITE') queryClient.invalidateQueries({ queryKey: accountingKeys.all });
    },
  });
  const options = (treasury.data?.items ?? []).filter((row) => row.currency === instrument.currency && (action !== 'DEPOSIT' || row.kind === 'BANK'));

  function submit(event) {
    event.preventDefault();
    setServerError(null);
    const body = { expectedUpdatedAt: instrument.updatedAt, action, date, treasuryAccountId: needsTreasury ? treasuryAccountId || null : null, note: note || null };
    const checked = validateWith(instrumentActionSchema, body);
    if (!checked.ok) return setErrors(checked.errors);
    if (needsTreasury && !treasuryAccountId) return setErrors({ treasuryAccountId: t('accounting.instruments.chooseTreasury') });
    setErrors({});
    save.mutate(body);
  }

  const busy = save.isPending;
  return (
    <Modal
      open
      size="md"
      title={`${t(`accounting.instrumentKind.${instrument.kind}`)} ${instrument.number} · ${t(`accounting.instrumentAction.${action}`)}`}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="instrument-action-form" icon="check" disabled={busy}>
            {busy ? t('common.saving') : t('accounting.common.post')}
          </Button>
        </>
      }
    >
      <form id="instrument-action-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {serverError && (
          <Alert tone="danger" title={t('accounting.common.notPosted')}>
            {serverError.message}
          </Alert>
        )}
        <p className="text-sm text-ink-soft">
          {formatMoney(instrument.amount, instrument.currency)} · {t('accounting.common.dueOn', { date: formatDate(instrument.dueDate) })} · {instrument.account.name}. {t(`accounting.instruments.hint.${action}`)}
        </p>
        {fixedTreasury && instrument.treasury && <p className="text-sm">{t('accounting.instruments.account')} <strong>{instrument.treasury.name}</strong></p>}
        <Input label={t('accounting.instruments.actionDate')} type="date" value={date} max={today} onChange={(event) => setDate(event.target.value)} error={errors.date} disabled={busy} />
        {needsTreasury && (
          <Select
            label={action === 'DEPOSIT' ? t('accounting.instruments.depositBank') : action === 'PAY' ? t('accounting.instruments.paidFrom') : t('accounting.instruments.collectedInto')}
            value={treasuryAccountId}
            onChange={(event) => setTreasuryAccountId(event.target.value)}
            options={[{ value: '', label: treasury.isPending ? t('common.loading') : t('accounting.common.choose') }, ...options.map((row) => ({ value: row.id, label: `${row.name} · ${t(`accounting.treasuryKind.${row.kind}`)}` }))]}
            error={errors.treasuryAccountId}
            disabled={busy}
          />
        )}
        <Textarea label={t('accounting.common.noteOptional')} rows={2} value={note} onChange={(event) => setNote(event.target.value)} error={errors.note} disabled={busy} />
      </form>
    </Modal>
  );
}

/** Çek / senedin durum geçmişi. @param {{ instrument: any, onClose: () => void }} props */
function InstrumentHistory({ instrument, onClose }) {
  const t = useT();
  const detail = useQuery({ queryKey: accountingKeys.instrument(instrument.id), queryFn: () => api(`/accounting/instruments/${instrument.id}`) });
  return (
    <Modal open size="md" title={`${t(`accounting.instrumentKind.${instrument.kind}`)} ${instrument.number}`} onClose={onClose}>
      {detail.isPending ? (
        <Spinner className="py-6" />
      ) : detail.isError ? (
        <Alert tone="danger" title={t('accounting.instruments.historyFailed')}>
          {detail.error.message}
        </Alert>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <p>
            {t(`accounting.instrumentDirection.${instrument.direction}`)} · {formatMoney(instrument.amount, instrument.currency)} · {t('accounting.common.dueOn', { date: formatDate(instrument.dueDate) })} ·{' '}
            {instrument.voucher && (
              <Link to={`/muhasebe/fisler/${instrument.voucher.id}`} className="font-semibold hover:underline">
                {instrument.voucher.number}
              </Link>
            )}
          </p>
          <ol className="flex flex-col gap-2 border-l-2 border-line pl-4">
            {detail.data.movements.map((movement) => (
              <li key={movement.id}>
                <span className="font-semibold">{movement.label}</span> · {formatDate(movement.date)}
                <span className="block text-xs text-ink-muted">
                  {movement.fromStatus ? `${t(`accounting.instrumentStatus.${movement.fromStatus}`)} → ` : ''}
                  {t(`accounting.instrumentStatus.${movement.toStatus}`)} · {movement.createdBy}
                  {movement.note ? ` · ${movement.note}` : ''}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}
