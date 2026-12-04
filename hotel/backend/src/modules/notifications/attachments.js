import { ProviderError } from './providers/provider-error.js';

/**
 * E-posta ekleri: bildirim satırında yalnız başvuru (`{ kind, id }`) tutulur, dosya gönderim anında üretilir —
 * veritabanında belge kopyası birikmez, yeniden gönderimde de aynı belge çıkar.
 */
const KINDS = Object.freeze({
  /** Satış teklifi PDF'i (modül 36). */
  SALES_QUOTE_PDF: async (hotelId, id) => {
    const { renderQuotePdf } = await import('../sales/pdf.js');
    const { buffer, fileName } = await renderQuotePdf(hotelId, id);
    return { filename: fileName, content: buffer, contentType: 'application/pdf' };
  },
});

/**
 * @param {string} hotelId
 * @param {{ kind?: string, id?: string } | null | undefined} ref
 * @returns {Promise<Array<{ filename: string, content: Buffer, contentType: string }>>}
 */
export async function resolveAttachments(hotelId, ref) {
  if (!ref) return [];
  const render = ref.kind ? KINDS[ref.kind] : undefined;
  if (!render || !ref.id) throw new ProviderError('E-posta eki tanınmıyor', { code: 'ATTACHMENT_UNKNOWN', retryable: false });
  try {
    return [await render(hotelId, ref.id)];
  } catch (error) {
    // Belge silinmiş / bulunamıyor: denemekle düzelmez.
    throw new ProviderError(`E-posta eki hazırlanamadı: ${error?.message ?? 'bilinmiyor'}`, { code: 'ATTACHMENT_FAILED', retryable: false });
  }
}
