import { pathHasPrefix } from '@hotelos/hotel-contracts';
import { AppError } from '../../lib/errors.js';

/**
 * Kurulum kapısı (modül 71): iki adımlı giriş rolü için zorunlu ve kurulum süresi bitmişse kişi panele değil kurulum ekranına
 * girer. Token sınırlıdır; yalnız giriş / hesap uçları açıktır, ötekiler 403 `TWO_FACTOR_SETUP_REQUIRED`. Kurulum bitince panel
 * anahtarını yeniler ve sınırsız token alır.
 */

const OPEN_PREFIXES = Object.freeze(['/auth', '/health', '/public']);

export class TwoFactorSetupRequiredError extends AppError {
  constructor() {
    super('Devam etmek için iki adımlı girişi kurun', { statusCode: 403, code: 'TWO_FACTOR_SETUP_REQUIRED' });
  }
}

/** `buildApp` içinde bir kez, kimlik hook'undan sonra ve hiçbir rotadan önce. @param {import('fastify').FastifyInstance} app */
export function registerTwoFactorGate(app) {
  app.addHook('onRequest', async (request) => {
    if (!request.auth?.limited) return;
    const pattern = request.routeOptions?.url;
    if (!pattern || OPEN_PREFIXES.some((prefix) => pathHasPrefix(pattern, prefix))) return;
    throw new TwoFactorSetupRequiredError();
  });
}
