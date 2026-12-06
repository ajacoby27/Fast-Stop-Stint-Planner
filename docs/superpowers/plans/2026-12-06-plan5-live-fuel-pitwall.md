# Plan 5 — Live Fuel Pit Wall

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** While a teammate drives, their Fast Stop desktop app streams live fuel data; every team member sees it on a Pit wall page, optionally compared with a saved race plan.

**Architecture:** A second Electron `utilityProcess` (`desktop/live/child.mjs`) reads iRacing live telemetry with `@emiliosp/node-iracing-sdk` (koffi, prebuilt binaries), turns it into a fuel frame with pure, tested helpers (`desktop/live/fuel-core.js` copied from Primus + `desktop/live/frame.js`), and broadcasts it every 2 s on a **private Supabase Realtime channel** `pitwall:<teamId>` using the user's access token. Realtime Authorization (RLS on `realtime.messages`) limits listen/send to team members. The site adds `/teams/[teamId]/pitwall`, a client page that subscribes to the channel and renders a card per streaming driver, plus a pure tested `pitwall.ts` that compares a frame with a saved plan.

**Tech Stack:** Electron 45 utilityProcess, `@emiliosp/node-iracing-sdk`, `@supabase/supabase-js` v2 Realtime broadcast (private channels), Next.js 15 / React 19, Vitest, node:test.

