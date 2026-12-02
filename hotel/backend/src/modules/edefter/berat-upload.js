/**
 * GİB onaylı beratın geri yüklenmesi (modül 49, Elle yükleme akışı) için biçim denetimi. Saf.
 *
 * **İmza doğrulanmaz** (mali mühür sertifika zinciri ve XAdES doğrulaması bu sürümde yok): dosyanın bu ayın bu parçasına ait
 * berat olduğu (kök öğe, VKN, belge kontrol no, madde sayısı) ve GİB karşı imzasını taşıdığı (`CounterSignature`,
 * GİB örneğindeki yapı) denetlenir. Beratın kendisi GİB'de saklıdır; burada yüklenen kopya otelin arşivi içindir.
 */

/** @param {string} xml @param {string} tag */
const first = (xml, tag) => new RegExp(`<${tag}(?:\\s[^>]*)?>\\s*([^<]*?)\\s*</${tag}>`).exec(xml)?.[1] ?? null;

/**
 * @param {{ fileName: string, content: string }} upload
 * @param {{ taxNumber: string, period: string, parts: Array<{ part: string, entryCount: number, uniqueIds: { Y: string, K: string } }> }} expected
 * @returns {{ ok: true, kind: 'YB' | 'KB', part: string } | { ok: false, message: string }}
 */
export function inspectGibBerat(upload, expected) {
  const match = /^GIB-([0-9]{10,11})-([0-9]{6})-(YB|KB)-([0-9]{6})\.xml$/i.exec(upload.fileName);
  if (!match) return { ok: false, message: 'Dosya adı "GIB-VKN-YYYYAA-YB-000000.xml" biçiminde olmalı.' };
  const [, taxNumber, compact, kindText, part] = match;
  const kind = /** @type {'YB' | 'KB'} */ (kindText.toUpperCase());
  if (taxNumber !== expected.taxNumber) return { ok: false, message: `Dosya adındaki VKN / TCKN (${taxNumber}) bu defterinkiyle (${expected.taxNumber}) aynı değil.` };
  if (compact !== expected.period.replace('-', '')) return { ok: false, message: `Dosya adındaki dönem (${compact}) bu ay değil.` };
  const target = expected.parts.find((row) => row.part === part);
  if (!target) return { ok: false, message: `Bu ayda ${part} numaralı parça yok (parçalar: ${expected.parts.map((row) => row.part).join(', ')}).` };
  const xml = upload.content.replace(/^﻿/, '');
  if (!/<edefter:berat[\s>]/.test(xml)) return { ok: false, message: 'Dosya bir e-Defter beratı değil (edefter:berat kök öğesi yok).' };
  const identifier = first(xml, 'xbrli:identifier');
  if (identifier !== expected.taxNumber) return { ok: false, message: `Beratın sahibi (${identifier ?? 'yok'}) bu defterin sahibi değil.` };
  const entriesType = first(xml, 'gl-cor:entriesType');
  if (entriesType !== (kind === 'YB' ? 'journal' : 'ledger')) return { ok: false, message: `Dosya adı ${kind} diyor ama berat türü "${entriesType ?? 'yok'}".` };
  const uniqueIds = [...xml.matchAll(/<gl-cor:uniqueID[^>]*>\s*([^<]*?)\s*<\/gl-cor:uniqueID>/g)].map((row) => row[1]);
  const expectedId = kind === 'YB' ? target.uniqueIds.Y : target.uniqueIds.K;
  if (!uniqueIds.includes(expectedId)) return { ok: false, message: `Beratın belge kontrol numarası bu parçanınkiyle (${expectedId}) eşleşmiyor; başka bir defterin beratı olabilir.` };
  if (kind === 'YB') {
    const entries = Number(first(xml, 'gl-bus:numberOfEntries'));
    if (entries !== target.entryCount) return { ok: false, message: `Beratta ${entries} yevmiye maddesi yazıyor, bu parçada ${target.entryCount} madde var.` };
  }
  if (!/<ds:SignatureValue[\s>]/.test(xml)) return { ok: false, message: 'Beratta defterin imza değeri (ds:SignatureValue) yok; imzalanmamış bir taslak yüklenmiş olabilir.' };
  if (!/<xades:CounterSignature>/.test(xml)) return { ok: false, message: 'Beratta GİB onayı (karşı imza) yok: GİB e-Defter uygulamasından indirilen "GIB-" önekli dosyayı yükleyin.' };
  return { ok: true, kind, part };
}
