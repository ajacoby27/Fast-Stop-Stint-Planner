import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { uploadSession } from './upload.js';

function rec(lapNumber, extra = {}) {
  return {
    lapNumber, lapTimeMs: 90000 + lapNumber, sectorsMs: [30000, 30000, 30000 + lapNumber],
    isSessionBest: lapNumber === 1, sessionType: 'practice', drivenAt: '2026-12-01T10:00:00.000Z',
    car: 'dallarap217', carName: 'Dallara P217', track: 'monza|Full', trackName: 'Monza — Full',
    iracingDriver: 'Iracing Name', file: { format: 'fast-stop-lap-v1', lap: lapNumber }, ...extra,
  };
}

function fakeSupabase({ existing = [], insertError = null, uploadError = null } = {}) {
  const calls = { uploads: [], inserts: [], removes: [], filters: [] };
  const client = {
    from() {
      return {
        select() {
          const q = {
            eq(col, val) { calls.filters.push([col, val]); return q; },
            then(resolve, reject) { return Promise.resolve({ data: existing, error: null }).then(resolve, reject); },
          };
          return q;
        },
        insert(row) {
          calls.inserts.push(row);
          const error = typeof insertError === 'function' ? insertError(row) : insertError;
          return Promise.resolve({ error });
        },
      };
    },
    storage: {
      from() {
        return {
          upload(path, body, opts) { calls.uploads.push({ path, body, opts }); return Promise.resolve({ error: uploadError }); },
          remove(paths) { calls.removes.push(...paths); return Promise.resolve({ error: null }); },
        };
      },
    },
  };
  return { client, calls };
}

const session = { sessionKey: '0:file', records: [rec(1), rec(2)] };

test('uploads each lap as a gzip blob in the user folder, then inserts its row', async () => {
  const { client, calls } = fakeSupabase();
  const res = await uploadSession(client, { teamId: 'T', userId: 'U', driverName: 'Alex', session });
  assert.deepEqual(res, { uploaded: 2, skipped: 0 });
  assert.equal(calls.uploads.length, 2);
  const up = calls.uploads[0];
  assert.match(up.path, /^U\/[0-9a-f-]{36}\.json\.gz$/);
  assert.equal(up.opts.contentType, 'application/gzip');
  assert.deepEqual(JSON.parse(zlib.gunzipSync(up.body)), { format: 'fast-stop-lap-v1', lap: 1 });
  const row = calls.inserts[0];
  assert.equal(row.storage_path, up.path);
  assert.equal(row.id, up.path.slice(2, 38));
  assert.equal(row.team_id, 'T');
  assert.equal(row.user_id, 'U');
  assert.equal(row.driver_name, 'Alex');
  assert.equal(row.session_key, '0:file');
  assert.equal(row.lap_number, 1);
  assert.equal(row.lap_time_ms, 90001);
  assert.deepEqual(row.sectors_ms, [30000, 30000, 30001]);
  assert.equal(row.is_session_best, true);
  assert.equal(row.track, 'monza|Full');
  assert.deepEqual(calls.filters, [['user_id', 'U'], ['session_key', '0:file']]);
});

test('falls back to the iRacing name when the profile has no name', async () => {
  const { client, calls } = fakeSupabase();
  await uploadSession(client, { teamId: 'T', userId: 'U', driverName: null, session });
  assert.equal(calls.inserts[0].driver_name, 'Iracing Name');
});

test('skips laps already uploaded for this session without touching storage', async () => {
  const { client, calls } = fakeSupabase({ existing: [{ lap_number: 1 }] });
  const res = await uploadSession(client, { teamId: 'T', userId: 'U', driverName: 'A', session });
  assert.deepEqual(res, { uploaded: 1, skipped: 1 });
  assert.equal(calls.uploads.length, 1);
  assert.equal(calls.inserts[0].lap_number, 2);
});

test('a duplicate-key insert removes the orphan blob and counts as skipped', async () => {
  const { client, calls } = fakeSupabase({ insertError: (row) => (row.lap_number === 2 ? { code: '23505', message: 'dup' } : null) });
  const res = await uploadSession(client, { teamId: 'T', userId: 'U', driverName: 'A', session });
  assert.deepEqual(res, { uploaded: 1, skipped: 1 });
  assert.deepEqual(calls.removes, [calls.uploads[1].path]);
});

test('any other insert error removes the blob and throws', async () => {
  const { client, calls } = fakeSupabase({ insertError: { code: '42501', message: 'permission denied' } });
  await assert.rejects(
    uploadSession(client, { teamId: 'T', userId: 'U', driverName: 'A', session }),
    /Saving lap failed: permission denied/,
  );
  assert.equal(calls.removes.length, 1);
});

test('a storage upload error throws before inserting', async () => {
  const { client, calls } = fakeSupabase({ uploadError: { message: 'quota' } });
  await assert.rejects(
    uploadSession(client, { teamId: 'T', userId: 'U', driverName: 'A', session }),
    /Upload failed: quota/,
  );
  assert.equal(calls.inserts.length, 0);
});
