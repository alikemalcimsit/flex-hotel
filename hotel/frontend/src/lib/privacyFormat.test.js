import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contactMatches, dueBadge, dueTotal, mailtoLink, retentionNumbers } from './privacyFormat.js';

const t = (key, vars) => (vars ? `${key}:${vars.count}` : key);

test('kalan gün rozeti: gecikmiş ve bugün kırmızı, son hafta sarı', () => {
  assert.deepEqual(dueBadge(t, -3), { tone: 'danger', text: 'privacy.due.over:3' });
  assert.deepEqual(dueBadge(t, -1), { tone: 'danger', text: 'privacy.due.overOne:1' });
  assert.deepEqual(dueBadge(t, 0), { tone: 'danger', text: 'privacy.due.today' });
  assert.deepEqual(dueBadge(t, 1), { tone: 'warning', text: 'privacy.due.leftOne:1' });
  assert.equal(dueBadge(t, 7).tone, 'warning');
  assert.equal(dueBadge(t, 8).tone, 'neutral');
});

test('adres karşılaştırması: yalnız iki tarafta da e-posta varsa', () => {
  assert.equal(contactMatches({ channel: 'EMAIL', contact: ' Ayse@Ornek.com ' }, 'ayse@ornek.com'), true);
  assert.equal(contactMatches({ channel: 'PORTAL', contact: 'baska@ornek.com' }, 'ayse@ornek.com'), false);
  assert.equal(contactMatches({ channel: 'EMAIL', contact: 'Atatürk Cad. 5, Ankara' }, 'ayse@ornek.com'), null);
  assert.equal(contactMatches({ channel: 'EMAIL', contact: 'ayse@ornek.com' }, null), null);
  assert.equal(contactMatches({ channel: 'LETTER', contact: 'ayse@ornek.com' }, 'ayse@ornek.com'), null, 'dilekçeye herkes karttaki adresi yazabilir');
});

test('e-posta bağlantısı: adres kodlanır, posta adresinde açılmaz', () => {
  assert.equal(mailtoLink({ contact: 'Atatürk Cad. 5', subject: 'a', body: 'b' }), null);
  assert.equal(mailtoLink({ contact: 'a@b.com', subject: 'Başvuru & no', body: 'bir\niki' }), 'mailto:a@b.com?subject=Ba%C5%9Fvuru%20%26%20no&body=bir%0D%0Aiki');
  assert.equal(mailtoLink({ contact: 'a@b.com?bcc=x@y.com', subject: 's', body: 'b' }), null);
  assert.equal(mailtoLink({ contact: 'a@b.com?cc=x', subject: 's', body: 'b' }), 'mailto:a@b.com%3Fcc%3Dx?subject=s&body=b');
});

test('süre kutuları: boş kutu sıfır sayılmaz', () => {
  assert.deepEqual(retentionNumbers({ A: '24', B: ' ' }), { A: 24, B: undefined });
  assert.equal(dueTotal({ A: { records: 2 }, B: { records: 5 } }), 7);
});
