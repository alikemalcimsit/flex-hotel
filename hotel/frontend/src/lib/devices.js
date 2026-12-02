import { DEVICE_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';

export { bridgeRunCommand, commandRoomText, commandTone, configBody, configFormValues, connectionTone, providerTone } from './devicesFormat.js';

/**
 * Donanım (modül 62): sorgu anahtarları, canlı tazeleme ve rozet tonları. Hepsi `devices` kökünde: komut / cihaz / köprü
 * haberi tek anahtarla cihaz listesini, köprüleri, komutları ve rezervasyon kartını yeniler.
 */
export const deviceKeys = Object.freeze({
  all: ['devices'],
  list: ['devices', 'list'],
  bridges: ['devices', 'bridges'],
  checkInOptions: ['devices', 'check-in-options'],
  /** @param {object} filters */
  commands: (filters) => ['devices', 'commands', filters],
  /** @param {string} commandId */
  command: (commandId) => ['devices', 'command', commandId],
  /** @param {string} reservationId */
  reservation: (reservationId) => ['devices', 'reservation', reservationId],
});

export const DEVICE_PAGE_SIZE = 25;
const LIVE_MIN_REFRESH_MS = 1_000;

/** Donanım ekranı / kartı açıkken komut, cihaz ve köprü değişince tazelenir. */
export function useDevicesLive() {
  return useLiveChannel(DEVICE_CHANNEL, { minIntervalMs: LIVE_MIN_REFRESH_MS, queryKeys: [deviceKeys.all] });
}
