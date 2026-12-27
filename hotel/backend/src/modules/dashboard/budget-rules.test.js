import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareMetrics, dayTargets, plannedRevpar } from './budget-rules.js';
import { channelNotices } from './closed-sales-rules.js';

const months = (values) => Array.from({ length: 12 }, (_, index) => values[index + 1] ?? null);
const text = (targets) => Object.fromEntries(Object.entries(targets).map(([key, value]) => [key, value === null ? null : String(value)]));

describe('bütçe kartı kuralları', () => {
  const plans = new Map([['OCCUPANCY', months({ 2: '60' })], ['ADR', months({ 2: '2000' })], ['ROOM_REVENUE', months({ 2: '1400000' })], ['GUESTS', months({ 2: '2800' })]]);

  it('günün hedefi: oranlar aynen, toplamlar ayın gün sayısına bölünür', () => {
    assert.deepEqual(text(dayTargets(plans, '2027-02-10', 40)), { OCCUPANCY: '60', ADR: '2000', REVPAR: '1200', ROOM_REVENUE: '50000', GUESTS: '100' });
    assert.equal(String(dayTargets(plans, '2028-02-10', 40).GUESTS.toFixed(2)), '96.55', 'artık yılda şubat 29 gün');
    assert.deepEqual(text(dayTargets(plans, '2027-03-01', 40)), { OCCUPANCY: null, ADR: null, REVPAR: null, ROOM_REVENUE: null, GUESTS: null }, 'planlanmamış ay');
    assert.equal(dayTargets(null, '2027-02-10', 40).ADR, null, 'o yılın bütçesi yok');
  });

  it('RevPAR hedefi: doluluk × ADR; biri yoksa gelir hedefinden, ikisi de yoksa boş', () => {
    assert.equal(String(plannedRevpar({ occupancy: 50, adr: '1000', revenue: null, sellable: 10 })), '500');
    assert.equal(String(plannedRevpar({ occupancy: null, adr: '1000', revenue: '9000', sellable: 10 })), '900');
    assert.equal(plannedRevpar({ occupancy: null, adr: null, revenue: '9000', sellable: 0 }), null);
  });

  it('karşılaştırma: yüzdede puan farkı, kişide tam sayı, hedefsizde fark yok', () => {
    const rows = compareMetrics({ OCCUPANCY: 60, ADR: '2000', REVPAR: null, ROOM_REVENUE: '50000', GUESTS: '96.55' }, { OCCUPANCY: 72.5, ADR: '1900', REVPAR: '1377.5', ROOM_REVENUE: '55100', GUESTS: 90 });
    assert.deepEqual(rows.map((row) => [row.key, row.plan, row.actual, row.difference, row.differencePct, row.tone]), [
      ['OCCUPANCY', 60, 72.5, '12.5', null, 'GOOD'],
      ['ADR', '2000.00', '1900.00', '-100.00', -5, 'BAD'],
      ['REVPAR', null, '1377.50', null, null, 'NEUTRAL'],
      ['ROOM_REVENUE', '50000.00', '55100.00', '5100.00', 10.2, 'GOOD'],
      ['GUESTS', 97, 90, '-7', -7.2, 'BAD'],
    ]);
  });
});

describe('satışa kapalı günler: kanal uyarısı', () => {
  const channel = (name, stopSales = [], roomTypeIds = ['std', 'dlx']) => ({ id: name, name, roomTypeIds, stopSales });
  const closed = (startDate, endDate, roomTypeIds = []) => ({ startDate, endDate, roomTypeIds });
  const notices = (channels) => channelNotices(channels, '2027-01-01', '2027-01-10').map((row) => [row.kind, row.channelName, row.from, row.to]);

  it('hepsi kapalı ve tek kanal kalan günler ardışık aralıkta', () => {
    assert.deepEqual(notices([channel('A', [closed('2026-12-30', '2027-01-04')]), channel('B', [closed('2027-01-03', '2027-01-04')])]), [
      ['SINGLE_CHANNEL', 'B', '2027-01-01', '2027-01-02'],
      ['ALL_CLOSED', null, '2027-01-03', '2027-01-04'],
    ]);
  });

  it('kanal yalnız bütün tipleri kapanınca kapalı sayılır; tek kanallı otelde açık kanal haber değil', () => {
    assert.deepEqual(notices([channel('A', [closed('2027-01-05', '2027-01-05', ['std'])]), channel('B')]), []);
    assert.deepEqual(notices([channel('A', [closed('2027-01-05', '2027-01-06', ['std']), closed('2027-01-06', '2027-01-07', ['dlx'])]), channel('B')]), [['SINGLE_CHANNEL', 'B', '2027-01-06', '2027-01-06']]);
    assert.deepEqual(notices([channel('A')]), []);
    assert.deepEqual(notices([channel('A', [closed('2027-01-10', '2027-02-01')])]), [['ALL_CLOSED', null, '2027-01-10', '2027-01-10']]);
    assert.deepEqual(notices([]), []);
  });
});
