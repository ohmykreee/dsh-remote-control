import assert from 'node:assert/strict';

/**
 * Incremental snapshots: an unchanged cover or icon is left out of later
 * payloads, a changed one is sent in full, and a reset makes the next snapshot
 * complete again. The phone side is covered by
 * `test/svelte/snapshot-merge.test.ts`.
 */

const { createHandshakeGate, createMediaDelta, createNotificationDelta } = await import('../../lib/server/lean.js');

const coverA = 'data:image/jpeg;base64,COVER-A';
const coverB = 'data:image/jpeg;base64,COVER-B';

function media(thumbnail, position = 1, thumbnailUrl = null) {
  return {
    ok: true,
    media: {
      ok: true,
      available: true,
      error: null,
      media: {
        appId: 'spotify',
        title: 'Midnight City',
        artist: 'M83',
        album: 'Hurry Up',
        position,
        startTime: 0,
        endTime: 244,
        playbackStatus: 'Playing',
        thumbnail,
        thumbnailUrl,
        thumbnailType: 'image/jpeg',
      },
    },
    volume: { ok: true, volume: 0.5, muted: false },
  };
}

const delta = createMediaDelta();

const first = delta.lean(media(coverA));
assert.equal(first.media.media.thumbnail, coverA, 'the first snapshot carries the cover');
assert.equal(first.media.media.thumbnailType, 'image/jpeg');

const second = delta.lean(media(coverA, 2));
assert.equal(second.media.media.thumbnail, undefined, 'an unchanged cover is omitted');
assert.equal(second.media.media.thumbnailUrl, null, 'the URL field keeps its own value');
assert.equal(second.media.media.thumbnailType, undefined);
assert.equal(second.media.media.position, 2, 'the rest of the snapshot still updates');
assert.equal(JSON.stringify(second).includes(coverA), false, 'the data URL is not in the payload');
assert.equal(first.media.media.thumbnail, coverA, 'the earlier payload is not mutated');

const changed = delta.lean(media(coverB));
assert.equal(changed.media.media.thumbnail, coverB, 'a new cover is sent in full');

const cleared = delta.lean(media(null));
assert.equal(cleared.media.media.thumbnail, null, 'a track without artwork clears the cover');
const clearedAgain = delta.lean(media(null));
assert.equal(clearedAgain.media.media.thumbnail, null, 'the explicit null is repeated');

const fallback = { ok: false, media: { ok: false, available: false, media: null, error: 'x' }, volume: {} };
assert.equal(delta.lean(fallback), fallback, 'a fallback payload passes through untouched');

delta.reset();
const afterReset = delta.lean(media(coverA));
assert.equal(afterReset.media.media.thumbnail, coverA, 'a reset makes the next snapshot complete');

// Plain http(s) URLs are tiny and stay in every snapshot, so the phone never has
// to inherit one.
const remoteUrl = 'https://cdn.example.com/cover.jpg';
assert.equal(delta.lean(media(remoteUrl)).media.media.thumbnail, remoteUrl);
assert.equal(delta.lean(media(remoteUrl)).media.media.thumbnail, remoteUrl, 'a plain URL is repeated');

// NetEase sends both: the inline cover is dropped once known, the URL keeps
// travelling every time.
const both = delta.lean(media(coverA, 1, remoteUrl));
assert.equal(both.media.media.thumbnail, coverA);
assert.equal(both.media.media.thumbnailUrl, remoteUrl);
const bothAgain = delta.lean(media(coverA, 2, remoteUrl));
assert.equal(bothAgain.media.media.thumbnail, undefined, 'the known inline cover is omitted');
assert.equal(bothAgain.media.media.thumbnailUrl, remoteUrl, 'the URL is still sent');
assert.equal(bothAgain.media.media.thumbnailType, undefined);

/* ------------------------------------------------------------- notifications */

const notifications = createNotificationDelta();

function view(items) {
  return {
    available: true,
    reason: null,
    liveOnly: false,
    notifications: items,
    apps: [],
    enabledApps: [],
    updatedAt: 1,
  };
}

function item(id, avatar) {
  return { id, appKey: 'app', appName: 'App', title: 'Hello', body: '', avatar, receivedAt: 1, isGroup: false };
}

const firstView = notifications.lean(view([item('n1', coverA)]));
assert.equal(firstView.notifications[0].avatar, coverA);

const repeat = notifications.lean(view([item('n1', coverA)]));
assert.equal(repeat.notifications[0].avatar, undefined, 'a known icon is omitted');
assert.equal(JSON.stringify(repeat).includes(coverA), false);

const mixed = notifications.lean(view([item('n1', coverA), item('n2', coverB)]));
assert.equal(mixed.notifications[0].avatar, undefined, 'the known icon stays omitted');
assert.equal(mixed.notifications[1].avatar, coverB, 'a new notification carries its icon');

const changedIcon = notifications.lean(view([item('n1', coverB)]));
assert.equal(changedIcon.notifications[0].avatar, coverB, 'a changed icon is sent again');

const noAvatar = notifications.lean(view([item('n3', null)]));
assert.equal(noAvatar.notifications[0].avatar, null, 'an entry without an icon is left alone');

notifications.reset();
const afterNotificationReset = notifications.lean(view([item('n1', coverB)]));
assert.equal(afterNotificationReset.notifications[0].avatar, coverB, 'a reset sends every icon again');

/* -------------------------------------------------------------- handshakes */

const gate = createHandshakeGate();
gate.hold('a');
assert.equal(gate.allows('a'), false, 'no incremental frame before the handshake lands');
assert.equal(gate.allows('b'), true, 'other clients are unaffected');

gate.noteBroadcast();
gate.release('a');
assert.equal(gate.allows('a'), true);
assert.equal(gate.takeReset(), true, 'a broadcast during the handshake forces a full snapshot');
assert.equal(gate.takeReset(), false, 'the reset is taken once');

gate.hold('a');
gate.release('a');
assert.equal(gate.takeReset(), false, 'a quiet handshake does not force a full snapshot');

gate.hold('a');
gate.hold('a');
gate.release('a');
assert.equal(gate.allows('a'), false, 'a refresh keeps the client held until it settles');
gate.release('a');
assert.equal(gate.allows('a'), true);

gate.hold('a');
gate.hold('b');
gate.noteBroadcast();
gate.release('a');
assert.equal(gate.takeReset(), false, 'still waiting for the second client');
gate.release('b');
assert.equal(gate.takeReset(), true, 'the reset lands when the last handshake settles');

console.log('incremental snapshots ok');
