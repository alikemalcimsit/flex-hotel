import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { accountingWorkerManifest, createAccountingWorker } from './index.js';

/**
 * Muhasebe aktörünün karar mantığı: hangi olayda hangi servis işi, hangi haberlerin muhasebe etkisi yok, sonucun
 * okunur izi, iş kuralı hatası ve kapalıyken manuel görev. Veritabanı yok — servis sahte, davranış gerçek. Hesap
 * seçimi ve tutarlar serviste (entegrasyon testleri).
 */

const HOTEL = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
const REVERSAL = '33333333-3333-4333-8333-333333333333';

function makeHarness({ service = {}, isEnabled = async () => true } = {}) {
  const calls = { manualTasks: [], activity: [], service: [] };
  const record = (name, result) =>
    async (...args) => {
      calls.service.push({ name, args });
      return typeof result === 'function' ? result(...args) : result;
    };
  const worker = createAccountingWorker(
    {
      syncFolioPayment: record('syncFolioPayment', { posted: true, message: 'Folyo tahsilatı · 101 · Nakit → Ön büro kasası (1500.00 TRY)' }),
      syncEventPayment: record('syncEventPayment', { posted: true, message: 'Etkinlik tahsilatı → Banka' }),
      syncPosPayment: record('syncPosPayment', { posted: true, message: 'Restoran tahsilatı → Restoran kasası' }),
      syncSpaPayment: record('syncSpaPayment', { posted: true, message: 'Spa tahsilatı → Spa kasası' }),
      syncGoodsReceipt: record('syncGoodsReceipt', { posted: true, message: 'Mal kabul MKB-2026-0001 → Anadolu Süt carisine borç' }),
      syncAgencyBonus: record('syncAgencyBonus', { posted: true, message: 'Prim hak edişi → Tatil Acentesi' }),
      syncEventCharge: record('syncEventCharge', { posted: true, message: 'Etkinlik bedeli ETK-2026-0001 → Demir Holding' }),
      syncInvoice: record('syncInvoice', { posted: false, message: 'Fatura FTR2026000000001 cari hareketine bağlandı (1)' }),
      journalizeSource: record('journalizeSource', { posted: true, message: 'YEV-2026-00001 (Ön büro tahsilatı, 2 satır, 1500.00 TRY)' }),
      journalizeDay: record('journalizeDay', { posted: true, message: 'YEV-2026-00002: 24.11.2026 gelir fişi (4 satır, 12000.00 TRY)' }),
      ...service,
    },
    {
      isProcessed: async () => false,
      markProcessed: async () => {},
      isEnabled,
      logActivity: async (entry) => calls.activity.push(entry),
      createManualTask: async (task) => calls.manualTasks.push(task),
      sleep: async () => {},
      logger: { warn: () => {}, error: () => {} },
    },
  );
  return { worker, calls };
}

const envelope = (name, id = 'evt-1') => ({ id, name, correlationId: 'zincir', hop: 1 });

describe('manifest', () => {
  it('para olaylarını dinler; manuel görevi "Ön muhasebe"ye düşer', () => {
    assert.deepEqual([...accountingWorkerManifest.subscribes].sort(), [
      'accounting.posted',
      'agency.bonus.changed',
      'banquet.event.changed',
      'banquet.payment.changed',
      'invoice.cancelled',
      'invoice.issued',
      'night.audit.closed',
      'payment.paid_out',
      'payment.received',
      'payment.refunded',
      'payment.voided',
      'payroll.run.approved',
      'payroll.run.changed',
      'pos.payment.changed',
      'purchase.goods.received',
      'spa.payment.changed',
    ]);
    assert.equal(accountingWorkerManifest.fallbackModule, 'Ön muhasebe');
    assert.deepEqual(accountingWorkerManifest.publishes, ['accounting.posted', 'ledger.changed', 'accounting.export.changed']);
  });
});

