import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dormSettingsSchema } from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { useT } from '../../i18n/index.jsx';
import { api, apiPost, apiPut, withQuery } from '../../lib/api.js';
import { PRESENCE_TONES, ROLL_CALL_TONES, dormKeys, formatClock, formatStamp, presenceLabel, rollCallLabel } from '../../lib/dormitory.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { validateWith } from '../../lib/validate.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { DormSection, StudentLink, StudentPicker, Tag } from './DormShared.jsx';
import { LeaveDialog } from './LeaveDialog.jsx';

const PAGE_SIZE = 50;
const GATE_NAME_KEY = 'hotelos.dorm.gate';
const MODES = ['AUTO', 'IN', 'OUT'];

/** "Kapı ve yoklama" bölümü. */
export function GateSection() {
  const t = useT();
  return <DormSection to="/yurt/kapi" title={t('dormitory.gate.sectionTitle')} description={t('dormitory.gate.sectionDescription')} />;
}

/** `/yurt/kapi` → kapıyı kullanabilen kart okutmaya, diğerleri yoklamaya. */
export function GateIndex() {
  const can = useCan();
  return <Navigate to={can(PERMISSIONS.DORM_ACCESS) ? '/yurt/kapi/okut' : '/yurt/kapi/yoklama'} replace />;
}

