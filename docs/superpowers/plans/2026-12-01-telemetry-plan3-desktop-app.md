# Telemetry Plan 3 — Fast Stop Desktop App + Automatic Uploader

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Windows desktop app ("Fast Stop") that shows the Fast Stop site in its own window, lives in the tray, and automatically uploads every finished iRacing session's clean laps to the user's chosen team, pruning their own old non-best laps.

**Architecture:** `desktop/` is a self-contained Electron app (own `package.json`, own `node_modules`). `main.cjs` owns one `BrowserWindow` on the deployed site, the tray, settings, and an Electron `utilityProcess` running `uploader/child.mjs`, so parsing 100+ MB `.ibt` files never freezes the window. The uploader's logic lives in a pure, tested `uploader/service.js` that reuses Plan 2's `lap-records.js` / `upload.js` plus a new `retention.js`. The site talks to the app only through `window.fastStop` (preload, origin-checked IPC); the site window — kept alive in the tray — is the single owner of the Supabase session and pushes fresh access tokens to the uploader, which never stores or refreshes tokens itself.

**Tech Stack:** Electron (latest), electron-builder (NSIS, Windows), `@supabase/supabase-js` v2 (`accessToken` option), Node 24 `node:test`; site side Next.js 15 / React 19 / Vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-team-telemetry-desktop-design.md`

## Global Constraints

- Production site URL: `https://fast-stop-racing1.vercel.app`. The app accepts `--url=<url>` to point at another site (e.g. `http://localhost:3000`).
- Repo stays private; no auto-updater. Site constant `MIN_DESKTOP_VERSION = "1.0.0"`; app version `1.0.0`. Outdated app → banner "please install the new Fast Stop app".
- Windows only, unsigned NSIS installer (SmartScreen "More info → Run anyway" accepted).
- The desktop app never writes access or refresh tokens to disk and never refreshes tokens; the site window pushes `{ accessToken, userId, driverName, supabaseUrl, supabaseKey }` via `window.fastStop.setAuth`.
- IPC handlers accept calls only from frames whose origin equals the site origin.
- Only files whose modified time is after the app's first run upload automatically; "Upload past sessions" does older ones.
- A file counts as finished when its size is unchanged for `QUIET_MS = 6000` ms.
- Retention: each user's app deletes **their own** laps with `is_session_best = false` and `driven_at` older than 30 days, at most once per 24 h — rows first, then their storage files.
- `is_session_best` = fastest clean lap **per session type** within a file (carry-over from Plan 2 review).
- Uploader status object: `{ state: 'off'|'signed-out'|'no-team'|'idle'|'uploading'|'offline'|'error', teamName, lastUploadAt, queued, message }`.
- All new site UI strings go through `app/_lib/i18n.ts` in en/fr/pt/de/es.
- Desktop code: plain JS (`.js` ESM, `.cjs` for Electron main/preload, `.mjs` for the utility process) with `node:test` tests. Site code: TypeScript + Vitest. tsconfig has `noUncheckedIndexedAccess: true`.
- Never commit `.env.local`, passwords, tokens or build output (`desktop/release/`).

## File Structure

**Desktop app (`desktop/`)**
- `desktop/package.json` — app manifest, scripts, electron-builder config, `"type": "module"`.
- `desktop/main.cjs` — Electron main: window, tray, IPC, settings, utility process.
- `desktop/preload.cjs` — exposes `window.fastStop`.
- `desktop/lib/settings.js` (+ test) — settings defaults/merge/telemetry-folder resolution.
- `desktop/lib/icon.cjs` — draws the green dot app/tray icon (no asset files).
- `desktop/uploader/retention.js` (+ test) — prune own old non-best laps.
- `desktop/uploader/service.js` (+ test) — watcher/queue/upload/prune state machine.
- `desktop/uploader/child.mjs` — utility-process entry wiring real fs/Supabase into the service.
- Modify `desktop/uploader/lap-records.js` (+ test) — session best per session type.

**Site**
- `app/_lib/desktop.ts` (+ test) — `window.fastStop` types, `getDesktop`, `isOlderVersion`, `statusLine`, `MIN_DESKTOP_VERSION`.
- `app/_components/desktop/DesktopBridge.tsx` — session hand-off + version banner, mounted in the root layout.
- `app/_components/desktop/UploadSettingsCard.tsx` — upload settings on the telemetry page (app only).
- Modify `app/layout.tsx`, `app/teams/[teamId]/telemetry/page.tsx`, `app/_lib/i18n.ts`.

**Repo housekeeping**
- Modify root `package.json` (`test:desktop` must not scan `desktop/node_modules`), `tsconfig.json` (exclude `desktop`), `.gitignore` (`desktop/release/`), the spec (record refinements).

---

### Task 1: Housekeeping + session best per session type

**Files:**
- Modify: `package.json`, `tsconfig.json`, `.gitignore`, `docs/superpowers/specs/2026-12-01-team-telemetry-desktop-design.md`
- Modify: `desktop/uploader/lap-records.js`
- Test: `desktop/uploader/lap-records.test.js`

**Interfaces:**
- Produces: `buildLapRecords` unchanged signature; `isSessionBest` now true for the fastest kept lap of **each** `sessionType` in the file.

- [ ] **Step 1: Narrow the desktop test glob and exclude `desktop` from the site build**

In root `package.json` replace the `test:desktop` script with:
```json
    "test:desktop": "node --test \"desktop/uploader/*.test.js\" \"desktop/lib/*.test.js\"",
```
In `tsconfig.json` change `"exclude": ["node_modules"]` to:
```json
  "exclude": ["node_modules", "desktop"]
```
Append to `.gitignore`:
```
# Desktop app build output
desktop/release/
```
Run: `npm run test:desktop && npm run typecheck`
Expected: 28 desktop tests pass and typecheck is clean. `desktop/lib/` doesn't exist yet; if Node reports that pattern as an error, leave `"desktop/lib/*.test.js"` out of the script for now — Task 4 Step 3 adds it back.

- [ ] **Step 2: Write the failing tests**

In `desktop/uploader/lap-records.test.js`, change the assertion in the test `'buildLapRecords keeps clean laps only, numbers them by file position, marks the best'`:
```js
  assert.deepEqual(records.map((r) => r.isSessionBest), [true, true]); // best of practice AND best of race
```
and append this test:
```js
test('buildLapRecords marks only the fastest lap of each session type as best', () => {
  const buf = makeFakeIbt([
    { name: 'Lap',         type: I, values: [1, 1, 1,    2, 2, 2,      3, 3, 3,     4, 4] },
    { name: 'SessionTime', type: D, values: [2, 3, 4,    5, 6, 7.2,    8.2, 9, 10,  11.1, 12] },
    { name: 'LapDist',     type: F, values: [0, 1000, 2000, 0, 1000, 2000, 0, 1000, 2000, 0, 500] },
    { name: 'SessionNum',  type: I, values: [0, 0, 0,    0, 0, 0,      2, 2, 2,     2, 2] },
  ], { sessionYaml: YAML });
  const { records } = buildLapRecords(buf, { fileName: 'x.ibt', drivenAt: new Date(0) });
  // practice: 3.0 s (best) and 3.2 s; race: 2.9 s (best)
  assert.deepEqual(records.map((r) => [r.sessionType, r.lapTimeMs, r.isSessionBest]), [
    ['practice', 3000, true],
    ['practice', 3200, false],
    ['race', 2900, true],
  ]);
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npm run test:desktop`
Expected: FAIL — first test gets `[true, false]`; new test gets the race lap `false`.

