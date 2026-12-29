import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { draftAnswer } from './answer-draft.js';

const hotel = { title: 'Liman Turizm A.Ş.', address: 'Kordon 1, İzmir', email: 'bilgi@liman.example', phone: '+90 232 000 00 00' };
const request = (data = {}) => ({ reference: 'KV-1', kind: 'ERASE', name: 'Ayşe Yılmaz', receivedOn: '2026-12-01', language: 'tr', eraseLevel: null, ...data });
const draft = (data, preview = null) => draftAnswer({ request: request(data), hotel, preview });

describe('KVKK cevap taslağı', () => {
  it('Tebliğin istediği bilgileri içerir: veri sorumlusu, başvuran, konu, şikâyet yolu', () => {
    for (const kind of ['ACCESS', 'ERASE', 'CORRECT', 'OBJECT']) {
      for (const language of ['tr', 'en', 'de', 'ru']) {
        const text = draft({ kind, language });
        assert.match(text, /Ayşe Yılmaz/);
        assert.match(text, /KV-1/);
        assert.ok(text.includes(hotel.title) && text.includes(hotel.address) && text.includes(hotel.email));
        assert.match(text, language === 'tr' ? /30 gün içinde/ : /within 30 days/);
        assert.doesNotMatch(text, /undefined|null/);
      }
    }
  });

  it('sınırlı silmede neyin neden ve ne zamana kadar kaldığını söyler', () => {
    const text = draft({ eraseLevel: 'LIMITED' }, { kept: [{ key: 'STAY_RECORD', until: '2031-12-31' }, { key: 'INVOICES', until: null }], sharedWith: ['CHANNEL'] });
    assert.match(text, /1774 sayılı/);
    assert.match(text, /31 Aralık 2031/);
    assert.match(text, /10 yıl/);
    assert.match(text, /aktardığımız/);
    assert.doesNotMatch(text, /Klinik/);
  });

  it('silinmemiş başvuruda "sildik" demez, gerekçe yeri bırakır', () => {
    const text = draft({});
    assert.doesNotMatch(text, /sildik/);
    assert.match(text, /Sebebi: $/m);
  });
});
