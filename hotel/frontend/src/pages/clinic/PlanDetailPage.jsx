import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLINIC_TRANSFER_DIRECTIONS } from '@hotelos/hotel-contracts';
import { Alert, Button, Input, Select, Textarea } from '@hotelos/ui';
import { Modal } from '../../components/Modal.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { api, apiPost } from '../../lib/api.js';
import { PLAN_STATUS_TONES, SESSION_STATUS_TONES, addDays, clinicKeys, formatDay, formatMoney, formatStamp, newRequestId, toAmount, transferDirectionLabel } from '../../lib/clinic.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { PaymentDialog } from '../folios/PaymentDialogs.jsx';
import { AppointmentFormDialog } from './AppointmentDialogs.jsx';
import { ClinicGuard, Field, PatientLink, QueryState, Section, Tag } from './ClinicShared.jsx';
import { PlanFormDialog } from './PlansPage.jsx';

/**
 * Tedavi planı (modül 68): kalemler, teklif / kabul / iptal, hesap ve depozito (ödeme çekirdeğin ödeme formuyla — modül 17),
 * seanslar (randevu ver, "yapıldı"), sağlık turizmi (konaklama rezervasyonu, transferler, tercüman).
 */
export function PlanDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const hotel = useHotelContext();
  const queryClient = useQueryClient();
  const currency = hotel.data?.currency;
  const timezone = hotel.data?.timezone;
  const plan = useQuery({ queryKey: clinicKeys.plan(id), queryFn: () => api(`/clinic/plans/${id}`) });
  const setup = useQuery({ queryKey: clinicKeys.setup(), queryFn: () => api('/clinic/setup') });
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [booking, setBooking] = useState(null);
  const [tourism, setTourism] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const onSaved = (row, message) => {
    queryClient.setQueryData(clinicKeys.plan(id), row);
    queryClient.invalidateQueries({ queryKey: ['clinic', 'plans'] });
    toastSuccess(message);
  };
  const action = useMutation({
    mutationFn: ({ path, body }) => apiPost(`/clinic/plans/${id}/${path}`, body),
    onSuccess: (row, { message }) => {
      onSaved(row, message);
      setCancelling(false);
    },
    onError: (error) => toastError(error.message),
  });
  const sessionDone = useMutation({ mutationFn: (sessionId) => apiPost(`/clinic/sessions/${sessionId}/done`, {}), onSuccess: (row) => onSaved(row, 'Seans yapıldı; bedeli hesaba yazıldı'), onError: (error) => toastError(error.message) });
  const transferStatus = useMutation({ mutationFn: ({ transferId, status }) => apiPost(`/clinic/transfers/${transferId}/status`, { status }), onSuccess: (row) => onSaved(row, 'Transfer güncellendi'), onError: (error) => toastError(error.message) });

  const pending = QueryState({ query: plan, label: 'Plan yükleniyor…', errorTitle: 'Plan alınamadı' });
  const row = plan.data;
  const canClinical = can(PERMISSIONS.CLINIC_CLINICAL);
  const canSchedule = can(PERMISSIONS.CLINIC_SCHEDULE);

  return (
    <ClinicGuard>
      {pending ?? (
        <div className="flex flex-col gap-6">
          <PageHeader
            title={`${row.code} · ${row.title}`}
            description={`${row.patientName} (${row.fileNo})${row.doctorName ? ` · ${row.doctorName}` : ''} · açan ${row.createdBy}`}
            actions={<Tag tone={PLAN_STATUS_TONES[row.status]}>{row.statusLabel}</Tag>}
          />
          <Section
            title="Teklif"
            actions={
              <div className="flex flex-wrap gap-2">
                {canClinical && ['DRAFT', 'QUOTED'].includes(row.status) && <Button size="sm" variant="outline" icon="pencil" onClick={() => setEditing(true)}>Düzenle</Button>}
                {canClinical && row.status === 'DRAFT' && <Button size="sm" icon="send" disabled={action.isPending} onClick={() => action.mutate({ path: 'quote', body: { expectedUpdatedAt: row.updatedAt }, message: 'Teklif verildi' })}>Teklif ver</Button>}
                {canSchedule && row.status === 'QUOTED' && <Button size="sm" icon="check" disabled={action.isPending} onClick={() => action.mutate({ path: 'accept', body: { expectedUpdatedAt: row.updatedAt }, message: 'Plan kabul edildi; seanslar ve hesap açıldı' })}>Hasta kabul etti</Button>}
                {canSchedule && ['DRAFT', 'QUOTED', 'ACCEPTED'].includes(row.status) && <Button size="sm" variant="dangerSoft" onClick={() => setCancelling(true)}>İptal</Button>}
              </div>
            }
          >
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-ink-muted">
                <tr><th className="py-1">Kalem</th><th>Seans</th><th className="text-right">Seans fiyatı</th><th className="text-right">Tutar</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {row.items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-1.5">{item.description}</td>
                    <td>{item.sessions}</td>
                    <td className="text-right">{formatMoney(item.unitPrice, currency)}</td>
                    <td className="text-right">{formatMoney((Number(item.unitPrice) * item.sessions).toFixed(2), currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="grid gap-3 sm:grid-cols-4">
              <Field label="İndirim">{`%${Number(row.discountPct)}`}</Field>
              <Field label="Esas toplam (indirimli)">{formatMoney(row.subtotal, currency)}</Field>
              <Field label="Toplam (vergili)">{formatMoney(row.total, currency)}</Field>
              <Field label={`Depozito (%${Number(row.depositPct)})`}>{formatMoney(row.depositAmount, currency)}</Field>
              <Field label="Teklif günü">{row.quotedAt ? formatStamp(row.quotedAt, timezone) : null}</Field>
              <Field label="Geçerlilik">{formatDay(row.validUntil)}</Field>
              <Field label="Kabul">{row.acceptedAt ? `${formatStamp(row.acceptedAt, timezone)} · ${row.acceptedBy}` : null}</Field>
              <Field label="Durum notu">{row.cancelReason ?? (row.completedAt ? `Tamamlandı ${formatStamp(row.completedAt, timezone)}` : null)}</Field>
            </dl>
            {row.note && <p className="rounded-item bg-surface-muted px-3 py-2 text-sm text-ink-soft">{row.note}</p>}
            {cancelling && (
              <div className="flex flex-wrap items-end gap-3">
                <Input label="İptal gerekçesi" value={reason} onChange={(event) => setReason(event.target.value)} className="min-w-[18rem]" />
                <Button variant="danger" disabled={reason.trim().length < 3 || action.isPending} onClick={() => action.mutate({ path: 'cancel', body: { expectedUpdatedAt: row.updatedAt, reason }, message: 'Plan iptal edildi' })}>Planı iptal et</Button>
                <Button variant="outline" onClick={() => setCancelling(false)}>Vazgeç</Button>
              </div>
            )}
          </Section>

          {['ACCEPTED', 'COMPLETED', 'CANCELLED'].includes(row.status) && (
            <Section
              title="Hesap ve depozito"
              actions={
                row.account ? (
                  <div className="flex flex-wrap gap-2">
                    {can(PERMISSIONS.PAYMENT_RECEIVE) && <Button size="sm" icon="wallet" onClick={() => setPaying(true)}>{row.deposit.satisfied ? 'Ödeme al' : 'Depozito al'}</Button>}
                    {can(PERMISSIONS.FOLIO_VIEW) && <Link to={`/folyolar/${row.account.reservationId}`} className="text-sm font-semibold text-ink hover:underline">Folyo / fatura →</Link>}
                  </div>
                ) : canSchedule ? (
                  <Button size="sm" onClick={() => action.mutate({ path: 'account', body: {}, message: 'Hesap açıldı' })}>Hesabı aç</Button>
                ) : null
              }
            >
              {row.account ? (
                <dl className="grid gap-3 sm:grid-cols-4">
                  <Field label="Hesap (rezervasyon)">{row.account.confirmationCode}</Field>
                  <Field label="Yazılan">{formatMoney(row.account.charges, currency)}</Field>
                  <Field label="Ödenen">{formatMoney(row.account.payments, currency)}</Field>
                  <Field label="Bakiye">{formatMoney(row.account.balance, currency)}</Field>
                </dl>
              ) : (
                <Alert tone="warning" title="Hesap açılamadı">Planın hesabı (çekirdekte odasız rezervasyon) açılamadı; "Hesabı aç" ile yeniden deneyin.</Alert>
              )}
              <p className={`text-sm ${row.deposit.satisfied ? 'text-success-ink' : 'font-semibold text-danger-ink'}`}>
                {row.deposit.satisfied ? 'Depozito alındı; seanslar işlenebilir.' : `Kalan depozito ${formatMoney(row.deposit.due, currency)} — alınmadan seans "yapıldı" olmaz.`}
              </p>
            </Section>
          )}

          {row.sessions.length > 0 && (
            <Section title={`Seanslar (${row.progress.done}/${row.progress.total})`}>
              <ul className="divide-y divide-line text-sm">
                {row.sessions.map((session) => (
                  <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold text-ink">{session.label}</span>
                      <span className="block text-xs text-ink-muted">
                        {formatMoney(session.amount, currency)} (esas)
                        {session.appointment ? ` · randevu ${session.appointment.wall.replace('T', ' ')} · ${session.appointment.doctor}` : ''}
                        {session.doneAt ? ` · yapıldı ${formatStamp(session.doneAt, timezone)} (${session.doneBy})` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Tag tone={SESSION_STATUS_TONES[session.status]}>{session.statusLabel}</Tag>
                      {canSchedule && row.status === 'ACCEPTED' && session.status === 'PLANNED' && !session.appointment && setup.data && (
                        <Button size="sm" variant="outline" icon="calendar" onClick={() => setBooking(session)}>Randevu ver</Button>
                      )}
                      {canSchedule && row.status === 'ACCEPTED' && session.status === 'PLANNED' && !session.appointment && (
                        <Button size="sm" variant="secondary" disabled={sessionDone.isPending} onClick={() => sessionDone.mutate(session.id)}>Yapıldı</Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-ink-muted">Randevusu olan seans, randevu "Tamamlandı" yapılınca kendiliğinden işlenir.</p>
            </Section>
          )}

          <Section title="Sağlık turizmi" actions={canSchedule && row.status !== 'CANCELLED' ? <Button size="sm" variant="outline" icon="globe" onClick={() => setTourism(true)}>Konaklama / transfer ekle</Button> : null}>
            <dl className="grid gap-3 sm:grid-cols-3">
              <Field label="Tercüman">{row.interpreterLanguage}</Field>
              <Field label="Tercüman notu">{row.interpreterNote}</Field>
              <Field label="Konaklama">
                {row.stay ? (
                  <Link to={`/rezervasyonlar/${row.stay.id}`} className="hover:underline">{`${row.stay.confirmationCode} · ${formatDay(row.stay.checkIn)}–${formatDay(row.stay.checkOut)} · ${row.stay.roomType ?? ''}`}</Link>
                ) : null}
              </Field>
            </dl>
            {row.transfers.length > 0 && (
              <ul className="divide-y divide-line text-sm">
                {row.transfers.map((transfer) => (
                  <li key={transfer.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold text-ink">{transfer.wall.replace('T', ' ')} · {transfer.directionLabel}</span>
                      <span className="block text-xs text-ink-muted">{transfer.fromPlace} → {transfer.toPlace}{transfer.flightNo ? ` · uçuş ${transfer.flightNo}` : ''} · {formatMoney(transfer.price, currency)}{transfer.charged ? ' · hesaba yazıldı' : ''}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Tag tone={transfer.status === 'DONE' ? 'success' : transfer.status === 'CANCELLED' ? 'neutral' : 'info'}>{transfer.statusLabel}</Tag>
                      {canSchedule && transfer.status === 'PLANNED' && (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => transferStatus.mutate({ transferId: transfer.id, status: 'DONE' })}>Yapıldı</Button>
                          <Button size="sm" variant="ghost" onClick={() => transferStatus.mutate({ transferId: transfer.id, status: 'CANCELLED' })}>İptal</Button>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {!row.stay && !row.transfers.length && !row.interpreterLanguage && <p className="text-sm text-ink-muted">Yurt dışından gelen hasta için otel konaklaması, havalimanı transferi ve tercüman buradan eklenir.</p>}
          </Section>
          <p className="text-sm"><PatientLink id={row.patientId}>← Hasta kartı</PatientLink></p>
        </div>
      )}
      {editing && row && <PlanFormDialog plan={row} onClose={() => setEditing(false)} />}
      {paying && row?.account && (
        <PaymentDialog
          mode="payment"
          target={{ reservationId: row.account.reservationId, name: `${row.code} · ${row.patientName}`, currency: row.account.currency ?? currency, balance: row.deposit.satisfied ? row.account.balance : row.deposit.due, advance: true }}
          onClose={() => setPaying(false)}
          onDone={() => queryClient.invalidateQueries({ queryKey: clinicKeys.plan(id) })}
        />
      )}
      {booking && setup.data && row && (
        <AppointmentFormDialog setup={setup.data} initial={{ day: addDays(new Date().toISOString().slice(0, 10), 1), doctorId: row.doctorId ?? undefined, patient: { id: row.patientId, name: row.patientName, fileNo: row.fileNo } }} onClose={() => setBooking(null)} onSaved={() => queryClient.invalidateQueries({ queryKey: clinicKeys.plan(id) })} />
      )}
      {tourism && row && <TourismDialog plan={row} onClose={() => setTourism(false)} onSaved={(saved) => onSaved(saved, 'Sağlık turizmi bilgisi eklendi')} />}
    </ClinicGuard>
  );
}

const emptyTransfer = () => ({ direction: 'ARRIVAL', at: '', fromPlace: '', toPlace: '', flightNo: '', price: '' });

/**
 * Sağlık turizmi paketi: konaklama (çekirdeğin rezervasyonu, hastanın kartıyla), transferler, tercüman.
 * @param {{ plan: any, onClose: () => void, onSaved: (row: any) => void }} props
 */
function TourismDialog({ plan, onClose, onSaved }) {
  const [requestId] = useState(newRequestId);
  const setup = useQuery({ queryKey: clinicKeys.setup(), queryFn: () => api('/clinic/setup') });
  const [withStay, setWithStay] = useState(!plan.stay);
  const [stay, setStay] = useState({ roomTypeId: '', checkIn: '', checkOut: '', adults: '1', manualTotal: '', priceNote: '' });
  const [transfers, setTransfers] = useState([]);
  const [interpreter, setInterpreter] = useState({ language: plan.interpreterLanguage ?? '', note: plan.interpreterNote ?? '' });
  const [error, setError] = useState(null);
  const save = useMutation({
    mutationFn: (body) => apiPost(`/clinic/plans/${plan.id}/tourism`, body),
    onSuccess: (row) => {
      onSaved(row);
      onClose();
    },
    onError: (failure) => setError(failure.message),
  });
  function submit() {
    const manual = stay.manualTotal ? toAmount(stay.manualTotal) : null;
    save.mutate({
      requestId,
      stay: withStay && !plan.stay ? { roomTypeId: stay.roomTypeId, checkIn: stay.checkIn, checkOut: stay.checkOut, adults: Number(stay.adults) || 1, manualTotal: manual, priceNote: stay.priceNote || null } : null,
      transfers: transfers.map((transfer) => ({ ...transfer, flightNo: transfer.flightNo || null, price: toAmount(transfer.price) ?? '0' })),
      interpreterLanguage: interpreter.language || null,
      interpreterNote: interpreter.note || null,
    });
  }
  const typeOptions = [{ value: '', label: 'Oda tipi seçin' }, ...(setup.data?.roomTypes ?? []).filter((type) => type.code !== 'KLINIK-HESAP').map((type) => ({ value: type.id, label: `${type.name} (${type.code})` }))];
  const setTransfer = (index, patch) => setTransfers((current) => current.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <Modal
      open
      size="xl"
      title={`${plan.code} — sağlık turizmi`}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button icon="check" disabled={save.isPending} onClick={submit}>{save.isPending ? 'Kaydediliyor…' : 'Kaydet'}</Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {error && <Alert tone="danger" title="Kaydedilemedi">{error}</Alert>}
        {plan.stay ? (
          <p className="text-sm text-ink-soft">Konaklama bağlı ({plan.stay.confirmationCode}); değişiklik rezervasyon ekranından yapılır.</p>
        ) : (
          <fieldset className="grid gap-3 sm:grid-cols-3">
            <legend className="mb-2 flex items-center gap-2 text-sm font-bold text-ink">
              <input type="checkbox" checked={withStay} onChange={(event) => setWithStay(event.target.checked)} /> Otel konaklaması (rezervasyon açılır)
            </legend>
            {withStay && (
              <>
                <Select label="Oda tipi (kendi otel / anlaşmalı otel)" value={stay.roomTypeId} onChange={(event) => setStay({ ...stay, roomTypeId: event.target.value })} options={typeOptions} />
                <Input label="Giriş" type="date" value={stay.checkIn} onChange={(event) => setStay({ ...stay, checkIn: event.target.value })} />
                <Input label="Çıkış" type="date" value={stay.checkOut} onChange={(event) => setStay({ ...stay, checkOut: event.target.value })} />
                <Input label="Kişi" inputMode="numeric" value={stay.adults} onChange={(event) => setStay({ ...stay, adults: event.target.value.replace(/\D/g, '') })} />
                <Input label="Paket fiyatı (boşsa tarife)" inputMode="decimal" value={stay.manualTotal} onChange={(event) => setStay({ ...stay, manualTotal: event.target.value })} />
                <Input label="Fiyat notu" value={stay.priceNote} onChange={(event) => setStay({ ...stay, priceNote: event.target.value })} placeholder="Anlaşmalı otel paketi" />
              </>
            )}
          </fieldset>
        )}
        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold text-ink">Transferler</span>
          {transfers.map((transfer, index) => (
            <div key={index} className="grid items-end gap-2 rounded-item border border-line p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_0.6fr_0.6fr_auto]">
              <Select label="Yön" compact value={transfer.direction} onChange={(event) => setTransfer(index, { direction: event.target.value })} options={CLINIC_TRANSFER_DIRECTIONS.map((value) => ({ value, label: transferDirectionLabel(value) }))} />
              <Input label="Gün / saat" type="datetime-local" value={transfer.at} onChange={(event) => setTransfer(index, { at: event.target.value })} />
              <Input label="Nereden" value={transfer.fromPlace} onChange={(event) => setTransfer(index, { fromPlace: event.target.value })} />
              <Input label="Nereye" value={transfer.toPlace} onChange={(event) => setTransfer(index, { toPlace: event.target.value })} />
              <Input label="Uçuş" value={transfer.flightNo} onChange={(event) => setTransfer(index, { flightNo: event.target.value })} />
              <Input label="Fiyat" inputMode="decimal" value={transfer.price} onChange={(event) => setTransfer(index, { price: event.target.value })} />
              <Button type="button" variant="ghost" icon="trash" aria-label="Transferi sil" onClick={() => setTransfers((current) => current.filter((_, at) => at !== index))} />
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" icon="car" className="self-start" onClick={() => setTransfers((current) => [...current, emptyTransfer()])}>Transfer ekle</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Tercüman dili" value={interpreter.language} onChange={(event) => setInterpreter({ ...interpreter, language: event.target.value })} placeholder="Almanca" />
          <Textarea label="Tercüman notu" rows={2} value={interpreter.note} onChange={(event) => setInterpreter({ ...interpreter, note: event.target.value })} placeholder="Operasyon ve kontrollerde yanında" />
        </div>
        <p className="text-xs text-ink-muted">Transfer fiyatı "Yapıldı" işaretlenince planın hesabına yazılır. Konaklama ayrı bir rezervasyondur (kendi folyosu); oda / gece ücreti çekirdekte işler.</p>
      </div>
    </Modal>
  );
}