- [ ] **Step 4: Implement**

In `desktop/uploader/lap-records.js`, inside `buildLapRecords`, replace:
```js
  const best = kept.reduce((b, c) => (!b || c.l.timeSec < b.l.timeSec ? c : b), null);
```
with:
```js
  const typeOf = (c) => sessionBucket(ids.sessionTypes[c.l.channels.sessionNum ? c.l.channels.sessionNum[0] : 0]);
  const bestByType = new Map();
  for (const c of kept) {
    const b = bestByType.get(typeOf(c));
    if (!b || c.l.timeSec < b.l.timeSec) bestByType.set(typeOf(c), c);
  }
```
and inside the `kept.map(...)` callback replace:
```js
    const { sessionNum, ...channels } = c.l.channels;
    const sessionType = sessionBucket(ids.sessionTypes[sessionNum ? sessionNum[0] : 0]);
```
with:
```js
    const { sessionNum, ...channels } = c.l.channels;
    const sessionType = typeOf(c);
```
and replace `isSessionBest: c === best,` with:
```js
      isSessionBest: bestByType.get(sessionType) === c,
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run test:desktop`
Expected: PASS, `# fail 0`.

- [ ] **Step 6: Record the design refinements in the spec**

In the spec, under "## 2. Desktop app", replace the **Session hand-off** bullet with:
```markdown
- **Session hand-off**: the site window is the only owner of the Supabase
  session. While signed in it calls `window.fastStop.setAuth({ accessToken,
  userId, driverName, supabaseUrl, supabaseKey })` on load, on every
  navigation and on every token refresh, and `clearAuth()` when signed out.
  The app keeps the token in memory only and never refreshes it (refresh
  tokens rotate; two refreshers would revoke each other). The window keeps
  running while hidden in the tray (`backgroundThrottling: false`) so tokens
  stay fresh; the uploader uses supabase-js's `accessToken` option.
- The uploader runs in an Electron `utilityProcess` so parsing large `.ibt`
  files never blocks the window.
```
In the `preload.cjs` bullet list replace `setSession({access_token, refresh_token})` / `clearSession()` with `setAuth(auth)` / `clearAuth()` and add `pickFolder()`.
In "### Retention" replace "(storage object first, then row)" with "(rows first, then their storage objects — a leftover file is harmless, a row without a file is not)".
In the `is_session_best` table row replace the note with `fastest clean lap of its session type within the file`.

- [ ] **Step 7: Commit**

```bash
git add package.json tsconfig.json .gitignore desktop/uploader/lap-records.js desktop/uploader/lap-records.test.js docs/superpowers/specs/2026-12-01-team-telemetry-desktop-design.md
git commit -m "feat(uploader): session best per session type; desktop housekeeping + spec refinements"
```

---

### Task 2: `retention.js` — prune own old non-best laps

**Files:**
- Create: `desktop/uploader/retention.js`
- Test: `desktop/uploader/retention.test.js`

**Interfaces:**
- Produces: `RETENTION_DAYS = 30`; `pruneOwnLaps(supabase, userId, nowMs)` → `Promise<{ deleted: number }>`; throws `Error` with a readable message on failure.

- [ ] **Step 1: Write the failing tests**

`desktop/uploader/retention.test.js`:
```js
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
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test:desktop`
Expected: FAIL — `Cannot find module './retention.js'`.

- [ ] **Step 3: Implement `desktop/uploader/retention.js`**

```js
// desktop/uploader/retention.js
// Deletes the signed-in user's own laps that are not a session best and are
// older than RETENTION_DAYS. Rows go first: a leftover file is harmless,
// but a row pointing at a missing file breaks the compare viewer.
export const RETENTION_DAYS = 30;
const BATCH = 500;

export async function pruneOwnLaps(supabase, userId, nowMs) {
  const cutoff = new Date(nowMs - RETENTION_DAYS * 86400000).toISOString();
  const { data, error } = await supabase
    .from('laps')
    .select('id, storage_path')
    .eq('user_id', userId)
    .eq('is_session_best', false)
    .lt('driven_at', cutoff)
    .limit(BATCH);
  if (error) throw new Error('Could not list old laps: ' + error.message);
  if (!data || data.length === 0) return { deleted: 0 };

  const del = await supabase.from('laps').delete().in('id', data.map((r) => r.id)).select('id');
  if (del.error) throw new Error('Could not delete old laps: ' + del.error.message);
  const gone = new Set((del.data || []).map((r) => r.id));
  const paths = data.filter((r) => gone.has(r.id)).map((r) => r.storage_path);
  if (paths.length > 0) {
    const rm = await supabase.storage.from('laps').remove(paths);
    if (rm.error) throw new Error('Could not delete old lap files: ' + rm.error.message);
  }
  return { deleted: gone.size };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:desktop`
Expected: PASS, `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add desktop/uploader/retention.js desktop/uploader/retention.test.js
git commit -m "feat(uploader): prune own non-best laps older than 30 days"
```

---

### Task 3: `service.js` — the uploader state machine

**Files:**
- Create: `desktop/uploader/service.js`
- Test: `desktop/uploader/service.test.js`

**Interfaces:**
- Consumes (injected, so tests need no real I/O): `buildRecords(buf, { fileName, drivenAt })` → `{ sessionKey, records }` (= `buildLapRecords`), `parseFileDate(name)` → `Date|null`, `upload(client, { teamId, userId, driverName, session })` → `{ uploaded, skipped }` (= `uploadSession`), `prune(client, userId, nowMs)` (= `pruneOwnLaps`).
- Produces:
  - `QUIET_MS = 6000`, `RETRY_MS = 60000`, `PRUNE_EVERY_MS = 86400000`, `isAuthError(e)`, `isNetworkError(e)`, `freshState(nowMs)`.
  - `createUploaderService(deps)` where `deps = { io: { list(dir) → [{name,size,mtimeMs}], read(path) → Buffer, join(dir,name) → string }, buildRecords, parseFileDate, upload, prune, makeClient(auth) → client, saveState(state), onStatus(status), now() → ms, initialState? }`.
  - Returned object: `tick() → Promise<Status>`, `getStatus() → Status`, `setAuth(auth|null)`, `setSettings(partial)`, `uploadPast()`.
  - Persisted state: `{ installedAt, done: { [fileName]: 'uploaded'|'empty'|'error' }, lastUploadAt, lastPruneAt }`.

- [ ] **Step 1: Write the failing tests**

