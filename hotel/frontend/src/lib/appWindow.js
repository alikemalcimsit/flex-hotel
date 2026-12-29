/**
 * Sayfa, telefona kurulan uygulamanın penceresinde mi açık (modül 73)? Orada tarayıcının adres çubuğu ve geri düğmesi yoktur.
 * @param {{ matchMedia?: (query: string) => { matches: boolean }, navigator?: { standalone?: boolean } }} [view]
 */
export const isAppWindow = (view = globalThis) => view.navigator?.standalone === true || view.matchMedia?.('(display-mode: standalone)').matches === true;