describe('ödemeler', () => {
  it('folyo tahsilatı ve iadesi ödeme satırıyla, iptal ise iptal kaydının kimliğiyle işlenir', async () => {
    const { worker, calls } = makeHarness();
    await worker.handle({ hotelId: HOTEL, paymentId: ID, folioId: ID, reservationId: ID }, envelope('payment.received', 'e1'));
    await worker.handle({ hotelId: HOTEL, paymentId: ID, folioId: ID, reservationId: ID }, envelope('payment.refunded', 'e2'));
    await worker.handle({ hotelId: HOTEL, paymentId: ID, reversalId: REVERSAL, folioId: ID, reservationId: ID }, envelope('payment.voided', 'e3'));
    assert.deepEqual(
      calls.service.map((call) => [call.name, call.args[1]]),
      [
        ['syncFolioPayment', ID],
        ['syncFolioPayment', ID],
        ['syncFolioPayment', REVERSAL],
      ],
    );
    assert.match(calls.activity[0].message, /Ön büro kasası \(1500\.00 TRY\)/);
  });

  it('etkinlik, restoran ve spa ödemesinde yalnız işlenen / iptal edilen haberler servise gider', async () => {
    const { worker, calls } = makeHarness();
    for (const change of ['RECEIVED', 'PENDING', 'POSTED', 'DECLINED', 'VOID_REQUESTED', 'VOIDED', 'VOID_DECLINED']) {
      await worker.handle({ hotelId: HOTEL, eventId: ID, paymentId: ID, change }, envelope('banquet.payment.changed', `b-${change}`));
      await worker.handle({ hotelId: HOTEL, checkId: ID, paymentId: ID, change }, envelope('pos.payment.changed', `p-${change}`));
      await worker.handle({ hotelId: HOTEL, appointmentId: ID, paymentId: ID, change }, envelope('spa.payment.changed', `s-${change}`));
    }
    assert.equal(calls.service.filter((call) => call.name === 'syncEventPayment').length, 3);
    assert.equal(calls.service.filter((call) => call.name === 'syncPosPayment').length, 3);
    assert.equal(calls.service.filter((call) => call.name === 'syncSpaPayment').length, 3);
    assert.ok(calls.activity.some((entry) => /Muhasebe etkisi yok/.test(entry.message)));
  });

  it('servisin atlaması (başlangıç gününden önce) iz bırakır, görev açmaz', async () => {
    const { worker, calls } = makeHarness({ service: { syncFolioPayment: async () => ({ posted: false, skipped: 'Folyo tahsilatı: başlangıç gününden önce (2026-09-30)' }) } });
    await worker.handle({ hotelId: HOTEL, paymentId: ID, folioId: ID, reservationId: ID }, envelope('payment.received'));
    assert.match(calls.activity[0].message, /başlangıç gününden önce/);
    assert.equal(calls.manualTasks.length, 0);
  });
});

describe('cari kaynakları', () => {
  it('mal kabul, prim ve etkinlik bedeli kendi servisine gider; etkisiz haberler atlanır', async () => {
    const { worker, calls } = makeHarness();
    await worker.handle({ hotelId: HOTEL, receiptId: ID, orderId: ID, supplierId: ID, netTotal: '100.00', taxTotal: '10.00', grandTotal: '110.00', currency: 'TRY', dueDate: '2026-11-29' }, envelope('purchase.goods.received', 'g'));
    for (const change of ['CALCULATED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PAID', 'REOPENED']) {
      await worker.handle({ hotelId: HOTEL, bonusId: ID, ruleId: ID, agencyId: ID, change }, envelope('agency.bonus.changed', `a-${change}`));
    }
    for (const change of ['UPDATED', 'DEFINITE', 'COMPLETED', 'CANCELLED', 'LOST', 'MENUS']) {
      await worker.handle({ hotelId: HOTEL, eventId: ID, change }, envelope('banquet.event.changed', `e-${change}`));
    }
    assert.deepEqual(
      calls.service.map((call) => call.name),
      ['syncGoodsReceipt', 'syncAgencyBonus', 'syncAgencyBonus', 'syncAgencyBonus', 'syncEventCharge', 'syncEventCharge', 'syncEventCharge'],
    );
  });
});

describe('fatura', () => {
  it('kesilen ve iptal edilen fatura aynı eşitleme servisine fatura kimliğiyle gider; sonucu iz bırakır', async () => {
    const { worker, calls } = makeHarness();
    const invoice = { hotelId: HOTEL, invoiceId: ID, number: 'FTR2026000000001', source: 'FOLIO', folioId: ID, eventId: null, ledgerAccountId: ID };
    await worker.handle({ ...invoice, documentType: 'E_FATURA', total: '1120.00', taxTotal: '120.00', currency: 'TRY', issuedOn: '2026-11-01' }, envelope('invoice.issued', 'i1'));
    await worker.handle(invoice, envelope('invoice.cancelled', 'i2'));
    assert.deepEqual(calls.service.map((call) => [call.name, call.args[1]]), [['syncInvoice', ID], ['syncInvoice', ID]]);
    assert.match(calls.activity[0].message, /cari hareketine bağlandı/);
  });

  it('aktör kapalıyken görev başlığı fatura numarasını söyler', async () => {
    const { worker, calls } = makeHarness({ isEnabled: async () => false });
    await worker.handle({ hotelId: HOTEL, invoiceId: ID, number: 'EAR2026000000004', source: 'MANUAL', folioId: null, eventId: null, ledgerAccountId: ID }, envelope('invoice.cancelled', 'i3'));
    assert.equal(calls.service.length, 0);
    assert.match(calls.manualTasks[0].title, /EAR2026000000004 iptali cariye işlenecek/);
  });
});