`desktop/uploader/service.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUploaderService, QUIET_MS, RETRY_MS, PRUNE_EVERY_MS, isAuthError, isNetworkError } from './service.js';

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
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test:desktop`
Expected: FAIL — `Cannot find module './service.js'`.

- [ ] **Step 3: Implement `desktop/uploader/service.js`**

```js
// desktop/uploader/service.js
// The uploader's brain, free of Electron and real I/O so it can be tested:
// finds finished .ibt files, uploads their clean laps, prunes old laps once a
// day, and reports a status object after every tick.
export const QUIET_MS = 6000;
export const RETRY_MS = 60_000;
export const PRUNE_EVERY_MS = 24 * 60 * 60 * 1000;

function text(e) {
  return String((e && e.message) || e);
}

export function isAuthError(e) {
  return /jwt|token|unauthori[sz]ed|not authenticated|\b40[13]\b/i.test(text(e));
}

export function isNetworkError(e) {
  return /fetch failed|network|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(text(e));
}

export function freshState(nowMs) {
  return { installedAt: nowMs, done: {}, lastUploadAt: null, lastPruneAt: null };
}

export function createUploaderService(deps) {
  const { io, buildRecords, parseFileDate, upload, prune, makeClient, saveState, onStatus, now } = deps;
  const state = deps.initialState || freshState(now());
  if (!deps.initialState) saveState(state);

  let settings = { enabled: true, teamId: null, teamName: null, telemetryDir: null };
  let auth = null;
  let client = null;
  const tracking = new Map(); // fileName -> { size, since }
  const backfill = new Set(); // old files the user asked to upload
  let busy = false;
  let uploading = false;
  let queued = 0;
  let problem = null; // { state, message }
  let retryAt = 0;
  let pruneRetryAt = 0;

  function getStatus() {
    let s;
    if (!settings.enabled) s = 'off';
    else if (!auth) s = 'signed-out';
    else if (!settings.teamId) s = 'no-team';
    else if (problem) s = problem.state;
    else if (uploading) s = 'uploading';
    else s = 'idle';
    return { state: s, teamName: settings.teamName, lastUploadAt: state.lastUploadAt, queued, message: problem ? problem.message : null };
  }

  function emit() {
    onStatus(getStatus());
  }

  function listFiles() {
    if (!settings.telemetryDir) return [];
    try {
      return io.list(settings.telemetryDir);
    } catch {
      return [];
    }
  }

  function readyFiles() {
    const t = now();
    const ready = [];
    for (const f of listFiles()) {
      if (state.done[f.name]) continue;
      if (f.mtimeMs < state.installedAt && !backfill.has(f.name)) continue;
      const prev = tracking.get(f.name);
      if (!prev || prev.size !== f.size) {
        tracking.set(f.name, { size: f.size, since: t });
        continue;
      }
      if (t - prev.since >= QUIET_MS) ready.push(f);
    }
    return ready;
  }

  function markDone(name, result) {
    state.done[name] = result;
    backfill.delete(name);
    tracking.delete(name);
    saveState(state);
  }

  async function processFile(f) {
    let session;
    try {
      const drivenAt = parseFileDate(f.name) || new Date(f.mtimeMs);
      session = buildRecords(io.read(io.join(settings.telemetryDir, f.name)), { fileName: f.name, drivenAt });
    } catch {
      markDone(f.name, 'error');
      return;
    }
    if (session.records.length === 0) {
      markDone(f.name, 'empty');
      return;
    }
    const res = await upload(client, { teamId: settings.teamId, userId: auth.userId, driverName: auth.driverName, session });
    if (res.uploaded > 0) state.lastUploadAt = now();
    markDone(f.name, 'uploaded');
  }

  function classify(e) {
    if (isAuthError(e)) return { state: 'signed-out', message: 'Sign in again' };
    if (isNetworkError(e)) return { state: 'offline', message: text(e) };
    return { state: 'error', message: text(e) };
  }

  async function tick() {
    if (busy) return getStatus();
    busy = true;
    try {
      if (!settings.enabled) {
        queued = 0;
        return getStatus();
      }
      const ready = readyFiles();
      queued = ready.length;
      if (!auth || !settings.teamId || now() < retryAt) return getStatus();
      problem = null;
      if (ready.length > 0) {
        uploading = true;
        emit();
        for (const f of ready) {
          try {
            await processFile(f);
            queued--;
          } catch (e) {
            problem = classify(e);
            retryAt = now() + RETRY_MS;
            break;
          }
        }
        uploading = false;
      }
      const pruneDue = state.lastPruneAt === null || now() - state.lastPruneAt >= PRUNE_EVERY_MS;
      if (!problem && pruneDue && now() >= pruneRetryAt) {
        try {
          await prune(client, auth.userId, now());
          state.lastPruneAt = now();
          saveState(state);
        } catch {
          pruneRetryAt = now() + RETRY_MS;
        }
      }
      return getStatus();
    } finally {
      busy = false;
      emit();
    }
  }

  return {
    tick,
    getStatus,
    setAuth(a) {
      auth = a || null;
      client = auth ? makeClient(auth) : null;
      problem = null;
      retryAt = 0;
      emit();
    },
    setSettings(s) {
      settings = { ...settings, ...s };
      problem = null;
      retryAt = 0;
      emit();
    },
    uploadPast() {
      for (const f of listFiles()) if (!state.done[f.name]) backfill.add(f.name);
      emit();
    },
  };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:desktop`
Expected: PASS, `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add desktop/uploader/service.js desktop/uploader/service.test.js
git commit -m "feat(uploader): watcher/queue/upload/prune service with status reporting"
```

---

### Task 4: Electron app shell (window, tray, IPC, settings, utility process)

**Files:**
- Create: `desktop/package.json`, `desktop/main.cjs`, `desktop/preload.cjs`, `desktop/lib/settings.js`, `desktop/lib/settings.test.js`, `desktop/lib/icon.cjs`, `desktop/uploader/child.mjs`

**Interfaces:**
- Consumes: `createUploaderService` (Task 3), `buildLapRecords`/`parseFileDate` (lap-records.js), `uploadSession` (upload.js), `pruneOwnLaps` (Task 2).
- Produces:
  - `desktop/lib/settings.js`: `DEFAULT_SETTINGS`, `mergeSettings(current, patch)`, `telemetryCandidates(home)`, `resolveTelemetryDir(settings, home, isDir)`.
  - `window.fastStop` (via preload): `{ isApp: true, version, setAuth(auth), clearAuth(), getSettings(), setSettings(patch), getStatus(), onStatus(cb) → unsubscribe, uploadPastSessions(), pickFolder() }`.
  - IPC channels: `fast-stop:version` (sync), `fast-stop:set-auth`, `fast-stop:clear-auth`, `fast-stop:get-settings`, `fast-stop:set-settings`, `fast-stop:get-status`, `fast-stop:upload-past`, `fast-stop:pick-folder`, event `fast-stop:status`.
  - Utility-process messages: main→child `{type:'auth', auth}`, `{type:'clear-auth'}`, `{type:'settings', settings}`, `{type:'upload-past'}`; child→main `{type:'status', status}`.
  - Command-line flags: `--url=<site>`, `--hidden`, `--smoke`.

