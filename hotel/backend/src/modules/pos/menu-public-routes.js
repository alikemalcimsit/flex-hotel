import { createHash } from 'node:crypto';
import { menuImageQuerySchema, publicMenuImageParamSchema, publicMenuParamSchema, publicMenuQuerySchema } from '@hotelos/hotel-contracts';
import { guestLinkLimit } from '../../lib/guest-rate-limit.js';
import { openPublicImage } from './menu-images.js';
import { getPublicMenu } from './menu-public.js';

/** IP başına dakikada en fazla (üstünde misafir kapsamının ortak IP tavanı). Görseller tarayıcı önbelleğinden gelir. */
const LIMITS = Object.freeze({ menu: 120, image: 600 });
/** Menü JSON'u bu kadar saniye önbellekte kalır (tükendi / fiyat değişikliği en geç bu kadar gecikir). */
const MENU_MAX_AGE_SECONDS = 60;
/** Görsel adresi kimliği taşır (değişince adres değişir): bir yıl, değişmez. */
const IMAGE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/** @param {string} text */
const weakEtag = (text) => `W/"${createHash('sha1').update(text).digest('base64url')}"`;

/**
 * Herkese açık QR menü (modül 38'in kalanı), `/public/menu` altında. Oturumsuz, salt okunur; hız sınırı IP başına
 * (`guestLinkLimit` — yolda bağlantı belirteci olmadığından anahtar IP'dir) ve misafir kapsamının IP tavanı.
 *
 * - `GET /:hotelCode?outlet=<kod>` menü JSON'u: kısa önbellek + ETag (tekrar okuma 304). Başka sitenin (otelin web
 *   sitesi) okuyabilmesi için CORS herkese açıktır — çerez / oturum taşımaz, yalnızca yayımlanmış menüdür.
 * - `GET /images/:imageId?size=thumb` görsel: kimlik adreste olduğundan bir yıllık değişmez önbellek.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function publicMenuRoutes(app) {
  app.addHook('onSend', async (_request, reply) => {
    reply.header('access-control-allow-origin', '*').header('x-content-type-options', 'nosniff').header('referrer-policy', 'no-referrer');
  });

  app.get(
    '/images/:imageId',
    { ...guestLinkLimit(LIMITS.image), schema: { params: publicMenuImageParamSchema, querystring: menuImageQuerySchema } },
    async (request, reply) => {
      const file = await openPublicImage(request.params.imageId, request.query.size);
      const etag = `"${file.imageId}-${request.query.size}"`;
      reply.header('cache-control', IMAGE_CACHE_CONTROL).header('etag', etag).header('cross-origin-resource-policy', 'cross-origin');
      if (request.headers['if-none-match'] === etag) {
        file.stream.destroy();
        return reply.status(304).send();
      }
      return reply.header('content-type', file.contentType).header('content-length', file.size).send(file.stream);
    },
  );

  app.get('/:hotelCode', { ...guestLinkLimit(LIMITS.menu), schema: { params: publicMenuParamSchema, querystring: publicMenuQuerySchema } }, async (request, reply) => {
    const body = JSON.stringify({ success: true, data: await getPublicMenu(request.params.hotelCode, request.query) });
    const etag = weakEtag(body);
    reply.header('cache-control', `public, max-age=${MENU_MAX_AGE_SECONDS}`).header('etag', etag);
    if (request.headers['if-none-match'] === etag) return reply.status(304).send();
    return reply.type('application/json; charset=utf-8').send(body);
  });
}
