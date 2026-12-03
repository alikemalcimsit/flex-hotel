import { CLINIC_APPOINTMENT_STATUS_LABELS, CLINIC_PLAN_STATUS_LABELS, depositStatus } from '@hotelos/hotel-contracts';
import { getHotelSettings } from '../settings/service.js';
import { accountSummary, money, prisma, wallParts } from './shared.js';

/**
 * Misafir portalındaki "Randevularım / tedavi planım" kartı (modül 68). Portal bağlantısı rezervasyona bağlıdır; hastanın
 * herhangi bir rezervasyonunun (hesap ya da sağlık turizmi konaklaması) bağlantısı kartı açar. **Klinik bilgi (tanı, not,
 * alerji) gösterilmez**: yalnız randevu günü / saati / hekim / hizmet, planın seans ilerlemesi ve tutarları.
 * Klinik olmayan tesiste ya da hasta kartı yoksa `null`.
 * @param {string} hotelId @param {string} guestId
 */
export async function portalClinic(hotelId, guestId) {
  const patient = await prisma.clinicPatient.findFirst({ where: { hotelId, guestId, hotel: { vertical: 'CLINIC' } }, select: { id: true, fileNo: true } });
  if (!patient) return null;
  const { timezone } = await getHotelSettings(hotelId);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [appointments, plans] = await Promise.all([
    prisma.clinicAppointment.findMany({
      where: { hotelId, patientId: patient.id, startsAt: { gte: since }, status: { not: 'CANCELLED' } },
      orderBy: { startsAt: 'asc' },
      take: 20,
      select: { id: true, startsAt: true, status: true, service: { select: { name: true } }, doctor: { select: { name: true, title: true } }, session: { select: { number: true, item: { select: { description: true, sessions: true } } } } },
    }),
    prisma.clinicPlan.findMany({
      where: { hotelId, patientId: patient.id, status: { in: ['QUOTED', 'ACCEPTED', 'COMPLETED'] } },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, code: true, title: true, status: true, total: true, depositAmount: true, validUntil: true, account: { select: { reservationId: true } }, sessions: { select: { status: true } } },
    }),
  ]);
  const now = Date.now();
  return {
    fileNo: patient.fileNo,
    appointments: appointments.map((row) => {
      const local = wallParts(row.startsAt, timezone);
      return {
        id: row.id,
        day: local.day,
        time: local.time,
        upcoming: row.startsAt.getTime() >= now,
        status: row.status,
        statusLabel: CLINIC_APPOINTMENT_STATUS_LABELS[row.status],
        doctor: [row.doctor.title, row.doctor.name].filter(Boolean).join(' '),
        service: row.service?.name ?? (row.session ? `${row.session.item.description} ${row.session.number}/${row.session.item.sessions}` : null),
      };
    }),
    plans: await Promise.all(
      plans.map(async (plan) => {
        const account = plan.account ? await accountSummary(prisma, hotelId, plan.account.reservationId) : null;
        const live = plan.sessions.filter((session) => session.status !== 'CANCELLED');
        return {
          id: plan.id,
          code: plan.code,
          title: plan.title,
          status: plan.status,
          statusLabel: CLINIC_PLAN_STATUS_LABELS[plan.status],
          total: money(plan.total),
          depositAmount: money(plan.depositAmount),
          validUntil: plan.validUntil ? plan.validUntil.toISOString().slice(0, 10) : null,
          progress: { done: live.filter((session) => session.status === 'DONE').length, total: live.length },
          paid: account?.payments ?? '0.00',
          balance: account?.balance ?? null,
          depositDue: depositStatus({ depositAmount: money(plan.depositAmount), paid: account?.payments ?? '0' }).due,
        };
      }),
    ),
  };
}
