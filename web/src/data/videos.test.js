import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { CATEGORIES, VIDEOS, VIDEO_DIR } from './videos.js'

test('her videonun bölümü var ve liste bölüm sırasıyla dizili', () => {
  const order = CATEGORIES.map((c) => c.key)
  let last = 0
  for (const v of VIDEOS) {
    const i = order.indexOf(v.category)
    assert.ok(i >= 0, `${v.slug}: bilinmeyen bölüm ${v.category}`)
    assert.ok(i >= last, `${v.slug}: bölüm sırası bozuk`)
    last = i
  }
  for (const c of CATEGORIES) assert.ok(VIDEOS.some((v) => v.category === c.key), `${c.key} boş`)
})

test('kimlikler tekil, süreler pozitif, kapaklar depoda', () => {
  assert.equal(new Set(VIDEOS.map((v) => v.slug)).size, VIDEOS.length)
  for (const v of VIDEOS) {
    assert.ok(Number.isInteger(v.seconds) && v.seconds > 0, v.slug)
    assert.ok(existsSync(new URL(`../../public${VIDEO_DIR}/${v.slug}.jpg`, import.meta.url)), `${v.slug}.jpg yok`)
  }
})