- [ ] **Step 1: Write `desktop/package.json` and install dependencies**

```json
{
  "name": "fast-stop-desktop",
  "productName": "Fast Stop",
  "version": "1.0.0",
  "description": "Fast Stop — iRacing team telemetry uploader and planner",
  "author": "Fast Stop",
  "private": true,
  "type": "module",
  "main": "main.cjs",
  "scripts": {
    "start": "electron .",
    "start:local": "electron . --url=http://localhost:3000",
    "smoke": "electron . --smoke",
    "test": "node --test \"uploader/*.test.js\" \"lib/*.test.js\"",
    "dist": "electron-builder --win nsis"
  },
  "build": {
    "appId": "app.faststop.desktop",
    "productName": "Fast Stop",
    "asar": false,
    "directories": { "output": "release" },
    "files": [
      "main.cjs",
      "preload.cjs",
      "lib/**/*",
      "uploader/**/*",
      "!**/*.test.js",
      "!uploader/fake-ibt.js"
    ],
    "win": { "target": "nsis" },
    "nsis": { "oneClick": false, "allowToChangeInstallationDirectory": true }
  }
}
```
Then:
```bash
cd desktop
npm install @supabase/supabase-js
npm install --save-dev electron electron-builder
cd ..
```
Expected: `desktop/node_modules` created; `desktop/package.json` gains `dependencies` / `devDependencies`; `desktop/package-lock.json` created. `git status` must NOT show `desktop/node_modules`.

- [ ] **Step 2: Write the failing settings tests**

`desktop/lib/settings.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DEFAULT_SETTINGS, mergeSettings, telemetryCandidates, resolveTelemetryDir } from './settings.js';

test('defaults: uploading on, no team, folder auto-detected', () => {
  assert.deepEqual(DEFAULT_SETTINGS, { enabled: true, teamId: null, teamName: null, telemetryDir: null });
});

test('mergeSettings keeps valid fields and ignores wrong types and unknown keys', () => {
  const s = mergeSettings(DEFAULT_SETTINGS, { enabled: false, teamId: 'T', teamName: 'Team', telemetryDir: 'D:\\tel', extra: 1 });
  assert.deepEqual(s, { enabled: false, teamId: 'T', teamName: 'Team', telemetryDir: 'D:\\tel' });
  assert.deepEqual(mergeSettings(s, { enabled: 'yes', teamId: 5, telemetryDir: {} }), s);
  assert.deepEqual(mergeSettings(s, { teamId: null, teamName: null }), { ...s, teamId: null, teamName: null });
  assert.deepEqual(mergeSettings(null, undefined), DEFAULT_SETTINGS);
});

test('telemetry folder: explicit choice wins, else first existing candidate, else OneDrive path', () => {
  const home = path.join('C:', 'Users', 'me');
  const [oneDrive, docs] = telemetryCandidates(home);
  assert.equal(oneDrive, path.join(home, 'OneDrive', 'Documents', 'iRacing', 'telemetry'));
  assert.equal(docs, path.join(home, 'Documents', 'iRacing', 'telemetry'));
  assert.equal(resolveTelemetryDir({ ...DEFAULT_SETTINGS, telemetryDir: 'X' }, home, () => false), 'X');
  assert.equal(resolveTelemetryDir(DEFAULT_SETTINGS, home, (p) => p === docs), docs);
  assert.equal(resolveTelemetryDir(DEFAULT_SETTINGS, home, () => false), oneDrive);
});
```

- [ ] **Step 3: Run to verify they fail**

Run (repo root): `npm run test:desktop`
Expected: FAIL — `Cannot find module './settings.js'`. (If Step 1 of Task 1 dropped the `desktop/lib` pattern, re-add it now exactly as in Task 1 Step 1.)

- [ ] **Step 4: Implement `desktop/lib/settings.js`**

```js
// desktop/lib/settings.js — upload settings for this PC (pure, tested).
import path from 'node:path';

export const DEFAULT_SETTINGS = Object.freeze({ enabled: true, teamId: null, teamName: null, telemetryDir: null });

const isNullableString = (v) => v === null || typeof v === 'string';

export function mergeSettings(current, patch) {
  const out = { ...DEFAULT_SETTINGS };
  for (const src of [current, patch]) {
    if (!src || typeof src !== 'object') continue;
    if (typeof src.enabled === 'boolean') out.enabled = src.enabled;
    if (isNullableString(src.teamId)) out.teamId = src.teamId;
    if (isNullableString(src.teamName)) out.teamName = src.teamName;
    if (isNullableString(src.telemetryDir)) out.telemetryDir = src.telemetryDir;
  }
  return out;
}

export function telemetryCandidates(home) {
  return [
    path.join(home, 'OneDrive', 'Documents', 'iRacing', 'telemetry'),
    path.join(home, 'Documents', 'iRacing', 'telemetry'),
  ];
}

export function resolveTelemetryDir(settings, home, isDir) {
  if (settings.telemetryDir) return settings.telemetryDir;
  const cands = telemetryCandidates(home);
  return cands.find(isDir) ?? cands[0];
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run test:desktop`
Expected: PASS, `# fail 0`.

- [ ] **Step 6: Write `desktop/lib/icon.cjs`**

```js
// desktop/lib/icon.cjs — draws Fast Stop's green dot icon in memory (no asset files).
const { nativeImage } = require('electron');

function dot(size) {
  const buf = Buffer.alloc(size * size * 4); // BGRA
  const c = (size - 1) / 2;
  const r = size / 2 - 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (Math.hypot(x - c, y - c) <= r) {
        const i = (y * size + x) * 4;
        buf[i] = 0x99; // B  (#34d399)
        buf[i + 1] = 0xd3; // G
        buf[i + 2] = 0x34; // R
        buf[i + 3] = 0xff; // A
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

module.exports = { trayIcon: () => dot(16), appIcon: () => dot(64) };
```

- [ ] **Step 7: Write `desktop/uploader/child.mjs`**

