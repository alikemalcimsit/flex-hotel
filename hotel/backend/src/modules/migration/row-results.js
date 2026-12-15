import { SQL_NOW } from '../../lib/sql-time.js';

/**
 * Bir partinin satır sonuçlarını tek sorguda yazar (satır başına ayrı UPDATE yerine; 350 bin satırlık projede prova
 * süresinin çoğu gidiş-dönüştü). Boş hata listesi / not / hedef NULL yazılır.
 * @param {{ $executeRaw: Function }} client prisma ya da işlem
 * @param {Array<{ id: string, status: string, errors?: unknown[] | null, note?: string | null, targetId?: string | null }>} results
 */
export async function saveRowResults(client, results) {
  if (results.length === 0) return;
  const payload = JSON.stringify(
    results.map((result) => ({
      id: result.id,
      status: result.status,
      ...(result.errors?.length ? { errors: result.errors } : {}),
      ...(result.note ? { note: result.note } : {}),
      ...(result.targetId ? { targetId: result.targetId } : {}),
    })),
  );
  await client.$executeRaw`
    UPDATE "MigrationRow" AS r
       SET "status" = v."status", "errors" = v."errors", "note" = v."note", "targetId" = v."targetId", "updatedAt" = ${SQL_NOW}
      FROM jsonb_to_recordset(${payload}::jsonb) AS v("id" text, "status" text, "errors" jsonb, "note" text, "targetId" text)
     WHERE r."id" = v."id"`;
}
