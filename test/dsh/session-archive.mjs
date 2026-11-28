import assert from 'node:assert/strict';

const { collectSessions } = await import('../../lib/sessions/index.js');
const { createArchiveTracker } = await import('../../lib/sessions/archive.js');

const now = Date.now();
const sessions = [
  { id: 'visible', header: { cwd: 'D:\\demo', createdAt: now } },
  { id: 'archived', header: { cwd: 'D:\\demo', createdAt: now } },
  { id: 'parent', header: { cwd: 'D:\\demo', createdAt: now } },
  { id: 'child', header: { cwd: 'D:\\demo', createdAt: now, origin: 'subagent', parentSession: 'parent' } },
  { id: 'fork', header: { cwd: 'D:\\demo', createdAt: now, parentSession: 'archived' } },
  { id: 'orphan', header: { cwd: 'D:\\demo', createdAt: now, origin: 'subagent', parentSession: 'missing' } },
  { id: 'blank', header: { cwd: 'D:\\demo', createdAt: now }, seq: 0 },
  { id: 'blank-projected', header: { cwd: 'D:\\demo', createdAt: now } },
].map((session) => ({
  ...session,
  seq: session.seq ?? 5,
  snapshotEvents: () => [],
  eventAt: () => undefined,
}));

/** One manually pumped `workspaceController.follow()` stream. */
const frames = [];
let wake = null;
function wakeStream() {
  const resolve = wake;
  wake = null;
  resolve?.();
}

const ctx = {
  get(name) {
    if (name === 'sessions') return { list: () => sessions };
    if (name === 'sessionController') {
      return {
        async projections(request) {
          const blank = request.sessionId === 'blank-projected';
          return {
            kind: 'sequenced',
            asOfSeq: 5,
            values: { sessionListMetadata: { blank, lastPromptAt: blank ? null : now } },
          };
        },
      };
    }
    if (name === 'workspaceController') {
      return {
        async *follow(signal) {
          while (!signal.aborted) {
            if (frames.length === 0) {
              await new Promise((resolve) => {
                wake = resolve;
                signal.addEventListener('abort', resolve, { once: true });
              });
              continue;
            }
            yield frames.shift();
          }
        },
      };
    }
    return undefined;
  },
};

const archives = createArchiveTracker(ctx);
archives.start();

/** Pump the fake stream and wait until its archive set is visible. */
async function receive(frame, expected) {
  frames.push(frame);
  wakeStream();
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    const ids = archives.ids();
    if (archives.isReady() && ids.size === expected.length && expected.every((id) => ids.has(id))) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`archive frame did not arrive: ${JSON.stringify([...archives.ids()])}`);
}

try {
  await receive({
    type: 'baseline',
    value: { items: [], archivedSessionIds: ['archived', 'parent'], pinnedSessionIds: [] },
  }, ['archived', 'parent']);

  const visible = await collectSessions(ctx, null, () => 'zh', archives);
  assert.deepEqual(
    visible.map((session) => session.id).sort(),
    ['fork', 'orphan', 'visible'],
    'archived rows, archived subagent descendants, and never-started rows stay out',
  );
  assert.ok(
    !visible.some((session) => session.id === 'blank' || session.id === 'blank-projected'),
    'a zero-event row and a projected blank row are both excluded',
  );

  await receive(
    { type: 'archived', archivedSessionIds: ['archived', 'parent', 'visible'] },
    ['archived', 'parent', 'visible'],
  );
  const afterArchive = await collectSessions(ctx, null, () => 'zh', archives);
  assert.deepEqual(
    afterArchive.map((session) => session.id).sort(),
    ['fork', 'orphan'],
    'a later archive frame removes the newly archived row',
  );

  await receive({ type: 'archived', archivedSessionIds: ['archived', 'parent'] }, ['archived', 'parent']);
  const afterUnarchive = await collectSessions(ctx, null, () => 'zh', archives);
  assert.ok(
    afterUnarchive.some((session) => session.id === 'visible'),
    'unarchiving removes the id from the filter',
  );
  assert.ok(
    !afterUnarchive.some((session) => session.id === 'parent' || session.id === 'child'),
    'the parent archive entry still hides its subagent descendant',
  );
} finally {
  archives.dispose();
  assert.equal(frames.length, 0, 'the fake stream is drained');
  console.log('session visibility ok');
}
