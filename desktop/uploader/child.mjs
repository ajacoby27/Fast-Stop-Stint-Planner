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

const logPath = path.join(path.dirname(statePath), 'uploader.log');
function log(message) {
  try {
    try {
      if (fs.statSync(logPath).size > 1024 * 1024) fs.renameSync(logPath, logPath + '.1');
    } catch {
      // no log yet
    }
    fs.appendFileSync(logPath, new Date().toISOString() + ' ' + message + '\n');
  } catch {
    // logging must never take the uploader down
  }
}
process.on('uncaughtException', (e) => {
  log('uncaughtException: ' + ((e && e.stack) || e));
  process.exit(1);
});
process.on('unhandledRejection', (e) => {
  log('unhandledRejection: ' + ((e && e.stack) || e));
});

const service = createUploaderService({
  log,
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
  service.tick().catch((e) => log('tick failed: ' + ((e && e.message) || e)));
}, TICK_MS);
