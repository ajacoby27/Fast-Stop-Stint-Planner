import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUploaderService, QUIET_MS, RETRY_MS, PRUNE_EVERY_MS, RETENTION_MS, isAuthError, isNetworkError } from './service.js';

const AUTH = { accessToken: 'tok', userId: 'U', driverName: 'Alex', supabaseUrl: 'https://x.supabase.co', supabaseKey: 'pk' };
const SETTINGS = { enabled: true, teamId: 'T', teamName: 'Team', telemetryDir: 'DIR' };

function world({ start = 1_000_000, initialState } = {}) {
  let t = start;
  const files = new Map();
  const calls = { uploads: [], prunes: [], saves: [], reads: [] };
  const w = {
    files,
    calls,
    advance: (ms) => { t += ms; },
    now: () => t,
    uploadImpl: async (_client, args) => ({ uploaded: args.session.records.length, skipped: 0 }),
    addFile: (name, { size = 100, mtimeMs = t + 1, records = [{ lap: 1 }], throws = false } = {}) => files.set(name, { size, mtimeMs, records, throws }),
  };
  w.deps = {
    initialState,
    now: () => t,
    io: {
      list: () => [...files].map(([name, f]) => ({ name, size: f.size, mtimeMs: f.mtimeMs })),
      read: (p) => { calls.reads.push(p); return Buffer.from(p); },
      join: (d, n) => d + '/' + n,
    },
    buildRecords: (_buf, { fileName }) => {
      const f = files.get(fileName);
      if (f.throws) throw new Error('Not a valid .ibt file');
      return { sessionKey: 'k:' + fileName, records: f.records };
    },
    parseFileDate: () => null,
    upload: (client, args) => { calls.uploads.push({ client, args }); return w.uploadImpl(client, args); },
    prune: async (_client, userId, nowMs) => { calls.prunes.push({ userId, nowMs }); return { deleted: 0 }; },
    makeClient: (a) => ({ token: a.accessToken }),
    saveState: (s) => calls.saves.push(structuredClone(s)),
    onStatus: () => {},
  };
  return w;
}

async function settle(svc, w) {
  await svc.tick();
  w.advance(QUIET_MS);
  await svc.tick();
}

function ready(w) {
  const svc = createUploaderService(w.deps);
  svc.setSettings(SETTINGS);
  svc.setAuth(AUTH);
  return svc;
}

test('classifies auth and network errors', () => {
  assert.equal(isAuthError(new Error('Upload failed: jwt expired')), true);
  assert.equal(isAuthError(new Error('Saving lap failed: Unauthorized')), true);
  assert.equal(isAuthError(new Error('Upload failed: quota')), false);
  assert.equal(isNetworkError(new TypeError('fetch failed')), true);
  assert.equal(isNetworkError(new Error('getaddrinfo ENOTFOUND x')), true);
  assert.equal(isNetworkError(new Error('bad')), false);
});

test('a fresh install saves state with installedAt = now', () => {
  const w = world();
  createUploaderService(w.deps);
  assert.equal(w.calls.saves.length, 1);
  assert.deepEqual(w.calls.saves[0], { installedAt: 1_000_000, done: {}, lastUploadAt: null, lastPruneAt: null });
});

test('status walks off -> signed-out -> no-team -> idle', () => {
  const w = world();
  const svc = createUploaderService(w.deps);
  svc.setSettings({ enabled: false });
  assert.equal(svc.getStatus().state, 'off');
  svc.setSettings({ enabled: true });
  assert.equal(svc.getStatus().state, 'signed-out');
  svc.setAuth(AUTH);
  assert.equal(svc.getStatus().state, 'no-team');
  svc.setSettings(SETTINGS);
  assert.deepEqual(svc.getStatus(), { state: 'idle', teamName: 'Team', lastUploadAt: null, queued: 0, message: null });
});

test('uploads a new session only after its size is stable for QUIET_MS', async () => {
  const w = world();
  const svc = ready(w);
  w.addFile('a.ibt');
  await svc.tick();
  w.advance(QUIET_MS - 1);
  await svc.tick();
  assert.equal(w.calls.uploads.length, 0);
  w.advance(1);
  const status = await svc.tick();
  assert.equal(w.calls.uploads.length, 1);
  const { client, args } = w.calls.uploads[0];
  assert.deepEqual(client, { token: 'tok' });
  assert.deepEqual(args, { teamId: 'T', userId: 'U', driverName: 'Alex', session: { sessionKey: 'k:a.ibt', records: [{ lap: 1 }] } });
  assert.deepEqual(w.calls.reads, ['DIR/a.ibt']);
  assert.equal(status.state, 'idle');
  assert.equal(status.lastUploadAt, w.now());
  assert.equal(w.calls.saves.at(-1).done['a.ibt'], 'uploaded');
  await svc.tick();
  assert.equal(w.calls.uploads.length, 1); // never twice
});