function readGateName() {
  try {
    return localStorage.getItem(GATE_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * Kart okutma ekranı: kapıdaki bilgisayarda açık kalır. USB kart okuyucu klavye gibi kart numarasını yazıp Enter'a
 * basar; kutu her okutmadan sonra boşalır ve odakta kalır. Sonuç büyük yazılır (geçti / reddedildi + sebep, geç
 * giriş). Kart unutulduysa öğrenci aranıp elle giriş / çıkış yazılır.
 */
export function GateScanTab() {
  const t = useT();
  const hotel = useHotelContext();
  const queryClient = useQueryClient();
  const inputRef = useRef(null);
  const [card, setCard] = useState('');
  const [mode, setMode] = useState('AUTO');
  const [gate, setGate] = useState(readGateName);
  const [last, setLast] = useState(null);
  const [history, setHistory] = useState([]);
  const [manualStudent, setManualStudent] = useState(null);

  useEffect(() => {
    try {
      localStorage.setItem(GATE_NAME_KEY, gate);
    } catch {
      /* özel pencere: kapı adı hatırlanmaz */
    }
  }, [gate]);

  const scan = useMutation({
    mutationFn: (body) => apiPost('/dormitory/access/scan', body),
    onSuccess: (result) => {
      setLast(result);
      setHistory((rows) => [result, ...rows.filter((row) => row.id !== result.id)].slice(0, 12));
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
    },
    onError: (error) => {
      setLast({ error: error.message });
      toastError(error.message);
    },
    onSettled: () => inputRef.current?.focus(),
  });

  function submitCard(event) {
    event.preventDefault();
    const value = card.trim();
    if (!value || scan.isPending) return;
    setCard('');
    scan.mutate({ cardUid: value, direction: mode === 'AUTO' ? null : mode, gate: gate || null });
  }

  function manual(direction) {
    if (!manualStudent) return;
    scan.mutate({ studentId: manualStudent.id, direction, gate: gate || null, note: 'Elle kayıt (kart yok)' });
    setManualStudent(null);
  }

  const tz = hotel.data?.timezone;
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-5">
        <form onSubmit={submitCard} className="flex flex-col gap-4 rounded-card bg-surface p-6 shadow-card">
          <div className="grid gap-4 md:grid-cols-[1fr_auto]">
            <Input
              ref={inputRef}
              label={t('dormitory.gate.card')}
              value={card}
              onChange={(event) => setCard(event.target.value)}
              placeholder={t('dormitory.gate.cardPlaceholder')}
              autoFocus
              autoComplete="off"
              className="text-lg"
            />
            <Button type="submit" icon="check" className="md:mt-7" disabled={scan.isPending || !card.trim()}>{t('dormitory.gate.scan')}</Button>
          </div>
          <div className="flex flex-col gap-4 md:flex-row md:items-end">
            <ChoiceChips label={t('dormitory.gate.direction')} options={MODES.map((value) => ({ value, label: t(`dormitory.gate.mode.${value}`) }))} value={mode} onChange={(value) => { setMode(value); inputRef.current?.focus(); }} />
            <Input label={t('dormitory.gate.gateName')} value={gate} onChange={(event) => setGate(event.target.value.slice(0, 40))} placeholder={t('dormitory.gate.gateNamePlaceholder')} className="md:w-56" />
          </div>
        </form>

        <div aria-live="assertive" aria-atomic="true">
          {last && <ScanResult result={last} timeZone={tz} />}
        </div>

        <section className="flex flex-col gap-3 rounded-card bg-surface p-6 shadow-card">
          <h2 className="text-sm font-bold text-ink">{t('dormitory.gate.manualTitle')}</h2>
          {manualStudent ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">{manualStudent.name}</span>
              {manualStudent.current?.bed && <span className="text-sm text-ink-muted">{manualStudent.current.bed}</span>}
              <Button icon="arrowRight" onClick={() => manual('IN')} disabled={scan.isPending}>{t('dormitory.gate.writeIn')}</Button>
              <Button variant="outline" icon="arrowLeft" onClick={() => manual('OUT')} disabled={scan.isPending}>{t('dormitory.gate.writeOut')}</Button>
              <Button variant="ghost" onClick={() => setManualStudent(null)}>{t('common.cancel')}</Button>
            </div>
          ) : (
            <StudentPicker label={t('dormitory.picker.label')} filter="IN_HOUSE" onPick={setManualStudent} />
          )}
        </section>
      </div>

      <aside className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card">
        <h2 className="text-sm font-bold text-ink">{t('dormitory.gate.recentTitle')}</h2>
        {history.length === 0 ? (
          <p className="text-sm text-ink-muted">{t('dormitory.gate.noScans')}</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {history.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">{row.student?.name ?? t('dormitory.gate.unknownCard')}</span>
                <span className="shrink-0 text-xs">
                  {row.result === 'ALLOWED' ? <Tag tone={row.direction === 'IN' ? 'success' : 'info'}>{t(`dormitory.accessDirection.${row.direction}`)}</Tag> : <Tag tone="danger">{t('dormitory.gate.deniedShort')}</Tag>}
                  <span className="ml-1 text-ink-muted">{formatClock(row.at, tz)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}

/** @param {{ result: any, timeZone?: string }} props */
function ScanResult({ result, timeZone }) {
  const t = useT();
  if (result.error) return <Alert tone="danger" title={t('dormitory.gate.scanFailed')}>{result.error}</Alert>;
  if (result.result === 'DENIED') {
    return (
      <div className="rounded-card border-2 border-sec bg-danger-soft p-6">
        <p className="text-2xl font-bold text-sec-strong">{t('dormitory.gate.cannotPass')}</p>
        <p className="mt-1 text-lg font-semibold">{result.student?.name ?? t('dormitory.denyReason.UNKNOWN_CARD')}</p>
        <p className="mt-1 text-sm">{result.reason ? t(`dormitory.denyReason.${result.reason}`) : null}</p>
      </div>
    );
  }
  return (
    <div className={`rounded-card border-2 p-6 ${result.late ? 'border-warning-ink bg-warning-soft' : 'border-success-ink bg-success-soft'}`}>
      <p className="text-2xl font-bold">{t(`dormitory.accessDirection.${result.direction}`)}{result.duplicate ? t('dormitory.gate.duplicate') : ''}</p>
      <p className="mt-1 text-lg font-semibold">{result.student.name}{result.student.bed ? ` · ${result.student.bed}` : ''}</p>
      <p className="mt-1 text-sm">{formatClock(result.at, timeZone)}{result.late ? t('dormitory.gate.lateSuffix') : ''}</p>
    </div>
  );
}

/** Yoklama: yerleşik öğrenciler içeride / izinli / yok; eksikler önce. */
export function RollCallTab() {
  const t = useT();
  const can = useCan();
  const hotel = useHotelContext();
  const [status, setStatus] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [leaveFor, setLeaveFor] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(searchInput.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const roll = useQuery({
    queryKey: dormKeys.rollCall({ status, search, page }),
    queryFn: () => api(withQuery('/dormitory/roll-call', { status: status || undefined, search: search || undefined, page, limit: PAGE_SIZE })),
    placeholderData: (previous) => previous,
    refetchInterval: 60_000,
  });
  const tz = hotel.data?.timezone;
  const summary = roll.data?.summary;
  const pick = (value) => { setStatus((current) => (current === value ? '' : value)); setPage(1); };

  const columns = [
    { key: 'name', header: t('dormitory.students.colStudent'), render: (row) => <span><StudentLink id={row.studentId} name={row.name} /><span className="block text-xs text-ink-muted">{row.bed ?? '—'}</span></span> },
    { key: 'status', header: t('dormitory.rollCall.colStatus'), render: (row) => <Tag tone={ROLL_CALL_TONES[row.status]}>{rollCallLabel(row.status)}</Tag> },
    { key: 'presence', header: t('dormitory.rollCall.colPresence'), render: (row) => <span><Tag tone={PRESENCE_TONES[row.presence]}>{presenceLabel(row.presence)}</Tag><span className="block text-xs text-ink-muted">{formatStamp(row.presenceAt, tz)}</span></span> },
    { key: 'leave', header: t('dormitory.rollCall.colLeave'), render: (row) => (row.leaveUntil ? t('dormitory.rollCall.returnAt', { time: formatStamp(row.leaveUntil, tz) }) : '—') },
    {
      key: 'contact',
      header: t('dormitory.rollCall.colContact'),
      render: (row) => (
        <span className="text-xs">
          {row.phone && <a href={`tel:${row.phone.replace(/[^\d+]/g, '')}`} className="block hover:underline">{t('dormitory.rollCall.studentPhone', { phone: row.phone })}</a>}
          {row.guardian && <a href={`tel:${row.guardian.phone.replace(/[^\d+]/g, '')}`} className="block hover:underline">{row.guardian.name} {row.guardian.phone}</a>}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">
          {t('dormitory.rollCall.intro', { curfew: roll.data?.curfewTime ?? '—', time: formatClock(roll.data?.at, tz) })}
        </p>
        <div className="flex gap-2">
          {can(PERMISSIONS.DORM_ENROLL) && <Button variant="outline" icon="calendar" onClick={() => setLeaveFor({})}>{t('dormitory.leave.give')}</Button>}
          {can(PERMISSIONS.DORM_MANAGE) && <Button variant="outline" icon="settings" onClick={() => setSettingsOpen(true)}>{t('dormitory.rollCall.settings')}</Button>}
        </div>
      </div>
      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryTile label={t('dormitory.rollCall.tileTotal')} value={summary.total} hint={t('dormitory.rollCall.tileTotalHint')} icon="users" selected={status === ''} onClick={() => pick('')} />
          <SummaryTile label={t('dormitory.rollCall.IN')} value={summary.in} hint={t('dormitory.rollCall.tileInHint')} icon="checkCircle" selected={status === 'IN'} onClick={() => pick('IN')} />
          <SummaryTile label={t('dormitory.rollCall.ON_LEAVE')} value={summary.onLeave} hint={t('dormitory.rollCall.tileLeaveHint')} icon="calendar" selected={status === 'ON_LEAVE'} onClick={() => pick('ON_LEAVE')} />
          <SummaryTile label={t('dormitory.rollCall.tileMissing')} value={summary.missing} hint={t('dormitory.rollCall.tileMissingHint')} icon="alertTriangle" tone={summary.missing ? 'danger' : 'neutral'} selected={status === 'MISSING'} onClick={() => pick('MISSING')} />
        </div>
      )}
      <Input label={t('dormitory.common.search')} type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={t('dormitory.rollCall.searchPlaceholder')} className="max-w-sm" />
      <DataTable
        columns={columns}
        rows={roll.data?.items ?? []}
        meta={roll.data?.meta}
        isLoading={roll.isPending}
        isFetching={roll.isFetching}
        error={roll.error}
        onRetry={() => roll.refetch()}
        onPageChange={setPage}
        emptyTitle={status === 'MISSING' ? t('dormitory.rollCall.noMissing') : t('dormitory.rollCall.noResidents')}
        rowActions={can(PERMISSIONS.DORM_ENROLL) ? (row) => (row.status === 'MISSING' ? <Button size="sm" variant="outline" onClick={() => setLeaveFor({ id: row.studentId, name: row.name })}>{t('dormitory.rollCall.writeLeave')}</Button> : null) : undefined}
      />
      {leaveFor && <LeaveDialog open student={leaveFor.id ? leaveFor : null} onClose={() => setLeaveFor(null)} />}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

/** Yurt ayarı: giriş saati sınırı, geç giriş hoşgörüsü, ziller. @param {{ onClose: () => void }} props */
function SettingsDialog({ onClose }) {
  const t = useT();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: dormKeys.settings(), queryFn: () => api('/dormitory/settings') });
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const value = form ?? (settings.data ? { curfewTime: settings.data.curfewTime, lateGraceMinutes: String(settings.data.lateGraceMinutes), curfewAlert: settings.data.curfewAlert, overdueAlert: settings.data.overdueAlert } : null);
  const set = (key, next) => setForm((current) => ({ ...(current ?? value), [key]: next }));
  const save = useMutation({
    mutationFn: (body) => apiPut('/dormitory/settings', body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess(t('dormitory.settings.saved'));
      onClose();
    },
    onError: (error) => {
      if (error.fields && Object.keys(error.fields).length) setErrors(error.fields);
      toastError(error.message);
    },
  });
  function submit(event) {
    event.preventDefault();
    const checked = validateWith(dormSettingsSchema, value);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    save.mutate(checked.data);
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={t('dormitory.settings.title')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="dorm-settings-form" icon="check" disabled={save.isPending || !value}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
        </div>
      }
    >
      {settings.isError ? (
        <Alert tone="danger" title={t('dormitory.settings.loadFailed')}>{settings.error.message}</Alert>
      ) : !value ? (
        <p className="text-sm text-ink-muted">{t('common.loading')}</p>
      ) : (
        <form id="dorm-settings-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label={t('dormitory.settings.curfew')} type="time" value={value.curfewTime} onChange={(event) => set('curfewTime', event.target.value)} error={errors.curfewTime} />
            <Input label={t('dormitory.settings.grace')} type="number" min={0} max={120} value={value.lateGraceMinutes} onChange={(event) => set('lateGraceMinutes', event.target.value)} error={errors.lateGraceMinutes} />
          </div>
          <Checkbox label={t('dormitory.settings.curfewAlert')} hint={t('dormitory.settings.curfewAlertHint')} checked={value.curfewAlert} onChange={(event) => set('curfewAlert', event.target.checked)} />
          <Checkbox label={t('dormitory.settings.overdueAlert')} hint={t('dormitory.settings.overdueAlertHint')} checked={value.overdueAlert} onChange={(event) => set('overdueAlert', event.target.checked)} />
        </form>
      )}
    </Modal>
  );
}

/** Giriş-çıkış kaydı (en yeni önce). */
export function AccessLogTab() {
  const t = useT();
  const hotel = useHotelContext();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [result, setResult] = useState('');
  const [lateOnly, setLateOnly] = useState(false);
  const filters = { from, to, result, lateOnly };
  const list = useInfiniteQuery({
    queryKey: dormKeys.access(filters),
    queryFn: ({ pageParam }) => api(withQuery('/dormitory/access', { from: from || undefined, to: to || undefined, result: result || undefined, lateOnly: lateOnly || undefined, cursor: pageParam || undefined, limit: PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
  const tz = hotel.data?.timezone;
  const columns = [
    { key: 'at', header: t('dormitory.access.colTime'), render: (row) => formatStamp(row.at, tz) },
    { key: 'student', header: t('dormitory.students.colStudent'), render: (row) => (row.student ? <StudentLink id={row.student.id} name={row.student.name} /> : <span className="text-ink-muted">{t('dormitory.access.cardUid', { card: row.cardUid })}</span>) },
    {
      key: 'result',
      header: t('dormitory.access.colResult'),
      render: (row) =>
        row.result === 'ALLOWED' ? (
          <span className="flex flex-wrap gap-1.5"><Tag tone={row.direction === 'IN' ? 'success' : 'info'}>{t(`dormitory.accessDirection.${row.direction}`)}</Tag>{row.late && <Tag tone="warning">{t('dormitory.access.late')}</Tag>}</span>
        ) : (
          <span><Tag tone="danger">{t('dormitory.accessResult.DENIED')}</Tag><span className="block text-xs text-ink-muted">{row.reason ? t(`dormitory.denyReason.${row.reason}`) : null}</span></span>
        ),
    },
    { key: 'method', header: t('dormitory.access.colMethod'), render: (row) => <span className="text-xs">{t(`dormitory.accessMethod.${row.method}`)}{row.gate ? ` · ${row.gate}` : ''}<span className="block text-ink-muted">{row.recordedBy}</span></span> },
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 rounded-card bg-surface p-5 shadow-card sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
        <Input label={t('dormitory.access.from')} type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <Input label={t('dormitory.access.to')} type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        <Select label={t('dormitory.access.colResult')} value={result} onChange={(event) => setResult(event.target.value)} options={[{ value: '', label: t('dormitory.access.allResults') }, { value: 'ALLOWED', label: t('dormitory.accessResult.ALLOWED') }, { value: 'DENIED', label: t('dormitory.accessResult.DENIED') }]} />
        <Checkbox label={t('dormitory.access.lateOnly')} checked={lateOnly} onChange={(event) => setLateOnly(event.target.checked)} />
      </div>
      <DataTable columns={columns} rows={rows} isLoading={list.isPending} isFetching={list.isFetching} error={list.error} onRetry={() => list.refetch()} emptyTitle={t('dormitory.access.empty')} />
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>{t('dormitory.common.showMore')}</Button>
        </div>
      )}
    </div>
  );
}

/** İzinler: tarihe göre, iptal edilenler isteğe bağlı. */
export function LeavesTab() {
  const t = useT();
  const can = useCan();
  const hotel = useHotelContext();
  const queryClient = useQueryClient();
  const [on, setOn] = useState('');
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [creating, setCreating] = useState(false);
  const list = useInfiniteQuery({
    queryKey: dormKeys.leaves({ on, includeCancelled }),
    queryFn: ({ pageParam }) => api(withQuery('/dormitory/leaves', { on: on || undefined, includeCancelled: includeCancelled || undefined, cursor: pageParam || undefined, limit: PAGE_SIZE })),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  });
  const cancel = useMutation({
    mutationFn: (leave) => apiPost(`/dormitory/leaves/${leave.id}/cancel`, { reason: 'Öğrenci erken döndü / gitmedi' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dormKeys.all });
      toastSuccess(t('dormitory.leaves.cancelled'));
    },
    onError: (error) => toastError(error.message),
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
  const tz = hotel.data?.timezone;
  const canEnroll = can(PERMISSIONS.DORM_ENROLL);
  const columns = [
    { key: 'student', header: t('dormitory.students.colStudent'), render: (row) => <StudentLink id={row.student.id} name={row.student.name} /> },
    { key: 'range', header: t('dormitory.leaves.colRange'), render: (row) => <span className="whitespace-nowrap">{formatStamp(row.startsAt, tz)} → {formatStamp(row.endsAt, tz)}</span> },
    { key: 'reason', header: t('dormitory.leave.reason'), render: (row) => <span>{row.reason}<span className="block text-xs text-ink-muted">{[row.destination, row.guardianInformed ? t('dormitory.leaves.guardianInformed') : t('dormitory.leaves.guardianNotInformed')].filter(Boolean).join(' · ')}</span></span> },
    { key: 'state', header: t('dormitory.common.status'), render: (row) => (row.cancelledAt ? <Tag tone="neutral">{t('dormitory.leaves.cancelledTag')}</Tag> : <Tag tone="info">{t('dormitory.leaves.valid')}</Tag>) },
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:flex-row md:items-end md:justify-between">
        <div className="flex flex-wrap items-end gap-4">
          <Input label={t('dormitory.leaves.onDay')} type="date" value={on} onChange={(event) => setOn(event.target.value)} />
          <Checkbox label={t('dormitory.leaves.includeCancelled')} checked={includeCancelled} onChange={(event) => setIncludeCancelled(event.target.checked)} />
        </div>
        {canEnroll && <Button icon="plus" onClick={() => setCreating(true)}>{t('dormitory.leave.give')}</Button>}
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        emptyTitle={t('dormitory.leaves.empty')}
        rowActions={canEnroll ? (row) => (!row.cancelledAt && Date.parse(row.endsAt) > Date.now() ? <Button size="sm" variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate(row)}>{t('dormitory.leaves.cancel')}</Button> : null) : undefined}
      />
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>{t('dormitory.common.showMore')}</Button>
        </div>
      )}
      {creating && <LeaveDialog open onClose={() => setCreating(false)} />}
    </div>
  );
}
