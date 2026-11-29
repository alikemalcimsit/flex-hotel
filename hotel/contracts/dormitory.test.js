import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  API_SCOPES,
  DORM_MAX_INSTALLMENTS,
  PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  PUBLIC_API_ROUTES,
  VERTICAL_MANIFESTS,
  HOTEL_VERTICALS,
  addMonthsClamped,
  allocateInstallments,
  bedLabels,
  bedNumber,
  buildInstallmentPlan,
  dormAccessScanSchema,
  dormEnrollmentCreateSchema,
  dormLeaveCreateSchema,
  dormMealCopyWeekSchema,
  dormMealUpsertSchema,
  dormStudentCreateSchema,
  dormTermCreateSchema,
  enrollmentState,
  installmentHeadline,
  isLateEntry,
  latestCurfewAt,
  mondayOf,
  nextAccessDirection,
  nightsBetween,
  normalizeCardUid,
  proRataFee,
  publicDormAccessSchema,
  roomAcceptsGender,
  rollCallStatus,
  verticalManifest,
  weekDays,
} from './index.js';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('yurt (modül 65) — saf kurallar', () => {
  describe('ay ekleme ve gece sayısı', () => {
    it('ayın günü hedef ayda yoksa ayın son günü; yıl geçişi', () => {
      assert.equal(addMonthsClamped('2026-01-31', 1), '2026-02-28');
      assert.equal(addMonthsClamped('2028-01-31', 1), '2028-02-29');
      assert.equal(addMonthsClamped('2026-11-15', 2), '2027-01-15');
      assert.equal(addMonthsClamped('2026-09-30', 0), '2026-09-30');
      assert.equal(addMonthsClamped('2026-03-31', -1), '2026-02-28');
    });
    it('gece sayısı', () => {
      assert.equal(nightsBetween('2026-09-14', '2027-01-30'), 138);
      assert.equal(nightsBetween('2026-10-24', '2026-10-26'), 2);
    });
  });

  describe('taksit planı', () => {
    it('eşit bölünür, kuruş artığı ilk taksite; vadeler aylık', () => {
      const plan = buildInstallmentPlan({ total: '10000.00', count: 3, firstDueDate: '2026-09-15', intervalMonths: 1 });
      assert.deepEqual(plan, [
        { seq: 1, dueDate: '2026-09-15', amount: '3333.34' },
        { seq: 2, dueDate: '2026-10-15', amount: '3333.33' },
        { seq: 3, dueDate: '2026-11-15', amount: '3333.33' },
      ]);
      const sum = plan.reduce((total, row) => total + Math.round(Number(row.amount) * 100), 0);
      assert.equal(sum, 1_000_000);
    });

    it('ayın sonu: 31 Ocak + 1 ay = Şubat son günü', () => {
      const plan = buildInstallmentPlan({ total: '400', count: 2, firstDueDate: '2027-01-31', intervalMonths: 1 });
      assert.deepEqual(plan.map((row) => row.dueDate), ['2027-01-31', '2027-02-28']);
    });

    it('vadesi bugünden önce kalan taksitler bugüne alınıp birleşir (dönem ortasında kayıt)', () => {
      const plan = buildInstallmentPlan({ total: '4000', count: 4, firstDueDate: '2026-09-15', intervalMonths: 1, today: '2026-10-20' });
      assert.deepEqual(plan, [
        { seq: 1, dueDate: '2026-10-20', amount: '2000.00' },
        { seq: 2, dueDate: '2026-11-15', amount: '1000.00' },
        { seq: 3, dueDate: '2026-12-15', amount: '1000.00' },
      ]);
    });

    it('sıfır tutar (tam burs) tek satır, taksit sayısı sınırlanır', () => {
      assert.deepEqual(buildInstallmentPlan({ total: '0', count: 1, firstDueDate: '2026-09-15' }), [{ seq: 1, dueDate: '2026-09-15', amount: '0.00' }]);
      assert.equal(buildInstallmentPlan({ total: '1200', count: 99, firstDueDate: '2026-09-15' }).length, DORM_MAX_INSTALLMENTS);
    });
  });

  describe('ödemelerin taksitlere dağılımı', () => {
    const plan = [
      { seq: 1, dueDate: '2026-09-15', amount: '3000.00' },
      { seq: 2, dueDate: '2026-10-15', amount: '3000.00' },
      { seq: 3, dueDate: '2026-11-15', amount: '3000.00' },
    ];

    it('en eski vade önce kapanır; gecikmiş, bugün, kısmen ve gelecek ayrılır', () => {
      const result = allocateInstallments(plan, '4500', '2026-10-15');
      assert.deepEqual(result.rows.map((row) => [row.status, row.paid, row.remaining]), [
        ['PAID', '3000.00', '0.00'],
        ['DUE', '1500.00', '1500.00'],
        ['UPCOMING', '0.00', '3000.00'],
      ]);
      assert.equal(result.dueNow, '1500.00');
      assert.equal(result.overdue, '0.00');
      assert.deepEqual(result.nextDue, { seq: 2, dueDate: '2026-10-15', remaining: '1500.00' });
      assert.equal(installmentHeadline(result), 'DUE');
    });

    it('vadesi geçmiş ve eksik → gecikmiş, ilk gecikme günü', () => {
      const result = allocateInstallments(plan, '1000', '2026-10-20');
      assert.deepEqual(result.rows.map((row) => row.status), ['OVERDUE', 'OVERDUE', 'UPCOMING']);
      assert.equal(result.overdue, '5000.00');
      assert.equal(result.overdueSince, '2026-09-15');
      assert.equal(installmentHeadline(result), 'OVERDUE');
    });

    it('gelecekteki taksite kısmi ödeme → kısmen', () => {
      const result = allocateInstallments(plan, '7000', '2026-10-20');
      assert.deepEqual(result.rows.map((row) => row.status), ['PAID', 'PAID', 'PARTIAL']);
      assert.equal(installmentHeadline(result), 'PARTIAL');
    });

    it('fazla ödeme alacak olarak kalır; eksi toplam (iade) sıfır sayılır', () => {
      const over = allocateInstallments(plan, '9500.50', '2026-12-01');
      assert.equal(over.credit, '500.50');
      assert.equal(over.paid, '9000.00');
      assert.equal(installmentHeadline(over), 'PAID');
      const refunded = allocateInstallments(plan, '-200', '2026-09-01');
      assert.equal(refunded.paid, '0.00');
      assert.deepEqual(refunded.rows.map((row) => row.status), ['UPCOMING', 'UPCOMING', 'UPCOMING']);
    });
  });

  describe('dönem ortasında kayıt', () => {
    it('kalan gecelere düşen ücret ve önerilen indirim', () => {
      const result = proRataFee({ fee: '30000', termStart: '2026-09-14', termEnd: '2027-01-30', from: '2026-11-01' });
      assert.equal(result.totalNights, 138);
      assert.equal(result.nights, 90);
      assert.equal(result.suggested, '19565.22');
      assert.equal(result.discount, '10434.78');
    });
    it('dönem başlamadıysa indirim yok', () => {
      const result = proRataFee({ fee: '30000', termStart: '2026-09-14', termEnd: '2027-01-30', from: '2026-09-01' });
      assert.equal(result.discount, '0.00');
      assert.equal(result.nights, 138);
    });
  });

  describe('yatak, cinsiyet, kart', () => {
    it('yatak harfleri ve numarası', () => {
      assert.deepEqual(bedLabels(4), ['A', 'B', 'C', 'D']);
      assert.deepEqual(bedLabels(2, 3), ['D', 'E']);
      assert.equal(bedNumber('101', 'A'), '101-A');
    });
    it('kız / erkek odaya yalnız aynı cinsiyet; karma herkese; cinsiyetsiz öğrenci yalnız karmaya', () => {
      assert.equal(roomAcceptsGender('FEMALE', 'FEMALE'), true);
      assert.equal(roomAcceptsGender('FEMALE', 'MALE'), false);
      assert.equal(roomAcceptsGender('MIXED', 'MALE'), true);
      assert.equal(roomAcceptsGender('MALE', null), false);
      assert.equal(roomAcceptsGender('MIXED', null), true);
    });
    it('kart numarası: ayraçlar atılır, büyük harf; biçim dışı null', () => {
      assert.equal(normalizeCardUid('04:a2:3b:1c'), '04A23B1C');
      assert.equal(normalizeCardUid(' 04 A2-3B '), '04A23B');
      assert.equal(normalizeCardUid('12'), null);
      assert.equal(normalizeCardUid('kart#1'), null);
      assert.equal(normalizeCardUid(null), null);
    });
    it('yön: içerideyse çıkış, değilse giriş', () => {
      assert.equal(nextAccessDirection('IN'), 'OUT');
      assert.equal(nextAccessDirection('OUT'), 'IN');
      assert.equal(nextAccessDirection('UNKNOWN'), 'IN');
    });
    it('kayıt durumu rezervasyondan', () => {
      assert.equal(enrollmentState('CONFIRMED'), 'UPCOMING');
      assert.equal(enrollmentState('CHECKED_IN'), 'IN_HOUSE');
      assert.equal(enrollmentState('CHECKED_OUT'), 'ENDED');
      assert.equal(enrollmentState('NO_SHOW'), 'CANCELLED');
    });
  });

  describe('giriş saati sınırı', () => {
    const tz = 'Europe/Istanbul';
    it('en son sınır anı: sınırdan önce dünün sınırı, sonra bugünün', () => {
      assert.equal(latestCurfewAt(new Date('2026-11-27T19:59:00Z'), '23:00', tz).toISOString(), '2026-11-26T20:00:00.000Z');
      assert.equal(latestCurfewAt(new Date('2026-11-27T20:00:00Z'), '23:00', tz).toISOString(), '2026-11-27T20:00:00.000Z');
      assert.equal(latestCurfewAt(new Date('2026-11-27T21:10:00Z'), '00:30', tz).toISOString(), '2026-11-26T21:30:00.000Z');
    });
    it('geç giriş: sınırdan sabah 06:00\'ya kadar; hoşgörü dakikası', () => {
      const settings = { curfewTime: '23:00', lateGraceMinutes: 0 };
      assert.equal(isLateEntry(new Date('2026-11-27T19:30:00Z'), settings, tz), false); // 22:30
      assert.equal(isLateEntry(new Date('2026-11-27T20:30:00Z'), settings, tz), true); // 23:30
      assert.equal(isLateEntry(new Date('2026-11-28T01:00:00Z'), settings, tz), true); // 04:00
      assert.equal(isLateEntry(new Date('2026-11-28T04:00:00Z'), settings, tz), false); // 07:00
      assert.equal(isLateEntry(new Date('2026-11-27T20:10:00Z'), { curfewTime: '23:00', lateGraceMinutes: 15 }, tz), false);
    });
    it('gece yarısından sonraki sınır (00:30) ve yaz saati olan bölge', () => {
      assert.equal(isLateEntry(new Date('2026-11-27T21:20:00Z'), { curfewTime: '00:30' }, tz), false); // 00:20
      assert.equal(isLateEntry(new Date('2026-11-27T21:40:00Z'), { curfewTime: '00:30' }, tz), true); // 00:40
      // Berlin, yaz saatine geçiş gecesi (29 Mart 2026): 23:00 yerel = 22:00Z.
      assert.equal(latestCurfewAt(new Date('2026-03-29T10:00:00Z'), '23:00', 'Europe/Berlin').toISOString(), '2026-03-28T22:00:00.000Z');
    });
    it('yoklama durumu', () => {
      assert.equal(rollCallStatus({ presence: 'IN' }, false), 'IN');
      assert.equal(rollCallStatus({ presence: 'OUT' }, true), 'ON_LEAVE');
      assert.equal(rollCallStatus({ presence: 'UNKNOWN' }, false), 'MISSING');
    });
  });

  describe('hafta', () => {
    it('pazartesi ve yedi gün', () => {
      assert.equal(mondayOf('2026-11-26'), '2026-11-23');
      assert.equal(mondayOf('2026-11-23'), '2026-11-23');
      assert.equal(mondayOf('2026-11-29'), '2026-11-23');
      assert.deepEqual(weekDays('2026-11-23'), ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']);
    });
  });
});

describe('yurt (modül 65) — şemalar', () => {
  const guardian = { name: 'Ayşe Yılmaz', relation: 'MOTHER', phone: '+90 532 111 22 33' };
  const student = { guest: { firstName: 'Elif', lastName: 'Yılmaz', phone: '+90 555 000 11 22' }, gender: 'FEMALE', school: 'Ankara Üniversitesi', guardians: [guardian] };

  it('öğrenci: misafir kartı ya da yeni bilgi (ikisi değil); cinsiyet zorunlu; ilk veli ilk aranacak', () => {
    const parsed = dormStudentCreateSchema.parse(student);
    assert.equal(parsed.guardians[0].isPrimary, true);
    assert.equal(dormStudentCreateSchema.safeParse({ ...student, guestId: uuid(1) }).success, false);
    assert.equal(dormStudentCreateSchema.safeParse({ ...student, guest: undefined }).success, false);
    assert.equal(dormStudentCreateSchema.safeParse({ ...student, gender: undefined }).success, false);
    assert.equal(dormStudentCreateSchema.safeParse({ ...student, guardians: [] }).success, false);
    const twoPrimary = dormStudentCreateSchema.safeParse({ ...student, guardians: [{ ...guardian, isPrimary: true }, { ...guardian, isPrimary: true }] });
    assert.equal(twoPrimary.success, false);
    assert.equal(dormStudentCreateSchema.safeParse({ ...student, cardUid: 'x' }).success, false);
    assert.equal(dormStudentCreateSchema.parse({ ...student, cardUid: '04:a2:3b:1c' }).cardUid, '04A23B1C');
  });

  it('dönem: bitiş > başlangıç, ilk taksit dönem içinde, aynı tip iki kez yok', () => {
    const term = { name: '2026-2027 Güz', startDate: '2026-09-14', endDate: '2027-01-30', firstDueDate: '2026-09-15', fees: [{ roomTypeId: uuid(1), amount: '30000' }] };
    assert.equal(dormTermCreateSchema.safeParse(term).success, true);
    assert.equal(dormTermCreateSchema.safeParse({ ...term, endDate: '2026-09-01' }).success, false);
    assert.equal(dormTermCreateSchema.safeParse({ ...term, firstDueDate: '2027-02-01' }).success, false);
    assert.equal(dormTermCreateSchema.safeParse({ ...term, fees: [term.fees[0], term.fees[0]] }).success, false);
    assert.equal(dormTermCreateSchema.safeParse({ ...term, endDate: '2027-12-31' }).success, false, '366 geceden uzun');
  });

  it('kayıt: indirim gerekçesiz olmaz', () => {
    const input = { requestId: uuid(1), studentId: uuid(2), termId: uuid(3), bedId: uuid(4) };
    assert.equal(dormEnrollmentCreateSchema.parse(input).discountAmount, '0');
    assert.equal(dormEnrollmentCreateSchema.safeParse({ ...input, discountAmount: '1000' }).success, false);
    assert.equal(dormEnrollmentCreateSchema.safeParse({ ...input, discountAmount: '1000', discountReason: 'Kardeş indirimi' }).success, true);
  });

  it('kapı: kart ya da öğrenci (biri)', () => {
    assert.equal(dormAccessScanSchema.safeParse({ cardUid: '04A23B1C' }).success, true);
    assert.equal(dormAccessScanSchema.safeParse({ studentId: uuid(1), direction: 'OUT' }).success, true);
    assert.equal(dormAccessScanSchema.safeParse({}).success, false);
    assert.equal(dormAccessScanSchema.safeParse({ cardUid: '04A23B1C', studentId: uuid(1) }).success, false);
    assert.equal(publicDormAccessSchema.parse({ cardUid: '04 a2 3b 1c' }).cardUid, '04A23B1C');
  });

  it('izin: dönüş çıkıştan sonra, en fazla 30 gün', () => {
    const leave = { studentId: uuid(1), startsAt: '2026-11-27T18:00', endsAt: '2026-11-29T20:00', reason: 'Hafta sonu aile ziyareti' };
    assert.equal(dormLeaveCreateSchema.safeParse(leave).success, true);
    assert.equal(dormLeaveCreateSchema.safeParse({ ...leave, endsAt: '2026-11-27T17:00' }).success, false);
    assert.equal(dormLeaveCreateSchema.safeParse({ ...leave, endsAt: '2027-01-10T17:00' }).success, false);
  });

  it('yemek: en fazla 12 kalem; hafta kopyası pazartesiden pazartesiye', () => {
    assert.equal(dormMealUpsertSchema.safeParse({ date: '2026-11-23', meal: 'DINNER', items: Array(13).fill('Pilav') }).success, false);
    assert.equal(dormMealUpsertSchema.parse({ date: '2026-11-23', meal: 'DINNER', items: [], calories: '' }).calories, undefined);
    assert.equal(dormMealCopyWeekSchema.safeParse({ fromWeekStart: '2026-11-16', toWeekStart: '2026-11-23' }).success, true);
    assert.equal(dormMealCopyWeekSchema.safeParse({ fromWeekStart: '2026-11-17', toWeekStart: '2026-11-23' }).success, false);
    assert.equal(dormMealCopyWeekSchema.safeParse({ fromWeekStart: '2026-11-23', toWeekStart: '2026-11-23' }).success, false);
  });
});

describe('yurt (modül 65) — katalog', () => {
  it('izinler etiketli ve bir grupta', () => {
    const dorm = Object.values(PERMISSIONS).filter((value) => value.startsWith('dormitory.'));
    assert.equal(dorm.length, 5);
    const grouped = new Set(PERMISSION_GROUPS.flatMap((group) => group.permissions));
    for (const permission of dorm) {
      assert.ok(PERMISSION_LABELS[permission], permission);
      assert.ok(grouped.has(permission), permission);
    }
  });

  it('turnike ucu açık API tablosunda, kapsamı tanımlı', () => {
    const route = PUBLIC_API_ROUTES.find((row) => row.id === 'scanDormAccess');
    assert.ok(route);
    assert.ok(API_SCOPES.includes(route.scope));
  });

  it('her türün bildirgesi var; bilinmeyen tür otel sayılır', () => {
    for (const vertical of HOTEL_VERTICALS) assert.ok(VERTICAL_MANIFESTS[vertical], vertical);
    assert.equal(verticalManifest(null).unit, 'Oda');
    assert.equal(verticalManifest('DORMITORY').navLabels['/odalar'], 'Yataklar');
    assert.equal(verticalManifest('NOPE').unit, 'Oda');
  });
});
