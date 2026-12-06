// desktop/live/child.mjs — runs inside an Electron utilityProcess.
// Reads live iRacing telemetry (1 Hz) and broadcasts a fuel frame (every 2 s
// while on track) on the team's private Realtime channel "pitwall:<teamId>".
import { createClient } from '@supabase/supabase-js';
import { IRSDK, VARS, SESSION_DATA_KEYS } from '@emiliosp/node-iracing-sdk';
import { freshStint, step } from './frame.js';

const TICK_MS = 1000;
const SEND_MS = 2000;
const RECONNECT_MS = 2000;

const post = (m) => {
  try {
    process.parentPort.postMessage(m);
  } catch {
    // parent gone
  }
};
const log = (line) => post({ type: 'log', line: '[live] ' + line });

process.on('uncaughtException', (e) => {
  log('uncaughtException: ' + ((e && e.stack) || e));
  process.exit(1);
});
process.on('unhandledRejection', (e) => log('unhandledRejection: ' + ((e && e.stack) || e)));

let auth = null;
let settings = { enabled: true, teamId: null, shareLive: true };
let supabase = null;
let channel = null;
let channelKey = null; // what the current channel was built for
let ir = null;
let stint = freshStint();
let lastSend = 0;
let wasOnTrack = false;
let sessionKey = null; // SessionUniqueID:SessionNum — resets the stint when it changes
let meta = { car: null, track: null };
let metaSessionKey = null;
let loggedWaiting = false;
let connecting = false;
let chanStatus = null;
let lastSendLog = 0;
let sendBad = false;
let failStreak = 0;
let lastConnectTry = 0;

function dropChannel() {
  if (channel && supabase) {
    try {
      supabase.removeChannel(channel);
    } catch (e) {
      log('removeChannel failed: ' + ((e && e.message) || e));
    }
  }
  channel = null;
  channelKey = null;
  chanStatus = null;
}

function syncChannel() {
  const want = auth && settings.teamId ? auth.userId + '|' + settings.teamId + '|' + auth.accessToken : null;
  if (want === channelKey) return;
  dropChannel();
  if (!want) {
    supabase = null;
    return;
  }
  try {
    supabase = createClient(auth.supabaseUrl, auth.supabaseKey, { accessToken: async () => auth.accessToken });
    supabase.realtime.setAuth(auth.accessToken);
    channel = supabase.channel('pitwall:' + settings.teamId, { config: { private: true, broadcast: { self: false } } });
    const mine = channel;
    channel.subscribe((status, err) => {
      if (channel !== mine || status === chanStatus) return;
      chanStatus = status;
      if (status === 'SUBSCRIBED') log('channel joined');
      else log('channel ' + status + (err && err.message ? ': ' + err.message : ''));
    });
    channelKey = want;
  } catch (e) {
    log('channel setup failed: ' + ((e && e.message) || e));
    channel = null;
    channelKey = null;
  }
}

process.parentPort.on('message', (e) => {
  const m = e.data || {};
  if (m.type === 'auth') auth = m.auth;
  else if (m.type === 'clear-auth') auth = null;
  else if (m.type === 'settings' && m.settings) {
    settings = { enabled: m.settings.enabled !== false, teamId: m.settings.teamId ?? null, shareLive: m.settings.shareLive !== false };
  } else return;
  syncChannel();
});

// Copied from Primus scripts/live/bridge.js (reads the module-level `ir`).
function detectSessionType() {
  if (!ir || !ir.getSessionInfo) return null;
  try {
    const sessionInfo = ir.getSessionInfo(SESSION_DATA_KEYS.SESSION_INFO);
    if (!sessionInfo || !Array.isArray(sessionInfo.Sessions)) return null;
    const numArr = ir.get(VARS.SESSION_NUM);
    const num = numArr && typeof numArr[0] === 'number' ? numArr[0] : 0;
    const sess = sessionInfo.Sessions.find((s) => s && s.SessionNum === num);
    const type = sess && typeof sess.SessionType === 'string' ? sess.SessionType.toLowerCase() : null;
    if (!type) return null;
    if (type.includes('race')) return 'race';
    if (type.includes('qual')) return 'qualify';
    if (type.includes('practice') || type.includes('warmup')) return 'practice';
    return type;
  } catch (_) {
    return null;
  }
}

function lapsRemainForSession(sessionType) {
  if (sessionType !== 'race') return null;
  try {
    const lapsRemEx = ir.get(VARS.SESSION_LAPS_REMAIN_EX);
    if (lapsRemEx && typeof lapsRemEx[0] === 'number' && lapsRemEx[0] > 0 && Number.isFinite(lapsRemEx[0])) {
      return Math.floor(lapsRemEx[0]);
    }
    const timeRem = ir.get(VARS.SESSION_TIME_REMAIN);
    const lastLap = ir.get(VARS.LAP_LAST_LAP_TIME);
    if (timeRem && lastLap && typeof timeRem[0] === 'number' && timeRem[0] > 0 && typeof lastLap[0] === 'number' && lastLap[0] > 0) {
      return timeRem[0] / lastLap[0];
    }
  } catch (_) {
    // noop
  }
  return null;
}

const num0 = (arr) => (arr && typeof arr[0] === 'number' ? arr[0] : null);

