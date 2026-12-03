import { PERMISSIONS } from '../../lib/permissions.js';
import { startRecurringJobs } from '../../lib/recurring.js';
import { writeWithEvents } from '../../lib/write.js';
import { raiseStaffAlert } from '../notifications/staff-alerts.js';
import { markNoShows } from './appointments.js';
import { sendClinicNotification } from './notify.js';
import { clinicContext, loadClinicSettings, prisma } from './shared.js';
import { licensedHotels } from '../licensing/service.js';

/**
 * Kliniğin zamanlanmış işleri (yalnız sunucu sürecinde, modül 68).
 *
 * | İş                 | Sıklık | Neden |
 * |--------------------|--------|-------|
 * | Gelmedi + hatırlatma | 5 dk | Bitişinden ayardaki süre kadar geçmiş açık randevu "gelmedi" (+ `CLINIC` zili); yaklaşan randevuya hatırlatma |
 */
const CLINIC_INTERVAL_MS = 5 * 60_000;
const REMINDER_BATCH = 200;

/**
 * Yaklaşan randevulara hatırlatma (bir kez; saat değişince yeniden).
 * @param {{ id: string }} hotel @param {{ now?: Date, logger?: any }} [options]
 */
export async function sendDueReminders(hotel, { now = new Date(), logger } = {}) {
  const settings = await loadClinicSettings(prisma, hotel.id);
  if (settings.reminderHours <= 0) return { sent: 0 };
  const due = await prisma.clinicAppointment.findMany({
    where: { hotelId: hotel.id, status: { in: ['PLANNED', 'CONFIRMED'] }, reminderSentAt: null, startsAt: { gt: now, lte: new Date(now.getTime() + settings.reminderHours * 3_600_000) } },
    select: { id: true },
    take: REMINDER_BATCH,
  });
  let sent = 0;
  for (const row of due) {
    // Önce işaretlenir: kanal yoksa ya da gönderilemezse her turda yeniden denenmez (hata günlükte).
    await prisma.clinicAppointment.update({ where: { id: row.id }, data: { reminderSentAt: now } });
    if (await sendClinicNotification(hotel.id, row.id, 'CLINIC_REMINDER', logger)) sent += 1;
  }
  return { sent };
}

/** @param {{ id: string }} hotel @param {number} marked */
async function alertNoShows(hotel, marked) {
  const { today } = await clinicContext(hotel.id);
  await writeWithEvents((tx, stage) =>
    raiseStaffAlert(tx, stage, {
      hotelId: hotel.id,
      kind: 'CLINIC',
      severity: 'INFO',
      title: `${marked} randevu kendiliğinden "gelmedi" işaretlendi`,
      body: 'Bekleme süresi dolan, gelişi işaretlenmemiş randevular. Hasta geldiyse ama işaretlenmediyse randevuyu yeniden açın (yeni randevu) ve hesabı kontrol edin.',
      link: `/klinik/takvim?gun=${today}`,
      permission: PERMISSIONS.CLINIC_SCHEDULE,
      entityType: 'ClinicAppointment',
      entityId: null,
      dedupeKey: `clinic-no-show:${today}`,
    }),
  );
}

/** @param {{ info: Function, warn: Function, error: Function }} logger @returns {() => void} */
export function startClinicJobs(logger) {
  return startRecurringJobs(logger, [
    {
      name: 'clinic-appointments',
      intervalMs: CLINIC_INTERVAL_MS,
      run: async () => {
        const hotels = await licensedHotels(await prisma.hotel.findMany({ where: { vertical: 'CLINIC' }, select: { id: true } }), 'clinic');
        for (const hotel of hotels) {
          try {
            const { marked, failed } = await markNoShows(hotel, { logger });
            if (marked > 0) await alertNoShows(hotel, marked);
            const { sent } = await sendDueReminders(hotel, { logger });
            if (marked || failed || sent) logger.info({ hotelId: hotel.id, marked, failed, sent }, 'Klinik: gelmedi / hatırlatma');
          } catch (error) {
            logger.error?.({ err: error, hotelId: hotel.id }, 'Klinik: zamanlanmış iş çalışamadı');
          }
        }
      },
    },
  ]);
}
