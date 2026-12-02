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
  assert.deepEqual(records.map((r) => r.isSessionBest), [true, true]); // best of practice AND best of race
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

test('extractIds does not let an empty value capture the next YAML line', () => {
  const yaml = YAML.replace(' TrackConfigName: Grand Prix', ' TrackConfigName:\n TrackCity: Spa');
  const ids = extractIds(yaml);
  assert.equal(ids.track, 'spa');
  assert.equal(ids.trackName, 'Spa-Francorchamps');
});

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
