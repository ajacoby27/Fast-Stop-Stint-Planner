# Team Telemetry + Fast Stop Desktop App — Design

**Date:** 2026-12-01
**Status:** Approved in brainstorming, pending spec review
**Audience:** small private group (owner + a friend). Repo stays private.

## Goal

Garage 61-style team telemetry inside Fast Stop: each driver's laps upload
automatically after a session, and teammates can see the team leaderboard and
compare laps in one click. Delivered as an installable **Fast Stop desktop app**
that both uploads laps and shows the Fast Stop UI.

## Decisions (from brainstorming)

| Topic | Decision |
|---|---|
| Ingest | Automatic upload from a desktop app (not manual browser upload) |
| Which laps | Every complete lap uploads; non-best laps deleted after 30 days, each session's best lap kept forever |
| Visibility | Driver picks **one upload team**; only that team sees new laps. Laps can be moved to another team afterwards |
| Compare UX | Per car+track team leaderboard + "Compare to my best" per row + "Me vs fastest" + multi-select compare |
| Architecture | Desktop app talks to Supabase directly (Storage for lap blobs, Postgres for metadata, RLS for access) |
| Client | Fast Stop desktop app (Electron shell around the deployed site) — teammates install only Fast Stop, not Primus |
| Updates | No auto-updater. Owner builds and sends installers. Site enforces a minimum app version via a banner |
| Live fuel | **Out of scope** — next sub-project (team pit-wall view). The app's background process must leave room for a live reader |

## Out of scope (v1)

Live/lap-by-lap upload (laps arrive when the .ibt is finalized — leaving the
car / session end), live fuel, optimal lap, tyre-temp and fuel traces in the
viewer (data is stored, just not displayed), cross-team comparisons, mobile
layout, code signing, auto-update.

## Architecture

```
iRacing .ibt ──► Fast Stop desktop app (Electron)
                 ├─ background: watcher → converter → uploader
                 └─ window: deployed Fast Stop site (Vercel)
                         │
                         ▼
                 Supabase: `laps` table + `laps` storage bucket (RLS)
                         ▲
                 teammates' apps / browsers read via RLS
                 nightly pg_cron retention job
```

Prerequisite: the site is deployed to Vercel (GitHub repo connected, the two
`NEXT_PUBLIC_SUPABASE_*` env vars set).

## 1. Data model (Supabase)

### `public.laps`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid pk default gen_random_uuid() | |
| `created_at` | timestamptz default now() | upload time |
| `team_id` | uuid → teams(id) on delete cascade | |
| `user_id` | uuid → auth.users(id) on delete cascade, default `auth.uid()` | RLS forces `= auth.uid()` on insert |
| `car` | text | iRacing car path (stable id) |
| `car_name` | text | display name |
| `track` | text | iRacing track name + config (stable id) |
| `track_name` | text | display name |
| `session_type` | text | `practice` / `qualify` / `race` / other |
| `session_key` | text | stable id of the source .ibt session (e.g. hash of SessionID/SubSessionID + file start time) |
| `lap_number` | int | |
| `lap_time_ms` | int | |
| `sectors_ms` | int[] | computed from the track's sector split points |
| `is_session_best` | boolean | fastest clean lap of its session type within the file |
| `storage_path` | text | `{user_id}/{lap_id}.json.gz` |
| `driver_name` | text | display name (profile full_name, fallback iRacing name) |
| `driven_at` | timestamptz | from the .ibt, not upload time |

- `unique (user_id, session_key, lap_number)` → re-uploads are idempotent.
- Index `(team_id, car, track, lap_time_ms)` for leaderboards.

### Storage bucket `laps` (private)

- One object per lap: gzip-compressed JSON in the existing Primus per-lap shape:
  `{ format: 'fast-stop-lap-v1', meta, axis: {dist, time}, channels }`.
- Path `{user_id}/{lap_id}.json.gz`. Write = own folder only; read = own
  files or files referenced by a `laps` row of a team you're in. Moving a
  lap therefore only changes `laps.team_id` — no object move.

### RLS / functions

- `laps` select: `is_team_member(team_id)`.
- `laps` insert: `user_id = auth.uid() and is_team_member(team_id)`.
- `laps` delete: `user_id = auth.uid() or is_team_manager(team_id)`.
- No direct update policy; changes go through functions.
- Storage: see bucket section; delete own files, or files of laps in a team you manage.
- `move_lap(lap_id, new_team_id)` SECURITY DEFINER: caller owns the lap and
  is a member of both teams → updates `team_id`.
- Leaving a team leaves laps with the team (owner can still delete them).

### Retention

