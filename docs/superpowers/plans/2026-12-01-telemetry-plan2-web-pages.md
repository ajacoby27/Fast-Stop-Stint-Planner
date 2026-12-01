# Telemetry Plan 2 — Lap Pipeline Core + Web Telemetry Pages

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn real iRacing `.ibt` files into uploaded laps (via a dev seed script) and show them on a team telemetry page with a leaderboard, one-click compares, and a multi-lap compare viewer.

**Architecture:** A plain-JS lap pipeline lives in `desktop/uploader/` (Primus's `.ibt` parser/converter copied in, plus `lap-records.js` and `upload.js`); Plan 3's desktop app will reuse it unchanged. A dev seed script uses the same pipeline so the web pages can be built against real data now. The web side adds pure, tested TypeScript helpers under `app/_lib/telemetry/` and pages under `app/teams/[teamId]/telemetry/`; lap blobs are downloaded in the browser from Supabase Storage (RLS-protected) and gunzipped with `DecompressionStream`.

**Tech Stack:** Next.js 15 (App Router, server actions), React 19, Tailwind v4, Supabase JS v2, Vitest (web), `node --test` (desktop/uploader, same as Primus), Node 24.

**Spec:** `docs/superpowers/specs/2026-12-01-team-telemetry-desktop-design.md`

## Global Constraints

- Lap blob format: `{ format: 'fast-stop-lap-v1', meta, axis: { dist, time }, channels }`, gzip-compressed, at storage key `{user_id}/{lap_id}.json.gz` in bucket `laps`.
- `laps` row columns (from Plan 1): `id, created_at, team_id, user_id, driver_name, car, car_name, track, track_name, session_type, session_key, lap_number, lap_time_ms, sectors_ms, is_session_best, storage_path, driven_at`.
- `session_type` is stored already bucketed: one of `practice | qualify | race | other`.
- `lap_number` = 1-based position of the lap in its `.ibt` file's lap list (iRacing's own lap counter repeats after resets, so it is not unique). iRacing's counter is kept in the blob as `meta.iracingLap`.
- Only laps that are `complete`, have iRacing lap counter > 0, and are ≥ 0.85 × the session's median clean lap time are uploaded.
- Compare: max 4 laps. First lap in the URL is the delta reference.
- All new UI strings go through `app/_lib/i18n.ts` in all 5 languages (en/fr/pt/de/es).
- Desktop/uploader code is plain ESM JavaScript with `node:test` tests (Primus style); web code is TypeScript with Vitest.
- Never commit `.env.local`, passwords or keys.

## File Structure

**Lap pipeline (plain JS, reused by Plan 3):**
- `desktop/uploader/ibt.js` — copied verbatim from Primus.
- `desktop/uploader/fake-ibt.js` — copied verbatim from Primus (test helper).
- `desktop/uploader/convert.js` — copied from Primus + 2 small additions (`timeSec` per lap, `sessionNum` channel).
- `desktop/uploader/ibt.test.js`, `convert.test.js` — copied Primus tests (+1 new test).
- `desktop/uploader/lap-records.js` (+ test) — `.ibt` buffer → uploadable lap records.
- `desktop/uploader/upload.js` (+ test) — records → Storage + `laps` rows, idempotent.
- `scripts/seed-laps.mjs` — dev tool: sign in, upload `.ibt` files to a team.

**Web (TypeScript):**
- `app/_lib/telemetry/types.ts` — `LapRow`, `LapFile`, `TeamRef`.
- `app/_lib/telemetry/leaderboard.ts` (+ test) — combos, leaderboard, compare picks, formatting.
- `app/_lib/telemetry/align.ts` (+ test) — interpolation, delta, nearest index.
- `app/_lib/telemetry/compareUrl.ts` (+ test) — lap-id URL param parse/build.
- `app/_lib/telemetry/gunzip.ts` (+ test) — gzip Blob → JSON.
- `app/_lib/telemetry/queries.ts` — server-side Supabase queries.
- `app/teams/[teamId]/telemetry/actions.ts` — delete / move lap server actions.
- `app/teams/[teamId]/telemetry/page.tsx` — leaderboard page (server).
- `app/teams/[teamId]/telemetry/compare/page.tsx` — compare page (server).
- `app/_components/telemetry/TelemetryBrowser.tsx` — leaderboard UI (client).
- `app/_components/telemetry/CompareView.tsx` — loads blobs, lays out charts (client).
- `app/_components/telemetry/TraceChart.tsx` — one canvas trace chart (client).
- `app/_components/telemetry/TrackMap.tsx` — GPS map with cursor dots (client).
- Modify `app/teams/[teamId]/page.tsx` — link to Telemetry.
- Modify `app/_lib/i18n.ts` — new keys ×5 languages.
- Modify `package.json` — `test:desktop` script; `vitest.config.ts` unchanged.

---

### Task 1: Copy the Primus `.ibt` parser/converter into `desktop/uploader/`

**Files:**
- Create: `desktop/uploader/ibt.js`, `desktop/uploader/fake-ibt.js`, `desktop/uploader/convert.js`, `desktop/uploader/ibt.test.js`, `desktop/uploader/convert.test.js` (copies)
- Modify: `desktop/uploader/convert.js` (two additions), `desktop/uploader/convert.test.js` (one new test), `package.json`

**Interfaces:**
- Produces: `convertSession(buf)` → `{ json: { format:'primus-telemetry-v2', meta:{car,track,driver,date,session,sectorsPct}, laps:[{ lap, lapTime, timeSec, complete, axis:{dist,time}, channels:{speed,throttle,brake,gear,rpm,steering,fuel,latG,longG,lat,lon,sessionNum,tyreTemp?} }] }, ... }`; `parseIbt(buf)` → `{ sessionYaml, getVar(name), tickRate, recordCount }`; `makeFakeIbt(vars, {sessionYaml})`, `IBT_TYPE`.

- [ ] **Step 1: Copy the files**

```bash
cd /c/Users/alexa/OneDrive/Desktop/stint-planner
mkdir -p desktop/uploader
P="/c/Users/alexa/OneDrive/Desktop/Primus Systems/scripts/telemetry"
cp "$P/ibt.js" "$P/fake-ibt.js" "$P/convert.js" "$P/ibt.test.js" "$P/convert.test.js" desktop/uploader/
sed -i 's#scripts/telemetry/#desktop/uploader/#' desktop/uploader/*.js
```

- [ ] **Step 2: Add the test script to `package.json`**

In `"scripts"`, add after `"test": "vitest run",`:
```json
    "test:desktop": "node --test \"desktop/**/*.test.js\"",
```

- [ ] **Step 3: Run the copied tests — they must pass unchanged**

Run: `npm run test:desktop`
Expected: all tests pass (`# fail 0`).

- [ ] **Step 4: Write the failing test for the two additions**

Append to `desktop/uploader/convert.test.js`:
```js
test('convertSession exposes timeSec per lap and a sessionNum channel', () => {
  const buf = makeFakeIbt([
    { name: 'Lap', type: I, values: [1, 1, 2, 2, 3, 3] },
    { name: 'SessionTime', type: D, values: [10, 11, 12, 13.5, 15, 16] },
    { name: 'LapDist', type: F, values: [0, 2000, 0, 2000, 0, 2000] },
    { name: 'Speed', type: F, values: [40, 42, 38, 39, 41, 43] },
    { name: 'SessionNum', type: I, values: [0, 0, 2, 2, 2, 2] },
  ], { sessionYaml: SAMPLE_YAML });
  const { json } = convertSession(buf);
  assert.ok(Math.abs(json.laps[0].timeSec - 2.0) < 1e-6);
  assert.ok(Math.abs(json.laps[1].timeSec - 3.0) < 1e-6);
  assert.equal(json.laps[2].timeSec, null);          // incomplete lap
  assert.deepEqual(json.laps[1].channels.sessionNum, [2, 2]);
});
```

- [ ] **Step 5: Run it to verify it fails**

Run: `npm run test:desktop`
Expected: FAIL in the new test (`timeSec` is `undefined`).

- [ ] **Step 6: Implement the two additions in `desktop/uploader/convert.js`**

In the `SCALAR` map, add after the `lon:` line:
```js
  sessionNum: { v: 'SessionNum',     fn: (x) => Math.round(x) },        // which session (practice/qualify/race) the sample is in
```
In `buildLap`, change the returned object to include `timeSec`:
```js
  return {
    lap: seg.lap,
    lapTime: seg.complete ? fmtLapMs(seg.timeSec * 1000) : null,
    timeSec: seg.complete ? seg.timeSec : null,
    complete: seg.complete,
    axis: { dist, time },
    channels,
  };
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `npm run test:desktop`
Expected: PASS, `# fail 0`.

- [ ] **Step 8: Commit**

```bash
git add desktop/uploader package.json
git commit -m "feat(uploader): copy Primus .ibt parser/converter; add timeSec + sessionNum"
```

---

### Task 2: `lap-records.js` — `.ibt` → uploadable lap records

**Files:**
- Create: `desktop/uploader/lap-records.js`
- Test: `desktop/uploader/lap-records.test.js`

**Interfaces:**
- Consumes: `convertSession`, `parseIbt` (Task 1).
- Produces:
  - `extractIds(yaml)` → `{ car, carName, track, trackName, driver, subSessionId, sessionTypes: {[num]: string} }`
  - `sessionBucket(type)` → `'practice'|'qualify'|'race'|'other'`
  - `parseFileDate(fileName)` → `Date | null`
  - `sectorTimesMs(dist, time, sectorsPct, lapTimeMs)` → `number[]`
  - `buildLapRecords(buf, { fileName, drivenAt: Date })` → `{ sessionKey: string, records: LapRecord[] }` where
    `LapRecord = { lapNumber, lapTimeMs, sectorsMs, isSessionBest, sessionType, drivenAt (ISO string), car, carName, track, trackName, iracingDriver, file }` and `file` is the lap blob object.

- [ ] **Step 1: Write the failing tests**

`desktop/uploader/lap-records.test.js`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeFakeIbt, IBT_TYPE } from './fake-ibt.js';
import { extractIds, sessionBucket, parseFileDate, sectorTimesMs, buildLapRecords } from './lap-records.js';

const F = IBT_TYPE.float, I = IBT_TYPE.int, D = IBT_TYPE.double;