**Decisions (user said "just do what I ask"; these are Claude's calls):** driver's app streams (not spectators reading iRacing); 1 s read / 2 s send while on track, one final `offline` frame when leaving the car; private channel per team; Pit wall page on the site (shows in the app window too); plan comparison by picking a saved plan; "Share live fuel" toggle in the app's upload card (default on); desktop version bumps to 1.1.0 and the site's MIN_DESKTOP_VERSION stays 1.0.0 (old apps keep working, just don't stream).

## Global Constraints
- Litres internally; L/gal toggle on the Pit wall page only.
- Frame shape (v1): `{ v: 1, userId, driverName, car, track, sessionType, lap, fuelL, avgPerLapL, lapsLeft, lapsRemainInSession, refuelToFinishL, onPitRoad, onTrack, ts }` (numbers or null; ts = epoch ms).
- Channel topic: `pitwall:<teamId>`, `config: { private: true, broadcast: { self: false } }`, event name `fuel`.
- A card is "live" if its last frame is < 10 s old; otherwise greyed "no data". Frames with `onTrack: false` mark the driver "in garage".
- Desktop code: plain JS + node:test (`npm run test:desktop` globs `desktop/uploader/*.test.js desktop/lib/*.test.js` — add `desktop/live/*.test.js`). Site: TS strict (noUncheckedIndexedAccess) + Vitest. All new UI strings in i18n ×5.
- Never run `npm run build` while the user's dev server may be running; site verification = `npm test && npm run typecheck`. Never commit secrets.

---

### Task 1: Realtime authorization SQL (user applies)

**Files:** Create `supabase/pitwall.sql`.

```sql
-- Fast Stop — live pit wall: only team members may listen/send on their team's
-- private Realtime channel "pitwall:<teamId>". Paste into SQL Editor → Run. Safe to re-run.
-- Requires supabase/schema.sql (is_team_member).

create or replace function public.pitwall_team_id(topic text)
returns uuid
language plpgsql
immutable
as $$
begin
  if topic like 'pitwall:%' then
    return substring(topic from 9)::uuid;
  end if;
  return null;
exception when others then
  return null;
end;
$$;

drop policy if exists pitwall_listen on realtime.messages;
create policy pitwall_listen on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.is_team_member(public.pitwall_team_id(realtime.topic()))
  );

drop policy if exists pitwall_send on realtime.messages;
create policy pitwall_send on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.is_team_member(public.pitwall_team_id(realtime.topic()))
  );
```
- [ ] Write the file; commit `feat(db): realtime authorization for the team pit wall channel`.
- [ ] (user, later) Supabase → SQL Editor → paste → Run → "Success". Also Supabase → Realtime → Settings: make sure "Allow public access" is OFF is NOT required (private channels work either way) — leave settings as they are.

---

### Task 2: Live fuel frame (pure, desktop)

**Files:** Create `desktop/live/fuel-core.js` (copy of Primus `scripts/desktop/fuel-core.js` minus `formatFuel`), `desktop/live/frame.js`, `desktop/live/frame.test.js`; modify root `package.json` `test:desktop` to add `"desktop/live/*.test.js"`.

`desktop/live/frame.js`:
```js
// Turns raw iRacing readings into the pit-wall fuel frame. Pure; stint state is passed in and returned.
import { pushLapDelta, averagePerLap, lapsLeftAtPace, refuelToFinish } from './fuel-core.js';

export function freshStint() {
  return { lapDeltas: [], lastLap: null, lastFuelAtLap: null };
}

/**
 * reading: { fuelL, lapCompleted, onPitRoad, onTrack, sessionType, lapsRemainInSession }
 * meta:    { userId, driverName, car, track }
 * Returns { stint, frame }.
 */
export function step(stint, reading, meta, now) {
  let next = stint;
  const { fuelL, lapCompleted } = reading;
  if (typeof fuelL === 'number' && Number.isFinite(fuelL) && typeof lapCompleted === 'number') {
    if (stint.lastLap === null) {
      next = { lapDeltas: stint.lapDeltas, lastLap: lapCompleted, lastFuelAtLap: fuelL };
    } else if (lapCompleted !== stint.lastLap) {
      const { lapDeltas } = pushLapDelta({ lapDeltas: stint.lapDeltas }, stint.lastFuelAtLap, fuelL);
      next = { lapDeltas, lastLap: lapCompleted, lastFuelAtLap: fuelL };
    }
  }
  const avg = averagePerLap(next.lapDeltas);
  const frame = {
    v: 1,
    userId: meta.userId,
    driverName: meta.driverName,
    car: meta.car,
    track: meta.track,
    sessionType: reading.sessionType ?? null,
    lap: typeof lapCompleted === 'number' ? lapCompleted : null,
    fuelL: typeof fuelL === 'number' && Number.isFinite(fuelL) ? Math.round(fuelL * 100) / 100 : null,
    avgPerLapL: avg === null ? null : Math.round(avg * 1000) / 1000,
    lapsLeft: (() => { const v = lapsLeftAtPace(fuelL, avg); return v === null ? null : Math.round(v * 10) / 10; })(),
    lapsRemainInSession: typeof reading.lapsRemainInSession === 'number' ? Math.round(reading.lapsRemainInSession * 10) / 10 : null,
    refuelToFinishL: (() => { const v = refuelToFinish(fuelL, avg, reading.lapsRemainInSession); return v === null ? null : Math.round(v * 10) / 10; })(),
    onPitRoad: !!reading.onPitRoad,
    onTrack: !!reading.onTrack,
    ts: now,
  };
  return { stint: next, frame };
}
```
Tests (`node:test`, write first): first reading sets lastLap without deltas (avg null, lapsLeft null); two lap crossings 60→57→54.1 give avg 2.95 and lapsLeft ≈ 18.3 (54.1/2.95 rounded 0.1 = 18.3); a refuel (fuel goes up at a crossing) resets lapDeltas (pushLapDelta behaviour) → avg null; refuelToFinish with lapsRemainInSession 30, avg 3, fuel 50 → 40; non-race (lapsRemainInSession null) → refuelToFinishL null; flags/meta/ts copied; NaN fuel → fuelL null and stint unchanged.
- [ ] RED → implement → GREEN (`npm run test:desktop`) → commit `feat(desktop): live fuel frame from iRacing readings`.

---

### Task 3: Live reader utility process + app wiring

**Files:** Create `desktop/live/child.mjs`; modify `desktop/main.cjs`, `desktop/lib/settings.js` (+test), `desktop/package.json` (dependency `@emiliosp/node-iracing-sdk` via `cd desktop && npm install @emiliosp/node-iracing-sdk`; version `1.1.0`).

- `settings.js`: add `shareLive: true` to DEFAULT_SETTINGS and accept booleans in mergeSettings (+ test update).
- `child.mjs` (utilityProcess, argv[2] unused): 
  - imports `IRSDK, VARS, SESSION_DATA_KEYS` from `@emiliosp/node-iracing-sdk`, `createClient` from `@supabase/supabase-js`, `freshStint, step` from `./frame.js`.
  - state: `auth` (same payload as uploader: accessToken, userId, driverName, supabaseUrl, supabaseKey), `settings` ({ enabled, teamId, shareLive }), `ir`, `stint`, `channel`, `lastSend`.
  - messages from main: `{type:'auth', auth}`, `{type:'clear-auth'}`, `{type:'settings', settings}` — on auth/team change: remove the old channel, create client `createClient(url, key, { accessToken: async () => auth.accessToken })`, call `supabase.realtime.setAuth(auth.accessToken)`, then `channel = supabase.channel('pitwall:' + teamId, { config: { private: true, broadcast: { self: false } } }).subscribe()`.
  - connect loop: `IRSDK.connect()` retried every 2 s on throw (iRacing not running is normal — no log spam: log once).
  - tick every 1000 ms when connected: `ir.refreshSharedMemory()`; if `ir.isConnected && !ir.isConnected()` → drop ir, send one offline frame, reconnect loop. Read `IS_ON_TRACK`, `FUEL_LEVEL`, `LAP_COMPLETED`, `ON_PIT_ROAD` (index [0]); sessionType + lapsRemainInSession exactly as Primus `scripts/live/bridge.js` `detectSessionType`/`lapsRemainForSession` (copy those two functions); car/track names from session info (`DRIVER_INFO` player car `CarScreenName` via `DriverCarIdx`, `WEEKEND_INFO.TrackDisplayName`), cached.
  - when on track: `({stint, frame} = step(...))`; send if `shareLive && enabled && teamId && auth && channel` and ≥ 2000 ms since lastSend: `channel.send({ type: 'broadcast', event: 'fuel', payload: frame })`.
  - when leaving the track (onTrack true → false): send one frame with `onTrack: false`; reset stint (`freshStint()`) on session change (SessionUniqueID changes) .
  - errors: caught per tick; log via `process.parentPort.postMessage({ type: 'log', line })` (main appends to userData/uploader.log, same file, prefix `[live]`).
- `main.cjs`: start the live child like the uploader (`utilityProcess.fork(path.join(__dirname,'live','child.mjs'))`, same restart backoff pattern, killed on quit), forward the same auth/clear-auth messages and `{type:'settings', settings: { enabled, teamId, shareLive }}` whenever settings change; handle `{type:'log'}` by appending to the log.
- electron-builder `files` already include `uploader/**`; add `"live/**/*"`, exclude `live/*.test.js` (existing `!**/*.test.js` covers it).
- [ ] `npm run test:desktop` (settings + frame tests green), `node --check desktop/live/child.mjs`, `cd desktop && npm run smoke` (SMOKE OK) and a 10-second run of the live child under Electron with iRacing NOT running must not crash: `cd desktop && npx electron -e "require('electron').app.whenReady().then(()=>{const p=require('electron').utilityProcess.fork(require('path').join(process.cwd(),'live','child.mjs'));p.on('exit',c=>{console.log('EXIT',c);process.exit(1)});setTimeout(()=>{console.log('ALIVE');p.kill();process.exit(0)},10000)})"` → prints ALIVE (adapt the invocation if `-e` is unsupported: a tiny temp main file outside the repo is fine). Commit `feat(desktop): live fuel reader streams to the team pit wall (v1.1.0)`.

---

### Task 4: Pit wall page + plan comparison (site)

**Files:** Create `app/_lib/telemetry/pitwall.ts` (+ `pitwall.test.ts`), `app/teams/[teamId]/pitwall/page.tsx`, `app/_components/pitwall/PitWall.tsx`; modify `app/teams/[teamId]/page.tsx` (link), `app/_components/desktop/UploadSettingsCard.tsx` ("Share live fuel" checkbox bound to `settings.shareLive`), `app/_lib/desktop.ts` (`UploadSettings.shareLive: boolean`), `app/_lib/i18n.ts`.

`pitwall.ts` (pure, tested):
```ts
export interface FuelFrame { v: 1; userId: string; driverName: string | null; car: string | null; track: string | null; sessionType: string | null; lap: number | null; fuelL: number | null; avgPerLapL: number | null; lapsLeft: number | null; lapsRemainInSession: number | null; refuelToFinishL: number | null; onPitRoad: boolean; onTrack: boolean; ts: number }
export const STALE_MS = 10_000;
export function isFuelFrame(x: unknown): x is FuelFrame   // shape check (v === 1, userId string, ts number)
export function upsertFrame(map: Record<string, FuelFrame>, f: FuelFrame): Record<string, FuelFrame>  // keeps newest per userId (ignores older ts)
export function frameStatus(f: FuelFrame, now: number): "live" | "garage" | "stale"   // stale if now − ts ≥ STALE_MS; else garage if !onTrack; else live
export interface PlanCheck { run: number; plannedFuelPerLapL: number; plannedEndLap: number; lapsToPlannedStop: number; spareLaps: number | null; burnDeltaL: number | null }
export function checkAgainstPlan(f: FuelFrame, runs: { run: number; startLap: number; endLap: number; fuelPerLapL: number }[]): PlanCheck | null
// current lap = (f.lap ?? 0) + 1; run = the run whose startLap ≤ current ≤ endLap (null if none);
// lapsToPlannedStop = endLap − current + 1; spareLaps = f.lapsLeft === null ? null : round1(f.lapsLeft − lapsToPlannedStop);
// burnDeltaL = f.avgPerLapL === null ? null : round3(f.avgPerLapL − plannedFuelPerLapL)
```
Tests: isFuelFrame accepts a valid frame, rejects junk; upsertFrame keeps newest; frameStatus live/garage/stale boundaries; checkAgainstPlan picks the right run, computes spare (+2.3) and short (−1.0) cases and burn delta, returns null past the last run.

`PitWall.tsx` (client): props `{ teamId: string; plans: { id: string; name: string; raceName: string; data: PlannerState }[] }`.
- On mount: `const supabase = createClient()` (browser), get the session; `supabase.realtime.setAuth(session.access_token)`; subscribe `supabase.channel('pitwall:' + teamId, { config: { private: true } }).on('broadcast', { event: 'fuel' }, ({ payload }) => isFuelFrame(payload) && setFrames(m => upsertFrame(m, payload))).subscribe(status => setConn(status))`; cleanup removes the channel. A 1 s interval updates `now` for ages.
- Units toggle L/gal (local state). Plan select ("No plan" + team plans "Race — Plan"); the chosen plan's runs come from `buildTeamPlan` fed the saved PlannerState exactly the way `Planner.tsx` builds its input (reuse `buildPlanInput`, drivers' fuel overrides, `fuelAddByRun`, `tyresByRun`) — extract that input-building into a shared pure helper `planFromState(state: PlannerState)` in `app/_lib/plannerState.ts` (+ a Vitest test that it reproduces the Planner's plan for a sample state) and use it in both places.
- One card per frame (sorted live first): driver name, car · track, status badge (Live / In pits / In garage / No data · age), big fuel number, avg burn per lap, laps left, laps remaining in race, fuel needed to finish; with a plan: "Planned stop after lap N — X laps away", "+2.3 laps spare" (green) / "−1.0 lap short" (red), "Burn vs plan +0.12 L/lap". Connection line at the top when not SUBSCRIBED ("Connecting…" / "Live channel unavailable — run supabase/pitwall.sql"). Empty state: "No one is driving right now. Cards appear when a teammate drives with the Fast Stop app open."
- `page.tsx` (server): auth/team checks like the telemetry page; loads the team's saved plans (races of the team → plans) with names; renders `<PitWall>`.
- Team page: a "Pit wall →" link card next to Telemetry.
- i18n ×5 for every new string (prefix `pw`).
- [ ] TDD for pitwall.ts and planFromState; `npm test && npm run typecheck`; commit `feat(pitwall): live team fuel page with plan comparison; share-live toggle`.

---

### Task 5: Ship (user)
- [ ] User pastes `supabase/pitwall.sql`.
- [ ] Push (with user OK); build installer `cd desktop && npm run dist` → `Fast Stop Setup 1.1.0.exe`; user installs over 1.0.0 and shares it.
- [ ] Manual: drive with the app → teammate (or a second browser signed in as a team member) sees the card update every ~2 s; leaving the car shows "In garage"; closing the app → "No data" after 10 s.
