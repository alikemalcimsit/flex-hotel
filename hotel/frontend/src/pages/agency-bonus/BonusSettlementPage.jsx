import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatBonusPeriod } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, Icon, Input, Select } from '@hotelos/ui';
import { DataTable } from '../../components/DataTable.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { QueryFallback } from '../../components/QueryFallback.jsx';
import { useT } from '../../i18n/index.jsx';
import { getIntlLocale } from '../../i18n/current.js';
import { tNow } from '../../i18n/translate.js';
import { SETTLEMENT_STATUS_TONES, agencyBonusKeys, formatQuantity, formatScore, useAgencyBonusLive, useBonusSettlement } from '../../lib/agencyBonus.js';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { useChannelTime } from '../../lib/channelManager.js';
import { assertDownloadAllowed } from '../../lib/downloadGate.js';
import { formatDate, formatMoney, formatPercent } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { PayDialog, ReasonDialog, SubmitDialog } from './BonusDialogs.jsx';
import { Figure } from './BonusProgress.jsx';
import { SliceTable } from './BonusRulePage.jsx';

const LINE_PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;
const LINE_SORTS = Object.freeze([
  { value: 'REVENUE_DESC', key: 'agencyBonus.settlement.sortRevenue' },
  { value: 'NIGHTS_DESC', key: 'agencyBonus.settlement.sortNights' },
  { value: 'CHECK_IN', key: 'agencyBonus.settlement.sortCheckIn' },
]);

/**
 * Döküm Excel'i: rezervasyon başına gece ve vergisiz oda geliri (acenteye
 * gönderilen hak ediş eki, muhasebe kontrolü).
 * @param {any} bonus
 * @param {{ items: any[], currency: string }} data
 */
async function downloadLines(bonus, data) {
  assertDownloadAllowed();
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const header = [
    tNow('agencyBonus.settlement.xlsxCode'),
    tNow('agencyBonus.settlement.xlsxGuest'),
    tNow('agencyBonus.settlement.xlsxRoomType'),
    tNow('agencyBonus.settlement.xlsxCheckIn'),
    tNow('agencyBonus.settlement.xlsxCheckOut'),
    tNow('agencyBonus.settlement.xlsxStatus'),
    tNow('agencyBonus.settlement.xlsxNights'),
    tNow('agencyBonus.settlement.xlsxRevenue', { currency: data.currency }),
  ].map((value) => ({
    value,
    fontWeight: 'bold',
    backgroundColor: '#eef2f7',
  }));
  const rows = data.items.map((line) => [
    { value: line.confirmationCode, type: String },
    { value: line.guestName, type: String },
    { value: line.roomType?.name ?? '', type: String },
    { value: line.checkIn, type: String },
    { value: line.checkOut, type: String },
    { value: tNow(`reservations.status.${line.status}`, line.status), type: String },
    { value: line.nights, type: Number },
    { value: Number(line.revenue), type: Number, format: '#,##0.00' },
  ]);
  const total = [
    { value: tNow('agencyBonus.settlement.xlsxTotal'), fontWeight: 'bold' },
    null,
    null,
    null,
    null,
    null,
    { value: bonus.nights, type: Number, fontWeight: 'bold' },
    { value: Number(bonus.revenue), type: Number, format: '#,##0.00', fontWeight: 'bold' },
  ];
  await writeXlsxFile([header, ...rows, total], {
    sheet: tNow('agencyBonus.settlement.xlsxSheet'),
    columns: [{ width: 14 }, { width: 28 }, { width: 18 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 22 }],
    stickyRowsCount: 1,
  }).toFile(tNow('agencyBonus.settlement.xlsxFile', { code: bonus.agency.code, date: bonus.periodEnd }));
}

/**
 * Hak ediş ekranı (modül 35): dönem sonu hesabının dondurulmuş hali — rakamlar,
 * dilim dökümü, uyarılar (bugünkü veriyle fark, kural değişti, işlenmemiş gece,
 * son ret gerekçesi), akış eylemleri (yeniden hesapla, onaya gönder, ödendi,
 * yeniden aç, ödemeyi geri al), geçmiş ve rezervasyon dökümü (Excel).
 */
