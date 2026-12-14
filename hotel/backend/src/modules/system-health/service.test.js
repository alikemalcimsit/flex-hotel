import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { alertSignature, readBackupState } from './service.js';

describe('yedek durum dosyaları', () => {
  let root;
  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'hotelos-health-'));
  });
  after(() => rm(root, { recursive: true, force: true }));

  it('durum klasörü yoksa kurulu değil', async () => {
    const state = await readBackupState(join(root, 'yok'));
    assert.deepEqual(state, { installed: false });
  });

  it('dosyalar okunur; olmayan dosya null, bozuk dosya hata olarak döner; disk oranı hesaplanır', async () => {
    await mkdir(join(root, 'status'));
    await writeFile(join(root, 'status', 'backup.json'), JSON.stringify({ ok: true, finishedAt: '2026-12-14T07:45:31Z' }));
    await writeFile(join(root, 'status', 'drill.json'), '{bozuk');
    const state = await readBackupState(root);
    assert.equal(state.installed, true);
    assert.equal(state.backup.finishedAt, '2026-12-14T07:45:31Z');
    assert.deepEqual([state.drill.ok, typeof state.drill.error], [false, 'string']);
    assert.ok(state.disk.freeRatio > 0 && state.disk.freeRatio <= 1);
  });
});

describe('alarm imzası', () => {
  it('yalnız sorunlu kontroller; sıra ve mesaj ayrıntısı imzayı değiştirmez', () => {
    const a = alertSignature({ level: 'WARN', checks: [{ key: 'disk', level: 'WARN', message: '%10 boş' }, { key: 'backup', level: 'OK', message: '' }] });
    const b = alertSignature({ level: 'WARN', checks: [{ key: 'disk', level: 'WARN', message: '%9 boş' }] });
    assert.equal(a, b);
    assert.equal(alertSignature({ level: 'OK', checks: [{ key: 'disk', level: 'OK', message: '' }] }), '');
  });
});
