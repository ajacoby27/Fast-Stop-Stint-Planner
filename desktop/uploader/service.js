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
