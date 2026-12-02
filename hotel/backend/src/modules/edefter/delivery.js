import { EDEFTER_PROVIDER_LABELS, EDEFTER_PROVIDER_STATUS, EDEFTER_REGENERATABLE, edefterPeriodLabel } from '@hotelos/hotel-contracts';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError } from '../../lib/errors.js';
import { openFile, saveFile } from '../../lib/file-storage.js';
import { openSecret } from '../../lib/secret-box.js';
import { writeWithEvents } from '../../lib/write.js';
import { inspectGibBerat } from './berat-upload.js';
import { beratFor } from './book.js';
import { periodView } from './periods.js';
import { edefterProviderFor } from './providers/index.js';
import { fileKey, loadEdefterSettings, loadMonthEntries, prisma, readStoredText, sha256Hex } from './shared.js';
import { createZip } from './zip.js';

/**
 * e-Defter gönderimi ve berat (modül 49): seçili sağlayıcıyla gönderim, durum sorgusu, GİB onaylı beratın geri yüklenmesi,
 * dosya indirme ve arşiv (zip).
 *
 * Gönderimden önce ayın fişleri yeniden özetlenir; oluşturmadan sonra değiştiyse (dönem kilidi kaldırılıp fiş girildiyse)
 * gönderilmez. Gönderim "gönderiliyor" durumunu koşullu güncellemeyle üstlenir (çift tıklama iki gönderim yapmaz); 10 dakikadan
 * uzun "gönderiliyor" yeniden denenebilir.
 */

const SENDING_STALE_MS = 10 * 60 * 1000;

/** @param {string} hotelId @param {string} period */
async function loadRecord(hotelId, period) {
  const row = await prisma.eDefterPeriod.findUnique({ where: { hotelId_period: { hotelId, period } } });
  if (!row) throw new NotFoundError(`${edefterPeriodLabel(period)} defteri henüz oluşturulmadı`);
  return row;
}

/** Sağlayıcı bağlamı (kimlik bilgileri açılmış). @param {string} hotelId @param {Awaited<ReturnType<typeof loadEdefterSettings>>} settings @param {any} row */
function providerContext(hotelId, settings, row) {
  const secret = settings.credentialsSealed ? JSON.parse(openSecret(settings.credentialsSealed)) : null;
  return {
    hotelId,
    environment: /** @type {'TEST' | 'LIVE'} */ (settings.environment),
    credentials: secret || settings.username ? { username: settings.username, password: secret?.password ?? null, apiKey: secret?.apiKey ?? null } : null,
    entityTitle: row.files?.entity?.title ?? '',
    now: new Date(),
  };
}

/** Sağlayıcıya giden paket: taslak dosyalar + beratı imzalı defterle yeniden kurma. @param {any} row */
async function bundleOf(row) {
  const parts = [];
  for (const part of row.parts) {
    const files = {};
    for (const kind of ['Y', 'K', 'YB', 'KB']) files[kind] = { name: part.files[kind].name, xml: await readStoredText(part.files[kind].key) };
    parts.push({ part: part.part, files });
  }
  const creationDate = row.creationDate.toISOString().slice(0, 10);
  return {
    period: row.period,
    taxNumber: row.taxNumber,
    parts,
    report: { name: row.files.DR.name, xml: await readStoredText(row.files.DR.key) },
    /** @type {(index: number, kind: 'Y' | 'K', options: { defterBytes: number, signatureValue: string | null }) => string} */
    rebuildBerat: (index, kind, options) => beratFor(row.parts[index], kind, { entity: row.files.entity, period: row.period, creationDate, ...options }),
  };
}

/** Dosyayı üretim klasörüne yazar. @param {any} row @param {string} folder @param {{ name: string, xml: string }} file */
async function storeFile(row, folder, file) {
  const key = fileKey(row.hotelId, row.period, `${row.files.generation}/${folder}/${file.name.replace(/\.xml$/, '')}.xml`);
  await saveFile(key, Buffer.from(file.xml, 'utf8'));
  return { name: file.name, key, size: Buffer.byteLength(file.xml), sha256: sha256Hex(file.xml) };
}

/**
 * Sağlayıcının döndürdüğü imzalı dosyaları ve GİB onaylı beratları parçalara yerleştirir (yeni nesne döner).
 * @param {any} row @param {{ signed?: Array<{ name: string, xml: string }>, berats?: Array<{ name: string, xml: string }> }} result
 */