export function BonusSettlementPage() {
  const t = useT();
  const { bonusId } = useParams();
  const can = useCan();
  const queryClient = useQueryClient();
  const query = useBonusSettlement(bonusId);
  const timeOf = useChannelTime();
  const { today } = useHotelToday();
  useAgencyBonusLive();
  const [dialog, setDialog] = useState(null);
  /** Excel hazırlanırken parça ilerlemesi ("2/3"); boşta `false`. */
  const [exporting, setExporting] = useState(/** @type {string | false} */ (false));

  const action = useMutation({
    mutationFn: ({ path, body }) => apiPost(path, body),
    onSuccess: (result, { message }) => {
      setDialog(null);
      queryClient.invalidateQueries({ queryKey: agencyBonusKeys.all });
      queryClient.setQueryData(agencyBonusKeys.settlement(bonusId), result);
      toastSuccess(message);
    },
    onError: (error) => {
      toastError(error.code === 'STALE_WRITE' ? t('agencyBonus.settlement.stale') : error.message);
      if (error.code === 'STALE_WRITE' || error.code === 'BONUS_STALE') queryClient.invalidateQueries({ queryKey: agencyBonusKeys.all });
    },
  });

  if (query.isPending || query.isError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        <QueryFallback query={query} errorTitle={t('agencyBonus.settlement.loadFailed')} />
      </div>
    );
  }

  const bonus = query.data;
  const currency = bonus.currency;
  const busy = action.isPending;
  const canManage = can(PERMISSIONS.AGENCY_BONUS_MANAGE);
  const canPay = can(PERMISSIONS.AGENCY_BONUS_PAY);
  const zero = Number(bonus.amount) <= 0;
  const blocked = bonus.status === 'DRAFT' && (bonus.drift || bonus.ruleChanged);
  const quantity = (value) => formatQuantity(bonus.metric, value, currency);
  const run = (path, body, message) => action.mutate({ path, body, message });
  const base = `/agency-bonus/settlements/${bonus.id}`;

  // Döküm parça parça çekilir (büyük tur operatöründe on binlerce satır), tek dosyada birleşir.
  async function exportLines() {
    setExporting('1');
    try {
      const first = await api(withQuery(`${base}/export`, { part: 1 }));
      const items = [...first.items];
      for (let part = 2; part <= first.parts; part += 1) {
        setExporting(`${part}/${first.parts}`);
        const next = await api(withQuery(`${base}/export`, { part }));
        items.push(...next.items);
      }
      await downloadLines(bonus, { items, currency: first.currency });
    } catch (error) {
      toastError(error.message);
    } finally {
      setExporting(false);
    }
  }

  const actions = (
    <div className="flex flex-wrap gap-2">
      {bonus.status === 'DRAFT' && canManage && (
        <>
          <Button type="button" variant="outline" icon="refresh" disabled={busy} onClick={() => run(`/agency-bonus/rules/${bonus.ruleId}/settle`, {}, t('agencyBonus.settlement.recalculated'))}>
            {t('agencyBonus.settlement.recalculate')}
          </Button>
          <Button type="button" icon={zero ? 'check' : 'send'} disabled={busy || Boolean(blocked)} title={blocked ? t('agencyBonus.settlement.recalculateFirst') : undefined} onClick={() => setDialog('submit')}>
            {zero ? t('agencyBonus.settlement.closeNoBonus') : t('agencyBonus.settlement.submit')}
          </Button>
        </>
      )}
      {bonus.status === 'APPROVED' && canPay && !zero && (
        <Button type="button" icon="banknote" disabled={busy} onClick={() => setDialog('pay')}>
          {t('agencyBonus.settlement.markPaid')}
        </Button>
      )}
      {bonus.status === 'APPROVED' && canManage && (
        <Button type="button" variant="outline" icon="rotateCcw" disabled={busy} onClick={() => setDialog('reopen')}>
          {t('agencyBonus.settlement.reopen')}
        </Button>
      )}
      {bonus.status === 'PAID' && canPay && (
        <Button type="button" variant="outline" icon="rotateCcw" disabled={busy} onClick={() => setDialog('revert')}>
          {t('agencyBonus.settlement.revert')}
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <PageHeader
        title={t('agencyBonus.settlement.title', { agency: bonus.agency.name })}
        description={
          <>
            <Link to={`/acente-primleri/kural/${bonus.ruleId}`} className="font-semibold hover:underline">
              {bonus.rule.name}
            </Link>
            {` · ${formatBonusPeriod(bonus.periodStart, bonus.periodEnd)} · ${t(`agencyBonus.metric.${bonus.metric}`)} · ${t(`agencyBonus.mode.${bonus.mode}`)}`}
          </>
        }
        actions={actions}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={SETTLEMENT_STATUS_TONES[bonus.status]}>{t(`agencyBonus.status.${bonus.status}`)}</Badge>
        {bonus.revision > 1 && <Badge tone="neutral">{t('agencyBonus.revision', { n: bonus.revision })}</Badge>}
        {bonus.status === 'PENDING_APPROVAL' && bonus.approvalId && can(PERMISSIONS.APPROVALS_VIEW) && (
          <Link to={`/onaylar/bekleyen?onay=${bonus.approvalId}`} className="text-sm font-semibold text-info-ink hover:underline">
            {t('agencyBonus.settlement.openApproval')}
          </Link>
        )}
      </div>

      {bonus.status === 'DRAFT' && bonus.ruleChanged && (
        <Alert tone="warning" title={t('agencyBonus.settlement.ruleChangedTitle')}>
          {t('agencyBonus.settlement.ruleChangedBody')}
        </Alert>
      )}
      {bonus.drift && (
        <Alert tone={bonus.status === 'DRAFT' ? 'warning' : 'info'} title={bonus.status === 'DRAFT' ? t('agencyBonus.settlement.driftDraft') : t('agencyBonus.settlement.driftApproved')}>
          {t('agencyBonus.settlement.driftBody', {
            sign: bonus.drift.nights >= 0 ? '+' : '',
            nights: bonus.drift.nights,
            revenue: formatMoney(bonus.drift.revenue, currency),
            amount: formatMoney(bonus.currentAmount, currency),
          })}
          {bonus.status === 'DRAFT'
            ? t('agencyBonus.settlement.driftDraftHint')
            : bonus.status === 'APPROVED'
              ? t('agencyBonus.settlement.driftApprovedHint')
              : t('agencyBonus.settlement.driftPaidHint')}
        </Alert>
      )}
      {bonus.missingPostings > 0 && (
        <Alert tone="warning" title={t('agencyBonus.settlement.missingTitle')}>
          {t('agencyBonus.settlement.missingBody', { count: bonus.missingPostings })}
        </Alert>
      )}
      {bonus.decisionNote && (
        <Alert tone={bonus.status === 'DRAFT' ? 'warning' : 'info'} title={bonus.status === 'DRAFT' ? t('agencyBonus.settlement.lastDecision') : t('agencyBonus.settlement.approvalNote')}>
          {bonus.decisionNote}
        </Alert>
      )}

      <Card>
        <section aria-label={t('agencyBonus.settlement.section')} className="flex flex-col gap-4 p-1">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Figure label={t('agencyBonus.settlement.realized')} value={quantity(bonus.achieved)} hint={t('agencyBonus.settlement.reservations', { count: bonus.reservationCount.toLocaleString(getIntlLocale()) })} />
            <Figure label={t('agencyBonus.settlement.target')} value={quantity(bonus.target)} hint={t('agencyBonus.rule.scoreHint', { score: formatScore(bonus.scorePct) })} tone={Number(bonus.scorePct) >= 100 ? 'success' : 'neutral'} />
            <Figure label={t('agencyBonus.settlement.revenue')} value={formatMoney(bonus.revenue, currency)} hint={t('agencyBonus.nights', { count: bonus.nights.toLocaleString(getIntlLocale()) })} />
            <Figure
              label={t('agencyBonus.settlement.tier')}
              value={bonus.tierIndex ? t('agencyBonus.settlement.tierValue', { n: bonus.tierIndex }) : t('agencyBonus.settlement.none')}
              hint={bonus.tierIndex ? t('agencyBonus.settlement.rateHint', { rate: formatPercent(bonus.tiers[bonus.tierIndex - 1]?.ratePct ?? '0') }) : t('agencyBonus.rule.noTierReached')}
            />
            <Figure
              label={t('agencyBonus.settlement.bonus')}
              value={formatMoney(bonus.amount, currency)}
              tone="success"
              hint={
                bonus.capped
                  ? t('agencyBonus.settlement.beforeCap', { amount: formatMoney(bonus.grossAmount, currency) })
                  : bonus.maxBonus
                    ? t('agencyBonus.settlement.cap', { amount: formatMoney(bonus.maxBonus, currency) })
                    : t('agencyBonus.settlement.noCap')
              }
            />
          </dl>
          {bonus.slices.length > 0 && <SliceTable slices={bonus.slices} metric={bonus.metric} currency={currency} />}
          {bonus.roomTypes.length > 0 && <p className="text-xs text-ink-muted">{t('agencyBonus.settlement.countedTypes', { list: bonus.roomTypes.map((type) => type.name).join(', ') })}</p>}
        </section>
      </Card>

      <Card>
        <section aria-label={t('agencyBonus.settlement.history')} className="flex flex-col gap-2 p-1">
          <h2 className="text-base font-bold text-ink">{t('agencyBonus.settlement.history')}</h2>
          <ol className="flex flex-col gap-1.5 text-sm text-ink-soft">
            <li>
              {t('agencyBonus.settlement.calculated', { by: bonus.calculatedBy === 'system' ? t('agencyBonus.settlement.system') : bonus.calculatedBy, time: timeOf(bonus.calculatedAt) })}
            </li>
            {bonus.reopenedAt && (
              <li>
                {t('agencyBonus.settlement.reopened', { by: bonus.reopenedBy, time: timeOf(bonus.reopenedAt), reason: bonus.reopenReason })}
              </li>
            )}
            {bonus.submittedAt && (
              <li>
                {t('agencyBonus.settlement.submitted', { by: bonus.submittedBy, time: timeOf(bonus.submittedAt) })}
                {bonus.submitNote && ` — ${bonus.submitNote}`}
              </li>
            )}
            {bonus.approvedAt && (
              <li>
                {t('agencyBonus.settlement.approved', { by: bonus.approvedBy, time: timeOf(bonus.approvedAt) })}
              </li>
            )}
            {bonus.paidAt && (
              <li>
                {t('agencyBonus.settlement.paid', { date: formatDate(bonus.paidAt), ref: bonus.paymentRef, by: bonus.paidBy })}
                {bonus.paymentNote && ` — ${bonus.paymentNote}`}
              </li>
            )}
          </ol>
        </section>
      </Card>

      <BonusLines bonus={bonus} onExport={exportLines} exporting={exporting} />

      {dialog === 'submit' && (
        <SubmitDialog
          open
          bonus={bonus}
          busy={busy}
          onConfirm={(body) => run(`${base}/submit`, body, zero ? t('agencyBonus.settlement.closedNoBonus') : t('agencyBonus.settlement.submittedToast'))}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'pay' && (
        <PayDialog
          open
          bonus={bonus}
          today={today}
          busy={busy}
          serverErrors={action.error?.fields}
          onConfirm={(body) => run(`${base}/pay`, body, t('agencyBonus.settlement.paidToast'))}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'reopen' && (
        <ReasonDialog
          open
          title={t('agencyBonus.settlement.reopenTitle')}
          intro={t('agencyBonus.settlement.reopenIntro')}
          label={t('agencyBonus.settlement.reopenReason')}
          confirmLabel={t('agencyBonus.settlement.reopen')}
          confirmVariant="primary"
          confirmIcon="rotateCcw"
          version={bonus.updatedAt}
          busy={busy}
          serverErrors={action.error?.fields}
          onConfirm={(body) => run(`${base}/reopen`, body, t('agencyBonus.settlement.reopenedToast'))}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'revert' && (
        <ReasonDialog
          open
          title={t('agencyBonus.settlement.revertTitle')}
          intro={t('agencyBonus.settlement.revertIntro')}
          label={t('agencyBonus.settlement.revertReason')}
          confirmLabel={t('agencyBonus.settlement.revertConfirm')}
          confirmIcon="rotateCcw"
          version={bonus.updatedAt}
          busy={busy}
          serverErrors={action.error?.fields}
          onConfirm={(body) => run(`${base}/revert-payment`, body, t('agencyBonus.settlement.revertedToast'))}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

/**
 * Rezervasyon dökümü (sayfalı; onay kodu / misafir araması, sıralama, Excel).
 * @param {{ bonus: any, onExport: () => void, exporting: string | false }} props `exporting`: hazırlanan parça ("2/3") ya da yok
 */
function BonusLines({ bonus, onExport, exporting }) {
  const t = useT();
  const can = useCan();
  const canOpenReservation = can(PERMISSIONS.RESERVATIONS_VIEW);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('REVENUE_DESC');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  const filters = { search, sort, page, version: bonus.updatedAt };
  const lines = useQuery({
    queryKey: agencyBonusKeys.lines(bonus.id, filters),
    queryFn: () => api(withQuery(`/agency-bonus/settlements/${bonus.id}/lines`, { search: search || undefined, sort, page, pageSize: LINE_PAGE_SIZE })),
    placeholderData: keepPreviousData,
  });
  const currency = bonus.currency;
  const columns = [
    {
      key: 'reservation',
      header: t('agencyBonus.lines.colReservation'),
      render: (row) => {
        const body = (
          <>
            <span className={`block font-mono text-xs font-semibold text-ink ${canOpenReservation ? 'hover:underline' : ''}`}>{row.confirmationCode}</span>
            <span className="block truncate text-xs text-ink-muted">{row.guestName}</span>
          </>
        );
        // Muhasebenin rezervasyon ekranı izni yok: kod düz metin.
        return canOpenReservation ? (
          <Link to={`/rezervasyonlar/${row.reservationId}`} className="block min-w-0">
            {body}
          </Link>
        ) : (
          <span className="block min-w-0">{body}</span>
        );
      },
    },
    { key: 'roomType', header: t('agencyBonus.lines.colRoomType'), render: (row) => <span className="text-xs">{row.roomType?.name}</span> },
    {
      key: 'stay',
      header: t('agencyBonus.lines.colStay'),
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="block text-xs">
          <span className="block text-ink">{formatBonusPeriod(row.checkIn, row.checkOut)}</span>
          <span className="block text-ink-muted">{t(`reservations.status.${row.status}`, row.status)}</span>
        </span>
      ),
    },
    { key: 'nights', header: t('agencyBonus.lines.colNights'), className: 'text-right tabular-nums', render: (row) => row.nights.toLocaleString(getIntlLocale()) },
    { key: 'revenue', header: t('agencyBonus.lines.colRevenue'), className: 'whitespace-nowrap text-right tabular-nums', render: (row) => formatMoney(row.revenue, currency) },
  ];

  return (
    <Card>
      <section aria-label={t('agencyBonus.lines.title')} className="flex flex-col gap-3 p-1">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink">{t('agencyBonus.lines.title')}</h2>
            <p className="text-xs text-ink-muted">{t('agencyBonus.lines.hint')}</p>
          </div>
          <Button type="button" variant="outline" icon="download" onClick={onExport} disabled={Boolean(exporting) || bonus.reservationCount === 0}>
            {exporting ? (exporting === '1' ? t('agencyBonus.lines.preparing') : t('agencyBonus.lines.preparingPart', { part: exporting })) : t('agencyBonus.lines.excel')}
          </Button>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Input label={t('agencyBonus.lines.search')} name="bonus-line-search" placeholder={t('agencyBonus.lines.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} className="w-full sm:max-w-xs" />
          <Select label={t('agencyBonus.lines.sort')} name="bonus-line-sort" options={LINE_SORTS.map((option) => ({ value: option.value, label: t(option.key) }))} value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }} className="w-full sm:w-52" />
        </div>
        <DataTable
          columns={columns}
          rows={lines.data?.items}
          meta={lines.data?.meta}
          isLoading={lines.isPending}
          isFetching={lines.isFetching}
          error={lines.isError ? lines.error : null}
          onRetry={() => lines.refetch()}
          onPageChange={setPage}
          emptyTitle={search ? t('agencyBonus.lines.emptySearch') : t('agencyBonus.lines.empty')}
          emptyHint={search ? t('agencyBonus.lines.emptySearchHint') : undefined}
        />
      </section>
    </Card>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link to="/acente-primleri/hak-edis" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink">
      <Icon name="arrowLeft" className="size-4" />
      {t('agencyBonus.back.settlements')}
    </Link>
  );
}
