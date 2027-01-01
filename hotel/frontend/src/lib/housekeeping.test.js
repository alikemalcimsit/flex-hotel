import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sortForCleaner, suggestAssignments, taskActions, withPendingWork } from './housekeeping.js';

describe('görev kartı işlemleri', () => {
  it('bekleyen görev başlatılabilir ve bitirilebilir', () => {
    const actions = taskActions({ status: 'PENDING' });
    assert.equal(actions.canStart, true);
    assert.equal(actions.canComplete, true);
  });

  it('başlamış görev yeniden başlatılamaz ama bitirilebilir', () => {
    const actions = taskActions({ status: 'IN_PROGRESS' });
    assert.equal(actions.canStart, false);
    assert.equal(actions.canComplete, true);
    assert.equal(actions.canReportIssue, true);
  });

  it('kapanmış görevde işlem yok', () => {
    for (const status of ['DONE', 'CANCELLED']) {
      const actions = taskActions({ status });
      assert.deepEqual(Object.values(actions), [false, false, false, false]);
    }
  });
});

describe('görevli sıralaması', () => {
  it('önce yarım iş, sonra acil, sonra oda numarası (sayısal)', () => {
    const sorted = sortForCleaner([
      { status: 'PENDING', priority: 1, room: { number: '110' } },
      { status: 'IN_PROGRESS', priority: 3, room: { number: '205' } },
      { status: 'PENDING', priority: 1, room: { number: '9' } },
      { status: 'DONE', priority: 1, room: { number: '101' } },
    ]);
    assert.deepEqual(
      sorted.map((task) => task.room.number),
      ['205', '9', '110', '101'],
    );
  });

  it('girdiyi değiştirmez', () => {
    const input = [
      { status: 'DONE', priority: 3, room: { number: '1' } },
      { status: 'PENDING', priority: 1, room: { number: '2' } },
    ];
    sortForCleaner(input);
    assert.equal(input[0].status, 'DONE');
  });
});

describe('toplu atama önerisi', () => {
  it('yükü en az olandan başlayarak dengeli dağıtır', () => {
    const tasks = [{ id: 't1' }, { id: 't2' }, { id: 't3' }];
    const staff = [
      { id: 'ayse', openTasks: 2 },
      { id: 'fatma', openTasks: 0 },
    ];
    const plan = suggestAssignments(tasks, staff);
    // fatma 0 → t1, fatma 1 → t2, fatma 2 == ayse 2 → ilk eşit (ayse) t3.
    assert.equal(plan.get('t1'), 'fatma');
    assert.equal(plan.get('t2'), 'fatma');
    assert.equal(plan.get('t3'), 'ayse');
  });

  it('personel yoksa boş plan döner', () => {
    assert.equal(suggestAssignments([{ id: 't1' }], []).size, 0);
  });
});

describe('telefonda yapılmış işler listede', () => {
  const task = (id, status = 'PENDING') => ({ id, status });
  const work = (entityId, step, extra = {}) => ({ entityId, action: `housekeeping.${step}`, body: {}, problem: null, ...extra });
  const ids = (tasks) => tasks.map(({ id }) => id);

  it('bitirilen kart listeden çıkar ve sayılır, havuzdan başlanan kişinin üzerine geçer', () => {
    const lists = { mine: [task('a'), task('b')], pool: [task('c'), task('d'), task('e')], doneToday: 4 };
    const next = withPendingWork(lists, [work('a', 'start'), work('a', 'complete'), work('c', 'start'), work('d', 'complete')]);
    assert.deepEqual([ids(next.mine), ids(next.pool), next.doneToday], [['b', 'c'], ['e'], 6]);
    assert.equal(next.mine[1].status, 'IN_PROGRESS');
    assert.equal(lists.mine[0].status, 'PENDING', 'girdi değişmez');
  });

  it('sorun bildirimi karta yazılır; liste zaten tazelenmişse iş ikinci kez uygulanmaz', () => {
    const next = withPendingWork({ mine: [task('a', 'IN_PROGRESS')], pool: [], doneToday: 0 }, [work('a', 'start'), work('a', 'issue', { body: { note: 'Musluk' } })]);
    assert.deepEqual(next.mine, [{ id: 'a', status: 'IN_PROGRESS', issue: { note: 'Musluk' } }]);
  });

  it('geri çevrilen iş ve ardından gelenler uygulanmaz, kart kararını bekler', () => {
    const next = withPendingWork({ mine: [task('a')], pool: [], doneToday: 0 }, [work('a', 'start', { problem: { code: 'STALE_WRITE' } }), work('a', 'complete')]);
    assert.deepEqual(next.mine, [{ id: 'a', status: 'PENDING', isStuck: true }]);
  });
});
