import { OFFLINE_ACTION } from '@hotelos/hotel-contracts';

/**
 * İnternetsiz yapılabilen işler: isteğin adresi ve iş gönderilince tazelenecek ekranlar. Yeni bir iş eklerken sunucudaki uç da
 * aynı adla açılmalı (`backend/src/lib/offline-request.js`). Para işlemi eklenmez.
 *
 * Etiketler: `components.work.action.<ad>`.
 *
 * @type {Readonly<Record<string, { method: 'POST' | 'PATCH', path: (entityId: string) => string, refreshes: ReadonlyArray<readonly string[]> }>>}
 */
const housekeeping = (step) => ({ method: 'PATCH', path: (id) => `/housekeeping/tasks/${id}/${step}`, refreshes: [['housekeeping'], ['mobile', 'home', 'housekeeping']] });

export const OFFLINE_WORK = Object.freeze({
  [OFFLINE_ACTION.HOUSEKEEPING_START]: housekeeping('start'),
  [OFFLINE_ACTION.HOUSEKEEPING_COMPLETE]: housekeeping('complete'),
  [OFFLINE_ACTION.HOUSEKEEPING_ISSUE]: housekeeping('issue'),
});
