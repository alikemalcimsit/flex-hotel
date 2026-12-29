import { PRIVACY_CHANNEL } from './socket.js';
import { useLiveChannel } from './useLiveChannel.js';

export * from './privacyFormat.js';

/** Kişisel veriler (KVKK, modül 71) ekranlarının ortak parçaları. */

export const privacyKeys = Object.freeze({
  all: ['privacy'],
  requests: ['privacy', 'requests'],
  request: (id) => ['privacy', 'request', id],
  policy: ['privacy', 'policy'],
  records: ['privacy', 'records'],
});

export const PRIVACY_PATH = '/kvkk';
/** Zil bağlantısının açtığı başvuru (`/kvkk?basvuru=<id>`). */
export const REQUEST_PARAM = 'basvuru';

export const usePrivacyLive = () => useLiveChannel(PRIVACY_CHANNEL, { queryKeys: [privacyKeys.all] });
