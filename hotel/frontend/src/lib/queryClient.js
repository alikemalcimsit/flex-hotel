import { QueryClient, onlineManager } from '@tanstack/react-query';
import { useAuthStore } from '../store/auth.js';

/**
 * react-query varsayılanları.
 *
 * Varsayılan ayarlarla başarısız bir istek 3 kez, artan gecikmelerle yeniden
 * deneniyordu: backend 2 saniyede "hata" dese bile kullanıcı yarım dakika
 * spinner'a bakıyordu. Oysa doğrulama hatası (400) veya "bulunamadı" (404)
 * tekrar denemekle düzelmez — yalnızca ağ/sunucu hatası geçici olabilir.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        // İstemci hatası kendiliğinden düzelmez: hemen göster.
        if (error?.status >= 400 && error?.status < 500) return false;
        return failureCount < 1;
      },
      retryDelay: 1000,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
    mutations: {
      // Yazma işlemi otomatik tekrarlanmaz: aynı kaydı iki kez oluşturma riski.
      retry: false,
      // Bağlantı yokken düğme hemen hata verir. Kütüphanenin varsayılanı işlemi bekletip bağlantı gelince kendiliğinden yapardı:
      // dakikalar önce basılmış "Tahsil et" kimse bakmazken geçerdi. Bekletilebilen işlerin kendi sırası var (`lib/offline`).
      networkMode: 'always',
    },
  },
});

// Kütüphane açılışta bağlantı var sayar; internetsiz açılan sayfada istekler boşuna denenip hata vermesin, bağlantıyı beklesin.
if (globalThis.navigator?.onLine === false) onlineManager.setOnline(false);

/**
 * Oturum kapanınca ya da başka biri girince önbellek boşalır. Resepsiyon
 * bilgisayarı ortak kullanılır: önceki kişinin misafir listesi, folyosu ya da
 * kayıp eşya fotoğrafları bir sonraki kişiye (izni olmasa da) bir an bile
 * görünmemeli. Zincirde otel değişince de (modül 63) boşalır: sorgu anahtarları
 * oteli taşımaz, A otelinin listesi B otelinde görünmesin.
 */
const cacheOwner = (state) => `${state.user?.email ?? ''}|${state.hotel?.id ?? ''}`;
let cachedFor = cacheOwner(useAuthStore.getState());
useAuthStore.subscribe((state) => {
  const actor = cacheOwner(state);
  if (actor === cachedFor) return;
  cachedFor = actor;
  queryClient.clear();
});
