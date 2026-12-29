import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  GUEST_PORTAL_LANGUAGE_LABELS,
  ONLINE_CHECKIN_PAYMENT_PREFERENCE_LABELS,
  ONLINE_CHECKIN_STATUSES,
  ONLINE_CHECKIN_STATUS_TONES,
} from '@hotelos/hotel-contracts';
import { Badge, Button, Input } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Toolbar } from '../../components/Toolbar.jsx';
import { useT } from '../../i18n/index.jsx';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { guestPortalKeys, useGuestPortalLive } from '../../lib/guestPortal.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelToday } from '../../lib/useHotel.js';
import { useCrudResource } from '../../lib/useCrudResource.js';
import { OnlineCheckinDialog } from './OnlineCheckinDialog.jsx';

/** @param {(key: string) => string} t */
const viewOptions = (t) => [
  { value: 'UPCOMING', label: t('guestPortal.list.upcoming') },
  { value: 'ALL', label: t('common.all') },
];

/**
 * Online check-in'ler (modül 53): misafirin portaldan gönderdiği kimlik bilgisi, varsa pasaport fotoğrafı ve imza. Resepsiyon girişten
 * önce inceler (onay ya da düzeltme isteği); misafir gelince giriş penceresi bu bilgilerle dolu açılır.
 */
export function OnlineCheckinTab() {
  const t = useT();
  useGuestPortalLive();
  const can = useCan();
  const { today } = useHotelToday();
  const [view, setView] = useState('UPCOMING');
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState(null);
  const resource = useCrudResource({
    basePath: '/guest-portal/online-checkins',
    queryKey: [...guestPortalKeys.all, 'online-checkins'],
    labels: { singular: 'Online check-in' },
    extraParams: { ...(status ? { status } : {}), ...(view === 'UPCOMING' && today ? { from: today } : {}), pageSize: 25 },
  });
  const counts = resource.meta?.counts ?? {};
  const changeFilter = (setter) => (value) => {
    setter(value);
    resource.setPage(1);
  };

  const columns = [
    {
      key: 'guest',
      header: t('guestPortal.list.guest'),
      render: (row) => (
        <span className="flex flex-col">
          <span className="font-semibold text-ink">{row.guestName}</span>
          <span className="font-mono text-xs text-ink-muted">{row.confirmationCode}</span>
        </span>
      ),
    },
    {
      key: 'stay',
      header: t('guestPortal.list.stay'),
      render: (row) => (
        <span className="flex flex-col whitespace-nowrap">
          <span>
            {formatDate(row.checkIn)} – {formatDate(row.checkOut)}
          </span>
          <span className="text-xs text-ink-muted">{row.arrivalTime ? t('guestPortal.list.arrival', { time: row.arrivalTime }) : t('guestPortal.list.noArrival')}
            {row.roomNumber ? t('guestPortal.list.room', { room: row.roomNumber }) : ''}</span>
        </span>
      ),
    },
    { key: 'people', header: t('guestPortal.list.people'), className: 'text-right tabular-nums', render: (row) => `${row.people} / ${row.adults + row.children}` },
    {
      key: 'documents',
      header: t('guestPortal.list.documents'),
      render: (row) =>
        row.documentsPurged ? (
          <span className="text-xs text-ink-muted">{t('guestPortal.dialog.purgedKvkk')}</span>
        ) : (
          <span className="tabular-nums">{row.photoCount > 0 ? t('guestPortal.list.photos', { count: row.photoCount }) : '—'}</span>
        ),
    },
    { key: 'payment', header: t('guestPortal.list.payment'),
      render: (row) => (
        <span className="whitespace-nowrap text-xs">
          {ONLINE_CHECKIN_PAYMENT_PREFERENCE_LABELS[row.paymentPreference] ? t(`guestPortal.payment.${row.paymentPreference}`) : row.paymentPreference}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('guestPortal.list.status'),
      render: (row) => (
        <span className="flex flex-col items-start gap-1">
          <Badge tone={ONLINE_CHECKIN_STATUS_TONES[row.status]}>{t(`guestPortal.status.${row.status}`)}</Badge>
          {row.submitCount > 1 && <span className="text-xs text-ink-muted">{t('guestPortal.list.submitCount', { count: row.submitCount })}</span>}
        </span>
      ),
    },
    {
      key: 'submitted',
      header: t('guestPortal.list.submitted'),
      render: (row) => (
        <span className="flex flex-col whitespace-nowrap text-xs">
          <span>{formatDateTime(row.submittedAt)}</span>
          <span className="text-ink-muted">{GUEST_PORTAL_LANGUAGE_LABELS[row.language] ?? row.language}</span>
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <ChoiceChips
          label={t('guestPortal.list.status')}
          options={[
            { value: '', label: t('guestPortal.list.all') },
            ...ONLINE_CHECKIN_STATUSES.map((value) => {
              const label = t(`guestPortal.status.${value}`);
              return { value, label: counts[value] ? t('guestPortal.list.statusCount', { status: label, count: counts[value] }) : label };
            }),
          ]}
          value={status}
          onChange={changeFilter(setStatus)}
        />
        {can(PERMISSIONS.GUEST_PORTAL_SETUP) && (
          <Link to="/on-buro/online-check-in/ayarlar" className="text-sm font-semibold text-ink underline-offset-4 hover:underline">
            {t('guestPortal.list.settings')}
          </Link>
        )}
      </div>
      <Toolbar>
        <ChoiceChips label={t('guestPortal.list.view')} options={viewOptions(t)} value={view} onChange={changeFilter(setView)} />
        <Input
          name="search"
          label={t('guestPortal.list.search')}
          type="search"
          placeholder={t('guestPortal.list.searchPlaceholder')}
          value={resource.search}
          onChange={(event) => resource.setSearch(event.target.value)}
          className="w-full sm:w-72"
        />
      </Toolbar>
      <DataTable
        columns={columns}
        rows={resource.rows}
        meta={resource.meta}
        isLoading={resource.isLoading}
        isFetching={resource.isFetching}
        error={resource.error}
        onRetry={resource.refetch}
        onPageChange={resource.setPage}
        emptyTitle={resource.search ? t('guestPortal.list.emptySearch') : t('guestPortal.list.empty')}
        emptyHint={
          resource.search
            ? t('guestPortal.list.emptySearchHint')
            : t('guestPortal.list.emptyHint')
        }
        rowActions={(row) => (
          <Button type="button" size="sm" variant={row.status === 'SUBMITTED' ? 'primary' : 'outline'} icon="eye" onClick={() => setOpenId(row.id)}>
            {row.status === 'SUBMITTED' ? t('guestPortal.card.review') : t('guestPortal.card.view')}
          </Button>
        )}
      />
      {openId && <OnlineCheckinDialog onlineCheckinId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
