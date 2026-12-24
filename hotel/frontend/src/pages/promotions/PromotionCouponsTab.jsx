import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_COUPON_BATCH, MAX_COUPON_PREFIX_LENGTH, MAX_COUPON_USES, createCouponsSchema } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { useT } from '../../i18n/index.jsx';
import { tNow } from '../../i18n/translate.js';
import { api, apiPost, withQuery } from '../../lib/api.js';
import { assertDownloadAllowed } from '../../lib/downloadGate.js';
import { formatDate } from '../../lib/format.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { promotionKeys } from '../../lib/promotions.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { usePromotionOutlet } from './PromotionPage.jsx';

const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 300;

/** @param {number | null} maxUses */
const usesText = (maxUses) =>
  maxUses === null
    ? tNow('promotions.coupons.unlimitedLower')
    : maxUses === 1
      ? tNow('promotions.coupons.singleUseLower')
      : tNow('promotions.coupons.usesLower', { count: maxUses });

/**
 * Bir üretimin kodlarını Excel'e yazar (dağıtım için: e-posta, baskı).
 * @param {{ promotion: { name: string }, items: Array<{ code: string, maxUses: number | null, used: number, isActive: boolean }> }} data
 * @param {string} fileName
 */
async function downloadCoupons(data, fileName) {
  assertDownloadAllowed();
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const header = [tNow('promotions.coupons.xlsxCode'), tNow('promotions.coupons.xlsxUses'), tNow('promotions.coupons.xlsxUsed'), tNow('promotions.coupons.xlsxStatus')].map((value) => ({ value, fontWeight: 'bold', backgroundColor: '#eef2f7' }));
  const rows = data.items.map((item) => [
    { value: item.code, type: String },
    { value: item.maxUses === null ? tNow('promotions.coupons.unlimited') : String(item.maxUses), type: String },
    { value: item.used, type: Number },
    { value: item.isActive ? tNow('promotions.coupons.open') : tNow('promotions.coupons.closed'), type: String },
  ]);
  await writeXlsxFile([header, ...rows], { sheet: tNow('promotions.coupons.sheet'), columns: [{ width: 24 }, { width: 16 }, { width: 12 }, { width: 10 }], stickyRowsCount: 1 }).toFile(fileName);
}

/**
 * Promosyonun kuponları (modül 31): üretim (toplu rastgele kod ya da tek
 * elle kod), üretimlerin Excel'e aktarılması, kod listesi (arama, kullanılmış /
 * kullanılmamış) ve kuponu kapatma / açma. Kullanım = kuponla açılmış geçerli
 * rezervasyon (iptalde hak geri açılır); her oda bir kullanım.
 */
