import { SETUP_STEPS, SETUP_STEP_SCHEMAS, setupModuleProblems, setupRoomsProblem, setupTemplate } from '@hotelos/hotel-contracts';
import { prisma } from '../../db.js';
import { recordAudit } from '../../lib/audit.js';
import { ConflictError, NotFoundError, StaleWriteError, ValidationError } from '../../lib/errors.js';
import { writeWithEvents } from '../../lib/write.js';
import { applySetupDraft, isHotelEmpty } from './apply.js';

/**
 * İlk kurulum sihirbazı (modül 105): oturum yaşam döngüsü. Taslak her adımda doğrulanıp kaydedilir; yarıda kalan oturum
 * kaldığı yerden sürer. Uygulama (`apply.js`) tek transaction'da, otel başına tek seferde yapılır.
 */

const iso = (value) => (value ? value.toISOString() : null);
const ACTIVE = 'IN_PROGRESS';
const PUBLIC_FIELDS = { id: true, status: true, step: true, draft: true, startedBy: true, completedAt: true, createdAt: true, updatedAt: true };

/** @param {{ id: string, status: string, step: string, draft: unknown, startedBy: string, completedAt: Date | null, createdAt: Date, updatedAt: Date }} row */
function toDto(row) {
  return {
    id: row.id,
    status: row.status,
    step: row.step,
    draft: row.draft ?? {},
    startedBy: row.startedBy,
    completedAt: iso(row.completedAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/** Hata mesajı: ilk sorunun yolu ve metni; ayrıntıda hepsi (ekran alanın altına yazar). */
function validationFrom(step, issues) {
  const first = issues[0];
  const path = first.path.length ? `${first.path.join('.')}: ` : '';
  return new ValidationError(`${path}${first.message}`, { step, issues: issues.map((issue) => ({ path: issue.path, message: issue.message })) });
}

/**
 * Sihirbazın durumu: açık oturum ve otelin kuruluma ihtiyacı var mı (boş otel + tamamlanmış kurulum yok).
 * @param {string} hotelId
 */
export async function getSetupState(hotelId) {
  const [session, isEmpty, completed, hotel] = await Promise.all([
    prisma.setupSession.findFirst({ where: { hotelId, status: ACTIVE }, select: PUBLIC_FIELDS }),
    isHotelEmpty(prisma, hotelId),
    prisma.setupSession.count({ where: { hotelId, status: 'COMPLETED' } }),
    // Bilgiler adımı bunlarla başlar: zincirden açılan otelin adı ve para birimi sihirbazda sıfırlanmasın.
    prisma.hotel.findFirst({ where: { id: hotelId }, select: { name: true, address: true, phone: true, email: true, timezone: true, currency: true } }),
  ]);
  return { session: session ? toDto(session) : null, isEmpty, needsSetup: isEmpty && completed === 0, hotel };
}

/**
 * Oturumu başlatır; açık oturum varsa onu döndürür (idempotent). Yalnız boş otelde.
 * @param {{ email: string }} actor
 * @param {string} hotelId
 */
export async function startSession(actor, hotelId) {
  if (!(await isHotelEmpty(prisma, hotelId))) throw new ConflictError('Bu otelde oda tipi ya da oda var; sihirbaz yalnız boş otelde çalışır', 'HOTEL_NOT_EMPTY');
  const existing = await prisma.setupSession.findFirst({ where: { hotelId, status: ACTIVE }, select: PUBLIC_FIELDS });
  if (existing) return toDto(existing);
  try {
    return toDto(await prisma.setupSession.create({ data: { hotelId, startedBy: actor.email }, select: PUBLIC_FIELDS }));
  } catch (error) {
    // İki kişi aynı anda başlattı: kısmi tekil indeks ikinciyi reddeder; kazananın oturumunu ver.
    if (error?.code !== 'P2002') throw error;
    const winner = await prisma.setupSession.findFirst({ where: { hotelId, status: ACTIVE }, select: PUBLIC_FIELDS });
    if (!winner) throw error;
    return toDto(winner);
  }
}

async function requireActive(hotelId, sessionId, client = prisma) {
  const session = await client.setupSession.findFirst({ where: { id: sessionId, hotelId }, select: { ...PUBLIC_FIELDS, hotelId: true } });
  if (!session) throw new NotFoundError('Kurulum oturumu bulunamadı');
  if (session.status !== ACTIVE) throw new ConflictError('Kurulum oturumu artık açık değil', 'SESSION_CLOSED');
  return session;
}

/**
 * Bir adımın girdisini doğrular ve taslağa yazar. Tesis türü değişirse tür bağımlı modül seçimi silinir.
 *
 * @param {string} hotelId
 * @param {string} sessionId
 * @param {string} step `SETUP_STEP_SCHEMAS` anahtarı
 * @param {unknown} data
 * @param {Date | undefined} expectedUpdatedAt başkası değiştirdiyse 409
 */
export async function saveStep(hotelId, sessionId, step, data, expectedUpdatedAt) {
  const schema = SETUP_STEP_SCHEMAS[step];
  if (!schema) throw new ValidationError(`Bilinmeyen adım: ${step}`, { step });
  const result = schema.safeParse(data);
  if (!result.success) throw validationFrom(step, result.error.issues);

  const session = await requireActive(hotelId, sessionId);
  if (expectedUpdatedAt && session.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new StaleWriteError();

  // Taslakta türetilmiş alanlar tutulmaz (oda listesi, sezon satırları): uygulamada yeniden türetilir.
  const { rooms, rows, ...stored } = /** @type {Record<string, unknown>} */ (result.data);
  const draft = { ...(/** @type {Record<string, unknown>} */ (session.draft)), [step]: stored };
  if (step === 'TYPE') delete draft.MODULES;

  if (step === 'ROOMS') {
    const type = draft.TYPE ? setupTemplate(draft.TYPE.templateKey) : null;
    if (!type) throw new ValidationError('Önce tesis türünü seçin', { step });
    const problem = setupRoomsProblem(type.vertical, rooms);
    if (problem) throw new ValidationError(problem, { step, field: 'groups' });
  }

  if (step === 'MODULES') {
    const type = draft.TYPE ? setupTemplate(draft.TYPE.templateKey) : null;
    if (!type) throw new ValidationError('Önce tesis türünü seçin', { step });
    const problems = setupModuleProblems(type.vertical, result.data.modules);
    if (problems.length > 0) throw new ValidationError(problems[0].message, { step, problems });
  }

  const reached = Math.max(SETUP_STEPS.indexOf(session.step), SETUP_STEPS.indexOf(step));
  const updated = await prisma.setupSession.updateMany({
    where: { id: sessionId, hotelId, status: ACTIVE, updatedAt: session.updatedAt },
    data: { draft, step: SETUP_STEPS[reached] },
  });
  if (updated.count === 0) throw new StaleWriteError();
  return toDto(await prisma.setupSession.findFirstOrThrow({ where: { id: sessionId }, select: PUBLIC_FIELDS }));
}

/**
 * Kurulumu uygular: otel bilgileri, oda tipleri, odalar, sezonlar, vergiler (tek transaction). Oturum tamamlanır.
 *
 * @param {{ email: string }} actor
 * @param {string} hotelId
 * @param {string} sessionId
 * @param {{ grantModules?: boolean, canManageUsers?: boolean }} [options] `grantModules` `true`: seçilen modüller lisansa
 *   eklenir (yalnız platform / demo kurulumu); `false`: seçim lisansın dışına çıkamaz ve lisans değişmez. `canManageUsers`:
 *   kullanıcı adımındaki hesapları açma yetkisi (izin yoksa kullanıcılı taslak reddedilir).
 * @returns {Promise<{ sessionId: string, roomTypes: number, rooms: number, seasons: number, users: number, modules: string[], credentials: object[] }>}
 */
export async function completeSession(actor, hotelId, sessionId, { grantModules = false, canManageUsers = false } = {}) {
  return writeWithEvents(async (tx, stage) => {
    // Aynı oteli iki kişi aynı anda kurmasın.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`setup:${hotelId}`}, 0))`;
    const session = await requireActive(hotelId, sessionId, tx);
    const hotel = await tx.hotel.findFirst({ where: { id: hotelId, deletedAt: null }, select: { id: true, settings: true } });
    if (!hotel) throw new NotFoundError('Otel bulunamadı');

    const { credentials, ...summary } = await applySetupDraft(tx, stage, { hotel, session, actorEmail: actor.email, grantModules, canManageUsers });
    // Parolalar taslakta durmaz (yalnız e-posta / ad / rol); tamamlanan oturumdan da silinir.
    const { USERS: _users, ...cleanDraft } = /** @type {Record<string, unknown>} */ (session.draft);
    await tx.setupSession.update({ where: { id: sessionId }, data: { status: 'COMPLETED', step: 'SUMMARY', completedAt: new Date(), draft: cleanDraft } });
    await recordAudit(tx, { hotelId, entity: 'SetupSession', entityId: sessionId, action: 'UPDATE', before: { status: ACTIVE }, after: { status: 'COMPLETED', ...summary } });
    return { sessionId, ...summary, credentials };
  }, { timeout: 30_000 });
}

/**
 * Oturumu iptal eder (taslak silinmez, kapanır); yeni oturum başlatılabilir.
 * @param {string} hotelId
 * @param {string} sessionId
 */
export async function cancelSession(hotelId, sessionId) {
  await requireActive(hotelId, sessionId);
  const updated = await prisma.setupSession.updateMany({ where: { id: sessionId, hotelId, status: ACTIVE }, data: { status: 'CANCELLED' } });
  if (updated.count === 0) throw new ConflictError('Kurulum oturumu artık açık değil', 'SESSION_CLOSED');
  return { ok: true };
}
