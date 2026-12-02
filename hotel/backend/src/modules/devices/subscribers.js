import { eventBus } from '../../lib/events.js';
import { onCheckInReverted, onCheckOutReverted, onCheckedIn, onCheckedOut, onRoomAssigned } from './queue.js';
import { onManualTaskUpdated } from './service.js';

/**
 * Donanımın olay dinleyicileri (modül 62): giriş / çıkış / oda değişikliği / geri alma → kart ve hat komutları; görev
 * ekranından tamamlanan donanım görevi → komut "elle yapıldı". Komut anahtarı olayın kimliğinden: tekrar gelen olay ikinci
 * komut açmaz. Hata girişi etkilemez (dağıtım hatası günlüğe yazılır; olay yeniden dağıtılır).
 */
let unsubscribers = [];

export function registerDeviceSubscribers() {
  stopDeviceSubscribers();
  unsubscribers = [
    eventBus.subscribe('guest.checked_in', 'devices:check-in', (payload, envelope) => onCheckedIn(payload, envelope)),
    eventBus.subscribe('guest.checked_out', 'devices:check-out', (payload, envelope) => onCheckedOut(payload, envelope)),
    eventBus.subscribe('guest.check_in_reverted', 'devices:check-in-reverted', (payload, envelope) => onCheckInReverted(payload, envelope)),
    eventBus.subscribe('guest.check_out_reverted', 'devices:check-out-reverted', (payload, envelope) => onCheckOutReverted(payload, envelope)),
    eventBus.subscribe('room.assigned', 'devices:room-assigned', (payload, envelope) => onRoomAssigned(payload, envelope)),
    eventBus.subscribe('manual_task.updated', 'devices:manual-task', (payload) => onManualTaskUpdated(payload)),
  ];
  return stopDeviceSubscribers;
}

export function stopDeviceSubscribers() {
  for (const stop of unsubscribers) stop();
  unsubscribers = [];
}
