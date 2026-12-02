import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEVICE_PROVIDERS } from '@hotelos/hotel-contracts';
import { commandRoomText, commandTone, configBody, configFormValues, connectionTone, providerTone } from './devicesFormat.js';

/** Donanım ekran yardımcıları (modül 62): bağlantı formu ↔ gövde, rozet tonları. */
describe('donanım ekran yardımcıları', () => {
  const ami = DEVICE_PROVIDERS.find((provider) => provider.code === 'ASTERISK_AMI');

  it('bağlantı formu varsayılanlarla dolar, sır alanı forma girmez; gövdede sayı sayıya, boş null', () => {
    const values = configFormValues(ami, { host: '10.0.0.5' });
    assert.equal(values.host, '10.0.0.5');
    assert.equal(values.port, '5038');
    assert.ok(!('secret' in values));
    const body = configBody(ami, { ...values, username: '' });
    assert.deepEqual([body.port, body.username, body.dbFamily], [5038, null, 'HOTEL']);
    const salto = DEVICE_PROVIDERS.find((provider) => provider.code === 'SALTO');
    assert.equal(configFormValues(salto).skipLrc, false);
    assert.equal(configBody(salto, { skipLrc: true }).skipLrc, true);
  });

  it('tonlar ve oda metni', () => {
    assert.deepEqual([commandTone('FAILED'), commandTone('DONE'), connectionTone('OFFLINE'), providerTone('DOCS_PENDING')], ['danger', 'success', 'warning', 'warning']);
    assert.equal(commandRoomText({ roomNumber: '103', previousRoomNumber: '101' }), '101 → 103');
    assert.equal(commandRoomText({ roomNumber: null, previousRoomNumber: null }), '—');
  });
});
