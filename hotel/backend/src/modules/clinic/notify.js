import { enqueueTriggerNotifications, ensureTriggerTemplates } from '../notifications/service.js';
import { clinicContext, ensureAccount, prisma, wallParts } from './shared.js';

/**
 * Klinik bildirimleri (modül 68): randevu bildirimi ve hatırlatma, modül 9'un kanalları ve şablonlarıyla (`CLINIC_BOOKED`,
 * `CLINIC_REMINDER`; değişkenler `{hizmetAdi}`, `{hekimAdi}`, `{randevuTarihi}`, `{randevuSaati}`). Bildirim altyapısı
 * iletişim ve dili rezervasyondan okur: seans randevusunda planın hesabı, diğerlerinde hastanın genel hesabı kullanılır.
 * Mesajda klinik bilgi (tanı, not) yoktur. Bildirim randevunun yan işidir: gönderilemezse randevu bozulmaz.
 */

const dotted = (day) => day.split('-').reverse().join('.');

/**
 * @param {string} hotelId @param {string} appointmentId @param {'CLINIC_BOOKED' | 'CLINIC_REMINDER'} trigger @param {any} [logger]
 * @returns {Promise<boolean>} kuyruğa yazıldı mı
 */
export async function sendClinicNotification(hotelId, appointmentId, trigger, logger = console) {
  try {
    const row = await prisma.clinicAppointment.findFirst({
      where: { id: appointmentId, hotelId },
      select: { id: true, status: true, patientId: true, startsAt: true, service: { select: { name: true } }, doctor: { select: { name: true, title: true } }, session: { select: { planId: true, item: { select: { description: true } } } } },
    });
    if (!row || !['PLANNED', 'CONFIRMED'].includes(row.status)) return false;
    const configured = await prisma.notificationChannelConfig.count({ where: { hotelId, enabled: true } });
    if (configured === 0) return false;
    const { timezone } = await clinicContext(hotelId);
    const local = wallParts(row.startsAt, timezone);
    const account = await ensureAccount(hotelId, { patientId: row.patientId, planId: row.session?.planId ?? null });
    await ensureTriggerTemplates(hotelId, trigger);
    const result = await enqueueTriggerNotifications(hotelId, trigger, {
      reservationId: account.reservationId,
      extraValues: {
        hizmetAdi: row.service?.name ?? row.session?.item.description ?? 'Muayene',
        hekimAdi: [row.doctor.title, row.doctor.name].filter(Boolean).join(' '),
        randevuTarihi: dotted(local.day),
        randevuSaati: local.time,
      },
      dedupeSuffix: `${row.id}:${row.startsAt.getTime()}`,
    });
    return result.queued.length > 0;
  } catch (error) {
    logger.error?.({ err: error, hotelId, appointmentId, trigger }, 'Klinik bildirimi kuyruğa yazılamadı');
    return false;
  }
}