async function attachResults(row, result) {
  const parts = row.parts.map((part) => ({ ...part, signed: { ...(part.signed ?? {}) }, gib: { ...(part.gib ?? {}) } }));
  const files = { ...row.files };
  const find = (name) => {
    for (const part of parts) for (const kind of ['Y', 'K', 'YB', 'KB']) if (part.files[kind].name === name) return { part, kind };
    return null;
  };
  for (const file of result.signed ?? []) {
    if (file.name === row.files.DR.name) files.signedDR = await storeFile(row, 'imzali', file);
    const target = find(file.name);
    if (target) target.part.signed[target.kind] = await storeFile(row, 'imzali', file);
  }
  for (const file of result.berats ?? []) {
    const target = find(file.name.replace(/^GIB-/, ''));
    if (target && (target.kind === 'YB' || target.kind === 'KB')) target.part.gib[target.kind] = await storeFile(row, 'gib', file);
  }
  return { parts, files };
}

/** Bütün parçaların GİB onaylı YB ve KB beratı var mı. @param {any[]} parts */
const allBeratsIn = (parts) => parts.every((part) => part.gib?.YB && part.gib?.KB);

/**
 * Seçili sağlayıcıyla gönderir. @param {string} hotelId @param {string} period @param {{ expectedUpdatedAt: Date }} input
 */
