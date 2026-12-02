import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { apartmentMeterCharge, leaseCreateSchema, leaseEndDate, leasePeriods, periodAmount, periodIsDue, rentNights } from './apartment.js';

describe('kira dönemleri ve geceler', () => {
  it('dönemler takvim ayı ∩ sözleşme', () => {
    const periods = leasePeriods('2026-12-15', '2027-03-10');
    assert.deepEqual(periods.map((row) => [row.period, row.from, row.to, row.days, row.monthDays]), [
      ['2026-12', '2026-12-15', '2027-01-01', 17, 31],
      ['2027-01', '2027-01-01', '2027-02-01', 31, 31],
      ['2027-02', '2027-02-01', '2027-03-01', 28, 28],
      ['2027-03', '2027-03-01', '2027-03-10', 9, 31],
    ]);
  });

  it('tam ay = aylık kira, kısmi ay orantılı; geceler toplamı dönem tutarı (kuruş farkı son gecede)', () => {
    assert.equal(periodAmount('15000.00', { days: 17, monthDays: 31 }), '8225.81');
    const { nights, total } = rentNights({ startDate: '2026-12-15', endDate: '2027-03-10', monthlyRent: '15000' });
    const sum = (from, to) => nights.filter((night) => night.date >= from && night.date < to).reduce((acc, night) => acc + Math.round(Number(night.amount) * 100), 0) / 100;
    assert.equal(sum('2027-01-01', '2027-02-01'), 15000);
    assert.equal(sum('2027-02-01', '2027-03-01'), 15000);
    assert.equal(sum('2026-12-15', '2027-01-01'), 8225.81);
    assert.equal(nights.length, 85);
    assert.equal(total, (8225.81 + 15000 + 15000 + 4354.84).toFixed(2));
  });

  it('dönem bitince (iş günü ≥ dönem sonu) ya da çıkışta döngü', () => {
    assert.equal(periodIsDue({ to: '2027-01-01' }, '2026-12-31', false), false);
    assert.equal(periodIsDue({ to: '2027-01-01' }, '2027-01-01', false), true);
    assert.equal(periodIsDue({ to: '2027-03-10' }, '2027-03-05', true), true);
  });
});

describe('sayaç ve sözleşme şeması', () => {
  it('tüketim × birim fiyat; geri giden değer ve olağan dışı tüketim', () => {
    assert.deepEqual(apartmentMeterCharge({ value: '12345.50', previousValue: '12100.00', unitPrice: '3.2000', kind: 'ELECTRICITY' }), { consumption: '245.50', amount: '785.60', problem: null });
    assert.match(apartmentMeterCharge({ value: '10', previousValue: '20', unitPrice: '1', kind: 'WATER' }).problem, /küçük/);
    assert.equal(apartmentMeterCharge({ value: '5', previousValue: '99', meterReplaced: true, unitPrice: '45', kind: 'WATER' }).amount, '225.00');
  });

  it('en çok 12 ay; süre ya da bitiş gerekli', () => {
    const base = { requestId: '7c1f3a52-9d0e-4f6b-8a21-3e5d7c9b1a40', unitId: '7c1f3a52-9d0e-4f6b-8a21-3e5d7c9b1a41', guestId: '7c1f3a52-9d0e-4f6b-8a21-3e5d7c9b1a42', startDate: '2026-12-15', monthlyRent: '15000' };
    assert.equal(leaseCreateSchema.safeParse(base).success, false);
    assert.equal(leaseCreateSchema.safeParse({ ...base, months: 13 }).success, false);
    const parsed = leaseCreateSchema.parse({ ...base, months: 12 });
    assert.equal(leaseEndDate(parsed), '2027-12-15');
  });
});
