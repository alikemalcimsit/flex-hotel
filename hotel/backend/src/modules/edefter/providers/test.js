import { randomBytes } from 'node:crypto';
import { testGibCounterSeal, testSeal } from '../test-seal.js';

/**
 * Test sağlayıcısı (modül 49): dışarı hiçbir şey göndermez. Defterleri ve defter raporunu **test mührüyle** imzalar, beratları
 * defterin imza değeri ve imzalı boyutuyla yeniden kurup imzalar, GİB onayını (karşı imza) taklit eder ve beratı hemen
 * verir. Üretilen dosyalar GİB şemasından geçer ama imzalar geçersizdir (`test-seal.js`). Referanslar `TEST-` önekli.
 *
 * @type {import('./index.js').EdefterProvider}
 */
export const testEdefterProvider = Object.freeze({
  name: 'TEST',
  async testConnection() {
    return { ok: true, message: 'Test ortamı hazır: dışarı bir şey gönderilmez, imza ve GİB onayı taklit edilir.' };
  },
  async send(context, bundle) {
    const signingTime = context.now.toISOString().replace('Z', '+00:00');
    const subject = `CN=${context.entityTitle} (TEST MÜHRÜ),2.5.4.5=${bundle.taxNumber}`;
    const signed = [];
    const berats = [];
    bundle.parts.forEach((part, index) => {
      for (const kind of /** @type {const} */ (['Y', 'K'])) {
        const defter = testSeal(part.files[kind].xml, 'defter', { signingTime, subject });
        const beratKind = kind === 'Y' ? 'YB' : 'KB';
        const berat = testSeal(bundle.rebuildBerat(index, kind, { defterBytes: Buffer.byteLength(defter.xml), signatureValue: defter.signatureValue }), 'berat', { signingTime, subject });
        signed.push({ name: part.files[kind].name, xml: defter.xml }, { name: part.files[beratKind].name, xml: berat.xml });
        berats.push({ name: `GIB-${part.files[beratKind].name}`, xml: testGibCounterSeal(berat.xml, { signingTime }) });
      }
    });
    signed.push({ name: bundle.report.name, xml: testSeal(bundle.report.xml, 'defterraporu', { signingTime, subject }).xml });
    return { ref: `TEST-ED-${randomBytes(5).toString('hex').toUpperCase()}`, state: 'BERAT_RECEIVED', message: 'Beratlar alındı (test ortamı, imzalar geçersiz)', signed, berats };
  },
  async status() {
    return { state: 'BERAT_RECEIVED', message: 'Test ortamı: beratlar gönderimde verildi', berats: [] };
  },
});