export function PromotionCouponsTab() {
  const t = useT();
  const usageOptions = [
    { value: '', label: t('promotions.coupons.any') },
    { value: 'UNUSED', label: t('promotions.coupons.unused') },
    { value: 'USED', label: t('promotions.coupons.used') },
  ];
  const activeOptions = [
    { value: '', label: t('promotions.coupons.openAndClosed') },
    { value: 'true', label: t('promotions.coupons.open') },
    { value: 'false', label: t('promotions.coupons.closed') },
  ];
  const { promotion } = usePromotionOutlet();
  const can = useCan();
  const canManage = can(PERMISSIONS.PROMOTIONS_MANAGE);
  const queryClient = useQueryClient();
  const [generating, setGenerating] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [usage, setUsage] = useState('');
  const [active, setActive] = useState('');
  const [batchId, setBatchId] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  const filters = { search, usage, active, batchId, page };
  const list = useQuery({
    queryKey: promotionKeys.coupons(promotion.id, filters),
    queryFn: () =>
      api(
        withQuery(`/promotions/${promotion.id}/coupons`, {
          search: search || undefined,
          usage: usage || undefined,
          active: active || undefined,
          batchId: batchId || undefined,
          page,
          pageSize: PAGE_SIZE,
        }),
      ),
    placeholderData: keepPreviousData,
  });

  const toggle = useMutation({
    mutationFn: (coupon) => apiPost(`/promotions/${promotion.id}/coupons/${coupon.id}/status`, { expectedUpdatedAt: coupon.updatedAt, isActive: !coupon.isActive }),
    onSuccess: (coupon) => {
      toastSuccess(coupon.isActive ? t('promotions.coupons.reopened', { code: coupon.code }) : t('promotions.coupons.closedToast', { code: coupon.code }));
      queryClient.invalidateQueries({ queryKey: promotionKeys.all });
    },
    onError: (error) => {
      toastError(error.code === 'STALE_WRITE' ? t('promotions.coupons.stale') : error.message);
      queryClient.invalidateQueries({ queryKey: promotionKeys.all });
    },
  });

  async function exportBatch(batch) {
    setExporting(batch.batchId);
    try {
      const data = await api(withQuery(`/promotions/${promotion.id}/coupons/export`, { batchId: batch.batchId }));
      await downloadCoupons(data, t('promotions.coupons.fileName', { date: (batch.createdAt ?? '').slice(0, 10), count: batch.count }));
    } catch (error) {
      toastError(error.message ?? t('promotions.coupons.downloadFailed'));
    } finally {
      setExporting(null);
    }
  }

  const columns = [
    { key: 'code', header: t('promotions.coupons.colCode'), render: (row) => <span className="font-mono text-sm font-bold text-ink">{row.code}</span> },
    {
      key: 'used',
      header: t('promotions.coupons.colUsage'),
      className: 'whitespace-nowrap tabular-nums',
      render: (row) => (
        <span className="text-xs">
          <span className="font-semibold text-ink">{row.used}</span>
          <span className="text-ink-muted"> / {row.maxUses === null ? '∞' : row.maxUses}</span>
          {row.remaining === 0 && <Badge tone="neutral" className="ml-2">{t('promotions.coupons.full')}</Badge>}
        </span>
      ),
    },
    { key: 'isActive', header: t('promotions.coupons.colStatus'), render: (row) => <Badge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? t('promotions.coupons.open') : t('promotions.coupons.closed')}</Badge> },
    { key: 'createdAt', header: t('promotions.coupons.colCreated'), className: 'whitespace-nowrap text-xs text-ink-muted', render: (row) => formatDate(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: '',
            className: 'text-right',
            render: (row) => (
              <Button size="sm" variant="ghost" onClick={() => toggle.mutate(row)} disabled={toggle.isPending}>
                {row.isActive ? t('promotions.coupons.close') : t('promotions.coupons.reopen')}
              </Button>
            ),
          },
        ]
      : []),
  ];

  const batches = promotion.coupons.batches;
  const filtered = Boolean(search || usage || active || batchId);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-ink-soft">
          {t('promotions.coupons.summary', { total: promotion.coupons.total, active: promotion.coupons.active })}
        </p>
        {canManage && (
          <Button icon="plus" className="sm:ml-auto" onClick={() => setGenerating(true)}>
            {t('promotions.coupons.generate')}
          </Button>
        )}
      </div>
      {promotion.status !== 'ACTIVE' && promotion.coupons.total > 0 && (
        <Alert tone="info" title={t('promotions.coupons.notLiveTitle')}>{t('promotions.coupons.notLiveBody')}</Alert>
      )}

      {batches.length > 0 && (
        <section aria-label={t('promotions.coupons.batches')} className="flex flex-col gap-2">
          <h2 className="text-sm font-bold text-ink">{t('promotions.coupons.batches')}</h2>
          <ul className="flex flex-col divide-y divide-line rounded-item border border-line bg-surface">
            {batches.map((batch) => (
              <li key={batch.batchId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span>
                  <span className="font-semibold text-ink">{t('promotions.coupons.batchCount', { count: batch.count })}</span>
                  <span className="ml-2 text-xs text-ink-muted">
                    {formatDate(batch.createdAt)} · {usesText(batch.maxUses)} · {t('promotions.coupons.example')} <span className="font-mono">{batch.sampleCode}</span>
                  </span>
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => { setBatchId(batchId === batch.batchId ? '' : batch.batchId); setPage(1); }}>
                    {batchId === batch.batchId ? t('promotions.coupons.clearFilter') : t('promotions.coupons.list')}
                  </Button>
                  <Button size="sm" variant="outline" icon="download" onClick={() => exportBatch(batch)} disabled={exporting === batch.batchId}>
                    {exporting === batch.batchId ? t('promotions.coupons.preparing') : t('promotions.coupons.excel')}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem_12rem]">
        <Input label={t('promotions.coupons.search')} name="coupon-search" placeholder={t('promotions.coupons.searchPlaceholder')} value={searchText} onChange={(event) => setSearchText(event.target.value)} />
        <Select label={t('promotions.coupons.usage')} name="coupon-usage" value={usage} onChange={(event) => { setUsage(event.target.value); setPage(1); }} options={usageOptions} />
        <Select label={t('promotions.coupons.status')} name="coupon-active" value={active} onChange={(event) => { setActive(event.target.value); setPage(1); }} options={activeOptions} />
      </div>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        meta={list.data?.meta}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.isError ? list.error : null}
        onRetry={() => list.refetch()}
        onPageChange={setPage}
        emptyTitle={filtered ? t('promotions.coupons.emptyFiltered') : t('promotions.coupons.empty')}
        emptyHint={filtered ? undefined : canManage ? t('promotions.coupons.emptyHint') : undefined}
      />

      {generating && (
        <GenerateCouponsDialog
          promotion={promotion}
          onClose={() => setGenerating(false)}
          onDone={() => {
            setGenerating(false);
            queryClient.invalidateQueries({ queryKey: promotionKeys.all });
          }}
        />
      )}
    </div>
  );
}


/**
 * Kupon üretimi: toplu (adet, önek) ya da tek elle kod; kullanım hakkı tek,
 * sınırlı ya da sınırsız.
 * @param {{ promotion: any, onClose: () => void, onDone: () => void }} props
 */
function GenerateCouponsDialog({ promotion, onClose, onDone }) {
  const t = useT();
  const modeOptions = [
    { value: 'GENERATE', label: t('promotions.coupons.modeGenerate') },
    { value: 'CUSTOM', label: t('promotions.coupons.modeCustom') },
  ];
  const useOptions = [
    { value: 'ONCE', label: t('promotions.coupons.useOnce') },
    { value: 'LIMITED', label: t('promotions.coupons.useLimited') },
    { value: 'UNLIMITED', label: t('promotions.coupons.useUnlimited') },
  ];
  const [values, setValues] = useState({ mode: 'GENERATE', count: '100', prefix: '', code: '', uses: 'ONCE', maxUses: '10' });
  const [errors, setErrors] = useState({});
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const create = useMutation({
    mutationFn: (payload) => apiPost(`/promotions/${promotion.id}/coupons`, payload),
    onSuccess: (result) => {
      toastSuccess(t('promotions.coupons.generated', { count: result.count }));
      onDone();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const maxUses = values.uses === 'ONCE' ? 1 : values.uses === 'UNLIMITED' ? null : values.maxUses;
    const payload =
      values.mode === 'CUSTOM' ? { mode: 'CUSTOM', code: values.code, maxUses } : { mode: 'GENERATE', count: values.count, prefix: values.prefix, maxUses };
    const checked = validateWith(createCouponsSchema, payload);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    create.mutate(payload);
  }

  const busy = create.isPending;
  return (
    <Modal
      open
      title={t('promotions.coupons.dialogTitle', { name: promotion.name })}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button type="submit" form="coupon-form" icon="check" disabled={busy}>{busy ? t('promotions.coupons.generating') : t('promotions.coupons.submit')}</Button>
        </>
      }
    >
      <form id="coupon-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <ChoiceChips label={t('promotions.coupons.mode')} options={modeOptions} value={values.mode} onChange={(mode) => setValues((current) => ({ ...current, mode, uses: mode === 'CUSTOM' ? 'UNLIMITED' : 'ONCE' }))} disabled={busy} required />
        {values.mode === 'GENERATE' ? (
          <div className="flex flex-wrap gap-3">
            <Input label={t('promotions.coupons.count')} name="coupon-count" type="number" inputMode="numeric" min={1} max={MAX_COUPON_BATCH} value={values.count} onChange={set('count')} error={errors.count} disabled={busy} className="w-32" />
            <Input label={t('promotions.coupons.prefix')} name="coupon-prefix" value={values.prefix} onChange={set('prefix')} error={errors.prefix} maxLength={MAX_COUPON_PREFIX_LENGTH} placeholder={t('promotions.coupons.prefixPlaceholder')} disabled={busy} className="w-full uppercase sm:w-48" />
            <p className="w-full text-xs text-ink-muted">{t('promotions.coupons.codeHint', { example: `${values.prefix ? `${values.prefix.toUpperCase()}-` : ''}K7QXNA3P` })}</p>
          </div>
        ) : (
          <Input label={t('promotions.coupons.code')} name="coupon-code" value={values.code} onChange={set('code')} error={errors.code} placeholder="YAZ2027" disabled={busy} className="w-full uppercase sm:w-64" />
        )}
        <div className="flex flex-col gap-2">
          <ChoiceChips label={t('promotions.coupons.uses')} options={useOptions} value={values.uses} onChange={(uses) => setValues((current) => ({ ...current, uses }))} disabled={busy} required />
          {values.uses === 'LIMITED' && (
            <Input label={t('promotions.coupons.maxUses')} name="coupon-max-uses" type="number" inputMode="numeric" min={1} max={MAX_COUPON_USES} value={values.maxUses} onChange={set('maxUses')} error={errors.maxUses} disabled={busy} className="w-40" />
          )}
          <p className="text-xs text-ink-muted">{t('promotions.coupons.usesHint')}</p>
        </div>
        {errors.mode && <Alert tone="danger" title={t('promotions.coupons.failed')}>{errors.mode}</Alert>}
      </form>
    </Modal>
  );
}