const YAML = [
  'WeekendInfo:',
  ' TrackName: spa',
  ' TrackDisplayName: Spa-Francorchamps',
  ' TrackConfigName: Grand Prix',
  ' SubSessionID: 777',
  'SessionInfo:',
  ' Sessions:',
  ' - SessionNum: 0',
  '   SessionType: Practice',
  ' - SessionNum: 2',
  '   SessionType: Race',
  'DriverInfo:',
  ' DriverCarIdx: 1',
  ' Drivers:',
  '  - CarIdx: 0',
  '    UserName: Some Body',
  '    CarScreenName: McLaren 720S GT3',
  '    CarPath: mclaren720sgt3',
  '  - CarIdx: 1',
  '    UserName: Alex Jacoby',
  '    CarScreenName: Ferrari 296 GT3',
  '    CarPath: ferrari296gt3',
  'SplitTimeInfo:',
  ' Sectors:',
  '  - SectorNum: 0',
  '    SectorStartPct: 0.000000',
  '  - SectorNum: 1',
  '    SectorStartPct: 0.400000',
  '  - SectorNum: 2',
  '    SectorStartPct: 0.750000',
  '',
].join('\n');

// Lap 0 (out lap, excluded: counter 0), lap 1 = 3.0s (practice), lap 2 = 3.2s (race),
// lap 3 = 1.8s (pathologically fast, excluded), lap 4 incomplete (no successor).
function sessionBuffer() {
  return makeFakeIbt([
    { name: 'Lap',         type: I, values: [0, 0,    1, 1, 1,    2, 2, 2,      3, 3, 3,     4, 4] },
    { name: 'SessionTime', type: D, values: [0, 1,    2, 3, 4,    5, 6, 7.2,    8.2, 9, 9.5, 10, 11] },
    { name: 'LapDist',     type: F, values: [0, 2000, 0, 1000, 2000, 0, 1000, 2000, 0, 1000, 2000, 0, 500] },
    { name: 'Speed',       type: F, values: [10, 10,  20, 20, 20, 30, 30, 30,   40, 40, 40,  50, 50] },
    { name: 'SessionNum',  type: I, values: [0, 0,    0, 0, 0,    2, 2, 2,      2, 2, 2,     2, 2] },
  ], { sessionYaml: YAML });
}

test('extractIds picks the player car by DriverCarIdx and builds stable ids', () => {
  const ids = extractIds(YAML);
  assert.equal(ids.car, 'ferrari296gt3');
  assert.equal(ids.carName, 'Ferrari 296 GT3');
  assert.equal(ids.track, 'spa|Grand Prix');
  assert.equal(ids.trackName, 'Spa-Francorchamps — Grand Prix');
  assert.equal(ids.driver, 'Alex Jacoby');
  assert.equal(ids.subSessionId, '777');
  assert.deepEqual(ids.sessionTypes, { 0: 'Practice', 2: 'Race' });
});

test('sessionBucket maps iRacing session names', () => {
  assert.equal(sessionBucket('Practice'), 'practice');
  assert.equal(sessionBucket('Offline Testing'), 'practice');
  assert.equal(sessionBucket('Lone Qualify'), 'qualify');
  assert.equal(sessionBucket('Open Qualify'), 'qualify');
  assert.equal(sessionBucket('Race'), 'race');
  assert.equal(sessionBucket('Heat Race'), 'race');
  assert.equal(sessionBucket(undefined), 'other');
});

test('parseFileDate reads the timestamp in iRacing .ibt names (local time)', () => {
  const d = parseFileDate('dallarap217_monza full 2026-12-01 10-10-55.ibt');
  assert.equal(d.getTime(), new Date(2026, 11, 1, 10, 10, 55).getTime());
  assert.equal(parseFileDate('nothing.ibt'), null);
});

test('sectorTimesMs splits a lap at the sector start fractions and sums to lap time', () => {
  const s = sectorTimesMs([0, 1000, 2000], [0, 1, 2], [0, 0.4, 0.75], 3000);
  assert.deepEqual(s, [800, 700, 1500]);
  assert.deepEqual(sectorTimesMs([0, 2000], [0, 2], [], 2000), []);
});

test('buildLapRecords keeps clean laps only, numbers them by file position, marks the best', () => {
  const drivenAt = new Date('2026-12-01T09:10:55Z');
  const { sessionKey, records } = buildLapRecords(sessionBuffer(), {
    fileName: 'ferrari296gt3_spa 2026-12-01 10-10-55.ibt',
    drivenAt,
  });
  assert.equal(sessionKey, '777:ferrari296gt3_spa 2026-12-01 10-10-55');
  assert.deepEqual(records.map((r) => r.lapNumber), [2, 3]);
  assert.deepEqual(records.map((r) => r.lapTimeMs), [3000, 3200]);
  assert.deepEqual(records.map((r) => r.isSessionBest), [true, false]);
  assert.deepEqual(records.map((r) => r.sessionType), ['practice', 'race']);
  assert.deepEqual(records[0].sectorsMs, [800, 700, 1500]);
  assert.equal(records[0].car, 'ferrari296gt3');
  assert.equal(records[0].trackName, 'Spa-Francorchamps — Grand Prix');
  assert.equal(records[0].drivenAt, drivenAt.toISOString());
  const f = records[0].file;
  assert.equal(f.format, 'fast-stop-lap-v1');
  assert.equal(f.meta.iracingLap, 1);
  assert.deepEqual(f.axis.dist, [0, 1000, 2000]);
  assert.deepEqual(f.channels.speed, [72, 72, 72]);   // 20 m/s -> km/h
  assert.equal(f.channels.sessionNum, undefined);     // internal channel stripped
});

