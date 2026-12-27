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
].map((session) => ({
  ...session,
  seq: 5,
  snapshotEvents: () => [],
  eventAt: () => undefined,
}));
const liveById = new Map(sessions.map((session) => [session.id, session]));

const listed = [
  {
    sessionId: 'visible',
    updatedAt: now,
    running: false,
    blank: false,
    agentAvailable: true,
    cwd: 'D:\\demo',
    projections: { kind: 'sequenced', asOfSeq: 5, values: { title: 'Visible session' } },
  },
  { sessionId: 'archived', updatedAt: now, running: false, blank: false, agentAvailable: true, cwd: 'D:\\demo' },
  { sessionId: 'parent', updatedAt: now, running: false, blank: false, agentAvailable: true, cwd: 'D:\\demo' },
  {
    sessionId: 'child',
    updatedAt: now,
    running: false,
    blank: false,
    agentAvailable: true,
    cwd: 'D:\\demo',
    origin: 'subagent',
    parentSessionId: 'parent',
  },
  {
    sessionId: 'fork',
    updatedAt: now,
    running: false,
    blank: false,
    agentAvailable: true,
    cwd: 'D:\\demo',
    parentSessionId: 'archived',
  },
  {
    sessionId: 'orphan',
    updatedAt: now,
    running: false,
    blank: false,
    agentAvailable: true,
    cwd: 'D:\\demo',
    origin: 'subagent',
    parentSessionId: 'missing',
  },
  { sessionId: 'blank', updatedAt: now, running: false, blank: true, agentAvailable: true, cwd: 'D:\\demo' },
  {
    sessionId: 'blank-projected',
    updatedAt: now,
    running: false,
    blank: true,
    agentAvailable: true,
    cwd: 'D:\\demo',
  },
  {
    sessionId: 'cold',
    updatedAt: now - 1000,
    running: false,
    blank: false,
    agentAvailable: false,
    cwd: 'D:\\cold',
    projections: { kind: 'cached', asOfSeq: 4, values: { title: 'Cold history' } },
  },
];

/** One manually pumped `workspaceController.follow()` stream. */
const frames = [];
let wake = null;
function wakeStream() {
  const resolve = wake;
  wake = null;
  resolve?.();
}

let listCalls = 0;
const ctx = {
  get(name) {
    if (name === 'sessions') return { get: (id) => liveById.get(id) };
    if (name === 'sessionController') {
      return {
        async list(request, signal) {
          listCalls += 1;
          assert.deepEqual(request, {});
          assert.ok(signal instanceof AbortSignal, 'session list receives an AbortSignal');
          return { items: listed };
        },
        state() {
          throw new Error('session list must not call state() per row');
        },
        projections() {
          throw new Error('session list must not call projections() per row');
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
    value: {
      items: [],
      environments: [],
      archivedSessionIds: ['archived', 'parent'],
      pinnedSessionIds: [],
    },
  }, ['archived', 'parent']);

  const visible = await collectSessions(ctx, null, () => 'zh', archives);
  assert.deepEqual(
    visible.map((session) => session.id).sort(),
    ['cold', 'fork', 'orphan', 'visible'],
    'persisted Sessions are listed; archived rows, archived subagent descendants, and blank rows stay out',
  );
  assert.ok(
    !visible.some((session) => session.id === 'blank' || session.id === 'blank-projected'),
    'blank rows from the session list are excluded',
  );
  const cold = visible.find((session) => session.id === 'cold');
  assert.equal(cold.title, 'Cold history', 'cold cached title comes from the list projection');
  assert.equal(cold.preview, '', 'cold rows are not resumed for log previews');
  assert.equal(cold.agentStatus, 'inactive', 'cold rows report no live Agent');
  assert.equal(cold.lastActiveAt, now - 1000, 'cold recency comes from the list summary');
  assert.equal(cold.createdAt, now - 1000, 'cold rows fall back to summary recency for creation time');
  assert.equal(listCalls, 1);

  await receive(
    { type: 'archived', archivedSessionIds: ['archived', 'parent', 'visible'] },
    ['archived', 'parent', 'visible'],
  );
  const afterArchive = await collectSessions(ctx, null, () => 'zh', archives);
  assert.deepEqual(
    afterArchive.map((session) => session.id).sort(),
    ['cold', 'fork', 'orphan'],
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
  assert.equal(listCalls, 3);
} finally {
  archives.dispose();
  assert.equal(frames.length, 0, 'the fake stream is drained');
  console.log('session visibility ok');
}
