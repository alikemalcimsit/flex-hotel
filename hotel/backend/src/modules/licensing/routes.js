import { MODULE_CATALOG } from '@hotelos/hotel-contracts';
import { PERMISSIONS, requireAuth, requirePermission } from '../../lib/permissions.js';
import { withHotelContext } from '../../lib/tenant.js';
import { catalogView, getLicense } from './service.js';

/**
 * Otelin kendi lisansı (modül 72) — SALT OKUMA. Değişiklik yalnız platform alanından (`/platform`).
 *
 * - `GET /license/me`: giriş yapmış her personel (izin gerekmez: menü bununla çizilir). Etkin modül anahtarları, paket adı,
 *   durum, bitiş tarihi, kalan gün. `legacy: true` aboneliği olmayan (sınırsız) oteldir.
 * - `GET /license/catalog`: "Paketim" ekranı için katalog (ad, açıklama, bağımlılık) + otelde hangisi açık (`licensed`).
 *   Ayarları görüntüleyebilen yöneticiler.
 *
 * Bu uçlar lisans kapısından muaftır (`LICENSE_EXEMPT_PREFIXES`): lisansı biten otel de durumunu görebilmeli.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function licenseRoutes(app) {
  app.get('/me', { preValidation: [requireAuth, withHotelContext] }, async (request) => ({
    success: true,
    data: await getLicense(request.hotelId),
  }));

  app.get(
    '/catalog',
    { preValidation: [withHotelContext, requirePermission(PERMISSIONS.SETTINGS_VIEW)] },
    async (request) => {
      const license = await getLicense(request.hotelId);
      return { success: true, data: { ...catalogView(MODULE_CATALOG, license.modules), license } };
    },
  );
}
