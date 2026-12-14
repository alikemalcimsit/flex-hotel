import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assessSystemHealth, walSegmentsBetween } from './system-health.js';

const NOW = new Date('2026-12-14T10:00:00Z');
const hoursAgo = (hours) => new Date(NOW.getTime() - hours * 3600_000).toISOString();
const healthy = () => ({
  installed: true,
  backup: { ok: true, finishedAt: hoursAgo(5), keptBackups: 3, totalBytes: 300_000_000 },
  drill: { ok: true, finishedAt: hoursAgo(24 * 10), recoverySeconds: 13, lagSeconds: 0 },
  wal: { archiveMode: 'on', lastArchivedAt: hoursAgo(0.1), lastFailedAt: null, pendingSegments: 1 },
  disk: { freeRatio: 0.55 },
});
const levelOf = (result, key) => result.checks.find((check) => check.key === key)?.level;

describe('sistem sağlığı değerlendirmesi', () => {
  it('hepsi yolundaysa OK', () => {
    const result = assessSystemHealth(healthy(), NOW);
    assert.equal(result.level, 'OK');
    assert.deepEqual(result.checks.map((check) => check.level), ['OK', 'OK', 'OK', 'OK']);
  });

  it('yedek düzeni kurulu değilse (geliştirme ortamı) NOT_INSTALLED, alarm yok', () => {
    assert.equal(assessSystemHealth({ installed: false }, NOW).level, 'NOT_INSTALLED');
  });

  it('gecelik yedek başarısız ya da 26 saatten eski: kritik', () => {
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), backup: { ok: false, finishedAt: hoursAgo(1), error: 'disk dolu' } }, NOW), 'backup'), 'CRITICAL');
    const old = assessSystemHealth({ ...healthy(), backup: { ...healthy().backup, finishedAt: hoursAgo(27) } }, NOW);
    assert.deepEqual([old.level, levelOf(old, 'backup')], ['CRITICAL', 'CRITICAL']);
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), backup: null }, NOW), 'backup'), 'CRITICAL');
  });

  it('WAL: arşiv kapalı ya da son deneme başarısız kritik; bekleyen parça varken 20 dk arşivlenmediyse uyarı; boşta sunucu alarm değil', () => {
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), wal: { ...healthy().wal, archiveMode: 'off' } }, NOW), 'wal'), 'CRITICAL');
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), wal: { ...healthy().wal, lastFailedAt: hoursAgo(0.05) } }, NOW), 'wal'), 'CRITICAL');
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), wal: { ...healthy().wal, lastArchivedAt: hoursAgo(1), pendingSegments: 3 } }, NOW), 'wal'), 'WARN');
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), wal: { ...healthy().wal, lastArchivedAt: hoursAgo(10), pendingSegments: 1 } }, NOW), 'wal'), 'OK', 'yazma yok: arşivlenecek parça yok');
  });

  it('tatbikat: hiç yoksa ya da 35 günden eskiyse uyarı, başarısızsa kritik', () => {
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), drill: null }, NOW), 'drill'), 'WARN');
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), drill: { ...healthy().drill, finishedAt: hoursAgo(24 * 36) } }, NOW), 'drill'), 'WARN');
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), drill: { ok: false, finishedAt: hoursAgo(1), error: 'açılamadı' } }, NOW), 'drill'), 'CRITICAL');
  });

  it('disk: %15 altı uyarı, %5 altı kritik; genel seviye en kötüsü', () => {
    assert.equal(levelOf(assessSystemHealth({ ...healthy(), disk: { freeRatio: 0.1 } }, NOW), 'disk'), 'WARN');
    const full = assessSystemHealth({ ...healthy(), disk: { freeRatio: 0.03 } }, NOW);
    assert.deepEqual([full.level, levelOf(full, 'disk')], ['CRITICAL', 'CRITICAL']);
  });

  it('WAL parça farkı (zaman çizelgesi + log + segment)', () => {
    assert.equal(walSegmentsBetween('000000010000000300000034', '000000010000000300000036'), 2);
    assert.equal(walSegmentsBetween('0000000100000003000000FF', '000000010000000400000000'), 1);
    assert.equal(walSegmentsBetween(null, '000000010000000300000036'), null);
  });
});
