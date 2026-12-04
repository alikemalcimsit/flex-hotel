/**
 * Muhasebe dönem sonunun varsayılanı: takvim günü ile iş gününden geç olanı. Gün kapanışı gece yarısından önce
 * yapılırsa iş günü yarına geçer ve yeni fişler o güne yazılır; takvim gününde biten dönem onları göstermezdi.
 * @param {string} today takvim günü (YYYY-MM-DD)
 * @param {string | undefined} businessDate iş günü (YYYY-MM-DD)
 * @returns {string}
 */
export function ledgerPeriodEnd(today, businessDate) {
  return businessDate && businessDate > today ? businessDate : today;
}
