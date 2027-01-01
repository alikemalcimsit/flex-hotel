/**
 * Son görülen bilgilerin telefondaki kaydı (modül 73): internet yokken uygulama boş açılmasın. Kayıt şifrelidir, tek kişiye ve tek
 * otele aittir, bir gün sonra ve uygulamanın yeni sürümünde kullanılmaz.
 */

const RECORD = 'seen';
export const MAX_AGE_MS = 24 * 60 * 60_000;
const SAVE_DELAY_MS = 2_000;

const isUnder = (queryKey, prefix) => prefix.every((part, index) => queryKey[index] === part);

/**
 * @param {{
 *   store: { read: (name: string) => Promise<any>, write: (name: string, data: unknown) => Promise<void>, remove: (name: string) => Promise<void> },
 *   client: import('@tanstack/react-query').QueryClient,
 *   build: string,
 *   kept: ReadonlyArray<readonly unknown[]>,
 *   ownerOf: () => string | null,
 *   now?: () => number,
 * }} deps `kept`: saklanan sorguların anahtar önekleri; `ownerOf`: şu anki kişi ve oteli
 */
export function createSeenCache({ store, client, build, kept, ownerOf, now = Date.now }) {
  // Ekran kapanınca bellekten düşen bilgi kayıttan da düşerdi.
  for (const queryKey of kept) client.setQueryDefaults(queryKey, { gcTime: Infinity });

  const isFresh = (updatedAt) => now() - updatedAt < MAX_AGE_MS;

  async function save() {
    const owner = ownerOf();
    if (!owner) return;
    const queries = client
      .getQueryCache()
      .getAll()
      .filter(({ queryKey, state }) => state.data !== undefined && isFresh(state.dataUpdatedAt) && kept.some((prefix) => isUnder(queryKey, prefix)))
      .map(({ queryKey, state }) => ({ queryKey, data: state.data, updatedAt: state.dataUpdatedAt }));
    if (queries.length > 0) await store.write(RECORD, { build, owner, queries });
  }

  return {
    save,

    async restore() {
      const record = await store.read(RECORD);
      const owner = ownerOf();
      if (!record) return;
      if (record.build !== build || record.owner !== owner) {
        await store.remove(RECORD);
        return;
      }
      for (const { queryKey, data, updatedAt } of record.queries) {
        // Bu arada sunucudan yenisi geldiyse o kalır.
        if (isFresh(updatedAt) && client.getQueryData(queryKey) === undefined) client.setQueryData(queryKey, data, { updatedAt });
      }
    },

    /** Bilgi değiştikçe, art arda değişimleri birleştirerek saklar; uygulama arka plana geçerken beklemeden. */
    watch() {
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timer = null;
      const flush = () => {
        clearTimeout(timer);
        timer = null;
        save().catch(() => {});
      };
      client.getQueryCache().subscribe(({ type, query }) => {
        if (type === 'updated' && timer === null && kept.some((prefix) => isUnder(query.queryKey, prefix))) timer = setTimeout(flush, SAVE_DELAY_MS);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && timer !== null) flush();
      });
    },
  };
}
