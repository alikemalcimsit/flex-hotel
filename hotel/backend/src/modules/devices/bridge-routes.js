import { deviceBridgePollSchema, deviceCommandParamsSchema, deviceCommandResultSchema } from '@hotelos/hotel-contracts';
import * as bridges from './bridges.js';

/**
 * Köprünün uçları (modül 62), `/device-bridge` altında. Oturum (JWT) yok: köprü anahtarıyla (`Authorization: Bearer fdb_…`)
 * doğrulanır; otel köprünün otelidir. Genel panel hız sınırı yerine köprü başına sınır (uzun bekleme dakikada ~3 tur).
 *
 * - `GET  /config` — cihazlar ve bağlantı ayarları (sırlar dahil; yalnız bu köprüye).
 * - `POST /poll` — kalp atışı, cihaz durumları, olaylar; sırası gelen komutlar (en çok 25 sn bekler).
 * - `POST /commands/:commandId/result` — komut sonucu.
 *
 * @param {import('fastify').FastifyInstance} app
 */
export async function deviceBridgeRoutes(app) {
  const limited = (max) => ({ rateLimit: { max, timeWindow: '1 minute', keyGenerator: (request) => `bridge|${request.headers.authorization?.slice(7, 20) ?? request.ip}` } });
  const ok = (data) => ({ success: true, data });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    request.bridge = await bridges.authenticateBridge(request.headers.authorization);
    request.hotelId = request.bridge.hotelId;
  });

  app.get('/config', { config: limited(60) }, async (req) => ok(await bridges.bridgeConfig(req.bridge)));
  app.post('/poll', { config: limited(120), schema: { body: deviceBridgePollSchema } }, async (req, reply) => {
    // Köprü bağlantıyı bekleme sırasında koparırsa bekleme biter (yanıt soketi kapanınca).
    const abort = new AbortController();
    reply.raw.once('close', () => abort.abort());
    return ok(await bridges.pollBridge(req.bridge, req.body, { ip: req.ip, signal: abort.signal }));
  });
  app.post('/commands/:commandId/result', { config: limited(600), schema: { params: deviceCommandParamsSchema, body: deviceCommandResultSchema } }, async (req) =>
    ok(await bridges.reportCommandResult(req.bridge, req.params.commandId, req.body)),
  );
}
