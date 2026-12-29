import { create } from 'zustand';

/**
 * "Ana ekrana ekle" (modül 73). Android tarayıcısı kurulum sorusunu sayfa açılırken bir kez hazırlar; kart çizilmeden önce gelen
 * olay kaçmasın diye uygulama başlarken dinlenir. iPhone'da böyle bir olay yoktur, kişi paylaş menüsünden ekler.
 */
export const useInstallStore = create(() => ({ /** @type {any} */ prompt: null }));

export function listenForInstall() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    useInstallStore.setState({ prompt: event });
  });
  window.addEventListener('appinstalled', () => useInstallStore.setState({ prompt: null }));
}

/** Tarayıcının kurulum sorusu; her olay bir kez kullanılır. */
export async function askInstall() {
  const { prompt } = useInstallStore.getState();
  useInstallStore.setState({ prompt: null });
  await prompt?.prompt();
}
