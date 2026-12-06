import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DEFAULT_SETTINGS, mergeSettings, telemetryCandidates, resolveTelemetryDir } from './settings.js';

test('defaults: uploading on, no team, folder auto-detected', () => {
  assert.deepEqual(DEFAULT_SETTINGS, { enabled: true, teamId: null, teamName: null, telemetryDir: null, shareLive: true });
});

test('mergeSettings keeps valid fields and ignores wrong types and unknown keys', () => {
  const s = mergeSettings(DEFAULT_SETTINGS, { enabled: false, teamId: 'T', teamName: 'Team', telemetryDir: 'D:	el', shareLive: false, extra: 1 });
  assert.deepEqual(s, { enabled: false, teamId: 'T', teamName: 'Team', telemetryDir: 'D:	el', shareLive: false });
  assert.deepEqual(mergeSettings(s, { enabled: 'yes', teamId: 5, telemetryDir: {}, shareLive: 'no' }), s);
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

test('telemetry folder: the real Documents folder is tried first and wins when it exists', () => {
  const home = path.join('C:', 'Users', 'me');
  const documentsDir = path.join('D:', 'Redirected', 'Docs');
  const cands = telemetryCandidates(home, documentsDir);
  assert.equal(cands[0], path.join(documentsDir, 'iRacing', 'telemetry'));
  assert.equal(cands.length, 3);
  assert.deepEqual(telemetryCandidates(home, ''), telemetryCandidates(home, undefined));
  // de-duplicated when documentsDir equals the OneDrive/Documents path
  assert.equal(telemetryCandidates(home, path.join(home, 'Documents')).length, 2);
  assert.equal(resolveTelemetryDir(DEFAULT_SETTINGS, home, (p) => p === cands[0] || p === cands[1], documentsDir), cands[0]);
  assert.equal(resolveTelemetryDir(DEFAULT_SETTINGS, home, () => false, documentsDir), cands[0]);
});