test('buildLapRecords returns no records when nothing is clean', () => {
  const buf = makeFakeIbt([
    { name: 'Lap', type: I, values: [1, 1] },
    { name: 'SessionTime', type: D, values: [0, 1] },
    { name: 'LapDist', type: F, values: [0, 500] },
  ], { sessionYaml: YAML });
  assert.deepEqual(buildLapRecords(buf, { fileName: 'x.ibt', drivenAt: new Date(0) }).records, []);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test:desktop`
Expected: FAIL — `Cannot find module './lap-records.js'`.

- [ ] **Step 3: Implement `desktop/uploader/lap-records.js`**

```js
// desktop/uploader/lap-records.js
// Turns one .ibt file into the lap records Fast Stop uploads: clean laps only,
// stable car/track ids, per-lap session type, sector times, best-of-session flag.
import { parseIbt } from './ibt.js';
import { convertSession } from './convert.js';

const MIN_FRACTION_OF_MEDIAN = 0.85; // faster than this = cut/reset artefact, not a real lap

function field(text, key) {
  const m = text.match(new RegExp('(?:^|\\n)\\s*' + key + ':\\s*(.*)'));
  return m ? m[1].trim() : null;
}

export function extractIds(yaml) {
  yaml = yaml || '';
  const display = field(yaml, 'TrackDisplayName') || field(yaml, 'TrackName') || 'Unknown track';
  const internal = field(yaml, 'TrackName') || display;
  const config = field(yaml, 'TrackConfigName');
  const track = config ? internal + '|' + config : internal;
  const trackName = config && !display.includes(config) ? display + ' — ' + config : display;

  const driverIdx = parseInt(field(yaml, 'DriverCarIdx') || '0', 10);
  const blocks = yaml.split(/\n\s*-\s*CarIdx:\s*/).slice(1);
  const pick = blocks.find((b) => parseInt(b, 10) === driverIdx) || blocks[0] || '';
  const car = field(pick, 'CarPath') || 'unknown';
  const carName = field(pick, 'CarScreenName') || car;
  const driver = field(pick, 'UserName') || 'Unknown';

  const sessionTypes = {};
  for (const b of yaml.split(/\n\s*-\s*SessionNum:\s*/).slice(1)) {
    const num = parseInt(b, 10);
    const type = field(b, 'SessionType');
    if (Number.isFinite(num) && type && !(num in sessionTypes)) sessionTypes[num] = type;
  }
  return { car, carName, track, trackName, driver, subSessionId: field(yaml, 'SubSessionID') || '0', sessionTypes };
}

export function sessionBucket(type) {
  const t = String(type || '').toLowerCase();
  if (t.includes('qual')) return 'qualify';
  if (t.includes('race')) return 'race';
  if (t.includes('practice') || t.includes('warmup') || t.includes('test')) return 'practice';
  return 'other';
}

export function parseFileDate(fileName) {
  const m = String(fileName).match(/(\d{4})-(\d{2})-(\d{2}) (\d{2})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

function interpAt(dist, vals, d) {
  const n = dist.length;
  if (d <= dist[0]) return vals[0];
  if (d >= dist[n - 1]) return vals[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] <= d) lo = mid; else hi = mid;
  }
  const span = dist[hi] - dist[lo];
  return span > 0 ? vals[lo] + (vals[hi] - vals[lo]) * (d - dist[lo]) / span : vals[lo];
}

export function sectorTimesMs(dist, time, sectorsPct, lapTimeMs) {
  const pct = [...(sectorsPct || [])].filter((p) => p >= 0 && p < 1).sort((a, b) => a - b);
  if (pct.length < 2 || !dist.length) return [];
  if (pct[0] > 0.001) pct.unshift(0);
  const lapLen = dist[dist.length - 1];
  const out = [];
  let acc = 0;
  for (let k = 1; k < pct.length; k++) {
    const ms = Math.round(interpAt(dist, time, pct[k] * lapLen) * 1000) - acc;
    out.push(ms);
    acc += ms;
  }
  out.push(lapTimeMs - acc);
  return out;
}

export function buildLapRecords(buf, { fileName, drivenAt }) {
  const ids = extractIds(parseIbt(buf).sessionYaml);
  const sessionKey = ids.subSessionId + ':' + String(fileName).replace(/\.ibt$/i, '');
  let json;
  try {
    json = convertSession(buf).json;
  } catch {
    return { sessionKey, records: [] };
  }
  const sectorsPct = json.meta.sectorsPct || [];

  const candidates = json.laps
    .map((l, i) => ({ l, lapNumber: i + 1 }))
    .filter(({ l }) => l.complete && l.lap > 0 && l.timeSec > 0);
  const times = candidates.map((c) => c.l.timeSec).sort((a, b) => a - b);
  const median = times.length ? times[Math.floor(times.length / 2)] : 0;
  const kept = candidates.filter((c) => c.l.timeSec >= median * MIN_FRACTION_OF_MEDIAN);
  const best = kept.reduce((b, c) => (!b || c.l.timeSec < b.l.timeSec ? c : b), null);

  const records = kept.map((c) => {
    const lapTimeMs = Math.round(c.l.timeSec * 1000);
    const { sessionNum, ...channels } = c.l.channels;
    const sessionType = sessionBucket(ids.sessionTypes[sessionNum ? sessionNum[0] : 0]);
    return {
      lapNumber: c.lapNumber,
      lapTimeMs,
      sectorsMs: sectorTimesMs(c.l.axis.dist, c.l.axis.time, sectorsPct, lapTimeMs),
      isSessionBest: c === best,
      sessionType,
      drivenAt: drivenAt.toISOString(),
      car: ids.car,
      carName: ids.carName,
      track: ids.track,
      trackName: ids.trackName,
      iracingDriver: ids.driver,
      file: {
        format: 'fast-stop-lap-v1',
        meta: {
          car: ids.car, carName: ids.carName, track: ids.track, trackName: ids.trackName,
          driver: ids.driver, sessionType, lapNumber: c.lapNumber, iracingLap: c.l.lap,
          lapTimeMs, sectorsPct,
        },
        axis: c.l.axis,
        channels,
      },
    };
  });
  return { sessionKey, records };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:desktop`
Expected: PASS, `# fail 0`.

- [ ] **Step 5: Smoke-test on a real file**

```bash
node -e "
import('./desktop/uploader/lap-records.js').then(({buildLapRecords, parseFileDate}) => {
  const fs = require('fs'), path = require('path');
  const dir = process.env.USERPROFILE + '/OneDrive/Documents/iRacing/telemetry';
  const f = fs.readdirSync(dir).filter(n => n.endsWith('.ibt')).sort().pop();
  const s = buildLapRecords(fs.readFileSync(path.join(dir, f)), { fileName: f, drivenAt: parseFileDate(f) });
  console.log(f, s.sessionKey, s.records.length + ' laps');
  for (const r of s.records) console.log(r.lapNumber, r.lapTimeMs, r.sessionType, r.isSessionBest ? 'BEST' : '', r.sectorsMs.join('/'), r.car, r.track);
});"
```
Expected: one line per clean lap with plausible times, sector times summing to the lap time, a single `BEST`, and `car`/`track` like `dallarap217` / `monza|Full` (or similar).

- [ ] **Step 6: Commit**

```bash
git add desktop/uploader/lap-records.js desktop/uploader/lap-records.test.js
git commit -m "feat(uploader): lap-records — clean laps, ids, sectors, session type, best flag"
```

---

### Task 3: `upload.js` — idempotent upload of a session's laps

**Files:**
- Create: `desktop/uploader/upload.js`
- Test: `desktop/uploader/upload.test.js`

**Interfaces:**
- Consumes: `{ sessionKey, records }` from `buildLapRecords` (Task 2); a supabase-js v2 client signed in as the user.
- Produces: `uploadSession(supabase, { teamId, userId, driverName, session })` → `Promise<{ uploaded: number, skipped: number }>`; throws `Error` with a readable message on non-duplicate failures.

- [ ] **Step 1: Write the failing tests**

`desktop/uploader/upload.test.js`:
```js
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
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test:desktop`
Expected: FAIL — `Cannot find module './upload.js'`.

- [ ] **Step 3: Implement `desktop/uploader/upload.js`**

```js
// desktop/uploader/upload.js
// Uploads one session's lap records: gzip blob to Storage, then the laps row.
// Idempotent: laps already in the table for (user, session_key) are skipped, and a
// duplicate-key race removes the just-uploaded blob so no orphans are left.
import zlib from 'node:zlib';
import { randomUUID } from 'node:crypto';

export async function uploadSession(supabase, { teamId, userId, driverName, session }) {
  const { data: existing, error: exErr } = await supabase
    .from('laps')
    .select('lap_number')
    .eq('user_id', userId)
    .eq('session_key', session.sessionKey);
  if (exErr) throw new Error('Could not check existing laps: ' + exErr.message);
  const have = new Set((existing || []).map((r) => r.lap_number));

  let uploaded = 0, skipped = 0;
  for (const r of session.records) {
    if (have.has(r.lapNumber)) { skipped++; continue; }
    const id = randomUUID();
    const path = userId + '/' + id + '.json.gz';
    const body = zlib.gzipSync(JSON.stringify(r.file));

    const up = await supabase.storage.from('laps').upload(path, body, { contentType: 'application/gzip', upsert: false });
    if (up.error) throw new Error('Upload failed: ' + up.error.message);

    const ins = await supabase.from('laps').insert({
      id,
      team_id: teamId,
      user_id: userId,
      driver_name: driverName || r.iracingDriver,
      car: r.car,
      car_name: r.carName,
      track: r.track,
      track_name: r.trackName,
      session_type: r.sessionType,
      session_key: session.sessionKey,
      lap_number: r.lapNumber,
      lap_time_ms: r.lapTimeMs,
      sectors_ms: r.sectorsMs,
      is_session_best: r.isSessionBest,
      storage_path: path,
      driven_at: r.drivenAt,
    });
    if (ins.error) {
      await supabase.storage.from('laps').remove([path]);
      if (ins.error.code === '23505') { skipped++; continue; }
      throw new Error('Saving lap failed: ' + ins.error.message);
    }
    uploaded++;
  }
  return { uploaded, skipped };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test:desktop`
Expected: PASS, `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add desktop/uploader/upload.js desktop/uploader/upload.test.js
git commit -m "feat(uploader): idempotent session upload to Storage + laps table"
```

---

### Task 4: Dev seed script + real upload

**Files:**
- Create: `scripts/seed-laps.mjs`

**Interfaces:**
- Consumes: `buildLapRecords`, `parseFileDate` (Task 2), `uploadSession` (Task 3), env `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (from `.env.local`), `SEED_EMAIL`, `SEED_PASSWORD`.

- [ ] **Step 1: Write `scripts/seed-laps.mjs`**

```js
// scripts/seed-laps.mjs — DEV TOOL: upload laps from .ibt files to a team, as you.
// PowerShell:
//   $env:SEED_EMAIL="you@example.com"; $env:SEED_PASSWORD="your-password"
//   node --env-file=.env.local scripts/seed-laps.mjs <teamId> "<file.ibt>" ["<file2.ibt>" ...]
// The team id is the last part of the team page URL: /teams/<teamId>
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { buildLapRecords, parseFileDate } from '../desktop/uploader/lap-records.js';
import { uploadSession } from '../desktop/uploader/upload.js';

const [teamId, ...files] = process.argv.slice(2);
const { SEED_EMAIL, SEED_PASSWORD, NEXT_PUBLIC_SUPABASE_URL: URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY } = process.env;

if (!teamId || files.length === 0) {
  console.error('Usage: node --env-file=.env.local scripts/seed-laps.mjs <teamId> <file.ibt> [...]');
  process.exit(1);
}
if (!URL || !KEY) { console.error('Missing Supabase env — run with --env-file=.env.local'); process.exit(1); }
if (!SEED_EMAIL || !SEED_PASSWORD) { console.error('Set SEED_EMAIL and SEED_PASSWORD first.'); process.exit(1); }

const supabase = createClient(URL, KEY, { auth: { persistSession: false } });
const { data, error } = await supabase.auth.signInWithPassword({ email: SEED_EMAIL, password: SEED_PASSWORD });
if (error) { console.error('Sign-in failed:', error.message); process.exit(1); }
const user = data.user;
const driverName = user.user_metadata?.full_name || null;

let failed = false;
for (const f of files) {
  const name = path.basename(f);
  try {
    const drivenAt = parseFileDate(name) || fs.statSync(f).mtime;
    const session = buildLapRecords(fs.readFileSync(f), { fileName: name, drivenAt });
    const res = await uploadSession(supabase, { teamId, userId: user.id, driverName, session });
    console.log(`${name}: ${session.records.length} clean laps -> uploaded ${res.uploaded}, already there ${res.skipped}`);
  } catch (e) {
    failed = true;
    console.error(`${name}: FAILED — ${e.message}`);
  }
}
await supabase.auth.signOut();
process.exit(failed ? 1 : 0);
```

- [ ] **Step 2: Commit**

```bash
git add scripts/seed-laps.mjs
git commit -m "chore: dev seed script to upload .ibt laps to a team"
```

- [ ] **Step 3 (user): Upload a real session**

In PowerShell in `stint-planner/` (the password stays in that terminal only):
```powershell
$env:SEED_EMAIL="<your login email>"; $env:SEED_PASSWORD="<your password>"
node --env-file=.env.local scripts/seed-laps.mjs <teamId> "$env:USERPROFILE\OneDrive\Documents\iRacing\telemetry\<a monza .ibt file>"
```
Expected: `…: N clean laps -> uploaded N, already there 0`.
Run the **same command again**. Expected: `uploaded 0, already there N` (idempotent).

- [ ] **Step 4 (user): Verify in Supabase SQL Editor**

```sql
select driver_name, car, track, session_type, lap_number, lap_time_ms, is_session_best, storage_path
from public.laps order by lap_time_ms limit 5;
select count(*) from storage.objects where bucket_id = 'laps';
```
Expected: rows match the seed output; object count equals row count.

---

### Task 5: Web pure helpers — types, leaderboard, align, compare URL, gunzip

**Files:**
- Create: `app/_lib/telemetry/types.ts`, `leaderboard.ts`, `align.ts`, `compareUrl.ts`, `gunzip.ts`
- Test: `app/_lib/telemetry/leaderboard.test.ts`, `align.test.ts`, `compareUrl.test.ts`, `gunzip.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `LapRow`, `LapFile`, `TeamRef = { id: string; name: string }`, `SessionFilter = "all"|"practice"|"qualify"|"race"`.
  - `leaderboard.ts`: `comboKey(r)`, `combos(rows): Combo[]`, `leaderboard(rows, key, filter, myUserId): { entries: LeaderEntry[]; fastestSectors: number[] }`, `meVsFastest(entries): string[] | null`, `compareToMyBest(entries, lapId): string[]`, `fmtLapMs(ms)`, `fmtGapMs(ms)`, `fmtSectorMs(ms)`.
  - `align.ts`: `interpAtDist(dist, vals, d)`, `deltaSeries(ref, lap)`, `nearestIndex(dist, d)`.
  - `compareUrl.ts`: `MAX_COMPARE = 4`, `parseLapIds(param)`, `compareHref(teamId, ids)`.
  - `gunzip.ts`: `gunzipJson<T>(blob: Blob): Promise<T>`.

- [ ] **Step 1: Write `app/_lib/telemetry/types.ts`**

```ts
export type SessionFilter = "all" | "practice" | "qualify" | "race";

export interface LapRow {
  id: string;
  user_id: string;
  driver_name: string;
  car: string;
  car_name: string;
  track: string;
  track_name: string;
  session_type: string;
  lap_number: number;
  lap_time_ms: number;
  sectors_ms: number[];
  is_session_best: boolean;
  storage_path: string;
  driven_at: string;
}

export interface LapFile {
  format: "fast-stop-lap-v1";
  meta: {
    car: string;
    carName: string;
    track: string;
    trackName: string;
    driver: string;
    sessionType: string;
    lapNumber: number;
    iracingLap: number;
    lapTimeMs: number;
    sectorsPct: number[];
  };
  axis: { dist: number[]; time: number[] };
  channels: Record<string, number[] | Record<string, number[]>>;
}

export interface TeamRef {
  id: string;
  name: string;
}

export const LAP_COLUMNS =
  "id, user_id, driver_name, car, car_name, track, track_name, session_type, lap_number, lap_time_ms, sectors_ms, is_session_best, storage_path, driven_at";
```

- [ ] **Step 2: Write the failing tests**

`app/_lib/telemetry/leaderboard.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import type { LapRow } from "./types";
import { combos, comboKey, leaderboard, meVsFastest, compareToMyBest, fmtLapMs, fmtGapMs, fmtSectorMs } from "./leaderboard";

function lap(p: Partial<LapRow> & { id: string; user_id: string; lap_time_ms: number }): LapRow {
  return {
    driver_name: p.user_id.toUpperCase(),
    car: "car1",
    car_name: "Car One",
    track: "trk|Full",
    track_name: "Track",
    session_type: "practice",
    lap_number: 1,
    sectors_ms: [],
    is_session_best: false,
    storage_path: `${p.user_id}/${p.id}.json.gz`,
    driven_at: "2026-12-01T10:00:00+00:00",
    ...p,
  };
}

const rows: LapRow[] = [
  lap({ id: "a1", user_id: "me", lap_time_ms: 101000, sectors_ms: [30000, 40000, 31000] }),
  lap({ id: "a2", user_id: "me", lap_time_ms: 100500, sectors_ms: [30500, 39000, 31000] }),
  lap({ id: "b1", user_id: "bob", lap_time_ms: 100000, sectors_ms: [29000, 40000, 31000] }),
  lap({ id: "b2", user_id: "bob", lap_time_ms: 99000, session_type: "qualify", sectors_ms: [28000, 40000, 31000] }),
  lap({ id: "c1", user_id: "cy", lap_time_ms: 95000, car: "car2", car_name: "Car Two", driven_at: "2026-12-02T10:00:00+00:00" }),
];

describe("combos", () => {
  it("groups by car+track, most recently driven first, with lap counts", () => {
    const c = combos(rows);
    expect(c.map((x) => x.key)).toEqual(["car2::trk|Full", "car1::trk|Full"]);
    expect(c[1]).toMatchObject({ carName: "Car One", trackName: "Track", lapCount: 4 });
  });
});

describe("leaderboard", () => {
  const key = comboKey({ car: "car1", track: "trk|Full" });

  it("one entry per driver with their best lap, sorted, with gaps", () => {
    const { entries } = leaderboard(rows, key, "all", "me");
    expect(entries.map((e) => e.userId)).toEqual(["bob", "me"]);
    expect(entries[0].best.id).toBe("b2");
    expect(entries[0].gapMs).toBe(0);
    expect(entries[1].best.id).toBe("a2");
    expect(entries[1].gapMs).toBe(1500);
    expect(entries[1].isMe).toBe(true);
    expect(entries[1].laps.map((l) => l.id)).toEqual(["a2", "a1"]);
  });

  it("filters by session type", () => {
    const { entries } = leaderboard(rows, key, "practice", "me");
    expect(entries[0].best.id).toBe("b1");
  });

  it("finds the fastest time in each sector across best laps", () => {
    const { fastestSectors } = leaderboard(rows, key, "practice", "me");
    expect(fastestSectors).toEqual([29000, 39000, 31000]);
  });

  it("is empty for an unknown combo", () => {
    expect(leaderboard(rows, "x::y", "all", "me")).toEqual({ entries: [], fastestSectors: [] });
  });
});

describe("compare picks", () => {
  const key = comboKey({ car: "car1", track: "trk|Full" });

  it("meVsFastest = my best vs the fastest teammate", () => {
    const { entries } = leaderboard(rows, key, "all", "me");
    expect(meVsFastest(entries)).toEqual(["a2", "b2"]);
  });

  it("meVsFastest uses the next teammate when I'm P1", () => {
    const { entries } = leaderboard(rows, key, "all", "bob");
    expect(meVsFastest(entries)).toEqual(["b2", "a2"]);
  });

  it("meVsFastest is null without me or without a teammate", () => {
    expect(meVsFastest(leaderboard(rows, key, "all", "nobody").entries)).toBeNull();
    expect(meVsFastest(leaderboard(rows, "car2::trk|Full", "all", "cy").entries)).toBeNull();
  });

  it("compareToMyBest puts my best first, or just the lap if it is mine/I have none", () => {
    const { entries } = leaderboard(rows, key, "all", "me");
    expect(compareToMyBest(entries, "b1")).toEqual(["a2", "b1"]);
    expect(compareToMyBest(entries, "a2")).toEqual(["a2"]);
    expect(compareToMyBest(leaderboard(rows, key, "all", "nobody").entries, "b1")).toEqual(["b1"]);
  });
});

describe("formatting", () => {
  it("formats lap times, gaps and sectors", () => {
    expect(fmtLapMs(100500)).toBe("1:40.500");
    expect(fmtLapMs(59007)).toBe("0:59.007");
    expect(fmtGapMs(0)).toBe("—");
    expect(fmtGapMs(1500)).toBe("+1.500");
    expect(fmtSectorMs(29000)).toBe("29.000");
  });
});
```

`app/_lib/telemetry/align.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { interpAtDist, deltaSeries, nearestIndex } from "./align";

describe("interpAtDist", () => {
  const dist = [0, 100, 200];
  const vals = [0, 10, 30];
  it("interpolates linearly", () => {
    expect(interpAtDist(dist, vals, 50)).toBe(5);
    expect(interpAtDist(dist, vals, 150)).toBe(20);
  });
  it("clamps outside the range", () => {
    expect(interpAtDist(dist, vals, -5)).toBe(0);
    expect(interpAtDist(dist, vals, 999)).toBe(30);
  });
  it("returns NaN for empty input", () => {
    expect(interpAtDist([], [], 1)).toBeNaN();
  });
});

describe("deltaSeries", () => {
  it("is lap time minus reference time at the same distance (+ = slower)", () => {
    const ref = { dist: [0, 100, 200], time: [0, 10, 20] };
    const lap = { dist: [0, 100, 200], time: [0, 11, 21.5] };
    expect(deltaSeries(ref, lap)).toEqual([0, 1, 1.5]);
  });
});

describe("nearestIndex", () => {
  it("finds the closest sample", () => {
    expect(nearestIndex([0, 10, 20, 30], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20, 30], 16)).toBe(2);
    expect(nearestIndex([0, 10, 20, 30], -3)).toBe(0);
    expect(nearestIndex([0, 10, 20, 30], 99)).toBe(3);
  });
});
```

`app/_lib/telemetry/compareUrl.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { parseLapIds, compareHref, MAX_COMPARE } from "./compareUrl";

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

describe("parseLapIds", () => {
  it("keeps valid uuids in order, deduped", () => {
    expect(parseLapIds(`${A}, ${B},${A}`)).toEqual([A, B]);
  });
  it("drops junk and handles missing input", () => {
    expect(parseLapIds("nope,1;drop table")).toEqual([]);
    expect(parseLapIds(undefined)).toEqual([]);
  });
  it("caps at MAX_COMPARE", () => {
    const ids = Array.from({ length: 6 }, (_, i) => `0000000${i}-0000-0000-0000-000000000000`);
    expect(parseLapIds(ids.join(","))).toHaveLength(MAX_COMPARE);
  });
});

describe("compareHref", () => {
  it("builds the compare URL", () => {
    expect(compareHref("T", [A, B])).toBe(`/teams/T/telemetry/compare?laps=${A},${B}`);
  });
});
```

`app/_lib/telemetry/gunzip.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { gunzipJson } from "./gunzip";

describe("gunzipJson", () => {
  it("decodes a gzip Blob to JSON", async () => {
    const blob = new Blob([gzipSync(JSON.stringify({ a: [1, 2, 3] }))]);
    expect(await gunzipJson<{ a: number[] }>(blob)).toEqual({ a: [1, 2, 3] });
  });
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npm test`
Expected: FAIL — cannot resolve `./leaderboard`, `./align`, `./compareUrl`, `./gunzip`.

- [ ] **Step 4: Implement the helpers**

`app/_lib/telemetry/leaderboard.ts`:
```ts
import type { LapRow, SessionFilter } from "./types";

export interface Combo {
  key: string;
  car: string;
  carName: string;
  track: string;
  trackName: string;
  lastDriven: string;
  lapCount: number;
}

export interface LeaderEntry {
  userId: string;
  driverName: string;
  best: LapRow;
  gapMs: number;
  laps: LapRow[];
  isMe: boolean;
}

export function comboKey(r: Pick<LapRow, "car" | "track">): string {
  return `${r.car}::${r.track}`;
}

export function combos(rows: LapRow[]): Combo[] {
  const m = new Map<string, Combo>();
  for (const r of rows) {
    const k = comboKey(r);
    const c = m.get(k);
    if (!c) {
      m.set(k, { key: k, car: r.car, carName: r.car_name, track: r.track, trackName: r.track_name, lastDriven: r.driven_at, lapCount: 1 });
    } else {
      c.lapCount++;
      if (r.driven_at > c.lastDriven) c.lastDriven = r.driven_at;
    }
  }
  return [...m.values()].sort((a, b) => (a.lastDriven < b.lastDriven ? 1 : a.lastDriven > b.lastDriven ? -1 : 0));
}

export function leaderboard(
  rows: LapRow[],
  key: string,
  filter: SessionFilter,
  myUserId: string,
): { entries: LeaderEntry[]; fastestSectors: number[] } {
  const byUser = new Map<string, LapRow[]>();
  for (const r of rows) {
    if (comboKey(r) !== key) continue;
    if (filter !== "all" && r.session_type !== filter) continue;
    const list = byUser.get(r.user_id) ?? [];
    list.push(r);
    byUser.set(r.user_id, list);
  }
  const entries: LeaderEntry[] = [...byUser.entries()]
    .map(([userId, laps]) => {
      const sorted = [...laps].sort((a, b) => a.lap_time_ms - b.lap_time_ms);
      return { userId, driverName: sorted[0].driver_name, best: sorted[0], gapMs: 0, laps: sorted, isMe: userId === myUserId };
    })
    .sort((a, b) => a.best.lap_time_ms - b.best.lap_time_ms);
  const p1 = entries[0]?.best.lap_time_ms ?? 0;
  for (const e of entries) e.gapMs = e.best.lap_time_ms - p1;
  const n = Math.max(0, ...entries.map((e) => e.best.sectors_ms.length));
  const fastestSectors = Array.from({ length: n }, (_, i) =>
    Math.min(...entries.map((e) => e.best.sectors_ms[i] ?? Infinity)),
  );
  return { entries, fastestSectors };
}

/** My best lap vs the fastest teammate (the next one if I'm P1). */
export function meVsFastest(entries: LeaderEntry[]): string[] | null {
  const me = entries.find((e) => e.isMe);
  const other = entries.find((e) => !e.isMe);
  return me && other ? [me.best.id, other.best.id] : null;
}

export function compareToMyBest(entries: LeaderEntry[], lapId: string): string[] {
  const me = entries.find((e) => e.isMe);
  return !me || me.best.id === lapId ? [lapId] : [me.best.id, lapId];
}

export function fmtLapMs(ms: number): string {
  const m = Math.floor(ms / 60000);
  const s = (ms - m * 60000) / 1000;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

export function fmtGapMs(ms: number): string {
  return ms === 0 ? "—" : `+${(ms / 1000).toFixed(3)}`;
}

export function fmtSectorMs(ms: number): string {
  return (ms / 1000).toFixed(3);
}
```

`app/_lib/telemetry/align.ts`:
```ts
export function interpAtDist(dist: number[], vals: number[], d: number): number {
  const n = dist.length;
  if (n === 0) return NaN;
  if (d <= dist[0]) return vals[0];
  if (d >= dist[n - 1]) return vals[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] <= d) lo = mid;
    else hi = mid;
  }
  const span = dist[hi] - dist[lo];
  return span > 0 ? vals[lo] + ((vals[hi] - vals[lo]) * (d - dist[lo])) / span : vals[lo];
}

/** Time gained/lost vs the reference at each of `lap`'s distances (s, + = slower). */
export function deltaSeries(
  ref: { dist: number[]; time: number[] },
  lap: { dist: number[]; time: number[] },
): number[] {
  return lap.dist.map((d, i) => Math.round((lap.time[i] - interpAtDist(ref.dist, ref.time, d)) * 1000) / 1000);
}

export function nearestIndex(dist: number[], d: number): number {
  const n = dist.length;
  if (n === 0) return -1;
  if (d <= dist[0]) return 0;
  if (d >= dist[n - 1]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] <= d) lo = mid;
    else hi = mid;
  }
  return d - dist[lo] <= dist[hi] - d ? lo : hi;
}
```

`app/_lib/telemetry/compareUrl.ts`:
```ts
export const MAX_COMPARE = 4;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseLapIds(param: string | undefined): string[] {
  if (!param) return [];
  const out: string[] = [];
  for (const raw of param.split(",")) {
    const id = raw.trim();
    if (UUID.test(id) && !out.includes(id)) out.push(id);
    if (out.length === MAX_COMPARE) break;
  }
  return out;
}

export function compareHref(teamId: string, ids: string[]): string {
  return `/teams/${teamId}/telemetry/compare?laps=${ids.join(",")}`;
}
```

`app/_lib/telemetry/gunzip.ts`:
```ts
/** Decode a gzip-compressed JSON Blob (browser and Node 18+). */
export async function gunzipJson<T>(blob: Blob): Promise<T> {
  const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text()) as T;
}
```

- [ ] **Step 5: Run tests and typecheck**

Run: `npm test && npm run typecheck`
Expected: all tests pass (previous 99 + new), no type errors.

- [ ] **Step 6: Commit**

```bash
git add app/_lib/telemetry
git commit -m "feat(telemetry): pure helpers — leaderboard, delta/alignment, compare URL, gunzip"
```

---

### Task 6: Translations

**Files:**
- Modify: `app/_lib/i18n.ts` (append keys at the end of each of the 5 dictionaries)

- [ ] **Step 1: Confirm none of the new keys already exist**

Run:
```bash
grep -nE '^\s+(telemetry|telemetryTagline|backTelemetry|noLapsYet|noLapsInFilter|carTrack|sessAll|sessPractice|sessQualify|sessRace|sessOther|colDriver|colLapTime|colGap|colSectors|colSession|colDate|meVsFastest|compareMyBest|compareSelected|selectedMax|showLaps|hideLaps|deleteLap|confirmDeleteLap|moveTo|moveLap|loadingLaps|lapLoadFailed|zoomHint|deltaVs|chSpeed|chThrottle|chBrake|chGear|chSteering|referenceLap|noLapsSelected|lapWord):' app/_lib/i18n.ts
```
Expected: no output.

- [ ] **Step 2: Add the keys**

Add each block as the last entries of the matching dictionary (just before its closing `};`).

`en`:
```ts
  // telemetry
  telemetry: "Telemetry",
  telemetryTagline: "Team laps, leaderboard and lap comparison",
  backTelemetry: "← Telemetry",
  noLapsYet: "No laps yet. Laps appear here automatically once a teammate drives with the Fast Stop app running.",
  noLapsInFilter: "No laps for this session type.",
  carTrack: "Car & track",
  sessAll: "All",
  sessPractice: "Practice",
  sessQualify: "Qualify",
  sessRace: "Race",
  sessOther: "Other",
  colDriver: "Driver",
  colLapTime: "Lap time",
  colGap: "Gap",
  colSectors: "Sectors",
  colSession: "Session",
  colDate: "Date",
  meVsFastest: "Me vs fastest",
  compareMyBest: "Compare to my best",
  compareSelected: "Compare selected",
  selectedMax: "selected (max 4)",
  showLaps: "All laps",
  hideLaps: "Hide laps",
  deleteLap: "Delete",
  confirmDeleteLap: "Delete this lap for everyone on the team?",
  moveTo: "Move to…",
  moveLap: "Move",
  loadingLaps: "Loading laps…",
  lapLoadFailed: "Couldn't load lap data:",
  zoomHint: "Drag across a chart to zoom · double-click to reset",
  deltaVs: "Δ time vs",
  chSpeed: "Speed",
  chThrottle: "Throttle",
  chBrake: "Brake",
  chGear: "Gear",
  chSteering: "Steering",
  referenceLap: "reference",
  noLapsSelected: "No laps selected.",
  lapWord: "Lap",
```

`fr`:
```ts
  // telemetry
  telemetry: "Télémétrie",
  telemetryTagline: "Tours de l'équipe, classement et comparaison",
  backTelemetry: "← Télémétrie",
  noLapsYet: "Aucun tour pour l'instant. Les tours apparaissent automatiquement dès qu'un coéquipier roule avec l'application Fast Stop ouverte.",
  noLapsInFilter: "Aucun tour pour ce type de session.",
  carTrack: "Voiture et circuit",
  sessAll: "Tout",
  sessPractice: "Essais",
  sessQualify: "Qualif",
  sessRace: "Course",
  sessOther: "Autre",
  colDriver: "Pilote",
  colLapTime: "Temps",
  colGap: "Écart",
  colSectors: "Secteurs",
  colSession: "Session",
  colDate: "Date",
  meVsFastest: "Moi vs le plus rapide",
  compareMyBest: "Comparer à mon meilleur",
  compareSelected: "Comparer la sélection",
  selectedMax: "sélectionnés (max 4)",
  showLaps: "Tous les tours",
  hideLaps: "Masquer les tours",
  deleteLap: "Supprimer",
  confirmDeleteLap: "Supprimer ce tour pour toute l'équipe ?",
  moveTo: "Déplacer vers…",
  moveLap: "Déplacer",
  loadingLaps: "Chargement des tours…",
  lapLoadFailed: "Impossible de charger les données :",
  zoomHint: "Glissez sur un graphique pour zoomer · double-clic pour réinitialiser",
  deltaVs: "Δ temps vs",
  chSpeed: "Vitesse",
  chThrottle: "Accélérateur",
  chBrake: "Frein",
  chGear: "Rapport",
  chSteering: "Volant",
  referenceLap: "référence",
  noLapsSelected: "Aucun tour sélectionné.",
  lapWord: "Tour",
```

`pt`:
```ts
  // telemetry
  telemetry: "Telemetria",
  telemetryTagline: "Voltas da equipe, classificação e comparação",
  backTelemetry: "← Telemetria",
  noLapsYet: "Ainda não há voltas. Elas aparecem aqui automaticamente quando um colega pilota com o app Fast Stop aberto.",
  noLapsInFilter: "Nenhuma volta para este tipo de sessão.",
  carTrack: "Carro e pista",
  sessAll: "Todas",
  sessPractice: "Treino",
  sessQualify: "Classificação",
  sessRace: "Corrida",
  sessOther: "Outra",
  colDriver: "Piloto",
  colLapTime: "Tempo",
  colGap: "Diferença",
  colSectors: "Setores",
  colSession: "Sessão",
  colDate: "Data",
  meVsFastest: "Eu vs o mais rápido",
  compareMyBest: "Comparar com minha melhor",
  compareSelected: "Comparar selecionadas",
  selectedMax: "selecionadas (máx. 4)",
  showLaps: "Todas as voltas",
  hideLaps: "Ocultar voltas",
  deleteLap: "Excluir",
  confirmDeleteLap: "Excluir esta volta para toda a equipe?",
  moveTo: "Mover para…",
  moveLap: "Mover",
  loadingLaps: "Carregando voltas…",
  lapLoadFailed: "Não foi possível carregar os dados:",
  zoomHint: "Arraste sobre um gráfico para ampliar · clique duplo para redefinir",
  deltaVs: "Δ tempo vs",
  chSpeed: "Velocidade",
  chThrottle: "Acelerador",
  chBrake: "Freio",
  chGear: "Marcha",
  chSteering: "Volante",
  referenceLap: "referência",
  noLapsSelected: "Nenhuma volta selecionada.",
  lapWord: "Volta",
```

`de`:
```ts
  // telemetry
  telemetry: "Telemetrie",
  telemetryTagline: "Team-Runden, Bestenliste und Rundenvergleich",
  backTelemetry: "← Telemetrie",
  noLapsYet: "Noch keine Runden. Runden erscheinen hier automatisch, sobald ein Teamkollege mit laufender Fast-Stop-App fährt.",
  noLapsInFilter: "Keine Runden für diesen Sessiontyp.",
  carTrack: "Auto & Strecke",
  sessAll: "Alle",
  sessPractice: "Training",
  sessQualify: "Qualifying",
  sessRace: "Rennen",
  sessOther: "Sonstige",
  colDriver: "Fahrer",
  colLapTime: "Rundenzeit",
  colGap: "Abstand",
  colSectors: "Sektoren",
  colSession: "Session",
  colDate: "Datum",
  meVsFastest: "Ich vs. Schnellster",
  compareMyBest: "Mit meiner Bestzeit vergleichen",
  compareSelected: "Auswahl vergleichen",
  selectedMax: "ausgewählt (max. 4)",
  showLaps: "Alle Runden",
  hideLaps: "Runden ausblenden",
  deleteLap: "Löschen",
  confirmDeleteLap: "Diese Runde für das ganze Team löschen?",
  moveTo: "Verschieben nach…",
  moveLap: "Verschieben",
  loadingLaps: "Runden werden geladen…",
  lapLoadFailed: "Rundendaten konnten nicht geladen werden:",
  zoomHint: "Über ein Diagramm ziehen zum Zoomen · Doppelklick zum Zurücksetzen",
  deltaVs: "Δ Zeit vs.",
  chSpeed: "Geschwindigkeit",
  chThrottle: "Gas",
  chBrake: "Bremse",
  chGear: "Gang",
  chSteering: "Lenkung",
  referenceLap: "Referenz",
  noLapsSelected: "Keine Runden ausgewählt.",
  lapWord: "Runde",
```

`es`:
```ts
  // telemetry
  telemetry: "Telemetría",
  telemetryTagline: "Vueltas del equipo, clasificación y comparación",
  backTelemetry: "← Telemetría",
  noLapsYet: "Aún no hay vueltas. Aparecen aquí automáticamente cuando un compañero conduce con la app Fast Stop abierta.",
  noLapsInFilter: "No hay vueltas para este tipo de sesión.",
  carTrack: "Coche y circuito",
  sessAll: "Todas",
  sessPractice: "Práctica",
  sessQualify: "Clasificación",
  sessRace: "Carrera",
  sessOther: "Otra",
  colDriver: "Piloto",
  colLapTime: "Tiempo",
  colGap: "Diferencia",
  colSectors: "Sectores",
  colSession: "Sesión",
  colDate: "Fecha",
  meVsFastest: "Yo vs el más rápido",
  compareMyBest: "Comparar con mi mejor",
  compareSelected: "Comparar selección",
  selectedMax: "seleccionadas (máx. 4)",
  showLaps: "Todas las vueltas",
  hideLaps: "Ocultar vueltas",
  deleteLap: "Eliminar",
  confirmDeleteLap: "¿Eliminar esta vuelta para todo el equipo?",
  moveTo: "Mover a…",
  moveLap: "Mover",
  loadingLaps: "Cargando vueltas…",
  lapLoadFailed: "No se pudieron cargar los datos:",
  zoomHint: "Arrastra sobre un gráfico para ampliar · doble clic para restablecer",
  deltaVs: "Δ tiempo vs",
  chSpeed: "Velocidad",
  chThrottle: "Acelerador",
  chBrake: "Freno",
  chGear: "Marcha",
  chSteering: "Volante",
  referenceLap: "referencia",
  noLapsSelected: "No hay vueltas seleccionadas.",
  lapWord: "Vuelta",
```

- [ ] **Step 3: Typecheck and test**

Run: `npm run typecheck && npm test`
Expected: pass.

- [ ] **Step 4: Commit**

```bash
git add app/_lib/i18n.ts
git commit -m "feat(i18n): telemetry strings in en/fr/pt/de/es"
```

---

### Task 7: Telemetry leaderboard page (queries, actions, page, browser UI, team link)

**Files:**
- Create: `app/_lib/telemetry/queries.ts`, `app/teams/[teamId]/telemetry/actions.ts`, `app/teams/[teamId]/telemetry/page.tsx`, `app/_components/telemetry/TelemetryBrowser.tsx`
- Modify: `app/teams/[teamId]/page.tsx`

**Interfaces:**
- Consumes: Task 5 helpers/types, Task 6 keys, `getTeam`, `getMyRole`, `getMyTeams` from `app/_lib/db.ts`, `createClient` from `lib/supabase/server.ts`, `ConfirmButton`.
- Produces: `getTeamLaps(teamId): Promise<LapRow[]>`, `getLapsByIds(ids): Promise<LapRow[]>`, `getMyUserId(): Promise<string | null>`; server actions `deleteLapAction(formData)` (fields `teamId`, `lapId`) and `moveLapAction(formData)` (fields `teamId`, `lapId`, `targetTeamId`).

- [ ] **Step 1: Write `app/_lib/telemetry/queries.ts`**

```ts
import { createClient } from "@/lib/supabase/server";
import { LAP_COLUMNS, type LapRow } from "./types";

export async function getMyUserId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

export async function getTeamLaps(teamId: string): Promise<LapRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("laps")
    .select(LAP_COLUMNS)
    .eq("team_id", teamId)
    .order("driven_at", { ascending: false })
    .limit(5000);
  return (data ?? []) as LapRow[];
}

export async function getLapsByIds(ids: string[]): Promise<LapRow[]> {
  if (ids.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("laps").select(LAP_COLUMNS).in("id", ids);
  return (data ?? []) as LapRow[];
}
```

- [ ] **Step 2: Write `app/teams/[teamId]/telemetry/actions.ts`**

```ts
"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

function back(teamId: string, error?: string): never {
  redirect(`/teams/${teamId}/telemetry` + (error ? `?error=${encodeURIComponent(error)}` : ""));
}

export async function deleteLapAction(formData: FormData) {
  const teamId = String(formData.get("teamId") ?? "");
  const lapId = String(formData.get("lapId") ?? "");
  const supabase = await createClient();
  const { data: lap } = await supabase.from("laps").select("storage_path").eq("id", lapId).maybeSingle();
  if (!lap) back(teamId, "Lap not found.");
  const rm = await supabase.storage.from("laps").remove([lap.storage_path]);
  if (rm.error) back(teamId, rm.error.message);
  const { error } = await supabase.from("laps").delete().eq("id", lapId);
  if (error) back(teamId, error.message);
  revalidatePath(`/teams/${teamId}/telemetry`);
  back(teamId);
}

export async function moveLapAction(formData: FormData) {
  const teamId = String(formData.get("teamId") ?? "");
  const lapId = String(formData.get("lapId") ?? "");
  const targetTeamId = String(formData.get("targetTeamId") ?? "");
  if (!targetTeamId) back(teamId);
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_lap", { p_lap_id: lapId, p_team_id: targetTeamId });
  if (error) back(teamId, error.message);
  revalidatePath(`/teams/${teamId}/telemetry`);
  back(teamId);
}
```

- [ ] **Step 3: Write `app/_components/telemetry/TelemetryBrowser.tsx`**

```tsx
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useT } from "@/app/_components/LanguageProvider";
import ConfirmButton from "@/app/_components/ConfirmButton";
import type { LapRow, SessionFilter, TeamRef } from "@/app/_lib/telemetry/types";
import {
  combos as buildCombos,
  leaderboard,
  meVsFastest,
  compareToMyBest,
  fmtLapMs,
  fmtGapMs,
  fmtSectorMs,
} from "@/app/_lib/telemetry/leaderboard";
import { compareHref, MAX_COMPARE } from "@/app/_lib/telemetry/compareUrl";
import { deleteLapAction, moveLapAction } from "@/app/teams/[teamId]/telemetry/actions";
import { segButtonClass } from "@/app/_lib/format";

const FILTERS: SessionFilter[] = ["all", "practice", "qualify", "race"];
const SESSION_KEY: Record<string, string> = {
  all: "sessAll",
  practice: "sessPractice",
  qualify: "sessQualify",
  race: "sessRace",
  other: "sessOther",
};

export default function TelemetryBrowser({
  teamId,
  rows,
  myUserId,
  otherTeams,
}: {
  teamId: string;
  rows: LapRow[];
  myUserId: string;
  otherTeams: TeamRef[];
}) {
  const t = useT();
  const combos = useMemo(() => buildCombos(rows), [rows]);
  const [comboKey, setComboKey] = useState(combos[0]?.key ?? "");
  const [filter, setFilter] = useState<SessionFilter>("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);

  const { entries, fastestSectors } = useMemo(
    () => leaderboard(rows, comboKey, filter, myUserId),
    [rows, comboKey, filter, myUserId],
  );
  const mvf = meVsFastest(entries);

  if (combos.length === 0) return <p className="text-neutral-500">{t("noLapsYet")}</p>;

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_COMPARE ? s : [...s, id]));
  }

  function LapCheckbox({ id }: { id: string }) {
    return (
      <input
        type="checkbox"
        className="accent-emerald-500"
        checked={selected.includes(id)}
        disabled={!selected.includes(id) && selected.length >= MAX_COMPARE}
        onChange={() => toggle(id)}
      />
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="combo" className="mb-1 block text-xs text-neutral-500">{t("carTrack")}</label>
          <select
            id="combo"
            value={comboKey}
            onChange={(e) => {
              setComboKey(e.target.value);
              setSelected([]);
              setExpanded(null);
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-3 py-2 text-neutral-100"
          >
            {combos.map((c) => (
              <option key={c.key} value={c.key}>
                {c.carName} · {c.trackName} ({c.lapCount})
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-1">
          {FILTERS.map((f) => (
            <button key={f} type="button" className={segButtonClass(filter === f)} onClick={() => setFilter(f)}>
              {t(SESSION_KEY[f])}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {mvf && (
            <Link href={compareHref(teamId, mvf)} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500">
              {t("meVsFastest")}
            </Link>
          )}
          {selected.length > 0 && (
            <Link href={compareHref(teamId, selected)} className="rounded-lg border border-emerald-600 px-4 py-2 text-sm font-semibold text-emerald-400 hover:bg-emerald-950/40">
              {t("compareSelected")} ({selected.length} {t("selectedMax")})
            </Link>
          )}
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="text-neutral-500">{t("noLapsInFilter")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th className="py-2 pr-2"></th>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">{t("colDriver")}</th>
                <th className="py-2 pr-3">{t("colLapTime")}</th>
                <th className="py-2 pr-3">{t("colGap")}</th>
                <th className="py-2 pr-3">{t("colSectors")}</th>
                <th className="py-2 pr-3">{t("colSession")}</th>
                <th className="py-2 pr-3">{t("colDate")}</th>
                <th className="py-2"></th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <FragmentRows key={e.userId}>
                  <tr className={`border-t border-neutral-800 ${e.isMe ? "bg-emerald-950/20" : ""}`}>
                    <td className="py-2 pr-2"><LapCheckbox id={e.best.id} /></td>
                    <td className="py-2 pr-3 text-neutral-500">{i + 1}</td>
                    <td className="py-2 pr-3 font-medium text-neutral-100">{e.driverName}</td>
                    <td className="py-2 pr-3 font-mono text-neutral-100">{fmtLapMs(e.best.lap_time_ms)}</td>
                    <td className="py-2 pr-3 font-mono text-neutral-400">{fmtGapMs(e.gapMs)}</td>
                    <td className="py-2 pr-3 font-mono">
                      {e.best.sectors_ms.map((s, k) => (
                        <span key={k} className={`mr-2 ${s === fastestSectors[k] ? "text-fuchsia-400" : "text-neutral-400"}`}>
                          {fmtSectorMs(s)}
                        </span>
                      ))}
                    </td>
                    <td className="py-2 pr-3 text-neutral-400">{t(SESSION_KEY[e.best.session_type] ?? "sessOther")}</td>
                    <td className="py-2 pr-3 text-neutral-500">{new Date(e.best.driven_at).toLocaleDateString()}</td>
                    <td className="py-2 text-right whitespace-nowrap">
                      {!e.isMe && (
                        <Link href={compareHref(teamId, compareToMyBest(entries, e.best.id))} className="mr-3 text-emerald-400 hover:underline">
                          {t("compareMyBest")}
                        </Link>
                      )}
                      <button type="button" className="text-neutral-400 hover:text-neutral-100" onClick={() => setExpanded(expanded === e.userId ? null : e.userId)}>
                        {expanded === e.userId ? t("hideLaps") : `${t("showLaps")} (${e.laps.length})`}
                      </button>
                    </td>
                  </tr>
                  {expanded === e.userId &&
                    e.laps.map((l) => (
                      <tr key={l.id} className="bg-neutral-900/40 text-xs">
                        <td className="py-1 pr-2"><LapCheckbox id={l.id} /></td>
                        <td className="py-1 pr-3"></td>
                        <td className="py-1 pr-3 text-neutral-500">{t("lapWord")} {l.lap_number}</td>
                        <td className="py-1 pr-3 font-mono text-neutral-200">{fmtLapMs(l.lap_time_ms)}</td>
                        <td className="py-1 pr-3"></td>
                        <td className="py-1 pr-3 font-mono text-neutral-500">{l.sectors_ms.map(fmtSectorMs).join("  ")}</td>
                        <td className="py-1 pr-3 text-neutral-500">{t(SESSION_KEY[l.session_type] ?? "sessOther")}</td>
                        <td className="py-1 pr-3 text-neutral-500">{new Date(l.driven_at).toLocaleString()}</td>
                        <td className="py-1 text-right">
                          {e.isMe && (
                            <div className="flex justify-end gap-2">
                              {otherTeams.length > 0 && (
                                <form action={moveLapAction} className="flex gap-1">
                                  <input type="hidden" name="teamId" value={teamId} />
                                  <input type="hidden" name="lapId" value={l.id} />
                                  <select name="targetTeamId" defaultValue="" className="rounded border border-neutral-700 bg-neutral-800 px-1 py-0.5">
                                    <option value="" disabled>{t("moveTo")}</option>
                                    {otherTeams.map((tm) => (
                                      <option key={tm.id} value={tm.id}>{tm.name}</option>
                                    ))}
                                  </select>
                                  <button className="text-neutral-300 hover:text-white">{t("moveLap")}</button>
                                </form>
                              )}
                              <form action={deleteLapAction}>
                                <input type="hidden" name="teamId" value={teamId} />
                                <input type="hidden" name="lapId" value={l.id} />
                                <ConfirmButton message={t("confirmDeleteLap")} className="text-red-400 hover:text-red-300">
                                  {t("deleteLap")}
                                </ConfirmButton>
                              </form>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                </FragmentRows>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FragmentRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
```

- [ ] **Step 4: Write `app/teams/[teamId]/telemetry/page.tsx`**

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTeam, getMyRole, getMyTeams } from "@/app/_lib/db";
import { getTeamLaps, getMyUserId } from "@/app/_lib/telemetry/queries";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";
import TelemetryBrowser from "@/app/_components/telemetry/TelemetryBrowser";

export default async function TelemetryPage({
  params,
  searchParams,
}: {
  params: Promise<{ teamId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { teamId } = await params;
  const { error } = await searchParams;
  const team = await getTeam(teamId);
  if (!team) redirect("/dashboard");
  const role = await getMyRole(teamId);
  if (!role) redirect("/dashboard");
  const [rows, myTeams, myUserId] = await Promise.all([getTeamLaps(teamId), getMyTeams(), getMyUserId()]);
  if (!myUserId) redirect("/login");
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);

  return (
    <main className="mx-auto max-w-6xl p-6 sm:p-8">
      <Link href={`/teams/${teamId}`} className="text-xs text-neutral-500 hover:text-emerald-400">
        {t("backTeam")}
      </Link>
      <h1 className="mb-6 mt-1 text-2xl font-bold text-emerald-400">
        {team.name} · {t("telemetry")}
      </h1>
      {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}
      <TelemetryBrowser
        teamId={teamId}
        rows={rows}
        myUserId={myUserId}
        otherTeams={myTeams.filter((tm) => tm.id !== teamId).map(({ id, name }) => ({ id, name }))}
      />
    </main>
  );
}
```

- [ ] **Step 5: Link from the team page**

In `app/teams/[teamId]/page.tsx`, replace:
```tsx
      {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}
```
with:
```tsx
      {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}

      <Link
        href={`/teams/${teamId}/telemetry`}
        className="mb-8 block rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-3 hover:border-emerald-600"
      >
        <span className="font-medium text-neutral-100">{t("telemetry")} →</span>
        <span className="ml-2 text-xs text-neutral-500">{t("telemetryTagline")}</span>
      </Link>
```

- [ ] **Step 6: Typecheck, test, build**

Run: `npm run typecheck && npm test && npm run build`
Expected: no errors; route table includes `/teams/[teamId]/telemetry`.

- [ ] **Step 7: Commit**

```bash
git add app/_lib/telemetry/queries.ts app/teams app/_components/telemetry/TelemetryBrowser.tsx
git commit -m "feat(telemetry): team leaderboard page with compare shortcuts, delete and move"
```

---

### Task 8: Compare viewer (charts, delta, track map)

**Files:**
- Create: `app/_components/telemetry/TraceChart.tsx`, `app/_components/telemetry/TrackMap.tsx`, `app/_components/telemetry/CompareView.tsx`, `app/teams/[teamId]/telemetry/compare/page.tsx`

**Interfaces:**
- Consumes: `LapRow`, `LapFile` (Task 5), `deltaSeries`, `nearestIndex`, `gunzipJson`, `parseLapIds`, `fmtLapMs`, `getLapsByIds`, `getMyRole`, `getTeam`, `createClient` from `lib/supabase/client.ts`.
- Produces: page `/teams/[teamId]/telemetry/compare?laps=<id>,<id>…`.

- [ ] **Step 1: Write `app/_components/telemetry/TraceChart.tsx`**

```tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { nearestIndex } from "@/app/_lib/telemetry/align";

export interface Series {
  color: string;
  x: number[];
  y: number[];
}

const PAD_L = 48;
const PAD_R = 8;
const PAD_T = 16;
const PAD_B = 4;

export default function TraceChart({
  label,
  series,
  xRange,
  cursorX,
  onCursor,
  onZoom,
  height = 120,
  yFixed,
  zeroLine = false,
  decimals = 0,
}: {
  label: string;
  series: Series[];
  xRange: [number, number];
  cursorX: number | null;
  onCursor: (x: number | null) => void;
  onZoom: (r: [number, number] | null) => void;
  height?: number;
  yFixed?: [number, number];
  zeroLine?: boolean;
  decimals?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(800);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [x0, x1] = xRange;
  const plotW = width - PAD_L - PAD_R;
  const plotH = height - PAD_T - PAD_B;
  const toPx = (x: number) => PAD_L + ((x - x0) / (x1 - x0 || 1)) * plotW;
  const toX = (px: number) => x0 + ((px - PAD_L) / plotW) * (x1 - x0);

  const [yMin, yMax] = useMemo(() => {
    if (yFixed) return yFixed;
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of series)
      for (let i = 0; i < s.x.length; i++) {
        if (s.x[i] < x0 || s.x[i] > x1) continue;
        const v = s.y[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    if (!Number.isFinite(lo)) return [0, 1];
    if (zeroLine) {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    if (hi - lo < 1e-9) return [lo - 1, hi + 1];
    const pad = (hi - lo) * 0.05;
    return [lo - pad, hi + pad];
  }, [series, x0, x1, yFixed, zeroLine]);
  const toPy = (y: number) => PAD_T + (1 - (y - yMin) / (yMax - yMin)) * plotH;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.font = "11px ui-sans-serif, system-ui";
    ctx.fillStyle = "#a3a3a3";
    ctx.fillText(label, PAD_L, 11);
    ctx.fillStyle = "#737373";
    ctx.fillText(yMax.toFixed(decimals), 4, PAD_T + 8);
    ctx.fillText(yMin.toFixed(decimals), 4, PAD_T + plotH);

    ctx.strokeStyle = "#262626";
    ctx.lineWidth = 1;
    ctx.strokeRect(PAD_L, PAD_T, plotW, plotH);
    if (zeroLine && yMin < 0 && yMax > 0) {
      ctx.strokeStyle = "#525252";
      ctx.beginPath();
      ctx.moveTo(PAD_L, toPy(0));
      ctx.lineTo(PAD_L + plotW, toPy(0));
      ctx.stroke();
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD_L, PAD_T, plotW, plotH);
    ctx.clip();
    for (const s of series) {
      let visible = 0;
      for (let i = 0; i < s.x.length; i++) if (s.x[i] >= x0 && s.x[i] <= x1) visible++;
      const step = Math.max(1, Math.floor(visible / (plotW * 2)));
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < s.x.length; i += step) {
        if (s.x[i] < x0 || s.x[i] > x1) {
          started = false;
          continue;
        }
        const px = toPx(s.x[i]);
        const py = toPy(s.y[i]);
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();

    if (cursorX !== null && cursorX >= x0 && cursorX <= x1) {
      const cx = toPx(cursorX);
      ctx.strokeStyle = "#e5e5e5";
      ctx.beginPath();
      ctx.moveTo(cx, PAD_T);
      ctx.lineTo(cx, PAD_T + plotH);
      ctx.stroke();
      let tx = width - PAD_R;
      ctx.textAlign = "right";
      for (let k = series.length - 1; k >= 0; k--) {
        const s = series[k];
        const i = nearestIndex(s.x, cursorX);
        if (i < 0) continue;
        const txt = s.y[i].toFixed(decimals);
        ctx.fillStyle = s.color;
        ctx.fillText(txt, tx, 11);
        tx -= ctx.measureText(txt).width + 10;
      }
      ctx.textAlign = "left";
    }

    if (drag) {
      ctx.fillStyle = "rgba(52, 211, 153, 0.15)";
      ctx.fillRect(Math.min(drag.a, drag.b), PAD_T, Math.abs(drag.b - drag.a), plotH);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, x0, x1, yMin, yMax, cursorX, drag, width, height, label, zeroLine, decimals]);

  function pxOf(e: React.MouseEvent) {
    const r = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
    return Math.min(PAD_L + plotW, Math.max(PAD_L, e.clientX - r.left));
  }

  return (
    <div ref={wrapRef} className="w-full">
      <canvas
        ref={canvasRef}
        style={{ width: "100%", height }}
        className="cursor-crosshair select-none"
        onMouseMove={(e) => {
          const px = pxOf(e);
          if (drag) setDrag({ a: drag.a, b: px });
          onCursor(toX(px));
        }}
        onMouseLeave={() => {
          onCursor(null);
          setDrag(null);
        }}
        onMouseDown={(e) => {
          const px = pxOf(e);
          setDrag({ a: px, b: px });
        }}
        onMouseUp={() => {
          if (drag && Math.abs(drag.b - drag.a) > 5) {
            onZoom([toX(Math.min(drag.a, drag.b)), toX(Math.max(drag.a, drag.b))]);
          }
          setDrag(null);
        }}
        onDoubleClick={() => onZoom(null)}
      />
    </div>
  );
}
```

- [ ] **Step 2: Write `app/_components/telemetry/TrackMap.tsx`**

```tsx
"use client";

import { useEffect, useMemo, useRef } from "react";
import { nearestIndex } from "@/app/_lib/telemetry/align";

export interface MapLap {
  color: string;
  lat: number[];
  lon: number[];
  dist: number[];
}

export default function TrackMap({ laps, cursorX, size = 280 }: { laps: MapLap[]; cursorX: number | null; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ref = laps[0];

  const proj = useMemo(() => {
    if (!ref) return null;
    const pts: number[] = [];
    for (let i = 0; i < ref.lat.length; i++) if (ref.lat[i] !== 0 || ref.lon[i] !== 0) pts.push(i);
    if (pts.length < 10) return null;
    const lat0 = pts.reduce((a, i) => a + ref.lat[i], 0) / pts.length;
    const kx = Math.cos((lat0 * Math.PI) / 180);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const i of pts) {
      const x = ref.lon[i] * kx;
      const y = -ref.lat[i];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const pad = 12;
    const scale = (size - 2 * pad) / Math.max(maxX - minX, maxY - minY, 1e-9);
    const ox = pad + (size - 2 * pad - (maxX - minX) * scale) / 2;
    const oy = pad + (size - 2 * pad - (maxY - minY) * scale) / 2;
    return {
      pts,
      xy: (lat: number, lon: number): [number, number] => [ox + (lon * kx - minX) * scale, oy + (-lat - minY) * scale],
    };
  }, [ref, size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !proj || !ref) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = "#525252";
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    proj.pts.forEach((i, k) => {
      const [x, y] = proj.xy(ref.lat[i], ref.lon[i]);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    if (cursorX === null) return;
    for (const lap of laps) {
      const i = nearestIndex(lap.dist, cursorX);
      if (i < 0 || (lap.lat[i] === 0 && lap.lon[i] === 0)) continue;
      const [x, y] = proj.xy(lap.lat[i], lap.lon[i]);
      ctx.fillStyle = lap.color;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [proj, ref, laps, cursorX, size]);

  if (!proj) return null;
  return <canvas ref={canvasRef} style={{ width: size, height: size }} />;
}
```

- [ ] **Step 3: Write `app/_components/telemetry/CompareView.tsx`**

```tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/app/_components/LanguageProvider";
import type { LapFile, LapRow } from "@/app/_lib/telemetry/types";
import { gunzipJson } from "@/app/_lib/telemetry/gunzip";
import { deltaSeries } from "@/app/_lib/telemetry/align";
import { fmtLapMs } from "@/app/_lib/telemetry/leaderboard";
import TraceChart, { type Series } from "./TraceChart";
import TrackMap from "./TrackMap";

const COLORS = ["#34d399", "#60a5fa", "#f472b6", "#fbbf24"];

const CHANNELS: { key: string; label: string; unit: string; yFixed?: [number, number]; decimals: number }[] = [
  { key: "speed", label: "chSpeed", unit: "km/h", decimals: 0 },
  { key: "throttle", label: "chThrottle", unit: "", yFixed: [0, 1], decimals: 2 },
  { key: "brake", label: "chBrake", unit: "", yFixed: [0, 1], decimals: 2 },
  { key: "gear", label: "chGear", unit: "", decimals: 0 },
  { key: "steering", label: "chSteering", unit: "°", decimals: 0 },
];

function channel(f: LapFile, key: string): number[] | null {
  const c = f.channels[key];
  return Array.isArray(c) ? c : null;
}

export default function CompareView({ rows }: { rows: LapRow[] }) {
  const t = useT();
  const [files, setFiles] = useState<LapFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all(
      rows.map(async (r) => {
        const { data, error } = await supabase.storage.from("laps").download(r.storage_path);
        if (error || !data) throw new Error(error?.message ?? "missing file");
        return gunzipJson<LapFile>(data);
      }),
    )
      .then((f) => !cancelled && setFiles(f))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [rows]);

  const fullRange = useMemo<[number, number]>(() => {
    if (!files) return [0, 1];
    return [0, Math.max(...files.map((f) => f.axis.dist[f.axis.dist.length - 1] ?? 1))];
  }, [files]);
  const xRange = zoom ?? fullRange;

  const traces = useMemo(() => {
    if (!files) return [];
    return CHANNELS.map((c) => ({
      ...c,
      series: files
        .map((f, i): Series | null => {
          const y = channel(f, c.key);
          return y ? { color: COLORS[i], x: f.axis.dist, y } : null;
        })
        .filter((s): s is Series => s !== null),
    })).filter((c) => c.series.length > 0);
  }, [files]);

  const delta = useMemo<Series[]>(() => {
    if (!files || files.length < 2) return [];
    const ref = files[0].axis;
    return files.slice(1).map((f, i) => ({ color: COLORS[i + 1], x: f.axis.dist, y: deltaSeries(ref, f.axis) }));
  }, [files]);

  if (error) return <p className="rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{t("lapLoadFailed")} {error}</p>;
  if (!files) return <p className="text-neutral-500">{t("loadingLaps")}</p>;

  const mapLaps = files
    .map((f, i) => {
      const lat = channel(f, "lat");
      const lon = channel(f, "lon");
      return lat && lon ? { color: COLORS[i], lat, lon, dist: f.axis.dist } : null;
    })
    .filter((m): m is NonNullable<typeof m> => m !== null);

  const common = { xRange, cursorX: cursor, onCursor: setCursor, onZoom: setZoom };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="space-y-1">
        <p className="mb-2 text-xs text-neutral-500">{t("zoomHint")}</p>
        {delta.length > 0 && (
          <TraceChart
            {...common}
            label={`${t("deltaVs")} ${rows[0].driver_name} (s)`}
            series={delta}
            zeroLine
            decimals={3}
          />
        )}
        {traces.map((c) => (
          <TraceChart
            key={c.key}
            {...common}
            label={`${t(c.label)}${c.unit ? ` (${c.unit})` : ""}`}
            series={c.series}
            yFixed={c.yFixed}
            decimals={c.decimals}
          />
        ))}
      </div>
      <aside className="space-y-4">
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-center gap-2 text-sm">
              <span className="inline-block h-3 w-3 rounded-sm" style={{ background: COLORS[i] }} />
              <span className="font-medium text-neutral-100">{r.driver_name}</span>
              <span className="font-mono text-neutral-300">{fmtLapMs(r.lap_time_ms)}</span>
              {i === 0 && rows.length > 1 && <span className="text-xs text-neutral-500">({t("referenceLap")})</span>}
            </li>
          ))}
        </ul>
        {mapLaps.length > 0 && <TrackMap laps={mapLaps} cursorX={cursor} />}
      </aside>
    </div>
  );
}
```

- [ ] **Step 4: Write `app/teams/[teamId]/telemetry/compare/page.tsx`**

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTeam, getMyRole } from "@/app/_lib/db";
import { getLapsByIds } from "@/app/_lib/telemetry/queries";
import { parseLapIds } from "@/app/_lib/telemetry/compareUrl";
import type { LapRow } from "@/app/_lib/telemetry/types";
import { getLang } from "@/app/_lib/lang-server";
import { tr } from "@/app/_lib/i18n";
import CompareView from "@/app/_components/telemetry/CompareView";

export default async function ComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ teamId: string }>;
  searchParams: Promise<{ laps?: string }>;
}) {
  const { teamId } = await params;
  const { laps } = await searchParams;
  const team = await getTeam(teamId);
  if (!team) redirect("/dashboard");
  const role = await getMyRole(teamId);
  if (!role) redirect("/dashboard");
  const ids = parseLapIds(laps);
  const found = await getLapsByIds(ids);
  const rows = ids.map((id) => found.find((r) => r.id === id)).filter((r): r is LapRow => r !== undefined);
  const lang = await getLang();
  const t = (k: string) => tr(lang, k);

  return (
    <main className="mx-auto max-w-7xl p-6 sm:p-8">
      <Link href={`/teams/${teamId}/telemetry`} className="text-xs text-neutral-500 hover:text-emerald-400">
        {t("backTelemetry")}
      </Link>
      <h1 className="mb-6 mt-1 text-2xl font-bold text-emerald-400">
        {rows[0] ? `${rows[0].car_name} · ${rows[0].track_name}` : t("telemetry")}
      </h1>
      {rows.length === 0 ? <p className="text-neutral-500">{t("noLapsSelected")}</p> : <CompareView rows={rows} />}
    </main>
  );
}
```

- [ ] **Step 5: Typecheck, test, build**

Run: `npm run typecheck && npm test && npm run build`
Expected: no errors; route table includes `/teams/[teamId]/telemetry/compare`.

- [ ] **Step 6: Commit**

```bash
git add app/_components/telemetry app/teams/[teamId]/telemetry/compare
git commit -m "feat(telemetry): compare viewer — traces, delta, zoom, synced cursor, track map"
```

---

### Task 9: Deploy and verify with real data

**Files:** none (push + manual checks)

- [ ] **Step 1: Run every test suite once more**

Run: `npm run test:desktop && npm test && npm run typecheck && npm run build`
Expected: all green.

- [ ] **Step 2: Push (Vercel deploys automatically)**

```bash
git push origin main
```
Then wait for the deployment to be Ready and check:
```bash
MSYS_NO_PATHCONV=1 curl -s -o /dev/null -w "%{http_code}\n" https://fast-stop-racing1.vercel.app/planner
```
Expected: `200`.

- [ ] **Step 3 (user): Check the leaderboard**

On https://fast-stop-racing1.vercel.app → your team → **Telemetry →**:
- The car/track picker shows the seeded combo; the leaderboard shows you with your best lap, sectors, session and date.
- Session filter buttons change the list; "All laps" expands your laps.

- [ ] **Step 4 (user): Check the viewer**

- Tick two of your laps → **Compare selected** → speed/throttle/brake/gear/steering traces draw in two colours, delta trace appears on top, track map shows two dots that follow the mouse.
- Drag across a chart → all charts zoom to that range; double-click → reset.
- Copy the page URL into a new tab → same comparison loads.

- [ ] **Step 5 (user, optional): Second driver**

If the friend has an account in the team, have them seed one of their own `.ibt` files with the seed script → both of you appear on the leaderboard → **Me vs fastest** works for each of you.

- [ ] **Step 6 (user): Delete check**

Expand your laps → **Delete** one → it disappears; in SQL Editor the `laps` row count and `storage.objects` count for bucket `laps` both dropped by one.
