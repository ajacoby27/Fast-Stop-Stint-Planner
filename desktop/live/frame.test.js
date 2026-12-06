import { test } from 'node:test';
import assert from 'node:assert/strict';
import { step, freshStint, lapsRemainForRace } from './frame.js';

const meta = { userId: 'u1', driverName: 'Ann', car: 'GT3', track: 'Spa' };
const base = { onPitRoad: false, onTrack: true, sessionType: 'Race', lapsRemainInSession: null };

test('first reading sets lastLap without deltas', () => {
  const { stint, frame } = step(freshStint(), { ...base, fuelL: 60, lapCompleted: 3 }, meta, 1000);
  assert.equal(stint.lastLap, 3);
  assert.deepEqual(stint.lapDeltas, []);
  assert.equal(frame.avgPerLapL, null);
  assert.equal(frame.lapsLeft, null);
  assert.equal(frame.fuelL, 60);
});

test('two lap crossings give average and laps left', () => {
  let s = freshStint();
  s = step(s, { ...base, fuelL: 60, lapCompleted: 3 }, meta, 1).stint;
  s = step(s, { ...base, fuelL: 57, lapCompleted: 4 }, meta, 2).stint;
  const r = step(s, { ...base, fuelL: 54.1, lapCompleted: 5 }, meta, 3);
  assert.equal(r.frame.avgPerLapL, 2.95);
  assert.equal(r.frame.lapsLeft, 18.3);
});

test('refuel at a crossing resets deltas', () => {
  let s = freshStint();
  s = step(s, { ...base, fuelL: 60, lapCompleted: 3 }, meta, 1).stint;
  s = step(s, { ...base, fuelL: 57, lapCompleted: 4 }, meta, 2).stint;
  const r = step(s, { ...base, fuelL: 80, lapCompleted: 5 }, meta, 3);
  assert.deepEqual(r.stint.lapDeltas, []);
  assert.equal(r.frame.avgPerLapL, null);
});

test('refuelToFinish in a race', () => {
  let s = freshStint();
  s = step(s, { ...base, fuelL: 56, lapCompleted: 1 }, meta, 1).stint;
  s = step(s, { ...base, fuelL: 53, lapCompleted: 2 }, meta, 2).stint;
  const r = step(s, { ...base, fuelL: 50, lapCompleted: 3, lapsRemainInSession: 30 }, meta, 3);
  assert.equal(r.frame.avgPerLapL, 3);
  assert.equal(r.frame.refuelToFinishL, 40);
  assert.equal(r.frame.lapsRemainInSession, 30);
});

test('non-race gives null refuelToFinishL', () => {
  let s = freshStint();
  s = step(s, { ...base, fuelL: 56, lapCompleted: 1 }, meta, 1).stint;
  const r = step(s, { ...base, fuelL: 53, lapCompleted: 2 }, meta, 2);
  assert.equal(r.frame.refuelToFinishL, null);
  assert.equal(r.frame.lapsRemainInSession, null);
});

test('flags, meta and ts are copied', () => {
  const { frame } = step(freshStint(), { ...base, fuelL: 10, lapCompleted: 0, onPitRoad: true, onTrack: false, sessionType: 'Practice' }, meta, 4242);
  assert.equal(frame.v, 1);
  assert.equal(frame.userId, 'u1');
  assert.equal(frame.driverName, 'Ann');
  assert.equal(frame.car, 'GT3');
  assert.equal(frame.track, 'Spa');
  assert.equal(frame.sessionType, 'Practice');
  assert.equal(frame.onPitRoad, true);
  assert.equal(frame.onTrack, false);
  assert.equal(frame.ts, 4242);
});

test('NaN fuel gives null fuelL and unchanged stint', () => {
  const s0 = step(freshStint(), { ...base, fuelL: 60, lapCompleted: 3 }, meta, 1).stint;
  const r = step(s0, { ...base, fuelL: NaN, lapCompleted: 4 }, meta, 2);
  assert.equal(r.frame.fuelL, null);
  assert.equal(r.stint, s0);
});

test('lapsRemainForRace: lap-limited race uses SessionLapsRemainEx', () => {
  assert.equal(lapsRemainForRace({ sessionType: 'race', lapsRemainEx: 25, timeRemainS: 0, lastLapS: 0 }), 25);
  assert.equal(lapsRemainForRace({ sessionType: 'race', lapsRemainEx: 25.9, timeRemainS: 0, lastLapS: 0 }), 25);
});
test('lapsRemainForRace: timed race (32767) derives from time and last lap', () => {
  assert.equal(lapsRemainForRace({ sessionType: 'race', lapsRemainEx: 32767, timeRemainS: 3600, lastLapS: 100 }), 37);
  assert.equal(lapsRemainForRace({ sessionType: 'race', lapsRemainEx: 32767, timeRemainS: 3000, lastLapS: 100 }), 31);
});
test('lapsRemainForRace: null when unknown', () => {
  assert.equal(lapsRemainForRace({ sessionType: 'race', lapsRemainEx: 32767, timeRemainS: 3600, lastLapS: 0 }), null);
  assert.equal(lapsRemainForRace({ sessionType: 'practice', lapsRemainEx: 25, timeRemainS: 3600, lastLapS: 100 }), null);
  assert.equal(lapsRemainForRace({ sessionType: 'race', lapsRemainEx: -1, timeRemainS: -5, lastLapS: 100 }), null);
  assert.equal(lapsRemainForRace({ sessionType: 'race', lapsRemainEx: NaN, timeRemainS: NaN, lastLapS: NaN }), null);
  assert.equal(lapsRemainForRace({ sessionType: 'race', lapsRemainEx: null, timeRemainS: null, lastLapS: null }), null);
});
