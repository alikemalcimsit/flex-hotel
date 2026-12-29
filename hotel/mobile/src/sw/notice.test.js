import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appUrlOf, noticeOf, sourceOf } from './notice.js';

const LABELS = { tr: { GUEST_MESSAGE: 'Yeni misafir mesajı' }, en: { GUEST_MESSAGE: 'New guest message' } };

describe('bildirimin görünen hali', () => {
  it('metin olduğu gibi; birden çok otelde otelin adı öne gelir', () => {
    const { title, options } = noticeOf({ title: 'Acil istek', body: 'Oda 305', hotelName: 'Liman', tag: 'u1', url: '/mobil/uyari/u1?otel=h', urgent: true }, LABELS);
    assert.deepEqual([title, options.body, options.tag, options.renotify, options.requireInteraction], ['Acil istek', 'Liman · Oda 305', 'u1', true, true]);
    assert.equal(options.data.url, '/mobil/uyari/u1?otel=h');
  });

  it('ayrıntı gizliyse kişinin dilinde yalnız uyarının türü', () => {
    const hidden = { title: null, body: null, kind: 'GUEST_MESSAGE', hotelName: null };
    assert.equal(noticeOf({ ...hidden, locale: 'tr' }, LABELS).title, 'Yeni misafir mesajı');
    assert.equal(noticeOf({ ...hidden, locale: 'en' }, LABELS).title, 'New guest message');
    assert.equal(noticeOf({ ...hidden, kind: 'YENI_TUR' }, LABELS).title, 'Yeni uyarı');
  });

  it('okunamayan içerikte de bildirim çıkar', () => {
    const { title, options } = noticeOf(null, LABELS);
    assert.deepEqual([title, options.data.url, 'tag' in options], ['Yeni uyarı', '/mobil/uyarilar', false]);
  });

  it('bildirim uygulamanın dışına çıkaramaz', () => {
    for (const url of ['https://kotu.site', '//kotu.site', '/ayarlar', undefined]) assert.equal(appUrlOf(url), '/mobil/uyarilar');
  });
});

describe('önbellek', () => {
  const origin = 'https://otel.test';
  const files = ['/mobil/index.html', '/mobil/assets/a-1.js', '/fonts/x.woff2'];
  const source = (path, extra = {}) => sourceOf({ mode: 'cors', method: 'GET', url: `${origin}${path}`, ...extra }, origin, files);

  it('uygulamanın sayfaları kabuktan, dosyaları önbellekten; panel ve sunucu istekleri hep ağdan', () => {
    assert.equal(source('/mobil/uyari/1?otel=2', { mode: 'navigate' }), 'SHELL');
    assert.equal(source('/oda-plani', { mode: 'navigate' }), null);
    assert.equal(source('/mobil/assets/a-1.js'), 'CACHE');
    assert.equal(source('/api/staff-alerts'), null);
    assert.equal(source('/mobil/assets/a-1.js', { method: 'POST' }), null);
    assert.equal(sourceOf({ mode: 'cors', method: 'GET', url: 'https://baska.test/mobil/index.html' }, origin, files), null);
  });
});
