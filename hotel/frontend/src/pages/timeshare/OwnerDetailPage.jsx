import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@hotelos/ui';
import { MoneyText } from '../../components/MoneyText.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { SummaryTile } from '../../components/SummaryTile.jsx';
import { api, apiPost } from '../../lib/api.js';
import { PERMISSIONS, useCan } from '../../lib/permissions.js';
import { DUES_TONES, DUES_STATE_LABELS, SEASON_TONES, USAGE_TONES, formatDay, seasonLabel, swapKindLabel, swapStatusLabel, timeshareKeys, usageLabel } from '../../lib/timeshare.js';
import { useHotelContext } from '../../lib/useHotel.js';
import { toastError, toastSuccess } from '../../store/toast.js';
import { OwnerPointsSection } from './OwnerPointsSection.jsx';
import { ShareDialog } from './ShareDialog.jsx';
import { SwapDialog } from './SwapDialog.jsx';
import { QueryState, Section, Tag, TimeshareGuard } from './TimeshareShared.jsx';

const TABLE = 'w-full text-left text-sm';
const TH = 'border-b border-line py-2 pr-3 text-xs font-bold uppercase tracking-[0.04em] text-ink-muted';
const TD = 'border-b border-line py-2 pr-3 align-top';

/**
 * Malik kartı (modül 66): hisseler (tapu), yılların haftaları (malik kullanımı / kiralama havuzu / engel / takas) ve hafta
 * işlemleri (kiraya ver, geri al, takas iste, kiralama payını hesapla), puan, aidat, takaslar.
 */
