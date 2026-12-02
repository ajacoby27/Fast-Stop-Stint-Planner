// desktop/lib/settings.js — upload settings for this PC (pure, tested).
import path from 'node:path';

export const DEFAULT_SETTINGS = Object.freeze({ enabled: true, teamId: null, teamName: null, telemetryDir: null });

const isNullableString = (v) => v === null || typeof v === 'string';

export function mergeSettings(current, patch) {
  const out = { ...DEFAULT_SETTINGS };
  for (const src of [current, patch]) {
    if (!src || typeof src !== 'object') continue;
    if (typeof src.enabled === 'boolean') out.enabled = src.enabled;
    if (isNullableString(src.teamId)) out.teamId = src.teamId;
    if (isNullableString(src.teamName)) out.teamName = src.teamName;
    if (isNullableString(src.telemetryDir)) out.telemetryDir = src.telemetryDir;
  }
  return out;
}

export function telemetryCandidates(home) {
  return [
    path.join(home, 'OneDrive', 'Documents', 'iRacing', 'telemetry'),
    path.join(home, 'Documents', 'iRacing', 'telemetry'),
  ];
}

export function resolveTelemetryDir(settings, home, isDir) {
  if (settings.telemetryDir) return settings.telemetryDir;
  const cands = telemetryCandidates(home);
  return cands.find(isDir) ?? cands[0];
}
