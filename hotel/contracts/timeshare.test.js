import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  TIMESHARE_DEFAULT_SETTINGS,
  defaultWeekSeasons,
  timeshareDuesAmount,
  timeshareDuesPeriodLabel,
  timeshareDuesPeriods,
  timeshareDuesUnpaid,
  timeshareFirstWeekStart,
  timeshareOwnerShare,
  timesharePointsAvailable,
  timesharePointsCost,
  timesharePointsExpiry,
  timesharePointsRefundable,
  timesharePointsSpendPlan,
  timeshareSeasonOf,
  timeshareShareCreateSchema,
  timeshareSwapCreateSchema,
  timeshareWeekDates,
  timeshareWeekOf,
  timeshareWeeksInYear,
} from './timeshare.js';

const SATURDAY = 6;

describe('devremülk haftası (giriş günü: cumartesi)', () => {
  it('1. hafta yılın ilk cumartesisi; N. hafta 7 × (N − 1) gün sonra', () => {
    assert.equal(timeshareFirstWeekStart(2027, SATURDAY), '2027-01-02');
    assert.deepEqual(timeshareWeekDates(2027, 1, SATURDAY), { checkIn: '2027-01-02', checkOut: '2027-01-09' });
    assert.deepEqual(timeshareWeekDates(2027, 27, SATURDAY), { checkIn: '2027-07-03', checkOut: '2027-07-10' });
    // 1 Ocak cumartesiyse 1. hafta 1 Ocak'ta başlar.
    assert.equal(timeshareFirstWeekStart(2028, SATURDAY), '2028-01-01');
  });

  it('53 haftalık yıl: giriş günü yılda 53 kez geçer', () => {
    assert.equal(timeshareWeeksInYear(2027, SATURDAY), 52);
    assert.equal(timeshareWeeksInYear(2028, SATURDAY), 53); // artık yıl, 1 Ocak cumartesi
    assert.equal(timeshareWeeksInYear(2022, SATURDAY), 53);
    assert.deepEqual(timeshareWeekDates(2028, 53, SATURDAY), { checkIn: '2028-12-30', checkOut: '2029-01-06' });
    assert.equal(timeshareWeekDates(2027, 53, SATURDAY), null);
    assert.equal(timeshareWeekDates(2027, 0, SATURDAY), null);
  });

  it('günün haftası; ilk cumartesiden önceki ocak günleri önceki yılın son haftası', () => {
    assert.deepEqual(timeshareWeekOf('2027-07-03', SATURDAY), { year: 2027, week: 27 });
    assert.deepEqual(timeshareWeekOf('2027-07-09', SATURDAY), { year: 2027, week: 27 });
    assert.deepEqual(timeshareWeekOf('2027-01-01', SATURDAY), { year: 2026, week: 52 });
    assert.deepEqual(timeshareWeekOf('2029-01-05', SATURDAY), { year: 2028, week: 53 });
  });

  it('başka giriş günü (pazar)', () => {
    assert.equal(timeshareFirstWeekStart(2027, 0), '2027-01-03');
    assert.deepEqual(timeshareWeekDates(2027, 2, 0), { checkIn: '2027-01-10', checkOut: '2027-01-17' });
  });

  it('varsayılan sezon takvimi', () => {
    const seasons = defaultWeekSeasons();
    assert.equal(seasons.length, 53);
    assert.equal(seasons[26], 'RED');
    assert.equal(seasons[14], 'WHITE');
    assert.equal(seasons[0], 'BLUE');
    assert.equal(timeshareSeasonOf('2027-07-05', TIMESHARE_DEFAULT_SETTINGS), 'RED');
  });
});

