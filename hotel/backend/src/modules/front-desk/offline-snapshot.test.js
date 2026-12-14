import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compactStay, sortRooms } from './offline-snapshot.js';

const row = {
  id: 'r1',
  confirmationCode: 'DMO-000001',
  status: 'CHECKED_IN',
  guest: { id: 'g1', name: 'Ali Yılmaz', phone: '+905321112233', nationality: 'TR', hasIdentity: true, idMasked: '1******46' },
  roomType: { code: 'STD', name: 'Standart' },
  room: { id: 'x', number: '101', housekeepingStatus: 'CLEAN' },
  checkIn: '2026-12-14',
  checkOut: '2026-12-16',
  nights: 2,
  adults: 2,
  children: 1,
  boardType: 'BB',
  totalPrice: '2000.00',
  currency: 'TRY',
  balance: '150.00',
  notes: 'Geç gelecek',
  group: { code: 'G1', name: 'Tur' },
  vehiclePlate: '34ABC12',
  checkedInTime: '14:32',
};

describe('çevrimdışı anlık görüntü', () => {
  it('konaklama satırı ön büronun gereğine indirilir (kimlik, plaka, tutar toplamı yok)', () => {
    assert.deepEqual(compactStay(row), {
      id: 'r1',
      code: 'DMO-000001',
      guest: 'Ali Yılmaz',
      phone: '+905321112233',
      roomNumber: '101',
      roomType: 'Standart',
      checkIn: '2026-12-14',
      checkOut: '2026-12-16',
      nights: 2,
      adults: 2,
      children: 1,
      boardType: 'BB',
      balance: '150.00',
      currency: 'TRY',
      group: 'Tur',
      notes: 'Geç gelecek',
    });
  });

  it('izin yüzünden gizlenen alanlar null kalır; odasız satır', () => {
    const hidden = compactStay({ ...row, guest: { ...row.guest, phone: null }, balance: null, room: null, group: null });
    assert.deepEqual([hidden.phone, hidden.balance, hidden.roomNumber, hidden.group], [null, null, null, null]);
  });

  it('odalar kat, sonra doğal numara sırasıyla', () => {
    const rooms = sortRooms([{ number: '210', floor: 2 }, { number: '1001', floor: 10 }, { number: '110', floor: 1 }, { number: '102', floor: 1 }]);
    assert.deepEqual(rooms.map((room) => room.number), ['102', '110', '210', '1001']);
  });
});