describe('genel muhasebe (modül 48)', () => {
  it('ön muhasebe kaydı kaynak kimliğiyle fişe çevrilir; kaynaksız eski yayın atlanır; gün kapanışı gelir fişi yazar', async () => {
    const { worker, calls } = makeHarness();
    await worker.handle({ hotelId: HOTEL, source: 'FOLIO_PAYMENT', sourceId: ID, ledgerAccountIds: [], treasuryAccountIds: [ID] }, envelope('accounting.posted', 'ap1'));
    await worker.handle({ hotelId: HOTEL, source: 'VOUCHER', sourceId: null, ledgerAccountIds: [], treasuryAccountIds: [] }, envelope('accounting.posted', 'ap2'));
    await worker.handle({ hotelId: HOTEL, businessDay: '2026-11-24', noShows: 0, roomChargeStays: 10, roomChargeTotal: '12000.00' }, envelope('night.audit.closed', 'na1'));
    assert.deepEqual(
      calls.service.map((call) => [call.name, call.args[1]]),
      [
        ['journalizeSource', ID],
        ['journalizeDay', '2026-11-24'],
      ],
    );
    assert.match(calls.activity[0].message, /YEV-2026-00001/);
    assert.match(calls.activity[1].message, /kaynak belge yok/);
    assert.equal(calls.manualTasks.length, 0);
  });

  it('dış muhasebe aktarımı (modül 96): gün kapanışında önce gelir fişi, sonra o güne kadarki fişlerle parti', async () => {
    const { worker, calls } = makeHarness({ service: { exportAfterDay: async (...args) => { calls.service.push({ name: 'exportAfterDay', args }); return { posted: true, message: 'AKT-2026-00001 sıraya alındı' }; } } });
    await worker.handle({ hotelId: HOTEL, businessDay: '2026-11-24', noShows: 0, roomChargeStays: 10, roomChargeTotal: '12000.00' }, envelope('night.audit.closed', 'na2'));
    assert.deepEqual(calls.service.map((call) => [call.name, call.args[1]]), [['journalizeDay', '2026-11-24'], ['exportAfterDay', '2026-11-24']]);
    assert.match(calls.activity[0].message, /YEV-2026-00002.*AKT-2026-00001/);
  });

  it('kural eksikse iş "Ön muhasebe" görevine düşer, başlık eşitlemeyi söyler', async () => {
    const { worker, calls } = makeHarness({
      service: {
        journalizeSource: async () => {
          const error = new Error('"REVENUE / SPA" için hesap kuralı yok: Genel muhasebe → Kurallar');
          error.statusCode = 409;
          throw error;
        },
      },
    });
    await worker.handle({ hotelId: HOTEL, source: 'SPA_PAYMENT', sourceId: ID, ledgerAccountIds: [], treasuryAccountIds: [ID] }, envelope('accounting.posted', 'ap3'));
    assert.equal(calls.manualTasks.length, 1);
    assert.match(calls.manualTasks[0].title, /SPA_PAYMENT.*yevmiye fişine çevrilecek/);
    assert.match(calls.manualTasks[0].description, /hesap kuralı yok/);
  });
});

describe('hata ve kapalı aktör', () => {
  it('iş kuralı hatası (eşleme yok) beklemeden manuel göreve düşer, okunur başlıkla', async () => {
    const { worker, calls } = makeHarness({
      service: {
        syncPosPayment: async () => {
          const error = new Error('Restoran ve oda servisi · Nakit · TRY için kasa / banka eşlemesi yok');
          error.statusCode = 409;
          throw error;
        },
      },
    });
    await worker.handle({ hotelId: HOTEL, checkId: ID, paymentId: ID, change: 'RECEIVED' }, envelope('pos.payment.changed'));
    assert.equal(calls.manualTasks.length, 1);
    assert.equal(calls.manualTasks[0].module, 'Ön muhasebe');
    assert.equal(calls.manualTasks[0].title, 'Restoran tahsilatı kasaya / bankaya işlenecek');
    assert.match(calls.manualTasks[0].description, /eşlemesi yok/);
  });

  it('aktör kapalıyken servis çağrılmaz, görev işin ne olduğunu söyler', async () => {
    const { worker, calls } = makeHarness({ isEnabled: async () => false });
    await worker.handle({ hotelId: HOTEL, receiptId: ID, orderId: ID, supplierId: ID, netTotal: '1', taxTotal: '0', grandTotal: '1', currency: 'TRY', dueDate: '2026-11-29' }, envelope('purchase.goods.received'));
    assert.equal(calls.service.length, 0);
    assert.equal(calls.manualTasks[0].title, 'Mal kabul tedarikçi carisine işlenecek');
  });
});
