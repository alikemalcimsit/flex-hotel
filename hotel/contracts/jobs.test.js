import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JOB_MAX_ATTEMPTS, isJobOpen, jobListQuerySchema, jobPercent, jobRetryAt } from './index.js';

describe('uzun iş çerçevesi', () => {
  const now = new Date('2026-12-04T10:00:00Z');

  it('geçici hatada artan bekleme; hak bitince null', () => {
    assert.equal(jobRetryAt(1, now).toISOString(), '2026-12-04T10:00:05.000Z');
    assert.equal(jobRetryAt(2, now).toISOString(), '2026-12-04T10:00:30.000Z');
    assert.equal(jobRetryAt(4, now).toISOString(), '2026-12-04T10:10:00.000Z');
    assert.equal(jobRetryAt(JOB_MAX_ATTEMPTS, now), null);
    assert.equal(jobRetryAt(9, now, 12).toISOString(), '2026-12-04T10:10:00.000Z', 'son bekleme sonrakilere de');
  });

  it('ilerleme yüzdesi: biten 100, toplam bilinmiyorsa null, taşma kırpılır', () => {
    assert.equal(jobPercent({ done: 250, total: 1000 }, 'RUNNING'), 25);
    assert.equal(jobPercent({ done: 0, total: null }, 'RUNNING'), null);
    assert.equal(jobPercent({ done: 5, total: 4 }, 'RUNNING'), 100);
    assert.equal(jobPercent(null, 'SUCCEEDED'), 100);
  });

  it('açık durumlar ve liste sorgusu', () => {
    assert.deepEqual(['QUEUED', 'RUNNING', 'FAILED'].map(isJobOpen), [true, true, false]);
    assert.equal(jobListQuerySchema.parse({ open: 'true' }).open, true);
    assert.equal(jobListQuerySchema.safeParse({ status: 'BOZUK' }).success, false);
  });
});
