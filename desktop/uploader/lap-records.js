// desktop/uploader/lap-records.js
// Turns one .ibt file into the lap records Fast Stop uploads: clean laps only,
// stable car/track ids, per-lap session type, sector times, best-of-session flag.
import { parseIbt } from './ibt.js';
import { convertSession } from './convert.js';

const MIN_FRACTION_OF_MEDIAN = 0.85; // faster than this = cut/reset artefact, not a real lap

function field(text, key) {
  const m = text.match(new RegExp('(?:^|\\n)[ \\t]*' + key + ':[ \\t]*([^\\r\\n]*)'));
  const v = m ? m[1].trim() : '';
  return v === '' ? null : v;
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
  const typeOf = (c) => sessionBucket(ids.sessionTypes[c.l.channels.sessionNum ? c.l.channels.sessionNum[0] : 0]);
  const bestByType = new Map();
  for (const c of kept) {
    const b = bestByType.get(typeOf(c));
    if (!b || c.l.timeSec < b.l.timeSec) bestByType.set(typeOf(c), c);
  }

  const records = kept.map((c) => {
    const lapTimeMs = Math.round(c.l.timeSec * 1000);
    const { sessionNum, ...channels } = c.l.channels;
    const sessionType = typeOf(c);
    return {
      lapNumber: c.lapNumber,
      lapTimeMs,
      sectorsMs: sectorTimesMs(c.l.axis.dist, c.l.axis.time, sectorsPct, lapTimeMs),
      isSessionBest: bestByType.get(sessionType) === c,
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