test('a file that keeps growing is not uploaded yet', async () => {
  const w = world();
  const svc = ready(w);
  w.addFile('a.ibt', { size: 100 });
  await svc.tick();
  w.advance(QUIET_MS);
  w.files.get('a.ibt').size = 200;
  await svc.tick();
  assert.equal(w.calls.uploads.length, 0);
  w.advance(QUIET_MS);
  await svc.tick();
  assert.equal(w.calls.uploads.length, 1);
});

test('files from before the first run wait for uploadPast()', async () => {
  const w = world();
  const svc = ready(w);
  w.addFile('old.ibt', { mtimeMs: 5 });
  await settle(svc, w);
  assert.equal(w.calls.uploads.length, 0);
  svc.uploadPast();
  await settle(svc, w);
  assert.equal(w.calls.uploads.length, 1);
});

test('empty and unreadable files are marked done without uploading', async () => {
  const w = world();
  const svc = ready(w);
  w.addFile('empty.ibt', { records: [] });
  w.addFile('bad.ibt', { throws: true });
  w.addFile('good.ibt');
  await settle(svc, w);
  assert.deepEqual(w.calls.uploads.map((u) => u.args.session.sessionKey), ['k:good.ibt']);
  assert.deepEqual(w.calls.saves.at(-1).done, { 'empty.ibt': 'empty', 'bad.ibt': 'error', 'good.ibt': 'uploaded' });
});

test('offline: keeps the file queued and retries after RETRY_MS', async () => {
  const w = world();
  const svc = ready(w);
  w.addFile('a.ibt');
  w.uploadImpl = async () => { throw new TypeError('fetch failed'); };
  await svc.tick();
  w.advance(QUIET_MS);
  const s1 = await svc.tick();
  assert.equal(s1.state, 'offline');
  assert.equal(s1.queued, 1);
  w.uploadImpl = async (_c, args) => ({ uploaded: args.session.records.length, skipped: 0 });
  w.advance(RETRY_MS - 1);
  await svc.tick();
  assert.equal(w.calls.uploads.length, 1);
  w.advance(1);
  const s2 = await svc.tick();
  assert.equal(w.calls.uploads.length, 2);
  assert.equal(s2.state, 'idle');
  assert.equal(s2.queued, 0);
});

test('expired sign-in: shows signed-out until new auth arrives, then retries at once', async () => {
  const w = world();
  const svc = ready(w);
  w.addFile('a.ibt');
  w.uploadImpl = async () => { throw new Error('Upload failed: jwt expired'); };
  await svc.tick();
  w.advance(QUIET_MS);
  const s1 = await svc.tick();
  assert.equal(s1.state, 'signed-out');
  assert.equal(s1.message, 'Sign in again');
  w.uploadImpl = async (_c, args) => ({ uploaded: args.session.records.length, skipped: 0 });
  svc.setAuth({ ...AUTH, accessToken: 'tok2' });
  await svc.tick();
  assert.equal(w.calls.uploads.length, 2);
  assert.deepEqual(w.calls.uploads[1].client, { token: 'tok2' });
});

test('other upload errors show the message and retry later', async () => {
  const w = world();
  const svc = ready(w);
  w.addFile('a.ibt');
  w.uploadImpl = async () => { throw new Error('Upload failed: quota'); };
  await settle(svc, w);
  assert.deepEqual(svc.getStatus(), { state: 'error', teamName: 'Team', lastUploadAt: null, queued: 1, message: 'Upload failed: quota' });
});

test('prunes once when signed in, then at most once a day', async () => {
  const w = world();
  const svc = ready(w);
  await svc.tick();
  assert.deepEqual(w.calls.prunes, [{ userId: 'U', nowMs: 1_000_000 }]);
  w.advance(PRUNE_EVERY_MS - 1);
  await svc.tick();
  assert.equal(w.calls.prunes.length, 1);
  w.advance(1);
  await svc.tick();
  assert.equal(w.calls.prunes.length, 2);
});

test('nothing happens while signed out or without a team', async () => {
  const w = world();
  const svc = createUploaderService(w.deps);
  svc.setSettings({ ...SETTINGS, teamId: null, teamName: null });
  w.addFile('a.ibt');
  await settle(svc, w);
  svc.setAuth(AUTH);
  await settle(svc, w);
  assert.equal(w.calls.uploads.length, 0);
  assert.equal(w.calls.prunes.length, 0);
  assert.equal(svc.getStatus().queued, 1);
});