```js
// desktop/uploader/child.mjs — runs inside an Electron utilityProcess.
// Wires the real filesystem and Supabase into the uploader service.
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { createUploaderService } from './service.js';
import { buildLapRecords, parseFileDate } from './lap-records.js';
import { uploadSession } from './upload.js';
import { pruneOwnLaps } from './retention.js';

const TICK_MS = 3000;
const statePath = process.argv[2];

let initialState = null;
try {
  initialState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
} catch {
  initialState = null;
}

const service = createUploaderService({
  initialState,
  now: () => Date.now(),
  io: {
    list: (dir) =>
      fs
        .readdirSync(dir)
        .filter((n) => n.toLowerCase().endsWith('.ibt'))
        .map((name) => {
          const st = fs.statSync(path.join(dir, name));
          return { name, size: st.size, mtimeMs: st.mtimeMs };
        }),
    read: (p) => fs.readFileSync(p),
    join: (d, n) => path.join(d, n),
  },
  buildRecords: buildLapRecords,
  parseFileDate,
  upload: uploadSession,
  prune: pruneOwnLaps,
  makeClient: (auth) => createClient(auth.supabaseUrl, auth.supabaseKey, { accessToken: async () => auth.accessToken }),
  saveState: (s) => {
    try {
      fs.writeFileSync(statePath, JSON.stringify(s));
    } catch {
      // state is re-derived from the server's duplicate check if lost
    }
  },
  onStatus: (status) => process.parentPort.postMessage({ type: 'status', status }),
});

process.parentPort.on('message', (e) => {
  const m = e.data || {};
  if (m.type === 'auth') service.setAuth(m.auth);
  else if (m.type === 'clear-auth') service.setAuth(null);
  else if (m.type === 'settings') service.setSettings(m.settings);
  else if (m.type === 'upload-past') service.uploadPast();
});

setInterval(() => {
  service.tick().catch(() => {});
}, TICK_MS);
```

- [ ] **Step 8: Write `desktop/preload.cjs`**

```js
// desktop/preload.cjs — the only bridge between the Fast Stop site and the app.
const { contextBridge, ipcRenderer } = require('electron');

const version = ipcRenderer.sendSync('fast-stop:version');

contextBridge.exposeInMainWorld('fastStop', {
  isApp: true,
  version,
  setAuth: (auth) => ipcRenderer.invoke('fast-stop:set-auth', auth),
  clearAuth: () => ipcRenderer.invoke('fast-stop:clear-auth'),
  getSettings: () => ipcRenderer.invoke('fast-stop:get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('fast-stop:set-settings', patch),
  getStatus: () => ipcRenderer.invoke('fast-stop:get-status'),
  onStatus: (cb) => {
    const handler = (_e, status) => cb(status);
    ipcRenderer.on('fast-stop:status', handler);
    return () => ipcRenderer.removeListener('fast-stop:status', handler);
  },
  uploadPastSessions: () => ipcRenderer.invoke('fast-stop:upload-past'),
  pickFolder: () => ipcRenderer.invoke('fast-stop:pick-folder'),
});
```

- [ ] **Step 9: Write `desktop/main.cjs`**

```js
// desktop/main.cjs — Fast Stop desktop app: one window on the Fast Stop site,
// a tray icon, and a background uploader (utilityProcess) for iRacing laps.
const { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, utilityProcess } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const icons = require('./lib/icon.cjs');

const DEFAULT_URL = 'https://fast-stop-racing1.vercel.app';
const urlArg = process.argv.find((a) => a.startsWith('--url='));
const SITE_URL = urlArg ? urlArg.slice('--url='.length) : DEFAULT_URL;
const SITE_ORIGIN = new URL(SITE_URL).origin;
const START_HIDDEN = process.argv.includes('--hidden');
const SMOKE = process.argv.includes('--smoke');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let settingsLib = null;
let settings = null;
let win = null;
let tray = null;
let child = null;
let quitting = false;
let lastAuth = null;
let lastStatus = { state: 'signed-out', teamName: null, lastUploadAt: null, queued: 0, message: null };

const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
const statePath = () => path.join(app.getPath('userData'), 'uploader-state.json');
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

function loadSettings() {
  try {
    return settingsLib.mergeSettings(settingsLib.DEFAULT_SETTINGS, JSON.parse(fs.readFileSync(settingsPath(), 'utf8')));
  } catch {
    return settingsLib.mergeSettings(settingsLib.DEFAULT_SETTINGS, null);
  }
}

function effectiveSettings() {
  return { ...settings, telemetryDir: settingsLib.resolveTelemetryDir(settings, app.getPath('home'), isDir) };
}

function sendToChild(msg) {
  if (child) child.postMessage(msg);
}

function startUploader() {
  child = utilityProcess.fork(path.join(__dirname, 'uploader', 'child.mjs'), [statePath()], { serviceName: 'Fast Stop uploader' });
  child.on('message', (m) => {
    if (m && m.type === 'status') {
      lastStatus = m.status;
      if (win && !win.isDestroyed()) win.webContents.send('fast-stop:status', lastStatus);
    }
  });
  child.on('exit', () => {
    child = null;
    if (!quitting) setTimeout(startUploader, 5000);
  });
  sendToChild({ type: 'settings', settings: effectiveSettings() });
  if (lastAuth) sendToChild({ type: 'auth', auth: lastAuth });
}

function fromSite(event) {
  try {
    return new URL(event.senderFrame.url).origin === SITE_ORIGIN;
  } catch {
    return false;
  }
}

function guarded(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromSite(event)) throw new Error('Not allowed');
    return fn(...args);
  });
}

function isAuth(a) {
  return (
    a && typeof a === 'object' &&
    typeof a.accessToken === 'string' && typeof a.userId === 'string' &&
    typeof a.supabaseUrl === 'string' && typeof a.supabaseKey === 'string' &&
    (a.driverName === null || typeof a.driverName === 'string')
  );
}

ipcMain.on('fast-stop:version', (event) => {
  event.returnValue = app.getVersion();
});
guarded('fast-stop:set-auth', (auth) => {
  if (!isAuth(auth)) throw new Error('Bad auth payload');
  lastAuth = { accessToken: auth.accessToken, userId: auth.userId, driverName: auth.driverName, supabaseUrl: auth.supabaseUrl, supabaseKey: auth.supabaseKey };
  sendToChild({ type: 'auth', auth: lastAuth });
});
guarded('fast-stop:clear-auth', () => {
  lastAuth = null;
  sendToChild({ type: 'clear-auth' });
});
guarded('fast-stop:get-settings', () => effectiveSettings());
guarded('fast-stop:set-settings', (patch) => {
  settings = settingsLib.mergeSettings(settings, patch);
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
  sendToChild({ type: 'settings', settings: effectiveSettings() });
  return effectiveSettings();
});
guarded('fast-stop:get-status', () => lastStatus);
guarded('fast-stop:upload-past', () => sendToChild({ type: 'upload-past' }));
guarded('fast-stop:pick-folder', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath: effectiveSettings().telemetryDir });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 850,
    show: false,
    title: 'Fast Stop',
    icon: icons.appIcon(),
    autoHideMenuBar: true,
    backgroundColor: '#0a0a0a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    let origin = null;
    try {
      origin = new URL(url).origin;
    } catch {
      origin = null;
    }
    if (origin !== SITE_ORIGIN) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.once('ready-to-show', () => {
    if (!START_HIDDEN && !SMOKE) win.show();
  });
  if (SMOKE) {
    win.webContents.once('did-finish-load', () => {
      console.log('SMOKE OK ' + win.webContents.getURL());
      quitting = true;
      app.quit();
    });
    win.webContents.once('did-fail-load', (_e, code, desc) => {
      console.error('SMOKE FAIL ' + code + ' ' + desc);
      app.exit(1);
    });
  }
  win.loadURL(SITE_URL);
}

function buildTray() {
  tray = new Tray(icons.trayIcon());
  tray.setToolTip('Fast Stop');
  const refresh = () =>
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Fast Stop', click: showWindow },
        {
          label: 'Start with Windows',
          type: 'checkbox',
          checked: app.getLoginItemSettings().openAtLogin,
          click: (item) => {
            app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] });
            refresh();
          },
        },
        { type: 'separator' },
        {
          label: 'Quit',
          click: () => {
            quitting = true;
            app.quit();
          },
        },
      ]),
    );
  refresh();
  tray.on('click', showWindow);
}

app.on('second-instance', showWindow);
app.on('before-quit', () => {
  quitting = true;
  if (child) child.kill();
});

app.whenReady().then(async () => {
  settingsLib = await import('./lib/settings.js');
  settings = loadSettings();
  createWindow();
  if (!SMOKE) {
    buildTray();
    startUploader();
  }
});
```

