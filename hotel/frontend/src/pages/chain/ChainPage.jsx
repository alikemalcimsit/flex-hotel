import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { chainGroupCreateSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Card, EmptyState, Input, Spinner } from '@hotelos/ui';
import { PageHeader } from '../../components/PageHeader.jsx';
import { TabNav } from '../../components/TabNav.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost } from '../../lib/api.js';
import { chainKeys } from '../../lib/chain.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';

/**
 * Zincir konsolu (modül 63): zincirin otellerini tek panelden görme. Pano (bugün), rapor (aralık, karşılaştırmalı),
 * oteller (yeni otel sihirbazı, var olan oteli ekleme) ve merkezi kullanıcı yönetimi.
 *
 * Açık otel zincirde değilse zincir kurma ekranı çıkar (zinciri yönetme izni ve bu otelde yöneticilik gerekir).
 */
export function ChainPage() {
  const t = useT();
  const overview = useQuery({ queryKey: chainKeys.overview(), queryFn: () => api('/chain') });

  if (overview.isPending) return <Spinner label={t('chain.page.loading')} className="py-16" />;
  if (overview.isError) {
    return (
      <Alert tone="danger" title={t('chain.page.loadFailed')} action={<Button size="sm" variant="outline" icon="refresh" onClick={() => overview.refetch()}>{t('common.retry')}</Button>}>
        {overview.error.message}
      </Alert>
    );
  }

  const data = overview.data;
  const tabs = [
    { to: '/zincir/pano', label: t('chain.page.dashboard'), icon: 'dashboard' },
    { to: '/zincir/rapor', label: t('chain.page.report'), icon: 'chart' },
    { to: '/zincir/oteller', label: t('chain.page.hotels'), icon: 'building' },
    ...(data.access.canManageUsers ? [{ to: '/zincir/kullanicilar', label: t('chain.page.users'), icon: 'users' }] : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={data.group ? data.group.name : t('chain.page.title')}
        description={data.group ? t('chain.page.groupDescription', { count: data.group.hotelCount }) : t('chain.page.description')}
      />
      {data.group ? (
        <>
          <TabNav label={t('chain.page.tabs')} tabs={tabs} />
          <Outlet context={data} />
        </>
      ) : (
        <NoGroup overview={data} />
      )}
    </div>
  );
}

/** @param {{ overview: any }} props */
function NoGroup({ overview }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [errors, setErrors] = useState({});
  const canCreate = overview.access.canManage && overview.access.isHotelAdmin;

  const create = useMutation({
    mutationFn: (payload) => apiPost('/chain/group', payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: chainKeys.all });
      queryClient.invalidateQueries({ queryKey: ['auth', 'hotels'] });
      toastSuccess(t('chain.setup.created'));
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });

  function submit(event) {
    event.preventDefault();
    const checked = validateWith(chainGroupCreateSchema, { name });
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    create.mutate(checked.data);
  }

  if (!canCreate) {
    return (
      <EmptyState
        icon="building"
        title={t('chain.setup.notInChain', { hotel: overview.hotel.name })}
        description={overview.access.canManage ? t('chain.setup.adminCreates') : t('chain.setup.appearsHere')}
      />
    );
  }
  return (
    <Card>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-bold text-ink">{t('chain.setup.title')}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t('chain.setup.body', { hotel: overview.hotel.name })}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Input label={t('chain.setup.name')} name="chain-name" value={name} onChange={(event) => setName(event.target.value)} error={errors.name} maxLength={120} placeholder={t('chain.setup.namePlaceholder')} className="w-full max-w-sm" disabled={create.isPending} required />
          <Button type="submit" icon="check" disabled={create.isPending}>{create.isPending ? t('chain.setup.creating') : t('chain.setup.create')}</Button>
        </div>
      </form>
    </Card>
  );
}