test('restored state: finished files are never uploaded again', async () => {
  const w = world({ initialState: { installedAt: 0, done: { 'a.ibt': 'uploaded' }, lastUploadAt: null, lastPruneAt: 1_000_000 } });
  const svc = ready(w);
  assert.equal(w.calls.saves.length, 0); // existing state is not overwritten at start
  w.addFile('a.ibt');
  await settle(svc, w);
  assert.equal(w.calls.uploads.length, 0);
});

test('a tick that started before re-auth does not block the new sign-in', async () => {
  const w = world();
  const svc = ready(w);
  w.addFile('a.ibt');
  await svc.tick();
  w.advance(QUIET_MS);
  let fail;
  const gate = new Promise((_, rej) => { fail = rej; });
  w.uploadImpl = () => gate;
  const pending = svc.tick();
  await new Promise((r) => setImmediate(r));
  svc.setAuth({ ...AUTH, accessToken: 'tok2' });
  fail(new Error('Upload failed: jwt expired'));
  const s = await pending;
  assert.notEqual(s.state, 'signed-out');
  w.uploadImpl = async (_c, args) => ({ uploaded: args.session.records.length, skipped: 0 });
  await svc.tick();
  assert.equal(w.calls.uploads.length, 2);
  assert.deepEqual(w.calls.uploads[1].client, { token: 'tok2' });
});

test('a file locked by iRacing is retried, not marked error', async () => {
  const w = world();
  const svc = ready(w);
  w.addFile('a.ibt');
  let reads = 0;
  const realRead = w.deps.io.read;
  w.deps.io.read = (p) => {
    if (reads++ === 0) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    return realRead(p);
  };
  await settle(svc, w);
  assert.equal(w.calls.uploads.length, 0);
  assert.equal(w.calls.saves.at(-1).done['a.ibt'], undefined);
  await svc.tick();
  assert.equal(w.calls.uploads.length, 1);
});

test('auth classifier only matches sign-in problems', () => {
  for (const m of ['Upload failed: jwt expired', 'Saving lap failed: Unauthorized', 'Invalid token']) {
    assert.equal(isAuthError(new Error(m)), true, m);
  }
  for (const m of ['Saving lap failed: new row violates row-level security policy', 'file k-401-x.ibt failed', 'token bucket full']) {
    assert.equal(isAuthError(new Error(m)), false, m);
  }
});

test('missing telemetry folder shows an error, and clears when the folder appears', async () => {
  const w = world();
  let broken = true;
  const origList = w.deps.io.list;
  w.deps.io.list = (d) => {
    if (broken) { const e = new Error("ENOENT: no such file or directory, scandir 'DIR'"); e.code = 'ENOENT'; throw e; }
    return origList(d);
  };
  const svc = ready(w);
  const st = await svc.tick();
  assert.equal(st.state, 'error');
  assert.equal(st.message, 'Telemetry folder not found: DIR');
  broken = false;
  assert.equal((await svc.tick()).state, 'idle');
});

test('log is called for parse errors and upload failures', async () => {
  const w = world();
  const lines = [];
  w.deps.log = (m) => lines.push(m);
  const svc = ready(w);
  w.addFile('bad.ibt', { throws: true });
  await settle(svc, w);
  assert.ok(lines.some((l) => l.includes('bad.ibt') && l.includes('Not a valid .ibt file')));
  w.addFile('ok.ibt');
  w.uploadImpl = async () => { throw new Error('quota exceeded'); };
  await settle(svc, w);
  assert.ok(lines.some((l) => l.includes('quota exceeded')));
});

test('backfill skips expired non-best laps', async () => {
  const w = world();
  const old = new Date(w.now() - RETENTION_MS - 86400000).toISOString();
  const svc = ready(w);
  w.addFile('a.ibt', { records: [
    { lap: 1, isSessionBest: true, drivenAt: old },
    { lap: 2, isSessionBest: false, drivenAt: old },
    { lap: 3, isSessionBest: false, drivenAt: old },
  ] });
  w.addFile('b.ibt', { records: [{ lap: 1, isSessionBest: false, drivenAt: old }] });
  await settle(svc, w);
  assert.equal(w.calls.uploads.length, 1);
  assert.deepEqual(w.calls.uploads[0].args.session.records.map((r) => r.lap), [1]);
  assert.equal(w.calls.saves.at(-1).done['b.ibt'], 'empty');
  assert.equal(w.calls.saves.at(-1).done['a.ibt'], 'uploaded');
});
