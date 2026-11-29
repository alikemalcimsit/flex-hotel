import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DORM_ACCESS_DIRECTION_LABELS,
  DORM_ACCESS_METHOD_LABELS,
  DORM_ACCESS_RESULT_LABELS,
  DORM_DENY_REASON_LABELS,
  dormSettingsSchema,
} from '@hotelos/hotel-contracts';
import { Alert, Button, Checkbox, Input, Select } from '@hotelos/ui';
import { ChoiceChips } from '../../components/ChoiceChips.jsx';
import { DataTable } from '../../components/DataTable.jsx';
import { Modal } from '../../components/Modal.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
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
const MODE_OPTIONS = [
  { value: 'AUTO', label: 'Otomatik (son duruma göre)' },
  { value: 'IN', label: 'Yalnız giriş' },
  { value: 'OUT', label: 'Yalnız çıkış' },
];

/** "Kapı ve yoklama" bölümü. */
export function GateSection() {
  return <DormSection to="/yurt/kapi" title="Kapı ve yoklama" description="Kart okutma (USB okuyucu ya da turnike), elle giriş-çıkış, giriş saati sınırından sonra yoklama ve izinler." />;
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
              label="Kart"
              value={card}
              onChange={(event) => setCard(event.target.value)}
              placeholder="Kartı okutun"
              autoFocus
              autoComplete="off"
              className="text-lg"
            />
            <Button type="submit" icon="check" className="md:mt-7" disabled={scan.isPending || !card.trim()}>Okut</Button>
          </div>
          <div className="flex flex-col gap-4 md:flex-row md:items-end">
            <ChoiceChips label="Yön" options={MODE_OPTIONS} value={mode} onChange={(value) => { setMode(value); inputRef.current?.focus(); }} />
            <Input label="Kapı adı (bu bilgisayar)" value={gate} onChange={(event) => setGate(event.target.value.slice(0, 40))} placeholder="Ana kapı" className="md:w-56" />
          </div>
        </form>

        <div aria-live="assertive" aria-atomic="true">
          {last && <ScanResult result={last} timeZone={tz} />}
        </div>

        <section className="flex flex-col gap-3 rounded-card bg-surface p-6 shadow-card">
          <h2 className="text-sm font-bold text-ink">Kartsız giriş-çıkış</h2>
          {manualStudent ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">{manualStudent.name}</span>
              {manualStudent.current?.bed && <span className="text-sm text-ink-muted">{manualStudent.current.bed}</span>}
              <Button icon="arrowRight" onClick={() => manual('IN')} disabled={scan.isPending}>Giriş yaz</Button>
              <Button variant="outline" icon="arrowLeft" onClick={() => manual('OUT')} disabled={scan.isPending}>Çıkış yaz</Button>
              <Button variant="ghost" onClick={() => setManualStudent(null)}>Vazgeç</Button>
            </div>
          ) : (
            <StudentPicker label="Öğrenci" filter="IN_HOUSE" onPick={setManualStudent} />
          )}
        </section>
      </div>

      <aside className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card">
        <h2 className="text-sm font-bold text-ink">Bu ekrandaki son okutmalar</h2>
        {history.length === 0 ? (
          <p className="text-sm text-ink-muted">Henüz okutma yok.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {history.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">{row.student?.name ?? 'Tanımsız kart'}</span>
                <span className="shrink-0 text-xs">
                  {row.result === 'ALLOWED' ? <Tag tone={row.direction === 'IN' ? 'success' : 'info'}>{DORM_ACCESS_DIRECTION_LABELS[row.direction]}</Tag> : <Tag tone="danger">Red</Tag>}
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
  if (result.error) return <Alert tone="danger" title="Okutma kaydedilemedi">{result.error}</Alert>;
  if (result.result === 'DENIED') {
    return (
      <div className="rounded-card border-2 border-sec bg-danger-soft p-6">
        <p className="text-2xl font-bold text-sec-strong">Geçemez</p>
        <p className="mt-1 text-lg font-semibold">{result.student?.name ?? 'Kart tanımlı değil'}</p>
        <p className="mt-1 text-sm">{DORM_DENY_REASON_LABELS[result.reason]}</p>
      </div>
    );
  }
  return (
    <div className={`rounded-card border-2 p-6 ${result.late ? 'border-warning-ink bg-warning-soft' : 'border-success-ink bg-success-soft'}`}>
      <p className="text-2xl font-bold">{DORM_ACCESS_DIRECTION_LABELS[result.direction]}{result.duplicate ? ' (az önce okutuldu)' : ''}</p>
      <p className="mt-1 text-lg font-semibold">{result.student.name}{result.student.bed ? ` · ${result.student.bed}` : ''}</p>
      <p className="mt-1 text-sm">{formatClock(result.at, timeZone)}{result.late ? ' · Giriş saati sınırından sonra (geç giriş)' : ''}</p>
    </div>
  );
}

/** Yoklama: yerleşik öğrenciler içeride / izinli / yok; eksikler önce. */
export function RollCallTab() {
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
    { key: 'name', header: 'Öğrenci', render: (row) => <span><StudentLink id={row.studentId} name={row.name} /><span className="block text-xs text-ink-muted">{row.bed ?? '—'}</span></span> },
    { key: 'status', header: 'Yoklama', render: (row) => <Tag tone={ROLL_CALL_TONES[row.status]}>{rollCallLabel(row.status)}</Tag> },
    { key: 'presence', header: 'Son kapı', render: (row) => <span><Tag tone={PRESENCE_TONES[row.presence]}>{presenceLabel(row.presence)}</Tag><span className="block text-xs text-ink-muted">{formatStamp(row.presenceAt, tz)}</span></span> },
    { key: 'leave', header: 'İzin', render: (row) => (row.leaveUntil ? `dönüş ${formatStamp(row.leaveUntil, tz)}` : '—') },
    {
      key: 'contact',
      header: 'Ulaşım',
      render: (row) => (
        <span className="text-xs">
          {row.phone && <a href={`tel:${row.phone.replace(/[^\d+]/g, '')}`} className="block hover:underline">Öğrenci {row.phone}</a>}
          {row.guardian && <a href={`tel:${row.guardian.phone.replace(/[^\d+]/g, '')}`} className="block hover:underline">{row.guardian.name} {row.guardian.phone}</a>}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">
          Giriş saati sınırı {roll.data?.curfewTime ?? '—'}. Liste şu ana göredir ({formatClock(roll.data?.at, tz)}); her dakika tazelenir.
        </p>
        <div className="flex gap-2">
          {can(PERMISSIONS.DORM_ENROLL) && <Button variant="outline" icon="calendar" onClick={() => setLeaveFor({})}>İzin ver</Button>}
          {can(PERMISSIONS.DORM_MANAGE) && <Button variant="outline" icon="settings" onClick={() => setSettingsOpen(true)}>Ayarlar</Button>}
        </div>
      </div>
      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryTile label="Yurtta yerleşik" value={summary.total} hint="Girişi yapılmış öğrenci" icon="users" selected={status === ''} onClick={() => pick('')} />
          <SummaryTile label="İçeride" value={summary.in} hint="Son kapı kaydı giriş" icon="checkCircle" selected={status === 'IN'} onClick={() => pick('IN')} />
          <SummaryTile label="İzinli" value={summary.onLeave} hint="Süren izni var" icon="calendar" selected={status === 'ON_LEAVE'} onClick={() => pick('ON_LEAVE')} />
          <SummaryTile label="Yok" value={summary.missing} hint="Dışarıda, izinsiz" icon="alertTriangle" tone={summary.missing ? 'danger' : 'neutral'} selected={status === 'MISSING'} onClick={() => pick('MISSING')} />
        </div>
      )}
      <Input label="Ara" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Öğrenci ya da yatak" className="max-w-sm" />
      <DataTable
        columns={columns}
        rows={roll.data?.items ?? []}
        meta={roll.data?.meta}
        isLoading={roll.isPending}
        isFetching={roll.isFetching}
        error={roll.error}
        onRetry={() => roll.refetch()}
        onPageChange={setPage}
        emptyTitle={status === 'MISSING' ? 'Eksik öğrenci yok' : 'Yurtta yerleşik öğrenci yok'}
        rowActions={can(PERMISSIONS.DORM_ENROLL) ? (row) => (row.status === 'MISSING' ? <Button size="sm" variant="outline" onClick={() => setLeaveFor({ id: row.studentId, name: row.name })}>İzin yaz</Button> : null) : undefined}
      />
      {leaveFor && <LeaveDialog open student={leaveFor.id ? leaveFor : null} onClose={() => setLeaveFor(null)} />}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

/** Yurt ayarı: giriş saati sınırı, geç giriş hoşgörüsü, ziller. @param {{ onClose: () => void }} props */
function SettingsDialog({ onClose }) {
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
      toastSuccess('Yurt ayarları kaydedildi');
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
      title="Yurt ayarları"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" form="dorm-settings-form" icon="check" disabled={save.isPending || !value}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
        </div>
      }
    >
      {settings.isError ? (
        <Alert tone="danger" title="Ayar alınamadı">{settings.error.message}</Alert>
      ) : !value ? (
        <p className="text-sm text-ink-muted">Yükleniyor…</p>
      ) : (
        <form id="dorm-settings-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Giriş saati sınırı" type="time" value={value.curfewTime} onChange={(event) => set('curfewTime', event.target.value)} error={errors.curfewTime} />
            <Input label="Geç giriş hoşgörüsü (dakika)" type="number" min={0} max={120} value={value.lateGraceMinutes} onChange={(event) => set('lateGraceMinutes', event.target.value)} error={errors.lateGraceMinutes} />
          </div>
          <Checkbox label="Yoklama zili" hint="Sınır geçince yurtta yerleşik olup içeride olmayan, izinsiz öğrenci varsa yurt yetkililerine zil (gecede bir)." checked={value.curfewAlert} onChange={(event) => set('curfewAlert', event.target.checked)} />
          <Checkbox label="Gecikmiş taksit zili" hint="Vadesi geçmiş, ödenmemiş taksiti olan öğrenci varsa günde bir zil." checked={value.overdueAlert} onChange={(event) => set('overdueAlert', event.target.checked)} />
        </form>
      )}
    </Modal>
  );
}

/** Giriş-çıkış kaydı (en yeni önce). */
export function AccessLogTab() {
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
    { key: 'at', header: 'Zaman', render: (row) => formatStamp(row.at, tz) },
    { key: 'student', header: 'Öğrenci', render: (row) => (row.student ? <StudentLink id={row.student.id} name={row.student.name} /> : <span className="text-ink-muted">Kart {row.cardUid}</span>) },
    {
      key: 'result',
      header: 'Sonuç',
      render: (row) =>
        row.result === 'ALLOWED' ? (
          <span className="flex flex-wrap gap-1.5"><Tag tone={row.direction === 'IN' ? 'success' : 'info'}>{DORM_ACCESS_DIRECTION_LABELS[row.direction]}</Tag>{row.late && <Tag tone="warning">Geç</Tag>}</span>
        ) : (
          <span><Tag tone="danger">{DORM_ACCESS_RESULT_LABELS.DENIED}</Tag><span className="block text-xs text-ink-muted">{DORM_DENY_REASON_LABELS[row.reason]}</span></span>
        ),
    },
    { key: 'method', header: 'Nasıl', render: (row) => <span className="text-xs">{DORM_ACCESS_METHOD_LABELS[row.method]}{row.gate ? ` · ${row.gate}` : ''}<span className="block text-ink-muted">{row.recordedBy}</span></span> },
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 rounded-card bg-surface p-5 shadow-card sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
        <Input label="Başlangıç" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <Input label="Bitiş" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        <Select label="Sonuç" value={result} onChange={(event) => setResult(event.target.value)} options={[{ value: '', label: 'Hepsi' }, { value: 'ALLOWED', label: 'Geçti' }, { value: 'DENIED', label: 'Reddedildi' }]} />
        <Checkbox label="Yalnız geç girişler" checked={lateOnly} onChange={(event) => setLateOnly(event.target.checked)} />
      </div>
      <DataTable columns={columns} rows={rows} isLoading={list.isPending} isFetching={list.isFetching} error={list.error} onRetry={() => list.refetch()} emptyTitle="Bu süzgeçte kapı kaydı yok" />
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>Daha fazla göster</Button>
        </div>
      )}
    </div>
  );
}

