/** Panelin, telefonda da kendi sayfası olan ekranları: internetsiz de açılır. */
const PHONE_PAGES = Object.freeze({ '/kat-hizmetleri/gorevlerim': '/gorevlerim' });

/** @param {string} panelPath @returns {string | null} */
export const phonePathOf = (panelPath) => PHONE_PAGES[panelPath] ?? null;
