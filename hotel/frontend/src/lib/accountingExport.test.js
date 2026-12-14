import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { exportPollInterval } from './accountingExport.js';

describe('muhasebe aktarımı ekranı', () => {
  it('hazırlanan parti varken liste 2 sn\'de bir tazelenir, yoksa durur', () => {
    assert.equal(exportPollInterval({ items: [{ status: 'READY' }, { status: 'RUNNING' }] }), 2000);
    assert.equal(exportPollInterval({ items: [{ status: 'READY' }, { status: 'CANCELLED' }] }), false);
    assert.equal(exportPollInterval(undefined), false);
  });
});