export function OwnerDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const hotel = useHotelContext();
  const currency = hotel.data?.currency;
  const queryClient = useQueryClient();
  const [shareDialog, setShareDialog] = useState(null);
  const [swapFor, setSwapFor] = useState(null);
  const owner = useQuery({ queryKey: timeshareKeys.owner(id), queryFn: () => api(`/timeshare/owners/${id}`) });
  const action = useMutation({
    mutationFn: ({ usageId, verb }) => apiPost(`/timeshare/usages/${usageId}/${verb}`, {}),
    onSuccess: (usage, { verb }) => {
      queryClient.invalidateQueries({ queryKey: timeshareKeys.all });
      toastSuccess({ release: 'Hafta kiralama havuzuna verildi', reclaim: 'Hafta yeniden malik kullanımında', settle: `Kiralama payı: ${usage.ownerShare ?? '0.00'}` }[verb]);
    },
    onError: (error) => toastError(error.message),
  });
  const pending = QueryState({ query: owner, label: 'Malik yükleniyor…', errorTitle: 'Malik alınamadı' });
  const data = owner.data;
  const canOperate = can(PERMISSIONS.TIMESHARE_OPERATE);
  const canManage = can(PERMISSIONS.TIMESHARE_MANAGE);
  const usages = data ? data.shares.flatMap((share) => share.usages.map((usage) => ({ ...usage, deed: `${share.unit} · ${share.weekNumber}. hafta` }))).sort((a, b) => a.year - b.year || (a.checkIn ?? '').localeCompare(b.checkIn ?? '')) : [];

  return (
    <TimeshareGuard>
      <div className="flex flex-col gap-6">
        <Link to="/devremulk/malikler" className="text-sm font-semibold text-ink-muted hover:text-ink">← Malikler</Link>
        {pending ?? (
          <>
            <PageHeader
              title={`${data.name} (${data.ownerNo})`}
              description={`${data.phone ?? data.email ?? 'İletişim yok'} · Cari ${data.ledgerAccount.code}${data.notes ? ` · ${data.notes}` : ''}`}
              actions={canOperate ? <Button icon="plus" onClick={() => setShareDialog({ share: null })}>Hisse ekle</Button> : null}
            />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryTile label="Geçerli hisse" value={data.activeShares} hint="Bu yıl ve sonrası" icon="key" />
              <SummaryTile label="Kullanılabilir puan" value={data.points.enabled ? data.points.available : undefined} hint={data.points.enabled ? `Yıllık ${data.annualPoints}` : 'Puan sistemi kapalı'} icon="star" />
              <SummaryTile label="Açık aidat" value={Number(data.dues.open).toLocaleString('tr-TR')} hint={currency ?? ''} icon="wallet" tone={Number(data.dues.open) > 0 ? 'warning' : 'neutral'} />
              <SummaryTile label="Vadesi geçmiş" value={Number(data.dues.overdue).toLocaleString('tr-TR')} hint={data.dues.blocked ? 'Kullanım engelli' : 'Engel yok'} icon="alertTriangle" tone={Number(data.dues.overdue) > 0 ? 'danger' : 'neutral'} />
            </div>

            <Section title="Hisseler (tapu)">
              {data.shares.length === 0 ? (
                <p className="text-sm text-ink-muted">Henüz hisse yok.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className={TABLE}>
                    <thead><tr><th className={TH}>Daire · hafta</th><th className={TH}>Sezon</th><th className={TH}>Tapu no</th><th className={TH}>Yıllar</th><th className={TH}>Özel aidat</th><th className={TH} /></tr></thead>
                    <tbody>
                      {data.shares.map((share) => (
                        <tr key={share.id}>
                          <td className={TD}><span className="font-semibold">{share.unit} · {share.weekNumber}. hafta</span><span className="block text-xs text-ink-muted">{share.roomType}</span></td>
                          <td className={TD}><Tag tone={SEASON_TONES[share.season]}>{seasonLabel(share.season)}</Tag></td>
                          <td className={TD}>{share.deedNumber ?? '—'}</td>
                          <td className={TD}>{share.startYear} – {share.endYear ?? 'süresiz'}</td>
                          <td className={TD}>{share.annualDues ? <MoneyText value={share.annualDues} currency={currency} /> : 'Sezonun aidatı'}</td>
                          <td className={`${TD} text-right`}>{canOperate && <Button size="sm" variant="outline" icon="pencil" onClick={() => setShareDialog({ share })}>Düzelt / devret</Button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <Section title="Haftalar (yıllık dağıtım)">
              {usages.length === 0 ? (
                <p className="text-sm text-ink-muted">Dağıtılmış hafta yok. Yıllık dağıtım Haklar takviminden (ya da saatlik işle) yapılır.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className={TABLE}>
                    <thead><tr><th className={TH}>Yıl</th><th className={TH}>Hafta</th><th className={TH}>Tarih</th><th className={TH}>Durum</th><th className={TH}>Not</th><th className={TH} /></tr></thead>
                    <tbody>
                      {usages.map((usage) => (
                        <tr key={usage.id}>
                          <td className={TD}>{usage.year}</td>
                          <td className={TD}><span className="font-semibold">{usage.unit} · {usage.weekNumber}. hafta</span>{usage.deed !== `${usage.unit} · ${usage.weekNumber}. hafta` && <span className="block text-xs text-ink-muted">Tapu: {usage.deed} (takas)</span>}</td>
                          <td className={TD}>{usage.checkIn ? `${formatDay(usage.checkIn)} – ${formatDay(usage.checkOut)}` : '—'}</td>
                          <td className={TD}><Tag tone={USAGE_TONES[usage.status]}>{usageLabel(usage.status)}</Tag>{usage.reservation && <span className="block text-xs text-ink-muted">{usage.reservation.confirmationCode} · {usage.reservation.status}</span>}</td>
                          <td className={`${TD} max-w-[16rem] text-xs text-ink-muted`}>{usage.message ?? (usage.ownerShare ? `Malik payı ${usage.ownerShare}` : '')}</td>
                          <td className={`${TD} whitespace-nowrap text-right`}>
                            <UsageActions usage={usage} canOperate={canOperate} canManage={canManage} busy={action.isPending} onAction={(verb) => action.mutate({ usageId: usage.id, verb })} onSwap={() => setSwapFor(usage)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <OwnerPointsSection owner={data} />

            <Section title="Aidat">
              {data.dues.items.length === 0 ? (
                <p className="text-sm text-ink-muted">Tahakkuk edilmiş aidat yok.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className={TABLE}>
                    <thead><tr><th className={TH}>Dönem</th><th className={TH}>Hisse</th><th className={TH}>Tutar</th><th className={TH}>Vade</th><th className={TH}>Ödenmemiş</th></tr></thead>
                    <tbody>
                      {data.dues.items.map((item) => (
                        <tr key={item.id}>
                          <td className={TD}>{item.period}</td>
                          <td className={TD}>{item.unit} · {item.weekNumber}. hafta</td>
                          <td className={TD}><MoneyText value={item.amount} currency={currency} /></td>
                          <td className={TD}>{formatDay(item.dueDate)}</td>
                          <td className={TD}><Tag tone={DUES_TONES[item.overdue ? 'OVERDUE' : Number(item.unpaid) > 0 ? 'UNPAID' : 'PAID']}>{Number(item.unpaid) > 0 ? item.unpaid : DUES_STATE_LABELS.PAID}</Tag></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-ink-muted">Tahsilat Ön muhasebe → Fişler → Tahsilat (cari {data.ledgerAccount.code}) ile alınır; ödemeler en eski aidatı önce kapatır.</p>
                </div>
              )}
            </Section>

            {data.swaps.length > 0 && (
              <Section title="Takaslar" actions={<Link to="/devremulk/takas" className="text-sm font-semibold text-ink hover:underline">Takas talepleri →</Link>}>
                <ul className="flex flex-col gap-1 text-sm">
                  {data.swaps.map((swap) => (
                    <li key={swap.id}>{swap.year} · {swapKindLabel(swap.kind)} — <span className="font-semibold">{swapStatusLabel(swap.status)}</span></li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}
      </div>
      {shareDialog && <ShareDialog ownerId={id} share={shareDialog.share} onClose={() => setShareDialog(null)} />}
      {swapFor && <SwapDialog usage={swapFor} ownerId={id} onClose={() => setSwapFor(null)} />}
    </TimeshareGuard>
  );
}

/**
 * Haftanın işlem düğmeleri: malik kullanımı → kiraya ver / takas iste; havuz, çakışma, engel → geri al; havuz → payı hesapla.
 * @param {{ usage: any, canOperate: boolean, canManage: boolean, busy: boolean, onAction: (verb: string) => void, onSwap: () => void }} props
 */
function UsageActions({ usage, canOperate, canManage, busy, onAction, onSwap }) {
  const open = usage.status === 'RESERVED' && usage.reservation && ['PENDING', 'CONFIRMED'].includes(usage.reservation.status);
  return (
    <div className="flex justify-end gap-2">
      {canOperate && open && <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction('release')}>Kiraya ver</Button>}
      {canOperate && open && <Button size="sm" variant="outline" icon="rotateCcw" disabled={busy} onClick={onSwap}>Takas iste</Button>}
      {canOperate && ['RENTAL', 'CONFLICT', 'BLOCKED'].includes(usage.status) && !usage.settled && <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction('reclaim')}>Geri al</Button>}
      {canManage && usage.status === 'RENTAL' && !usage.settled && <Button size="sm" variant="outline" icon="coins" disabled={busy} onClick={() => onAction('settle')}>Payı hesapla</Button>}
    </div>
  );
}
