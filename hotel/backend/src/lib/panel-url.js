/** Otel panelinin dışarıdan açılan adresi (`PANEL_URL`): e-postadaki bağlantılar buraya gider. */
export const panelUrl = () => (process.env.PANEL_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
