/**
 * Otelin işlem günü: takvim günü ile iş gününden geç olanı. Gün kapanışı gece yarısından önce yapılırsa iş günü
 * yarına geçer: yeni rezervasyon dünden açılamaz, yeni fişler o güne yazılır. Varsayılan tarihler bunu kullanır.
 * @param {string} today takvim günü (YYYY-MM-DD)
 * @param {string | undefined} businessDate iş günü (YYYY-MM-DD)
 * @returns {string}
 */
export function operationalDay(today, businessDate) {
  return businessDate && businessDate > today ? businessDate : today;
}
