/**
 * Uzun iş türleri (modül 69). Her modül kendi türünü kaydeder; çerçeve türü bilmez, yalnız turları yürütür.
 *
 * Tür sözleşmesi:
 * - `kind`: tekil ad ("migration.import", "demo.provision"…)
 * - `permission`: işi görebilecek / iptal edebilecek izin (otelsiz işte yok sayılır)
 * - `run({ job, hotelId, input, cursor, progress })` → `{ cursor, progress, done, result? }`: **bir parti** işler (ör. 500
 *   satır) ve kaldığı yeri döndürür. Aynı imleçle iki kez çağrılabilir (süreç parti ortasında çökerse): parti idempotent
 *   olmalı. Kalıcı hatada `error.permanent = true` (ya da 4xx `AppError`) fırlatır; diğer hatalar yeniden denenir.
 * - `onFinished(tx, stage, { job, status, result, error })` (isteğe bağlı): iş bittiğinde / başarısız / iptal olduğunda
 *   aynı transaction'da modülün kendi kaydını günceller.
 * - `maxAttempts`, `turnBudgetMs` (isteğe bağlı): varsayılanlar sözleşmede.
 *
 * @typedef {{ done?: number, total?: number | null, label?: string }} JobProgress
 * @typedef {{
 *   kind: string,
 *   permission: string | null,
 *   run: (context: { job: any, hotelId: string | null, input: any, cursor: any, progress: JobProgress }) => Promise<{ cursor?: any, progress?: JobProgress, done: boolean, result?: any }>,
 *   onFinished?: (tx: any, stage: Function, outcome: { job: any, status: string, result: any, error: string | null }) => Promise<void>,
 *   maxAttempts?: number,
 *   turnBudgetMs?: number,
 * }} JobKindDef
 */

/** @type {Map<string, JobKindDef>} */
const kinds = new Map();

/** @param {JobKindDef} def */
export function registerJobKind(def) {
  if (!def?.kind || typeof def.run !== 'function') throw new Error('registerJobKind: kind ve run gerekli');
  kinds.set(def.kind, Object.freeze({ ...def }));
}

/** @param {string} kind @returns {JobKindDef | undefined} */
export const jobKind = (kind) => kinds.get(kind);

/** Kullanıcının görebileceği türler. @param {readonly string[]} permissions */
export const visibleKinds = (permissions) => [...kinds.values()].filter((def) => !def.permission || permissions.includes(def.permission)).map((def) => def.kind);

/** Yalnız testler: kayıtlı türleri siler. */
export function clearJobKinds() {
  kinds.clear();
}