/** İzinler: tarihe göre, iptal edilenler isteğe bağlı. */
export function LeavesTab() {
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
      toastSuccess('İzin iptal edildi');
    },
    onError: (error) => toastError(error.message),
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];
  const tz = hotel.data?.timezone;
  const canEnroll = can(PERMISSIONS.DORM_ENROLL);
  const columns = [
    { key: 'student', header: 'Öğrenci', render: (row) => <StudentLink id={row.student.id} name={row.student.name} /> },
    { key: 'range', header: 'Aralık', render: (row) => <span className="whitespace-nowrap">{formatStamp(row.startsAt, tz)} → {formatStamp(row.endsAt, tz)}</span> },
    { key: 'reason', header: 'Sebep', render: (row) => <span>{row.reason}<span className="block text-xs text-ink-muted">{[row.destination, row.guardianInformed ? 'veli bilgili' : 'veli bilgilendirilmedi'].filter(Boolean).join(' · ')}</span></span> },
    { key: 'state', header: 'Durum', render: (row) => (row.cancelledAt ? <Tag tone="neutral">İptal</Tag> : <Tag tone="info">Geçerli</Tag>) },
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:flex-row md:items-end md:justify-between">
        <div className="flex flex-wrap items-end gap-4">
          <Input label="Bu günle kesişenler" type="date" value={on} onChange={(event) => setOn(event.target.value)} />
          <Checkbox label="İptal edilenleri de göster" checked={includeCancelled} onChange={(event) => setIncludeCancelled(event.target.checked)} />
        </div>
        {canEnroll && <Button icon="plus" onClick={() => setCreating(true)}>İzin ver</Button>}
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        emptyTitle="İzin kaydı yok"
        rowActions={canEnroll ? (row) => (!row.cancelledAt && Date.parse(row.endsAt) > Date.now() ? <Button size="sm" variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate(row)}>İptal et</Button> : null) : undefined}
      />
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>Daha fazla göster</Button>
        </div>
      )}
      {creating && <LeaveDialog open onClose={() => setCreating(false)} />}
    </div>
  );
}