describe('puan', () => {
  const settings = { ...TIMESHARE_DEFAULT_SETTINGS, pointsChart: { 'tip-1': { RED: 300, WHITE: 200, BLUE: 100 } } };

  it('her gece gecenin sezonuyla', () => {
    // 2027 hafta 22 (Beyaz) son iki gecesi + hafta 23 (Kırmızı) ilk gecesi.
    const week23 = timeshareWeekDates(2027, 23, SATURDAY).checkIn;
    const cost = timesharePointsCost({ checkIn: '2027-06-03', checkOut: '2027-06-06', roomTypeId: 'tip-1', settings });
    assert.equal(week23, '2027-06-05');
    assert.deepEqual(cost.nights.map((night) => night.season), ['WHITE', 'WHITE', 'RED']);
    assert.equal(cost.total, 700);
    assert.equal(cost.problem, null);
    assert.match(timesharePointsCost({ checkIn: '2027-06-03', checkOut: '2027-06-04', roomTypeId: 'yok', settings }).problem, /puan/);
  });

  it('harcama en eski geçerli kovadan; süresi dolan kova kullanılmaz', () => {
    assert.equal(timesharePointsExpiry(2026, 2), '2027-12-31');
    const buckets = [{ year: 2027, balance: 1000 }, { year: 2026, balance: 300 }, { year: 2025, balance: 500 }];
    assert.deepEqual(timesharePointsSpendPlan(buckets, 700, '2027-03-01', 2), [{ year: 2026, points: 300 }, { year: 2027, points: 400 }]);
    assert.equal(timesharePointsSpendPlan(buckets, 1400, '2027-03-01', 2), null);
    assert.equal(timesharePointsAvailable(buckets, '2027-03-01', 2), 1300);
    assert.equal(timesharePointsAvailable(buckets, '2027-03-01', 3), 1800);
  });

  it('iade: girişe en az N gün varsa', () => {
    assert.equal(timesharePointsRefundable({ checkIn: '2027-06-20', today: '2027-06-06', minDays: 14 }), true);
    assert.equal(timesharePointsRefundable({ checkIn: '2027-06-20', today: '2027-06-07', minDays: 14 }), false);
  });
});

describe('kiralama payı ve aidat', () => {
  it('malikin payı', () => {
    assert.equal(timeshareOwnerShare('42000.00', '50'), '21000.00');
    assert.equal(timeshareOwnerShare('1000.01', '33.33'), '333.30');
  });

  it('dönemler ve bölünmüş tutar (kuruş farkı son dönemde)', () => {
    assert.deepEqual(timeshareDuesPeriods(2027, 'YEARLY'), ['2027']);
    assert.deepEqual(timeshareDuesPeriods(2027, 'QUARTERLY'), ['2027-Q1', '2027-Q2', '2027-Q3', '2027-Q4']);
    assert.equal(timeshareDuesAmount('18000', '2027'), '18000.00');
    assert.equal(timeshareDuesAmount('1000', '2027-Q1'), '250.00');
    assert.equal(timeshareDuesAmount('100.01', '2027-H1'), '50.00');
    assert.equal(timeshareDuesAmount('100.01', '2027-H2'), '50.01');
    assert.equal(timeshareDuesPeriodLabel('2027-Q3'), '2027 3. çeyrek');
  });

  it('ödenmemiş kısım: cari bakiyesi en yeni aidattan geriye', () => {
    const rows = [
      { id: 'a', amount: '1000.00', dueDate: '2026-03-31' },
      { id: 'b', amount: '1200.00', dueDate: '2027-03-31' },
    ];
    assert.deepEqual([...timeshareDuesUnpaid(rows, '1500.00')], [['b', '1200.00'], ['a', '300.00']]);
    assert.deepEqual([...timeshareDuesUnpaid(rows, '0')], [['b', '0.00'], ['a', '0.00']]);
    assert.deepEqual([...timeshareDuesUnpaid(rows, '-50')], [['b', '0.00'], ['a', '0.00']]);
  });
});

describe('şemalar', () => {
  const id = '6f1c2b8e-1d2a-4c3b-9a8e-0b1c2d3e4f5a';
  it('hisse: bitiş yılı başlangıçtan önce olamaz', () => {
    assert.equal(timeshareShareCreateSchema.safeParse({ requestId: id, ownerId: id, roomId: id, weekNumber: 27, season: 'RED', startYear: 2027, endYear: 2026 }).success, false);
    assert.equal(timeshareShareCreateSchema.safeParse({ requestId: id, ownerId: id, roomId: id, weekNumber: 54, season: 'RED', startYear: 2027 }).success, false);
    assert.equal(timeshareShareCreateSchema.safeParse({ requestId: id, ownerId: id, roomId: id, weekNumber: 27, season: 'RED', startYear: 2027 }).success, true);
  });
  it('takas: türüne göre karşı taraf', () => {
    assert.equal(timeshareSwapCreateSchema.safeParse({ requestId: id, usageId: id, kind: 'OWNER' }).success, false);
    assert.equal(timeshareSwapCreateSchema.safeParse({ requestId: id, usageId: id, kind: 'HOTEL', targetRoomId: id, targetWeek: 30 }).success, true);
  });
});
