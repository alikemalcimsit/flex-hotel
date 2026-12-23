import { prisma } from '../db.js';
import { cache } from './cache.js';
import { AppError } from './errors.js';
import { markAuthGuard, missingAuthError } from './permissions.js';

/**
 * Otel bağlamı (`request.hotelId`).
 *
 * Korumalı route'larda `hotelId` giriş yapan kullanıcının JWT'sinden gelir
 * (`app.js` onRequest hook'u `request.auth`'a koyar). Zincirde (modül 63) üst
 * bardan otel seçilince yeni token o otel için verilir; ana otel dışındaki otelin
 * token'ı her istekte erişimle doğrulanır. Soket de kimliği ve oteli token'dan alır.
 *
 * `resolveHotelId()` (aşağıda, `HOTEL_CODE` ile) yalnızca token'ın olmadığı
 * bağlamlarda kalır: seed ve ölçüm betikleri.
 */

const HOTEL_CODE = process.env.HOTEL_CODE ?? 'DEMO';
const TENANT_TTL_MS = 5 * 60_000;

/**
 * Aktif otelin id'sini döner.
 * @returns {Promise<string>}
 */
export async function resolveHotelId() {
  return cache.getOrSet(
    `tenant:code:${HOTEL_CODE}`,
    async () => {
      const hotel = await prisma.hotel.findFirst({
        where: { code: HOTEL_CODE },
        select: { id: true },
      });
      if (!hotel) {
        throw new AppError(
          `HOTEL_CODE='${HOTEL_CODE}' ile eşleşen otel yok. 'npm run db:seed' çalıştırın veya .env içindeki HOTEL_CODE değerini düzeltin.`,
          { statusCode: 503, code: 'TENANT_NOT_FOUND' },
        );
      }
      return hotel.id;
    },
    TENANT_TTL_MS,
  );
}

/**
 * `request.hotelId` alanını giriş yapan kullanıcının token'ından dolduran
 * guard. Kimlik yoksa 401 — korumalı route'a token'sız gelinmiştir.
 *
 * `preValidation`'da kullanılır (şema doğrulamasından önce): anonim istek bozuk
 * gövdeyle de 401 alır, 400 + alan listesi değil (bkz. `lib/permissions.js`).
 * @param {import('fastify').FastifyRequest} request
 */
export async function withHotelContext(request) {
  const hotelId = request.auth?.hotelId;
  if (!hotelId) throw missingAuthError(request);
  request.hotelId = hotelId;
}
markAuthGuard(withHotelContext);
