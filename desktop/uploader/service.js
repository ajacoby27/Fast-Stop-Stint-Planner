// desktop/uploader/service.js
// The uploader's brain, free of Electron and real I/O so it can be tested:
// finds finished .ibt files, uploads their clean laps, prunes old laps once a
// day, and reports a status object after every tick.
export const QUIET_MS = 6000;
export const RETRY_MS = 60_000;
export const PRUNE_EVERY_MS = 24 * 60 * 60 * 1000;
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // keep in step with retention.js RETENTION_DAYS

function text(e) {
  return String((e && e.message) || e);
}

export function isAuthError(e) {
  return /jwt|jws|unauthori[sz]ed|not authenticated|invalid (access |refresh )?token|token (is )?expired/i.test(text(e));
}

export function isNetworkError(e) {
  return /fetch failed|network|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(text(e));
}

export function freshState(nowMs) {
  return { installedAt: nowMs, done: {}, lastUploadAt: null, lastPruneAt: null };
}

export function createUploaderService(deps) {
  const { io, buildRecords, parseFileDate, upload, prune, makeClient, saveState, onStatus, now } = deps;
  const log = deps.log || (() => {});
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
  let folderProblem = null; // { state, message } — telemetry folder missing
  let retryAt = 0;
  let pruneRetryAt = 0;
  let generation = 0; // bumped on every auth/settings change so stale ticks can't clobber state

  function getStatus() {
    let s;
    if (!settings.enabled) s = 'off';
    else if (!auth) s = 'signed-out';
    else if (!settings.teamId) s = 'no-team';
    else if (folderProblem) s = folderProblem.state;
    else if (problem) s = problem.state;
    else if (uploading) s = 'uploading';
    else s = 'idle';
    return { state: s, teamName: settings.teamName, lastUploadAt: state.lastUploadAt, queued, message: folderProblem ? folderProblem.message : problem ? problem.message : null };
  }

  function emit() {
    onStatus(getStatus());
  }

  function listFiles() {
    if (!settings.telemetryDir) return [];
    try {
      const files = io.list(settings.telemetryDir);
      folderProblem = null;
      return files;
    } catch (e) {
      if ((e && e.code === 'ENOENT') || text(e).includes('ENOENT')) {
        const message = 'Telemetry folder not found: ' + settings.telemetryDir;
        if (!folderProblem || folderProblem.message !== message) log(message);
        folderProblem = { state: 'error', message };
      }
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

  async function processFile(f, a, c) {
    let buf;
    try {
      buf = io.read(io.join(settings.telemetryDir, f.name));
    } catch (e) {
      log('read failed ' + f.name + ': ' + ((e && e.code) || text(e)));
      return; // locked or transient (e.g. EBUSY): leave it un-done so the next tick retries
    }
    let session;
    try {
      const drivenAt = parseFileDate(f.name) || new Date(f.mtimeMs);
      session = buildRecords(buf, { fileName: f.name, drivenAt });
    } catch (e) {
      log('parse error ' + f.name + ': ' + text(e));
      markDone(f.name, 'error');
      return;
    }
    const cutoff = now() - RETENTION_MS;
    const kept = session.records.filter((r) => r.isSessionBest || !r.drivenAt || !(Date.parse(r.drivenAt) < cutoff));
    if (kept.length === 0) {
      markDone(f.name, 'empty');
      return;
    }
    const res = await upload(c, { teamId: settings.teamId, userId: a.userId, driverName: a.driverName, session: { ...session, records: kept } });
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
      const gen = generation;
      const a = auth;
      const c = client;
      problem = null;
      if (ready.length > 0) {
        uploading = true;
        emit();
        for (const f of ready) {
          if (!settings.enabled || gen !== generation) break;
          try {
            await processFile(f, a, c);
            queued--;
          } catch (e) {
            if (gen === generation) {
              problem = classify(e);
              log('upload failed (' + problem.state + '): ' + text(e));
              retryAt = now() + RETRY_MS;
            }
            break;
          }
        }
        uploading = false;
      }
      const pruneDue = state.lastPruneAt === null || now() - state.lastPruneAt >= PRUNE_EVERY_MS;
      if (!problem && gen === generation && pruneDue && now() >= pruneRetryAt) {
        try {
          await prune(c, a.userId, now());
          state.lastPruneAt = now();
          saveState(state);
        } catch (e) {
          log('prune failed: ' + text(e));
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
      generation++;
      auth = a || null;
      client = auth ? makeClient(auth) : null;
      problem = null;
      retryAt = 0;
      emit();
    },
    setSettings(s) {
      generation++;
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
