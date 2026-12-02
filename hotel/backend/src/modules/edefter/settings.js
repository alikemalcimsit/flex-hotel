import { currentActor } from '@hotelos/core';
import {
  EDEFTER_CREDENTIAL_PROVIDERS,
  EDEFTER_DEFAULT_SOURCE_APPLICATION,
  EDEFTER_PROVIDERS,
  EDEFTER_PROVIDER_HINTS,
  EDEFTER_PROVIDER_LABELS,
  EDEFTER_PROVIDER_STATUS,
  edefterMonthBounds,
} from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { StaleWriteError, ValidationError } from '../../lib/errors.js';
import { openSecret, sealSecret, secretKeyConfigured } from '../../lib/secret-box.js';
import { writeWithEvents } from '../../lib/write.js';
import { edefterProviderFor } from './providers/index.js';
import { invoiceSeller, loadEdefterSettings, prisma, resolveEntity, settingsView } from './shared.js';

/**
 * e-Defter ayarı (modül 49): sağlayıcı ve kimlik bilgileri (şifreli, yalnız yazılır), defter sahibi, SM / SMMM / YMM,
 * başlangıç ayı ve devreden numaralar. Defter oluşturulmuş otelde başlangıç ayı ve devreden numaralar değişmez
 * (numara zinciri kopar).
 */

/** @param {string} hotelId */
export async function getEdefterSettings(hotelId) {
  const [settings, seller, generated] = await Promise.all([loadEdefterSettings(prisma, hotelId), invoiceSeller(hotelId), prisma.eDefterPeriod.count({ where: { hotelId } })]);
  return {
    settings: settingsView(settings),
    /** Boş alanların yerine kullanılacak değerler (fatura ayarı) — ekranda ipucu. */
    effective: resolveEntity(settings, seller),
    providers: EDEFTER_PROVIDERS.map((code) => ({
      code,
      label: EDEFTER_PROVIDER_LABELS[code],
      status: EDEFTER_PROVIDER_STATUS[code],
      needsCredentials: EDEFTER_CREDENTIAL_PROVIDERS.includes(code),
      hint: EDEFTER_PROVIDER_HINTS[code] ?? EDEFTER_PROVIDER_HINTS.INTEGRATOR,
    })),
    defaultSourceApplication: EDEFTER_DEFAULT_SOURCE_APPLICATION,
    numberingLocked: generated > 0,
    secretKeyConfigured: secretKeyConfigured(),
  };
}

/** @param {string} hotelId @param {any} input `edefterSettingsSchema` çıktısı */
export async function saveEdefterSettings(hotelId, input) {
  const current = await loadEdefterSettings(prisma, hotelId);
  if (input.expectedUpdatedAt && current.updatedAt && new Date(current.updatedAt).getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError('Ayar bu arada değişti; yenileyip tekrar deneyin');
  const { expectedUpdatedAt, password, apiKey, clearCredentials, ...rest } = input;
  const generated = await prisma.eDefterPeriod.count({ where: { hotelId } });
  if (generated > 0) {
    const changed = ['startPeriod', 'carryEntryCounter', 'carryLineCounter', 'carryDocumentSequence'].filter((field) => rest[field] !== current[field]);
    if (changed.length) throw new ValidationError('Defter oluşturulmuş otelde başlangıç ayı ve devreden numaralar değiştirilemez (numara zinciri kopar)', { fields: Object.fromEntries(changed.map((field) => [field, 'Değiştirilemez'])) });
  }
  if (rest.startPeriod && edefterMonthBounds(rest.startPeriod).month === 1 && (rest.carryEntryCounter || rest.carryLineCounter || rest.carryDocumentSequence)) {
    throw new ValidationError('Başlangıç ayı ocak ise devreden numara olmaz (numaralar yılın başında 1\'den başlar)', { field: 'carryEntryCounter' });
  }
  let credentialsSealed = current.credentialsSealed;
  if (clearCredentials) credentialsSealed = null;
  else if (password || apiKey) {
    const previous = current.credentialsSealed ? JSON.parse(openSecret(current.credentialsSealed)) : {};
    credentialsSealed = sealSecret(JSON.stringify({ password: password || previous.password || null, apiKey: apiKey || previous.apiKey || null }));
  }
  const data = { ...rest, credentialsSealed, updatedBy: currentActor() };
  await writeWithEvents(async (tx, stage) => {
    await tx.eDefterSettings.upsert({ where: { hotelId }, create: { hotelId, ...data }, update: data });
    await recordAudit(tx, {
      hotelId,
      entity: 'EDefterSettings',
      entityId: hotelId,
      action: current.isDefault ? 'CREATE' : 'UPDATE',
      after: { provider: rest.provider, environment: rest.environment, startPeriod: rest.startPeriod, taxNumber: rest.taxNumber, credentialsChanged: Boolean(password || apiKey) || clearCredentials },
    });
    await stage('edefter.changed', { hotelId, period: null, change: 'SETTINGS' });
  });
  return getEdefterSettings(hotelId);
}

/** Kayıtlı ayarla bağlantı denemesi (defter göndermez). @param {string} hotelId */
export async function testEdefterConnection(hotelId) {
  const settings = await loadEdefterSettings(prisma, hotelId);
  const provider = edefterProviderFor(settings.provider);
  if (!provider) return { ok: false, message: 'Sağlayıcı tanımsız' };
  try {
    const secret = settings.credentialsSealed ? JSON.parse(openSecret(settings.credentialsSealed)) : null;
    return await provider.testConnection({
      hotelId,
      environment: /** @type {'TEST' | 'LIVE'} */ (settings.environment),
      credentials: secret || settings.username ? { username: settings.username, password: secret?.password ?? null, apiKey: secret?.apiKey ?? null } : null,
      entityTitle: settings.title ?? '',
      now: new Date(),
    });
  } catch (error) {
    return { ok: false, message: /** @type {Error} */ (error).message };
  }
}

/**
 * Genel muhasebe dönem kilidinin inemeyeceği gün: GİB'e gönderilmiş / beratı alınmış son ayın son günü (yoksa null).
 * Kilit bunun altına çekilirse gönderilmiş defterle yevmiye ayrışabilir.
 * @param {string} hotelId
 */
export async function edefterLockFloor(hotelId) {
  const row = await prisma.eDefterPeriod.findFirst({ where: { hotelId, status: { in: ['SENDING', 'SENT', 'BERAT_RECEIVED'] } }, orderBy: { period: 'desc' }, select: { period: true } });
  return row ? edefterMonthBounds(row.period).last : null;
}
