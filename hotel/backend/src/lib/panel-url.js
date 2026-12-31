/** Otel panelinin dışarıdan açılan adresi (`PANEL_URL`): e-postadaki bağlantılar buraya gider. */
export const panelUrl = () => (process.env.PANEL_URL ?? 'http://localhost:5173').replace(/\/+$/, '');

/**
 * Yüz / parmak izi anahtarının bağlandığı site (modül 73). Tarayıcı anahtarı yalnız bu alan adında kullandırır; sahte bir sayfa aynı
 * anahtarı soramaz. Canlıda `PANEL_URL` yoksa ya da adres güvenli değilse null: yöntem kapalıdır.
 * @returns {{ id: string, origins: string[] } | null}
 */
export function relyingParty() {
  if (!process.env.PANEL_URL && process.env.NODE_ENV === 'production') return null;
  const { protocol, hostname, origin } = new URL(panelUrl());
  return protocol === 'https:' || hostname === 'localhost' ? { id: hostname, origins: [origin] } : null;
}