- [ ] **Step 10: Smoke-test the app**

Run:
```bash
cd desktop && npm run smoke; cd ..
```
Expected: prints `SMOKE OK https://fast-stop-racing1.vercel.app/` and exits 0.
Then run all desktop tests from the root: `npm run test:desktop` → PASS.

- [ ] **Step 11: Commit**

```bash
git add desktop/package.json desktop/package-lock.json desktop/main.cjs desktop/preload.cjs desktop/lib desktop/uploader/child.mjs
git status --short   # must not list desktop/node_modules
git commit -m "feat(desktop): Electron app — site window, tray, origin-checked IPC, settings, uploader utility process"
```

---

### Task 5: Site side — session hand-off, version banner, upload settings card

**Files:**
- Create: `app/_lib/desktop.ts`, `app/_lib/desktop.test.ts`, `app/_components/desktop/DesktopBridge.tsx`, `app/_components/desktop/UploadSettingsCard.tsx`
- Modify: `app/layout.tsx`, `app/teams/[teamId]/telemetry/page.tsx`, `app/_lib/i18n.ts`

**Interfaces:**
- Consumes: `window.fastStop` contract from Task 4; `TeamRef` from `app/_lib/telemetry/types.ts`; `createClient` from `lib/supabase/client.ts`; `useT`.
- Produces: `MIN_DESKTOP_VERSION`, types `UploaderState`, `UploaderStatus`, `UploadSettings`, `DesktopAuth`, `FastStopDesktop`; `getDesktop()`, `isOlderVersion(version, min)`, `agoText(ms, nowMs, t)`, `statusLine(status, t, nowMs)`.

- [ ] **Step 1: Write the failing tests**

`app/_lib/desktop.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { isOlderVersion, agoText, statusLine, type UploaderStatus } from "./desktop";

const DICT: Record<string, string> = {
  upMinAgo: "{n} min ago",
  upHoursAgo: "{n} h ago",
  upDaysAgo: "{n} d ago",
};
const t = (k: string) => DICT[k] ?? k;

function st(p: Partial<UploaderStatus>): UploaderStatus {
  return { state: "idle", teamName: "Team", lastUploadAt: null, queued: 0, message: null, ...p };
}

describe("isOlderVersion", () => {
  it("compares dotted versions numerically", () => {
    expect(isOlderVersion("1.0.0", "1.0.0")).toBe(false);
    expect(isOlderVersion("0.9.9", "1.0.0")).toBe(true);
    expect(isOlderVersion("1.10.0", "1.9.0")).toBe(false);
    expect(isOlderVersion("1.2", "1.2.1")).toBe(true);
    expect(isOlderVersion("2.0.0", "1.9.9")).toBe(false);
  });
});

describe("agoText", () => {
  const now = 10_000_000;
  it("formats elapsed time", () => {
    expect(agoText(null, now, t)).toBe("upNever");
    expect(agoText(now - 30_000, now, t)).toBe("upJustNow");
    expect(agoText(now - 5 * 60_000, now, t)).toBe("5 min ago");
    expect(agoText(now - 3 * 3_600_000, now, t)).toBe("3 h ago");
    expect(agoText(now - 2 * 86_400_000, now, t)).toBe("2 d ago");
  });
});

describe("statusLine", () => {
  const now = 10_000_000;
  it("describes every state", () => {
    expect(statusLine(st({ state: "off" }), t, now)).toBe("upOff");
    expect(statusLine(st({ state: "signed-out" }), t, now)).toBe("upSignedOut");
    expect(statusLine(st({ state: "no-team" }), t, now)).toBe("upNoTeam");
    expect(statusLine(st({ state: "offline", queued: 2 }), t, now)).toBe("upOffline · 2 upQueued");
    expect(statusLine(st({ state: "error", message: "quota" }), t, now)).toBe("upError: quota");
    expect(statusLine(st({ state: "uploading" }), t, now)).toBe("upUploadingTo Team …");
    expect(statusLine(st({ lastUploadAt: now - 2 * 60_000, queued: 1 }), t, now)).toBe(
      "upUploadingTo Team · upLastUpload 2 min ago · 1 upQueued",
    );
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — cannot resolve `./desktop`.

- [ ] **Step 3: Implement `app/_lib/desktop.ts`**

```ts
// Contract between the Fast Stop site and the Fast Stop desktop app (desktop/preload.cjs).
export const MIN_DESKTOP_VERSION = "1.0.0";

export type UploaderState = "off" | "signed-out" | "no-team" | "idle" | "uploading" | "offline" | "error";

export interface UploaderStatus {
  state: UploaderState;
  teamName: string | null;
  lastUploadAt: number | null;
  queued: number;
  message: string | null;
}

export interface UploadSettings {
  enabled: boolean;
  teamId: string | null;
  teamName: string | null;
  telemetryDir: string | null;
}

export interface DesktopAuth {
  accessToken: string;
  userId: string;
  driverName: string | null;
  supabaseUrl: string;
  supabaseKey: string;
}

export interface FastStopDesktop {
  isApp: true;
  version: string;
  setAuth(auth: DesktopAuth): Promise<void>;
  clearAuth(): Promise<void>;
  getSettings(): Promise<UploadSettings>;
  setSettings(patch: Partial<UploadSettings>): Promise<UploadSettings>;
  getStatus(): Promise<UploaderStatus>;
  onStatus(cb: (s: UploaderStatus) => void): () => void;
  uploadPastSessions(): Promise<void>;
  pickFolder(): Promise<string | null>;
}

declare global {
  interface Window {
    fastStop?: FastStopDesktop;
  }
}

export function getDesktop(): FastStopDesktop | null {
  if (typeof window === "undefined") return null;
  return window.fastStop?.isApp ? window.fastStop : null;
}

export function isOlderVersion(version: string, min: string): boolean {
  const parse = (v: string) => v.split(".").map((x) => parseInt(x, 10) || 0);
  const a = parse(version);
  const b = parse(min);
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d < 0;
  }
  return false;
}

type T = (key: string) => string;

