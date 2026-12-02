import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DEFAULT_SETTINGS, mergeSettings, telemetryCandidates, resolveTelemetryDir } from './settings.js';

test('defaults: uploading on, no team, folder auto-detected', () => {
  assert.deepEqual(DEFAULT_SETTINGS, { enabled: true, teamId: null, teamName: null, telemetryDir: null });
});

test('mergeSettings keeps valid fields and ignores wrong types and unknown keys', () => {
  const s = mergeSettings(DEFAULT_SETTINGS, { enabled: false, teamId: 'T', teamName: 'Team', telemetryDir: 'D:\tel', extra: 1 });
  assert.deepEqual(s, { enabled: false, teamId: 'T', teamName: 'Team', telemetryDir: 'D:\tel' });
  assert.deepEqual(mergeSettings(s, { enabled: 'yes', teamId: 5, telemetryDir: {} }), s);
  assert.deepEqual(mergeSettings(s, { teamId: null, teamName: null }), { ...s, teamId: null, teamName: null });
  assert.deepEqual(mergeSettings(null, undefined), DEFAULT_SETTINGS);
});

test('telemetry folder: explicit choice wins, else first existing candidate, else OneDrive path', () => {
  const home = path.join('C:', 'Users', 'me');
  const [oneDrive, docs] = telemetryCandidates(home);
  assert.equal(oneDrive, path.join(home, 'OneDrive', 'Documents', 'iRacing', 'telemetry'));
  assert.equal(docs, path.join(home, 'Documents', 'iRacing', 'telemetry'));
  assert.equal(resolveTelemetryDir({ ...DEFAULT_SETTINGS, telemetryDir: 'X' }, home, () => false), 'X');
  assert.equal(resolveTelemetryDir(DEFAULT_SETTINGS, home, (p) => p === docs), docs);
  assert.equal(resolveTelemetryDir(DEFAULT_SETTINGS, home, () => false), oneDrive);
});