export async function sendPeriod(hotelId, period, input) {
  const [row, settings] = await Promise.all([loadRecord(hotelId, period), loadEdefterSettings(prisma, hotelId)]);
  if (settings.provider === 'MANUAL') throw new ConflictError('Elle yükleme seçili: dosyaları indirip GİB e-Defter uygulamasına yükleyin, onaylı beratı buraya yükleyin', 'EDEFTER_MANUAL');
  if (EDEFTER_PROVIDER_STATUS[settings.provider] !== 'READY') {
    throw new ConflictError(`${EDEFTER_PROVIDER_LABELS[settings.provider]} bağlantısı henüz yazılmadı (servis dokümanı bekleniyor); gönderim yapılmadı`, 'EDEFTER_DOCS_PENDING');
  }
  const stuck = row.status === 'SENDING' && Date.now() - row.updatedAt.getTime() > SENDING_STALE_MS;
  if (!EDEFTER_REGENERATABLE.includes(row.status) && !stuck) throw new ConflictError(`${edefterPeriodLabel(period)} defteri zaten gönderildi`, 'EDEFTER_ALREADY_SENT');
  if (row.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new StaleWriteError('Bu ayın defteri bu arada değişti; yenileyip tekrar deneyin');
  const { sourceHash } = await loadMonthEntries(hotelId, period);
  if (sourceHash !== row.sourceHash) throw new ConflictError('Defter oluşturulduktan sonra bu ayın fişleri değişmiş; önce defteri yeniden oluşturun', 'EDEFTER_SOURCE_CHANGED');
  const claimed = await prisma.eDefterPeriod.updateMany({
    where: { id: row.id, updatedAt: row.updatedAt },
    data: { status: 'SENDING', provider: settings.provider, environment: settings.environment, lastError: null },
  });
  if (claimed.count !== 1) throw new StaleWriteError('Bu ayın defteri bu arada gönderiliyor; yenileyin');
  const provider = /** @type {import('./providers/index.js').EdefterProvider} */ (edefterProviderFor(settings.provider));
  try {
    const result = await provider.send(providerContext(hotelId, settings, row), await bundleOf(row));
    const attached = await attachResults(row, result);
    const received = result.state === 'BERAT_RECEIVED' && allBeratsIn(attached.parts);
    const now = new Date();
    const saved = await writeWithEvents(async (tx, stage) => {
      const updated = await tx.eDefterPeriod.update({
        where: { id: row.id },
        data: { status: received ? 'BERAT_RECEIVED' : 'SENT', providerRef: result.ref, sentAt: now, beratReceivedAt: received ? now : null, parts: attached.parts, files: attached.files, lastError: null },
      });
      await recordAudit(tx, { hotelId, entity: 'EDefterPeriod', entityId: row.id, action: 'UPDATE', after: { period, sent: settings.provider, ref: result.ref, state: updated.status } });
      await stage('edefter.changed', { hotelId, period, change: received ? 'BERAT' : 'SENT' });
      return updated;
    });
    return { record: periodView(saved), message: result.message };
  } catch (error) {
    const message = /** @type {Error} */ (error).message;
    await writeWithEvents(async (tx, stage) => {
      await tx.eDefterPeriod.update({ where: { id: row.id }, data: { status: 'FAILED', lastError: message.slice(0, 500) } });
      await stage('edefter.changed', { hotelId, period, change: 'FAILED' });
    });
    throw new ConflictError(`Gönderilemedi: ${message}`, 'EDEFTER_SEND_FAILED');
  }
}

/** Gönderilmiş ayın durumunu sağlayıcıya sorar. @param {string} hotelId @param {string} period */
export async function refreshPeriod(hotelId, period) {
  const [row, settings] = await Promise.all([loadRecord(hotelId, period), loadEdefterSettings(prisma, hotelId)]);
  if (row.status !== 'SENT' || !row.providerRef) throw new ConflictError('Yalnız gönderilmiş ve beratı beklenen ay sorgulanır', 'EDEFTER_NOT_SENT');
  const provider = edefterProviderFor(row.provider);
  if (!provider) throw new ConflictError('Sağlayıcı tanımsız', 'EDEFTER_PROVIDER');
  const result = await provider.status(providerContext(hotelId, settings, row), { ref: row.providerRef });
  if (result.state !== 'BERAT_RECEIVED') return { record: periodView(row), message: result.message };
  const attached = await attachResults(row, { berats: result.berats ?? [] });
  if (!allBeratsIn(attached.parts)) return { record: periodView(row), message: 'Sağlayıcı beratın hazır olduğunu söyledi ama bütün parçaların beratı gelmedi' };
  const saved = await writeWithEvents(async (tx, stage) => {
    const updated = await tx.eDefterPeriod.update({ where: { id: row.id }, data: { status: 'BERAT_RECEIVED', beratReceivedAt: new Date(), parts: attached.parts, files: attached.files } });
    await stage('edefter.changed', { hotelId, period, change: 'BERAT' });
    return updated;
  });
  return { record: periodView(saved), message: result.message };
}

/**
 * GİB onaylı beratı yükler (Elle yükleme akışı; diğer sağlayıcılarda da yedek yol). Bütün parçaların YB ve KB beratı
 * gelince ay "berat alındı" olur.
 * @param {string} hotelId @param {string} period @param {{ fileName: string, content: string }} input
 */
export async function uploadBerat(hotelId, period, input) {
  const row = await loadRecord(hotelId, period);
  if (row.status === 'BERAT_RECEIVED') throw new ConflictError(`${edefterPeriodLabel(period)} beratları zaten alındı`, 'EDEFTER_BERAT_DONE');
  if (row.status === 'SENDING') throw new ConflictError('Defter şu an gönderiliyor; bitince tekrar deneyin', 'EDEFTER_SENDING');
  const inspection = inspectGibBerat(input, { taxNumber: row.taxNumber, period, parts: row.parts });
  if (!inspection.ok) throw new ValidationError(inspection.message, { field: 'content' });
  const draft = row.parts.find((part) => part.part === inspection.part).files[inspection.kind];
  const attached = await attachResults(row, { berats: [{ name: `GIB-${draft.name}`, xml: input.content }] });
  const received = allBeratsIn(attached.parts);
  const now = new Date();
  const saved = await writeWithEvents(async (tx, stage) => {
    const changed = await tx.eDefterPeriod.updateMany({
      where: { id: row.id, updatedAt: row.updatedAt },
      data: { parts: attached.parts, files: attached.files, ...(received ? { status: 'BERAT_RECEIVED', beratReceivedAt: now, sentAt: row.sentAt ?? now } : {}) },
    });
    if (changed.count !== 1) throw new StaleWriteError('Bu ayın defteri bu arada değişti; yenileyip tekrar yükleyin');
    await recordAudit(tx, { hotelId, entity: 'EDefterPeriod', entityId: row.id, action: 'UPDATE', after: { period, beratUploaded: input.fileName, complete: received } });
    await stage('edefter.changed', { hotelId, period, change: received ? 'BERAT' : 'UPLOADED' });
    return tx.eDefterPeriod.findUniqueOrThrow({ where: { id: row.id } });
  });
  const missing = attached.parts.flatMap((part) => ['YB', 'KB'].filter((kind) => !part.gib?.[kind]).map((kind) => `${kind}-${part.part}`));
  return { record: periodView(saved), complete: received, missing };
}

/**
 * Tek dosya (taslak, imzalı ya da GİB onaylı). @param {string} hotelId @param {string} period @param {string} fileName
 * @param {'draft' | 'signed'} variant
 */
export async function openPeriodFile(hotelId, period, fileName, variant) {
  const row = await loadRecord(hotelId, period);
  const file = findFile(row, fileName, variant);
  if (!file) throw new NotFoundError(variant === 'signed' ? 'Bu dosyanın imzalı kopyası yok' : 'Dosya bulunamadı');
  const opened = await openFile(file.key);
  if (!opened) throw new NotFoundError('Dosya depoda bulunamadı');
  return { ...opened, name: fileName };
}

/** @param {any} row @param {string} fileName @param {'draft' | 'signed'} variant */
function findFile(row, fileName, variant) {
  if (fileName.startsWith('GIB-')) {
    for (const part of row.parts) for (const file of Object.values(part.gib ?? {})) if (/** @type {any} */ (file).name === fileName) return /** @type {any} */ (file);
    return null;
  }
  if (fileName === row.files.DR.name) return variant === 'signed' ? (row.files.signedDR ?? null) : row.files.DR;
  for (const part of row.parts) {
    const group = variant === 'signed' ? part.signed : part.files;
    for (const file of Object.values(group ?? {})) if (/** @type {any} */ (file).name === fileName) return /** @type {any} */ (file);
  }
  return null;
}

const README = `HotelOS e-Defter arşivi

taslak/      İmzasız defter (Y, K), berat taslakları (YB, KB) ve defter raporu (DR). Mali mühür / e-imza aracıyla imzalanır;
             berat, imzalı defterin imza değeri (ds:SignatureValue) ve boyutuyla yeniden kurulur (imzalama aracı yapar).
imzali/      İmzalı kopyalar (sağlayıcı imzaladıysa; Test sağlayıcısının imzası GEÇERSİZDİR).
gib/         GİB onaylı beratlar (GIB-…-YB / KB). İmzalı defterle birlikte saklanmalıdır.
yukleme/     GİB e-Defter uygulamasına yüklenecek paketler: her biri berat + defter (aynı ad, .zip). Defter raporu
             paketi (DR) ancak ayın bütün beratları yüklendikten sonra yüklenir.
`;

/** Ayın bütün dosyaları tek zip. @param {string} hotelId @param {string} period */
export async function periodArchive(hotelId, period) {
  const row = await loadRecord(hotelId, period);
  const files = [{ name: 'BENIOKU.txt', data: README }];
  const add = async (folder, file) => {
    if (file) files.push({ name: `${folder}/${file.name}`, data: Buffer.from(await readStoredText(file.key), 'utf8') });
  };
  for (const part of row.parts) {
    for (const kind of ['Y', 'K', 'YB', 'KB']) await add('taslak', part.files[kind]);
    for (const kind of ['Y', 'K', 'YB', 'KB']) await add('imzali', part.signed?.[kind]);
    for (const kind of ['YB', 'KB']) await add('gib', part.gib?.[kind]);
    for (const [berat, defter] of [
      ['YB', 'Y'],
      ['KB', 'K'],
    ]) {
      if (!part.signed?.[berat] || !part.signed?.[defter]) continue;
      const inner = createZip([
        { name: part.signed[berat].name, data: await readStoredText(part.signed[berat].key) },
        { name: part.signed[defter].name, data: await readStoredText(part.signed[defter].key) },
      ]);
      files.push({ name: `yukleme/${part.signed[berat].name.replace(/\.xml$/, '.zip')}`, data: inner });
    }
  }
  await add('taslak', row.files.DR);
  await add('imzali', row.files.signedDR);
  if (row.files.signedDR) files.push({ name: `yukleme/${row.files.signedDR.name.replace(/\.xml$/, '.zip')}`, data: createZip([{ name: row.files.signedDR.name, data: await readStoredText(row.files.signedDR.key) }]) });
  return { fileName: `e-defter-${row.taxNumber}-${period}.zip`, buffer: createZip(files) };
}