function readMeta(key) {
  if (key === metaSessionKey && meta.car && meta.track) return;
  try {
    const di = ir.getSessionInfo(SESSION_DATA_KEYS.DRIVER_INFO);
    const wi = ir.getSessionInfo(SESSION_DATA_KEYS.WEEKEND_INFO);
    let car = null;
    if (di && Array.isArray(di.Drivers) && typeof di.DriverCarIdx === 'number') {
      const me = di.Drivers.find((d) => d && d.CarIdx === di.DriverCarIdx);
      if (me && typeof me.CarScreenName === 'string') car = me.CarScreenName;
    }
    const track = wi && typeof wi.TrackDisplayName === 'string' ? wi.TrackDisplayName : null;
    meta = { car, track };
    if (car && track) metaSessionKey = key;
  } catch {
    // session info not ready yet; retry next tick
  }
}

function send(frame, force) {
  const now = Date.now();
  if (!force && now - lastSend < SEND_MS) return;
  if (!(settings.shareLive && settings.enabled && settings.teamId && auth && channel && chanStatus === 'SUBSCRIBED')) return;
  lastSend = now;
  Promise.resolve(channel.send({ type: 'broadcast', event: 'fuel', payload: frame }))
    .then((res) => {
      if (res === 'ok') {
        if (sendBad) log('send recovered');
        sendBad = false;
      } else {
        sendBad = true;
        if (Date.now() - lastSendLog >= 60000) {
          lastSendLog = Date.now();
          log('send failed: ' + res);
        }
      }
    })
    .catch((e) => {
      sendBad = true;
      if (Date.now() - lastSendLog >= 60000) {
        lastSendLog = Date.now();
        log('send failed: ' + ((e && e.message) || e));
      }
    });
}

function offlineFrame() {
  const r = step(stint, { fuelL: null, lapCompleted: null, onPitRoad: false, onTrack: false, sessionType: null, lapsRemainInSession: null }, baseMeta(), Date.now());
  return r.frame;
}
const baseMeta = () => ({ userId: auth ? auth.userId : null, driverName: auth ? auth.driverName : null, car: meta.car, track: meta.track });

function dropIr() {
  try {
    if (ir && typeof ir.shutdown === 'function') ir.shutdown();
  } catch {
    // already gone
  }
  ir = null;
}

function goOffline() {
  if (wasOnTrack) send(offlineFrame(), true);
  wasOnTrack = false;
}

async function connectLoop() {
  if (connecting || ir || Date.now() - lastConnectTry < RECONNECT_MS) return;
  connecting = true;
  lastConnectTry = Date.now();
  try {
    ir = await IRSDK.connect();
    loggedWaiting = false;
    log('connected to iRacing');
  } catch (e) {
    ir = null;
    if (!loggedWaiting) {
      loggedWaiting = true;
      log('waiting for iRacing (' + ((e && e.message) || e) + ')');
    }
  } finally {
    connecting = false;
  }
}

function tick() {
  if (!ir) return;
  ir.refreshSharedMemory();
  if (typeof ir.isConnected === 'function' && !ir.isConnected()) {
    log('iRacing disconnected');
    goOffline();
    dropIr();
    return;
  }
  const onTrack = !!num0(ir.get(VARS.IS_ON_TRACK));
  if (!onTrack) {
    goOffline();
    return;
  }
  const uid = num0(ir.get(VARS.SESSION_UNIQUE_ID));
  const sn = num0(ir.get(VARS.SESSION_NUM));
  const key = uid + ':' + sn;
  if (sessionKey !== null && key !== sessionKey) {
    stint = freshStint();
    meta = { car: null, track: null };
    metaSessionKey = null;
  }
  sessionKey = key;

  const fuelL = num0(ir.get(VARS.FUEL_LEVEL));
  const lapCompleted = num0(ir.get(VARS.LAP_COMPLETED));
  if (lapCompleted !== null && stint.lastLap !== null && (lapCompleted < stint.lastLap || lapCompleted > stint.lastLap + 1)) {
    stint = freshStint(); // lap counter went backward or jumped: re-baseline, never push a multi-lap delta
  }
  readMeta(key);
  const sessionType = detectSessionType();
  let lapsRemain = lapsRemainForSession(sessionType);
  if (lapsRemain !== null && (!Number.isFinite(lapsRemain) || lapsRemain >= 10000)) lapsRemain = null;

  const r = step(
    stint,
    { fuelL, lapCompleted, onPitRoad: !!num0(ir.get(VARS.ON_PIT_ROAD)), onTrack: true, sessionType, lapsRemainInSession: lapsRemain },
    baseMeta(),
    Date.now(),
  );
  stint = r.stint;
  wasOnTrack = true;
  send(r.frame, false);
}

setInterval(() => {
  try {
    if (!ir) connectLoop().catch((e) => log('connect failed: ' + ((e && e.message) || e)));
    else {
      tick();
      failStreak = 0;
    }
  } catch (e) {
    failStreak += 1;
    if (failStreak === 1) log('tick failed: ' + ((e && e.message) || e));
    if (failStreak >= 5) {
      log('tick failed 5 times in a row; reconnecting to iRacing');
      failStreak = 0;
      try {
        goOffline();
      } catch {
        // best effort
      }
      dropIr();
    }
  }
}, TICK_MS);
