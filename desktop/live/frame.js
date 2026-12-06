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

const pos = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Laps left in a race. iRacing reports SessionLapsRemainEx = 32767 for timed races. */
export function lapsRemainForRace({ sessionType, lapsRemainEx, timeRemainS, lastLapS }) {
  if (sessionType !== 'race') return null;
  if (pos(lapsRemainEx) && lapsRemainEx < 10000) return Math.floor(lapsRemainEx);
  if (pos(timeRemainS) && pos(lastLapS)) return Math.ceil(timeRemainS / lastLapS) + 1;
  return null;
}