Done by the uploader (Plan 3), not a server job: on app start and once a
day, each user's app deletes **their own** laps where `is_session_best =
false and driven_at < now() - 30 days` (rows first, then their storage objects — a leftover file is harmless, a row without a file is not).
Trade-off accepted: laps of someone who stops using the app are not pruned.

Sizing: ~100–200 KB per lap gzipped → ~5–10k laps in 1 GB free storage.

## 2. Desktop app (`desktop/` in this repo)

- **`main.cjs`**: single-instance Electron app. One window loading the
  deployed site URL. Tray icon: Open / Start with Windows / Quit. Closing
  the window hides to tray (uploads continue).
- **`preload.cjs`**: exposes `window.fastStop`:
  - `isApp: true`, `version`
  - `setAuth(auth)` / `clearAuth()`
  - `pickFolder()`
  - `getUploadSettings()` / `setUploadSettings({teamId, enabled, telemetryDir})`
  - `getStatus()` + `onStatus(cb)` → `{ teamName, lastUploadAt, queued, error }`
  - `uploadPastSessions()`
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
- **Minimum-version banner**: site holds `MIN_DESKTOP_VERSION`; when
  `window.fastStop.version` is older, show a banner "Please install the new
  Fast Stop app".
- **Packaging**: electron-builder NSIS installer, Windows only, unsigned
  (SmartScreen "More info → Run anyway" is accepted).
- **Live-fuel readiness**: the background side is structured as independent
  services (uploader now, live reader later) started by main, so the next
  sub-project adds a service without restructuring.

## 3. Uploader (`desktop/uploader/`)

- `ibt.js`, `convert.js` copied from Primus (`scripts/telemetry/`), plus
  `fake-ibt.js` for tests. Plain JS, `node:test`-style unit tests as in Primus.
- **Watcher**: polls the iRacing telemetry folder (auto-detected
  `Documents/iRacing/telemetry`, overridable); a file is ready when its size
  is stable for a quiet period (Primus `stableReady` logic).
- **Per session**: `convertSession` → keep `complete` laps only → compute
  sectors + `session_key` + `is_session_best` → for each lap: gzip JSON,
  upload to Storage, insert `laps` row.
- **Idempotency & queue**: local state file records uploaded
  `(session_key, lap_number)`. Failures go to a persistent queue retried with
  backoff; a unique-violation on insert counts as success.
- **Startup**: only files newer than first-run time upload automatically;
  "Upload past sessions" processes older files on demand.
- **Errors surface in status**: not signed in / session expired ("Sign in
  again"), no upload team selected, offline (queued count), file parse error
  (skipped, logged).

## 4. Website/app UI

Translated via existing i18n (EN/FR/PT/DE/ES).

### `/teams/[teamId]/telemetry`

- Upload settings card (only when `window.fastStop?.isApp`): team picker,
  enable toggle, folder, "Upload past sessions", status line
  "Uploading to: X · last upload … · N queued".
- Car+track picker: combos the team has laps for, most recent first.
- Session filter: All / Practice / Qualify / Race.
- Leaderboard: one row per driver = best lap (driver, time, gap to P1,
  sectors with fastest-in-sector highlighted, session type, date). Expand →
  that driver's stored laps.
- Actions: **Me vs fastest** (top), **Compare to my best** (per row),
  checkboxes + **Compare selected** (max 4). Own laps: delete, move to team.

### `/teams/[teamId]/telemetry/compare?laps=a,b,c`

- Fetches lap blobs from Storage (signed/authenticated download), gunzips.
- Canvas traces vs distance: speed, throttle, brake, gear, steering, plus
  delta-time trace vs the first (reference) lap.
- GPS track map with a cursor synced to the traces.
- Drag to zoom, hover readout for all laps; one color per driver.
- URL is shareable to teammates.

### Code layout

- `app/_lib/telemetry/` — pure, tested: distance alignment/resampling,
  delta, sector computation helpers, leaderboard rows (best per driver,
  gaps, fastest sectors), URL param parsing.
- `app/_components/telemetry/` — Leaderboard, TraceChart, TrackMap,
  LapPicker, UploadSettingsCard.

## Testing

- Uploader: unit tests with fake .ibt (complete-lap filter, sectors,
  session best, idempotency, queue/retry, status).
- Web: Vitest for `app/_lib/telemetry/*`.
- RLS: SQL check script (non-member cannot read; cannot insert as another
  user; move requires both memberships; storage paths enforced).
- Manual E2E: owner drives a session → friend sees laps → "Me vs fastest".

## Build order

1. Deploy site to Vercel.
2. DB: `laps` table, bucket, RLS, `move_lap`, retention job.
3. Web telemetry pages, developed against hand-uploaded sample laps.
4. Desktop shell: window, tray, session hand-off, version banner, installer.
5. Uploader service + upload settings card.
6. End-to-end test with the friend.
7. (Separate design) Live fuel team pit wall.
