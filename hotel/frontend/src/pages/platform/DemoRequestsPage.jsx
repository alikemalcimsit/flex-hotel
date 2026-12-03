import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEMO_MAX_EXTEND_DAYS, DEMO_STATUSES } from '@hotelos/hotel-contracts';
import { Alert, Badge, Button, Card, EmptyState, Input, Select, Spinner } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { useT } from '../../i18n/index.jsx';
import { platformApi, platformPost } from '../../lib/platformApi.js';
import { toastError, toastSuccess } from '../../store/toast.js';

const STATUS_TONE = Object.freeze({ PENDING_VERIFICATION: 'warning', PROVISIONED: 'success', EXPIRED: 'danger', CONVERTED: 'info', CLOSED: 'neutral', PURGED: 'neutral' });
const keys = Object.freeze({ list: (status, search) => ['platform', 'demo-requests', status, search] });
const DEFAULT_EXTEND_DAYS = 7;

/**
 * Demo talepleri (`/platform/demo`): satış ekibi. Sitedeki formdan gelen talepler, durumları ve süreleri; süre uzat, kapat,
 * kalıcı otele çevir, satış kaydına çevir, doğrulama bağlantısını yeniden üret (posta gitmediyse elle iletilir).
 */
export function DemoRequestsPage() {
  const t = useT();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState(null);
  const list = useQuery({
    queryKey: keys.list(status, search),
    queryFn: () => platformApi(`/platform/demo-requests?${new URLSearchParams({ ...(status ? { status } : {}), ...(search ? { search } : {}) })}`),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['platform', 'demo-requests'] });

  const act = useMutation({
    mutationFn: ({ id, action, body }) => platformPost(`/platform/demo-requests/${id}/${action}`, body ?? {}),
    onSuccess: (result, { action }) => {
      refresh();
      if (action === 'reissue') setDialog({ type: 'link', result });
      else if (action === 'password') setDialog({ type: 'password', result });
      else setDialog(null);
      toastSuccess(t(`platform.demo.done.${action}`));
    },
    onError: (error) => toastError(error.message),
  });

  const statusOptions = [{ value: '', label: t('platform.demo.allStatuses') }, ...DEMO_STATUSES.map((value) => ({ value, label: t(`platform.demo.status.${value}`) }))];
  const items = list.data?.items ?? [];

  return (
    <div className="flex flex-col gap-7">
      <PageHeader title={t('platform.demo.title')} description={t('platform.demo.description')} />
      <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
        <Select label={t('platform.demo.status.label')} value={status} options={statusOptions} onChange={(event) => setStatus(event.target.value)} />
        <Input label={t('platform.demo.search')} value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} />
      </div>

      {list.isPending ? (
        <Spinner className="py-10" />
      ) : list.isError ? (
        <Alert tone="danger" title={t('platform.demo.loadFailed')} action={<Button variant="outline" size="sm" icon="refresh" onClick={() => list.refetch()}>{t('common.retry')}</Button>}>
          {list.error.message}
        </Alert>
      ) : items.length === 0 ? (
        <EmptyState title={t('platform.demo.empty')} />
      ) : (
        <Card>
          <div className="-m-2 overflow-x-auto">
            <table className="w-full min-w-[60rem] text-left text-sm">
              <thead className="text-xs font-bold uppercase tracking-[0.06em] text-ink-muted">
                <tr>
                  {['lead', 'hotel', 'status', 'expires', 'mail'].map((column) => <th key={column} scope="col" className="px-3 py-3">{t(`platform.demo.col.${column}`)}</th>)}
                  <th scope="col" className="px-3 py-3"><span className="sr-only">{t('platform.demo.col.actions')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((item) => {
                  const live = item.status === 'PROVISIONED' || item.status === 'EXPIRED';
                  return (
                    <tr key={item.id} className="align-top">
                      <td className="px-3 py-3"><span className="font-bold text-ink">{item.name}</span><span className="block text-xs text-ink-muted">{item.email} · {item.phone}</span></td>
                      <td className="px-3 py-3">{item.hotelName}<span className="block text-xs text-ink-muted">{t(`setup.template.${item.templateKey}.label`)} · {item.roomsBand}</span></td>
                      <td className="px-3 py-3"><Badge tone={STATUS_TONE[item.status] ?? 'neutral'}>{t(`platform.demo.status.${item.status}`)}</Badge></td>
                      <td className="px-3 py-3 tabular-nums">{item.expiresAt ? item.expiresAt.slice(0, 10) : '—'}{item.daysLeft ? <span className="block text-xs text-ink-muted">{t('platform.demo.daysLeft', { count: item.daysLeft })}</span> : null}</td>
                      <td className="px-3 py-3 text-xs text-ink-muted">{t(`platform.demo.mail.${item.mailStatus}`, item.mailStatus)}</td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {item.status === 'PENDING_VERIFICATION' && <Button size="sm" variant="outline" onClick={() => act.mutate({ id: item.id, action: 'reissue' })} disabled={act.isPending}>{t('platform.demo.action.reissue')}</Button>}
                          {live && <Button size="sm" variant="outline" onClick={() => act.mutate({ id: item.id, action: 'password' })} disabled={act.isPending}>{t('platform.demo.action.password')}</Button>}
                          {live && <Button size="sm" variant="outline" onClick={() => setDialog({ type: 'extend', item })}>{t('platform.demo.action.extend')}</Button>}
                          {live && <Button size="sm" variant="outline" onClick={() => setDialog({ type: 'convert', item })}>{t('platform.demo.action.convert')}</Button>}
                          {!item.leadId && item.status !== 'PURGED' && <Button size="sm" variant="outline" onClick={() => act.mutate({ id: item.id, action: 'lead' })} disabled={act.isPending}>{t('platform.demo.action.lead')}</Button>}
                          {item.status !== 'CONVERTED' && item.status !== 'CLOSED' && item.status !== 'PURGED' && <Button size="sm" variant="outline" onClick={() => setDialog({ type: 'close', item })}>{t('platform.demo.action.close')}</Button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {dialog?.type === 'extend' && <ExtendDialog item={dialog.item} busy={act.isPending} onClose={() => setDialog(null)} onSubmit={(days) => act.mutate({ id: dialog.item.id, action: 'extend', body: { days } })} />}
      {dialog?.type === 'convert' && <ConvertDialog item={dialog.item} busy={act.isPending} onClose={() => setDialog(null)} onSubmit={(body) => act.mutate({ id: dialog.item.id, action: 'convert', body })} />}
      {dialog?.type === 'close' && (
        <Modal open title={t('platform.demo.close.title')} onClose={() => setDialog(null)} footer={<><Button variant="outline" onClick={() => setDialog(null)}>{t('common.cancel')}</Button><Button variant="danger" disabled={act.isPending} onClick={() => act.mutate({ id: dialog.item.id, action: 'close' })}>{t('platform.demo.action.close')}</Button></>}>
          <p className="text-sm text-ink-soft">{t('platform.demo.close.body', { hotel: dialog.item.hotelName })}</p>
        </Modal>
      )}
      {dialog?.type === 'password' && (
        <Modal open title={t('platform.demo.password.title')} onClose={() => setDialog(null)} footer={<Button onClick={() => setDialog(null)}>{t('common.close')}</Button>}>
          <p className="mb-3 text-sm text-ink-soft">{t('platform.demo.password.body')}</p>
          <code className="block break-all rounded-item bg-black/[0.05] p-3 text-sm">{dialog.result.email} · {dialog.result.password}</code>
        </Modal>
      )}
      {dialog?.type === 'link' && (
        <Modal open title={t('platform.demo.link.title')} onClose={() => setDialog(null)} footer={<Button onClick={() => setDialog(null)}>{t('common.close')}</Button>}>
          <p className="mb-3 text-sm text-ink-soft">{t('platform.demo.link.body', { status: t(`platform.demo.mail.${dialog.result.mailStatus}`, dialog.result.mailStatus) })}</p>
          <code className="block break-all rounded-item bg-black/[0.05] p-3 text-xs">{dialog.result.verifyUrl}</code>
        </Modal>
      )}
    </div>
  );
}

/** @param {{ item: any, busy: boolean, onClose: () => void, onSubmit: (days: number) => void }} props */
function ExtendDialog({ item, busy, onClose, onSubmit }) {
  const t = useT();
  const [days, setDays] = useState(String(DEFAULT_EXTEND_DAYS));
  const valid = Number.isInteger(Number(days)) && Number(days) >= 1 && Number(days) <= DEMO_MAX_EXTEND_DAYS;
  return (
    <Modal open title={t('platform.demo.extend.title')} onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button disabled={busy || !valid} onClick={() => onSubmit(Number(days))}>{t('platform.demo.action.extend')}</Button></>}>
      <p className="mb-3 text-sm text-ink-soft">{t('platform.demo.extend.body', { hotel: item.hotelName })}</p>
      <Input label={t('platform.demo.extend.days', { max: DEMO_MAX_EXTEND_DAYS })} type="number" min={1} max={DEMO_MAX_EXTEND_DAYS} value={days} onChange={(event) => setDays(event.target.value)} error={valid ? undefined : t('platform.demo.extend.invalid', { max: DEMO_MAX_EXTEND_DAYS })} />
    </Modal>
  );
}

/** @param {{ item: any, busy: boolean, onClose: () => void, onSubmit: (body: { code: string, packageId: string | null }) => void }} props */
function ConvertDialog({ item, busy, onClose, onSubmit }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [packageId, setPackageId] = useState('');
  const packages = useQuery({ queryKey: ['platform', 'packages'], queryFn: () => platformApi('/platform/packages') });
  const options = [{ value: '', label: t('platform.demo.convert.keepModules') }, ...(packages.data ?? []).filter((pkg) => pkg.isActive).map((pkg) => ({ value: pkg.id, label: pkg.name }))];
  const valid = /^[A-Za-z0-9_-]{3,20}$/.test(code);
  return (
    <Modal open title={t('platform.demo.convert.title')} onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button><Button disabled={busy || !valid} onClick={() => onSubmit({ code: code.toUpperCase(), packageId: packageId || null })}>{t('platform.demo.action.convert')}</Button></>}>
      <p className="mb-4 text-sm text-ink-soft">{t('platform.demo.convert.body', { hotel: item.hotelName })}</p>
      <div className="flex flex-col gap-4">
        <Input label={t('platform.demo.convert.code')} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} maxLength={20} error={code && !valid ? t('platform.demo.convert.codeInvalid') : undefined} />
        <Select label={t('platform.demo.convert.package')} value={packageId} options={options} onChange={(event) => setPackageId(event.target.value)} />
      </div>
    </Modal>
  );
}
