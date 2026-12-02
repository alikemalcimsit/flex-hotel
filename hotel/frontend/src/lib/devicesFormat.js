/**
 * Donanım ekranlarının saf yardımcıları (modül 62): rozet tonları, oda metni, sağlayıcı bağlantı formu ↔ gövde.
 */

/** @param {string} status komut durumu */
export function commandTone(status) {
  return { PENDING: 'info', SENT: 'sky', DONE: 'success', FAILED: 'danger', CANCELLED: 'neutral', MANUAL: 'violet' }[status] ?? 'neutral';
}

/** @param {string} status cihaz / köprü durumu */
export function connectionTone(status) {
  return { ONLINE: 'success', OFFLINE: 'warning', ERROR: 'danger', REVOKED: 'neutral', NEW: 'info', UNKNOWN: 'neutral' }[status] ?? 'neutral';
}

/** @param {string} status sağlayıcı durumu */
export function providerTone(status) {
  return { READY: 'success', BETA: 'sky', DOCS_PENDING: 'warning' }[status] ?? 'neutral';
}

/** Komutun oda metni ("101" ya da "101 → 103"). @param {{ roomNumber: string | null, previousRoomNumber: string | null }} row */
export const commandRoomText = (row) => (row.previousRoomNumber ? `${row.previousRoomNumber} → ${row.roomNumber}` : (row.roomNumber ?? '—'));

/**
 * Formun bağlantı alanları: sağlayıcının alan tanımından, kayıtlı değerle ya da varsayılanla.
 * @param {{ fields: any[] } | null | undefined} provider @param {Record<string, any>} [config]
 */
export function configFormValues(provider, config = {}) {
  return Object.fromEntries(
    (provider?.fields ?? [])
      .filter((field) => !field.secret)
      .map((field) => {
        const value = config[field.key] ?? field.default;
        if (field.type === 'boolean') return [field.key, Boolean(value)];
        return [field.key, value === null || value === undefined ? '' : String(value)];
      }),
  );
}

/**
 * Gövdeye: sayı alanları sayıya, boşlar null.
 * @param {{ fields: any[] } | null | undefined} provider @param {Record<string, any>} values
 */
export function configBody(provider, values) {
  return Object.fromEntries(
    (provider?.fields ?? [])
      .filter((field) => !field.secret)
      .map((field) => {
        const value = values[field.key];
        if (field.type === 'boolean') return [field.key, Boolean(value)];
        if (value === '' || value === undefined || value === null) return [field.key, null];
        return [field.key, field.type === 'number' ? Number(value) : String(value)];
      }),
  );
}

/**
 * Köprünün çalıştırma komutları (anahtar ekranda bir kez gösterilir). Köprü klasörü (`device-bridge`) bilgisayara kopyalanır;
 * bağımlılığı yoktur, Node.js 20+ yeter.
 * @param {string} apiUrl @param {string} token
 * @returns {{ windows: string, unix: string, file: string }}
 */
export function bridgeRunCommand(apiUrl, token) {
  return {
    windows: `$env:FLEXHOTEL_URL="${apiUrl}"; $env:FLEXHOTEL_BRIDGE_TOKEN="${token}"; node cli.js`,
    unix: `FLEXHOTEL_URL=${apiUrl} FLEXHOTEL_BRIDGE_TOKEN=${token} node cli.js`,
    file: JSON.stringify({ url: apiUrl, token }, null, 2),
  };
}
