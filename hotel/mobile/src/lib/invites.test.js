import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INVITE, inviteSnooze, nextInvite } from './invites.js';

const DAY = 24 * 60 * 60_000;
const memory = () => {
  const map = new Map();
  return /** @type {any} */ ({ getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) });
};
const never = () => false;

describe('ana ekrandaki davet', () => {
  it('aynı anda tek davet: önce kurulum, sonra bildirim, sonra yüz / parmak izi', () => {
    assert.equal(nextInvite({ canInstall: true, canPush: true, canUnlock: true, isLater: never }), INVITE.INSTALL);
    assert.equal(nextInvite({ canInstall: true, canPush: true, canUnlock: true, isLater: (invite) => invite === INVITE.INSTALL }), INVITE.PUSH);
    assert.equal(nextInvite({ canInstall: false, canPush: true, canUnlock: true, isLater: (invite) => invite === INVITE.PUSH }), INVITE.UNLOCK);
    assert.equal(nextInvite({ canInstall: false, canPush: false, canUnlock: false, isLater: never }), null);
    assert.equal(nextInvite({ canInstall: true, canPush: true, canUnlock: true, isLater: () => true }), null);
  });
  it('"Sonra" iki hafta sürer, iki davet birbirini susturmaz', () => {
    const snooze = inviteSnooze(memory());
    const now = 1_800_000_000_000;
    snooze.start(INVITE.INSTALL, now);
    assert.equal(snooze.isActive(INVITE.INSTALL, now + 13 * DAY), true);
    assert.equal(snooze.isActive(INVITE.INSTALL, now + 14 * DAY), false);
    assert.equal(snooze.isActive(INVITE.PUSH, now), false);
  });
  it('ileri tarihli kayıt ve kapalı depo daveti susturmaz', () => {
    const snooze = inviteSnooze(memory());
    snooze.start(INVITE.PUSH, 2_000);
    assert.equal(snooze.isActive(INVITE.PUSH, 1_000), false);
    const closed = inviteSnooze(/** @type {any} */ ({ getItem() { throw new Error(); }, setItem() { throw new Error(); } }));
    closed.start(INVITE.PUSH);
    assert.equal(closed.isActive(INVITE.PUSH), false);
  });
});
