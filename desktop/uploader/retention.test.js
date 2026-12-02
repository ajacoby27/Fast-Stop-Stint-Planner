import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruneOwnLaps, RETENTION_DAYS } from './retention.js';

// Chainable fake of a supabase-js query: records every call, resolves to `result` when awaited.
function query(result, log, label) {
  const q = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'then') return (res, rej) => Promise.resolve(result).then(res, rej);
      return (...args) => { log.push([label, prop, ...args]); return q; };
    },
  });
  return q;
}

function fakeSupabase({ old = [], selectError = null, deleteError = null, deleted = null, removeError = null } = {}) {
  const log = [];
  const removed = [];
  const client = {
    from(table) {
      return {
        select: (...a) => { log.push(['laps', 'select', ...a, table]); return query({ data: old, error: selectError }, log, 'select'); },
        delete: () => { log.push(['laps', 'delete', table]); return query({ data: deleted ?? old.map((r) => ({ id: r.id })), error: deleteError }, log, 'delete'); },
      };
    },
    storage: { from: (bucket) => ({ remove: async (paths) => { removed.push({ bucket, paths }); return { error: removeError }; } }) },
  };
  return { client, log, removed };
}

const NOW = Date.UTC(2026, 11, 31, 12, 0, 0);
const OLD = [
  { id: 'a', storage_path: 'U/a.json.gz' },
  { id: 'b', storage_path: 'U/b.json.gz' },
];

test('selects only my non-best laps older than 30 days', async () => {
  const { client, log } = fakeSupabase();
  await pruneOwnLaps(client, 'U', NOW);
  const cutoff = new Date(NOW - RETENTION_DAYS * 86400000).toISOString();
  assert.equal(RETENTION_DAYS, 30);
  assert.deepEqual(log.filter((l) => l[0] === 'select').map((l) => l.slice(1)), [
    ['eq', 'user_id', 'U'],
    ['eq', 'is_session_best', false],
    ['lt', 'driven_at', cutoff],
    ['limit', 500],
  ]);
});

test('nothing old: deletes nothing and touches no files', async () => {
  const { client, log, removed } = fakeSupabase({ old: [] });
  assert.deepEqual(await pruneOwnLaps(client, 'U', NOW), { deleted: 0 });
  assert.equal(log.some((l) => l[1] === 'delete'), false);
  assert.deepEqual(removed, []);
});

test('deletes the rows first, then exactly their files', async () => {
  const { client, log, removed } = fakeSupabase({ old: OLD });
  assert.deepEqual(await pruneOwnLaps(client, 'U', NOW), { deleted: 2 });
  assert.deepEqual(log.filter((l) => l[0] === 'delete').map((l) => l.slice(1)), [
    ['in', 'id', ['a', 'b']],
    ['select', 'id'],
  ]);
  assert.deepEqual(removed, [{ bucket: 'laps', paths: ['U/a.json.gz', 'U/b.json.gz'] }]);
});

test('only removes files of rows the database actually deleted', async () => {
  const { client, removed } = fakeSupabase({ old: OLD, deleted: [{ id: 'b' }] });
  assert.deepEqual(await pruneOwnLaps(client, 'U', NOW), { deleted: 1 });
  assert.deepEqual(removed, [{ bucket: 'laps', paths: ['U/b.json.gz'] }]);
});

test('errors are thrown with a readable message; no files removed if the row delete fails', async () => {
  await assert.rejects(pruneOwnLaps(fakeSupabase({ selectError: { message: 'boom' } }).client, 'U', NOW), /Could not list old laps: boom/);
  const f = fakeSupabase({ old: OLD, deleteError: { message: 'denied' } });
  await assert.rejects(pruneOwnLaps(f.client, 'U', NOW), /Could not delete old laps: denied/);
  assert.deepEqual(f.removed, []);
  await assert.rejects(pruneOwnLaps(fakeSupabase({ old: OLD, removeError: { message: 'x' } }).client, 'U', NOW), /Could not delete old lap files: x/);
});