export function agoText(ms: number | null, nowMs: number, t: T): string {
  if (ms === null) return t("upNever");
  const min = Math.floor((nowMs - ms) / 60_000);
  if (min < 1) return t("upJustNow");
  if (min < 60) return t("upMinAgo").replace("{n}", String(min));
  const h = Math.floor(min / 60);
  if (h < 24) return t("upHoursAgo").replace("{n}", String(h));
  return t("upDaysAgo").replace("{n}", String(Math.floor(h / 24)));
}

export function statusLine(s: UploaderStatus, t: T, nowMs: number): string {
  switch (s.state) {
    case "off":
      return t("upOff");
    case "signed-out":
      return t("upSignedOut");
    case "no-team":
      return t("upNoTeam");
    case "offline":
      return `${t("upOffline")} · ${s.queued} ${t("upQueued")}`;
    case "error":
      return `${t("upError")}: ${s.message ?? ""}`;
    case "uploading":
      return `${t("upUploadingTo")} ${s.teamName ?? ""} …`;
    default:
      return `${t("upUploadingTo")} ${s.teamName ?? ""} · ${t("upLastUpload")} ${agoText(s.lastUploadAt, nowMs, t)} · ${s.queued} ${t("upQueued")}`;
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Add translations**

First confirm none exist: `grep -nE '^\s+(desktopUpdate|up[A-Z][A-Za-z]+):' app/_lib/i18n.ts` → no output.
Append each block as the last entries of its dictionary (before its closing `};`).

`en`:
```ts
  // desktop app
  desktopUpdate: "A new version of the Fast Stop app is available — please install it.",
  upTitle: "Lap upload (this PC)",
  upTeam: "Upload laps to",
  upChooseTeam: "Choose a team…",
  upEnabled: "Upload automatically",
  upFolder: "Telemetry folder",
  upChange: "Change…",
  upPast: "Upload past sessions",
  upOff: "Uploading is turned off.",
  upSignedOut: "Sign in again to upload laps.",
  upNoTeam: "Choose a team to start uploading.",
  upOffline: "Offline — will retry",
  upQueued: "queued",
  upError: "Upload problem",
  upUploadingTo: "Uploading to",
  upLastUpload: "last upload",
  upNever: "never",
  upJustNow: "just now",
  upMinAgo: "{n} min ago",
  upHoursAgo: "{n} h ago",
  upDaysAgo: "{n} d ago",
```
`fr`:
```ts
  // desktop app
  desktopUpdate: "Une nouvelle version de l'application Fast Stop est disponible — veuillez l'installer.",
  upTitle: "Envoi des tours (ce PC)",
  upTeam: "Envoyer les tours à",
  upChooseTeam: "Choisir une équipe…",
  upEnabled: "Envoi automatique",
  upFolder: "Dossier de télémétrie",
  upChange: "Modifier…",
  upPast: "Envoyer les sessions passées",
  upOff: "L'envoi est désactivé.",
  upSignedOut: "Reconnectez-vous pour envoyer des tours.",
  upNoTeam: "Choisissez une équipe pour commencer l'envoi.",
  upOffline: "Hors ligne — nouvel essai bientôt",
  upQueued: "en attente",
  upError: "Problème d'envoi",
  upUploadingTo: "Envoi vers",
  upLastUpload: "dernier envoi",
  upNever: "jamais",
  upJustNow: "à l'instant",
  upMinAgo: "il y a {n} min",
  upHoursAgo: "il y a {n} h",
  upDaysAgo: "il y a {n} j",
```
`pt`:
```ts
  // desktop app
  desktopUpdate: "Há uma nova versão do app Fast Stop — instale-a, por favor.",
  upTitle: "Envio de voltas (este PC)",
  upTeam: "Enviar voltas para",
  upChooseTeam: "Escolha uma equipe…",
  upEnabled: "Enviar automaticamente",
  upFolder: "Pasta de telemetria",
  upChange: "Alterar…",
  upPast: "Enviar sessões anteriores",
  upOff: "O envio está desativado.",
  upSignedOut: "Entre novamente para enviar voltas.",
  upNoTeam: "Escolha uma equipe para começar a enviar.",
  upOffline: "Offline — vai tentar de novo",
  upQueued: "na fila",
  upError: "Problema no envio",
  upUploadingTo: "Enviando para",
  upLastUpload: "último envio",
  upNever: "nunca",
  upJustNow: "agora mesmo",
  upMinAgo: "há {n} min",
  upHoursAgo: "há {n} h",
  upDaysAgo: "há {n} d",
```
`de`:
```ts
  // desktop app
  desktopUpdate: "Eine neue Version der Fast-Stop-App ist verfügbar – bitte installieren.",
  upTitle: "Runden-Upload (dieser PC)",
  upTeam: "Runden hochladen zu",
  upChooseTeam: "Team wählen…",
  upEnabled: "Automatisch hochladen",
  upFolder: "Telemetrie-Ordner",
  upChange: "Ändern…",
  upPast: "Frühere Sessions hochladen",
  upOff: "Upload ist ausgeschaltet.",
  upSignedOut: "Bitte erneut anmelden, um Runden hochzuladen.",
  upNoTeam: "Wähle ein Team, um mit dem Upload zu beginnen.",
  upOffline: "Offline – neuer Versuch folgt",
  upQueued: "in Warteschlange",
  upError: "Upload-Problem",
  upUploadingTo: "Upload zu",
  upLastUpload: "letzter Upload",
  upNever: "nie",
  upJustNow: "gerade eben",
  upMinAgo: "vor {n} Min.",
  upHoursAgo: "vor {n} Std.",
  upDaysAgo: "vor {n} T.",
```
`es`:
```ts
  // desktop app
  desktopUpdate: "Hay una nueva versión de la app Fast Stop — instálala, por favor.",
  upTitle: "Subida de vueltas (este PC)",
  upTeam: "Subir vueltas a",
  upChooseTeam: "Elige un equipo…",
  upEnabled: "Subir automáticamente",
  upFolder: "Carpeta de telemetría",
  upChange: "Cambiar…",
  upPast: "Subir sesiones anteriores",
  upOff: "La subida está desactivada.",
  upSignedOut: "Vuelve a iniciar sesión para subir vueltas.",
  upNoTeam: "Elige un equipo para empezar a subir.",
  upOffline: "Sin conexión — se reintentará",
  upQueued: "en cola",
  upError: "Problema al subir",
  upUploadingTo: "Subiendo a",
  upLastUpload: "última subida",
  upNever: "nunca",
  upJustNow: "ahora mismo",
  upMinAgo: "hace {n} min",
  upHoursAgo: "hace {n} h",
  upDaysAgo: "hace {n} d",
```

- [ ] **Step 6: Write `app/_components/desktop/DesktopBridge.tsx`**

```tsx
"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/app/_components/LanguageProvider";
import { getDesktop, isOlderVersion, MIN_DESKTOP_VERSION, type DesktopAuth } from "@/app/_lib/desktop";

function toAuth(s: Session): DesktopAuth {
  const name = s.user.user_metadata?.full_name;
  return {
    accessToken: s.access_token,
    userId: s.user.id,
    driverName: typeof name === "string" && name ? name : null,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!,
    supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  };
}

/** Only does anything inside the Fast Stop desktop app: hands the current
 *  session to the uploader and warns when the app is too old. */
export default function DesktopBridge() {
  const t = useT();
  const pathname = usePathname();
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    const d = getDesktop();
    if (d) setOutdated(isOlderVersion(d.version, MIN_DESKTOP_VERSION));
  }, []);

  useEffect(() => {
    const d = getDesktop();
    if (!d) return;
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) void d.setAuth(toAuth(data.session));
      else void d.clearAuth();
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) void d.setAuth(toAuth(session));
      else void d.clearAuth();
    });
    return () => data.subscription.unsubscribe();
  }, [pathname]);

  if (!outdated) return null;
  return <div className="bg-amber-900/60 px-4 py-2 text-center text-sm text-amber-100">{t("desktopUpdate")}</div>;
}
```

- [ ] **Step 7: Mount it in `app/layout.tsx`**

Add the import:
```tsx
import DesktopBridge from "@/app/_components/desktop/DesktopBridge";
```
and replace:
```tsx
        <LanguageProvider lang={lang}>{children}</LanguageProvider>
```
with:
```tsx
        <LanguageProvider lang={lang}>
          <DesktopBridge />
          {children}
        </LanguageProvider>
```

- [ ] **Step 8: Write `app/_components/desktop/UploadSettingsCard.tsx`**

```tsx
"use client";

import { useEffect, useState } from "react";
import { useT } from "@/app/_components/LanguageProvider";
import type { TeamRef } from "@/app/_lib/telemetry/types";
import {
  getDesktop,
  statusLine,
  type FastStopDesktop,
  type UploadSettings,
  type UploaderStatus,
} from "@/app/_lib/desktop";

/** Upload settings for this PC — rendered only inside the Fast Stop desktop app. */
export default function UploadSettingsCard({ teams }: { teams: TeamRef[] }) {
  const t = useT();
  const [desktop, setDesktop] = useState<FastStopDesktop | null>(null);
  const [settings, setSettings] = useState<UploadSettings | null>(null);
  const [status, setStatus] = useState<UploaderStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const d = getDesktop();
    if (!d) return;
    setDesktop(d);
    void d.getSettings().then(setSettings);
    void d.getStatus().then(setStatus);
    const off = d.onStatus(setStatus);
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, []);

  if (!desktop || !settings) return null;
  const d = desktop;

  async function update(patch: Partial<UploadSettings>) {
    setSettings(await d.setSettings(patch));
  }

  return (
    <section className="mb-6 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4 text-sm">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-neutral-400">{t("upTitle")}</h2>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="up-team" className="mb-1 block text-xs text-neutral-500">{t("upTeam")}</label>
          <select
            id="up-team"
            value={settings.teamId ?? ""}
            onChange={(e) => {
              const team = teams.find((tm) => tm.id === e.target.value);
              void update({ teamId: team?.id ?? null, teamName: team?.name ?? null });
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-3 py-2 text-neutral-100"
          >
            <option value="">{t("upChooseTeam")}</option>
            {teams.map((tm) => (
              <option key={tm.id} value={tm.id}>{tm.name}</option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 py-2 text-neutral-300">
          <input
            type="checkbox"
            className="accent-emerald-500"
            checked={settings.enabled}
            onChange={(e) => void update({ enabled: e.target.checked })}
          />
          {t("upEnabled")}
        </label>
        <div className="min-w-0 flex-1">
          <div className="mb-1 text-xs text-neutral-500">{t("upFolder")}</div>
          <div className="flex items-center gap-2">
            <span className="truncate font-mono text-xs text-neutral-300">{settings.telemetryDir}</span>
            <button
              type="button"
              className="shrink-0 text-emerald-400 hover:underline"
              onClick={async () => {
                const p = await d.pickFolder();
                if (p) await update({ telemetryDir: p });
              }}
            >
              {t("upChange")}
            </button>
          </div>
        </div>
        <button
          type="button"
          className="rounded-lg border border-neutral-700 px-3 py-2 text-neutral-200 hover:border-emerald-600"
          onClick={() => void d.uploadPastSessions()}
        >
          {t("upPast")}
        </button>
      </div>
      {status && <p className="mt-3 text-neutral-400">{statusLine(status, t, now)}</p>}
    </section>
  );
}
```

- [ ] **Step 9: Show the card on the telemetry page**

In `app/teams/[teamId]/telemetry/page.tsx` add the import:
```tsx
import UploadSettingsCard from "@/app/_components/desktop/UploadSettingsCard";
```
and directly above `<TelemetryBrowser` insert:
```tsx
      <UploadSettingsCard teams={myTeams.map(({ id, name }) => ({ id, name }))} />
```

- [ ] **Step 10: Verify**

Run: `npm test && npm run typecheck && npm run build`
Expected: all green.

- [ ] **Step 11: Commit**

```bash
git add app/_lib/desktop.ts app/_lib/desktop.test.ts app/_components/desktop app/layout.tsx app/teams/[teamId]/telemetry/page.tsx app/_lib/i18n.ts
git commit -m "feat(site): desktop app bridge — session hand-off, version banner, upload settings card"
```

---

### Task 6: End-to-end run, deploy, installer

**Files:** none (manual + build)

- [ ] **Step 1: Run every suite**

Run: `npm run test:desktop && npm test && npm run typecheck && npm run build && (cd desktop && npm run smoke)`
Expected: all green; `SMOKE OK …`.

- [ ] **Step 2 (user): Try the app against the local site**

Terminal 1 (repo root): `npm run dev`
Terminal 2: `cd desktop && npm run start:local`
In the app window: sign in → open your team → **Telemetry**:
- The **Lap upload (this PC)** card is visible (it is not visible in a normal browser).
- Pick your team → the status reads "Uploading to <team> · last upload never · 0 queued".
- Click **Upload past sessions** → within ~10 s the status settles; the sessions seeded in Plan 2 are skipped (no duplicates in the leaderboard), short files are ignored.
- Close the window → the app stays in the tray; tray **Open Fast Stop** brings it back; **Quit** exits.

- [ ] **Step 3 (user): Real session**

With the app running (tray), drive a few laps in iRacing, then leave the car. Within ~10 s of leaving the car the status shows "last upload just now" and the new laps appear on the team leaderboard.

- [ ] **Step 4: Deploy the site (ask the user first — production)**

```bash
git push origin main
```
Wait for Vercel to finish; then `cd desktop && npm start` (production URL) → sign in → the upload card appears on the live site too.

- [ ] **Step 5: Build the installer**

```bash
cd desktop && npm run dist
```
Expected: `desktop/release/Fast Stop Setup 1.0.0.exe` (path printed by electron-builder). `git status` shows nothing from `desktop/release/`.

- [ ] **Step 6 (user): Install and share**

Run the installer (SmartScreen: **More info → Run anyway**), sign in, pick the team, enable **Start with Windows** from the tray. Send the same `.exe` to your friend; they sign up / sign in, join the team with the join code, pick the team in the upload card, and drive.
