import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildEvacuationList } from './evacuation.js';

const guest = (firstName, extra = {}) => ({ id: firstName, firstName, lastName: 'Yılmaz', phone: null, tags: [], preferenceEntries: [], ...extra });
const stay = (id, room, primary, extra = {}) => ({
  id,
  adults: 2,
  children: 0,
  checkOut: new Date('2026-12-16T00:00:00Z'),
  room,
  guest: primary,
  reservationGuests: [],
  ...extra,
});
const room = (number, floor) => ({ number, floor, roomType: { name: 'Standart' } });

describe('tahliye listesi', () => {
  it('kat, sonra oda numarası (doğal sıra) ile; odasız konaklama sonda', () => {
    const list = buildEvacuationList([
      stay('a', room('210', 2), guest('Ali')),
      stay('b', room('102', 1), guest('Ayşe')),
      stay('c', null, guest('Can')),
      stay('d', room('110', 1), guest('Deniz')),
      stay('e', room('1001', 10), guest('Ece')),
    ]);
    assert.deepEqual(list.rows.map((row) => row.roomNumber), ['102', '110', '210', '1001', null]);
  });

  it('odadaki herkes (ana misafir önce, silinmiş eşlik eden yok), kişi sayısı rezervasyondan', () => {
    const [row] = buildEvacuationList([
      stay('a', room('101', 1), guest('Ali', { phone: '+905321112233' }), {
        adults: 2,
        children: 1,
        reservationGuests: [{ isPrimary: false, guest: guest('Zeynep') }, { isPrimary: true, guest: guest('Ali') }],
      }),
    ]).rows;
    assert.deepEqual(row.guests, [{ name: 'Ali Yılmaz', isPrimary: true }, { name: 'Zeynep Yılmaz', isPrimary: false }]);
    assert.deepEqual([row.adults, row.children, row.people, row.phone], [2, 1, 3, '+905321112233']);
  });

  it('özel ihtiyaç: erişilebilirlik ve alerji tercihleri + "Engelli erişimi" etiketi (büyük/küçük harf fark etmez); silinmiş tercih yok', () => {
    const needy = guest('Ali', {
      tags: ['VIP', 'engelli ERİŞİMİ'],
      preferenceEntries: [
        { category: 'ACCESSIBILITY', value: 'Tekerlekli sandalye', deletedAt: null },
        { category: 'ALLERGY', value: 'PEANUTS', deletedAt: null },
        { category: 'BED', value: 'Çift', deletedAt: null },
        { category: 'ACCESSIBILITY', value: 'eski', deletedAt: new Date() },
      ],
    });
    const [row] = buildEvacuationList([stay('a', room('101', 1), needy)]).rows;
    assert.deepEqual(row.specialNeeds, [
      { kind: 'ACCESSIBILITY', value: 'Tekerlekli sandalye', guest: 'Ali Yılmaz' },
      { kind: 'ALLERGY', value: 'PEANUTS', guest: 'Ali Yılmaz' },
      { kind: 'TAG', value: 'engelli ERİŞİMİ', guest: 'Ali Yılmaz' },
    ]);
  });

  it('toplamlar ve kat özeti', () => {
    const list = buildEvacuationList([
      stay('a', room('101', 1), guest('Ali'), { adults: 2, children: 1 }),
      stay('b', room('102', 1), guest('Ayşe', { tags: ['Engelli erişimi'] }), { adults: 1 }),
      stay('c', room('201', 2), guest('Can'), { adults: 2 }),
    ]);
    assert.deepEqual(list.totals, { rooms: 3, people: 6, adults: 5, children: 1, withSpecialNeeds: 1 });
    assert.deepEqual(list.floors, [{ floor: 1, rooms: 2, people: 4 }, { floor: 2, rooms: 1, people: 2 }]);
  });
});
