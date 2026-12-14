import { fromCents, toCents } from '@hotelos/hotel-contracts';

/**
 * Dış muhasebe aktarımının saf kuralları (modül 96): partiye giren fişler, mutabakat, hedef kod.
 */

/**
 * Partiye giren fişler. Girdi: kesim gününe kadar **henüz aktarılmamış** fişler (`reversalId`: fişin ters fişi).
 * İptal edilen fiş ve ters fişi ikisi de girdideyse dosyaya girmez (birbirini götürür, karşı programa gürültü olur);
 * `skipped` olarak döner — parti onları "işlendi" diye kaydeder, bir daha bakılmaz. Biri daha önce gittiyse diğeri
 * gider (düzeltme ters kayıtla).
 *
 * @template {{ id: string, status: string, reversalOfId: string | null, reversalId: string | null }} T
 * @param {T[]} entries
 * @returns {{ entries: T[], skipped: T[] }}
 */
export function exportableEntries(entries) {
  const pending = new Set(entries.map((row) => row.id));
  const cancelled = new Set(
    entries.filter((row) => row.status === 'VOIDED' && row.reversalId && pending.has(row.reversalId)).flatMap((row) => [row.id, row.reversalId]),
  );
  return { entries: entries.filter((row) => !cancelled.has(row.id)), skipped: entries.filter((row) => cancelled.has(row.id)) };
}

/**
 * Mutabakat: satırların borcu = alacağı = fişlerin kayıtlı toplamı (kuruşla, yuvarlamasız).
 * @param {Array<{ total: string | number, lines: Array<{ debit: string | number, credit: string | number }> }>} entries
 */
export function reconcileEntries(entries) {
  let debit = 0n;
  let credit = 0n;
  let source = 0n;
  for (const entry of entries) {
    source += toCents(entry.total);
    for (const line of entry.lines) {
      debit += toCents(line.debit);
      credit += toCents(line.credit);
    }
  }
  return { ok: debit === credit && debit === source, debit: fromCents(debit), credit: fromCents(credit), source: fromCents(source) };
}

/**
 * Satırın hedef programdaki hesap kodu: cari eşlemesi (cari alt hesabı) önce, sonra hesap eşlemesi, yoksa kendi kodu
 * (Tek Düzen kodları ortak).
 * @param {{ accountId: string, accountCode: string, ledgerAccountId: string | null }} line
 * @param {Map<string, string>} accountMap genel muhasebe hesabı → hedef kod
 * @param {Map<string, string>} ledgerMap cari → hedef kod
 */
export function targetCodeOf(line, accountMap, ledgerMap) {
  return (line.ledgerAccountId && ledgerMap.get(line.ledgerAccountId)) || accountMap.get(line.accountId) || line.accountCode;
}
