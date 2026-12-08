import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

describe('aktör kataloğu', () => {
  it('her aktörün Türkçe adı var (aktör paneli ve Aktivite süzgeci kodla değil adla gösterir)', async () => {
    process.env.DATABASE_URL ??= 'postgresql://localhost:5432/yok';
    const { actorCatalog, registerActors } = await import('./actors.js');
    registerActors();
    const untitled = actorCatalog()
      .map((entry) => entry.manifest)
      .filter((manifest) => !manifest.title || manifest.title === manifest.name)
      .map((manifest) => manifest.name);
    assert.deepEqual(untitled, []);
  });
});
