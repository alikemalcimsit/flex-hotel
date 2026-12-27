import { BaseWorker } from '@hotelos/actor-kit';
import { roomWorkerManifest } from './manifest.js';

/**
 * Hata iş kuralından mı geliyor? Servis katmanının tipli hataları HTTP
 * durumu taşır; 4xx olanlar ("rezervasyon atanabilir durumda değil") tekrar
 * denemekle düzelmez — beklemeden personelin önüne düşmeli.
 * @param {unknown} error
 */
function markBusinessErrorsFinal(error) {
  const status = /** @type {{ statusCode?: number }} */ (error)?.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    /** @type {{ retryable?: boolean }} */ (error).retryable = false;
  }
  return error;
}

/**
 * Oda aktörü.
 *
 * Servisi ve altyapıyı dışarıdan alır: worker paketi ne Prisma ne HTTP bilir,
 * böylece sahte bir servisle veritabanısız test edilebilir.
 */
class RoomWorker extends BaseWorker {
  /**
   * @param {{
   *   autoAssignRoom: (hotelId: string, reservationId: string) => Promise<{ assigned: boolean, alreadyAssigned?: boolean, room?: { id: string, number: string }, reason?: string }>,
   *   applySystemRoomState: (hotelId: string, roomId: string, state: { occupancy?: string, housekeepingStatus?: string }, reason: string, options?: { departedReservationId?: string }) => Promise<{ stillOccupied?: boolean } | unknown>,
   * }} service
   * @param {object} deps BaseWorker bağımlılıkları
   */
  constructor(service, deps) {
    super(
      roomWorkerManifest,
      {
        /**
         * Yeni rezervasyona oda ata.
         *
         * Rezervasyon oluşturulurken oda zaten seçilmişse dokunmaz — personel
         * bilerek seçmiş olabilir, üzerine yazmak sürpriz olurdu.
         */
        'reservation.created': async (payload) => {
          if (payload.roomId) {
            return { message: 'Oda zaten atanmış, dokunulmadı', meta: { roomId: payload.roomId } };
          }

          let result;
          try {
            result = await service.autoAssignRoom(payload.hotelId, payload.reservationId);
          } catch (error) {
            throw markBusinessErrorsFinal(error);
          }

          if (result.skipped) {
            // Odası olmayan kayıt (klinik hasta hesabı, modül 68): yapılacak iş yok.
            return { message: result.reason ?? 'Oda atanmaz, dokunulmadı', meta: {} };
          }
          if (result.alreadyAssigned) {
            // Aktör işe başlamadan personel odayı elle vermiş: iş zaten yapılmış.
            return {
              message: `Oda bu arada elle atanmış (${result.room?.number ?? '—'}), dokunulmadı`,
              meta: { roomId: result.room?.id ?? null, roomNumber: result.room?.number ?? null },
            };
          }
          if (!result.assigned) {
            // Boş oda yokluğu geçici bir arıza değil; tekrar denemek yerine
            // doğrudan personelin önüne düşsün.
            const error = new Error(result.reason ?? 'Uygun oda bulunamadı');
            error.retryable = false;
            throw error;
          }

          return {
            message: `${result.room.number} numaralı oda atandı`,
            meta: { roomId: result.room.id, roomNumber: result.room.number },
          };
        },

        /** Misafir girdi: oda dolu. Kat hizmeti durumuna dokunulmaz. */
        'guest.checked_in': async (payload) => {
          try {
            await service.applySystemRoomState(payload.hotelId, payload.roomId, { occupancy: 'OCCUPIED' }, 'Misafir giriş yaptı');
          } catch (error) {
            throw markBusinessErrorsFinal(error);
          }
          return { message: 'Oda dolu olarak işaretlendi' };
        },

        /**
         * Misafir çıktı: oda boş **ve kirli**. Yalnızca "boş" yapmak, temizlenmemiş
         * odayı bir sonraki misafire hazır gösterirdi; housekeeping (modül 14)
         * kirli odadan devralır. Oda paylaşılıyor ve arkadaşı hâlâ içerideyse
         * oda dolu kalır.
         */
        'guest.checked_out': async (payload) => {
          let result;
          try {
            result = await service.applySystemRoomState(
              payload.hotelId,
              payload.roomId,
              { occupancy: 'VACANT', housekeepingStatus: 'DIRTY' },
              'Misafir çıkış yaptı',
              { departedReservationId: payload.reservationId },
            );
          } catch (error) {
            throw markBusinessErrorsFinal(error);
          }
          if (result?.stillOccupied) return { message: 'Oda arkadaşı hâlâ içeride; oda dolu kaldı' };
          return { message: 'Oda boş ve kirli olarak işaretlendi' };
        },

        /**
         * Yanlış giriş geri alındı: misafir odaya hiç yerleşmemiş sayılır, oda
         * yine boş. Kat hizmeti durumuna dokunulmaz (oda girişten önce neyse o).
         */
        'guest.check_in_reverted': async (payload) => {
          let result;
          try {
            result = await service.applySystemRoomState(
              payload.hotelId,
              payload.roomId,
              { occupancy: 'VACANT' },
              `Giriş geri alındı: ${payload.reason}`,
              { departedReservationId: payload.reservationId },
            );
          } catch (error) {
            throw markBusinessErrorsFinal(error);
          }
          if (result?.stillOccupied) return { message: 'Oda arkadaşı hâlâ içeride; oda dolu kaldı' };
          return { message: 'Oda yeniden boş olarak işaretlendi' };
        },

        /**
         * Yanlış çıkış geri alındı: misafir hâlâ odada. Oda yine dolu; çıkışta
         * "kirli" yapılan kat hizmeti durumu olduğu gibi kalır (dolu oda da
         * kirli olabilir, temizliği kat hizmetleri işaretler).
         */
        'guest.check_out_reverted': async (payload) => {
          try {
            await service.applySystemRoomState(
              payload.hotelId,
              payload.roomId,
              { occupancy: 'OCCUPIED' },
              `Çıkış geri alındı: ${payload.reason}`,
            );
          } catch (error) {
            throw markBusinessErrorsFinal(error);
          }
          return { message: 'Oda yeniden dolu olarak işaretlendi' };
        },
      },
      deps,
    );
  }

  /**
   * Manuel görev başlığını okunur yapar: personel görev listesinde event adı
   * değil, yapılacak işi görmeli.
   * @param {string} eventName
   * @param {object} payload
   */
  describeFallback(eventName, payload) {
    switch (eventName) {
      case 'reservation.created':
        return 'Rezervasyona oda atanacak';
      case 'guest.checked_in':
        return 'Oda "dolu" olarak işaretlenecek';
      case 'guest.checked_out':
        return 'Oda "boş · kirli" olarak işaretlenecek';
      case 'guest.check_in_reverted':
        return 'Giriş geri alındı: oda "boş" olarak işaretlenecek';
      case 'guest.check_out_reverted':
        return 'Çıkış geri alındı: oda "dolu" olarak işaretlenecek';
      default:
        return super.describeFallback(eventName, payload);
    }
  }
}

/**
 * @param {object} service
 * @param {object} deps
 * @returns {RoomWorker}
 */
export function createRoomWorker(service, deps) {
  return new RoomWorker(service, deps);
}

export { roomWorkerManifest };
