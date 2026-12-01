// desktop/uploader/upload.js
// Uploads one session's lap records: gzip blob to Storage, then the laps row.
// Idempotent: laps already in the table for (user, session_key) are skipped, and a
// duplicate-key race removes the just-uploaded blob so no orphans are left.
import zlib from 'node:zlib';
import { randomUUID } from 'node:crypto';

export async function uploadSession(supabase, { teamId, userId, driverName, session }) {
  const { data: existing, error: exErr } = await supabase
    .from('laps')
    .select('lap_number')
    .eq('user_id', userId)
    .eq('session_key', session.sessionKey);
  if (exErr) throw new Error('Could not check existing laps: ' + exErr.message);
  const have = new Set((existing || []).map((r) => r.lap_number));

  let uploaded = 0, skipped = 0;
  for (const r of session.records) {
    if (have.has(r.lapNumber)) { skipped++; continue; }
    const id = randomUUID();
    const path = userId + '/' + id + '.json.gz';
    const body = zlib.gzipSync(JSON.stringify(r.file));

    const up = await supabase.storage.from('laps').upload(path, body, { contentType: 'application/gzip', upsert: false });
    if (up.error) throw new Error('Upload failed: ' + up.error.message);

    const ins = await supabase.from('laps').insert({
      id,
      team_id: teamId,
      user_id: userId,
      driver_name: driverName || r.iracingDriver,
      car: r.car,
      car_name: r.carName,
      track: r.track,
      track_name: r.trackName,
      session_type: r.sessionType,
      session_key: session.sessionKey,
      lap_number: r.lapNumber,
      lap_time_ms: r.lapTimeMs,
      sectors_ms: r.sectorsMs,
      is_session_best: r.isSessionBest,
      storage_path: path,
      driven_at: r.drivenAt,
    });
    if (ins.error) {
      await supabase.storage.from('laps').remove([path]);
      if (ins.error.code === '23505') { skipped++; continue; }
      throw new Error('Saving lap failed: ' + ins.error.message);
    }
    uploaded++;
  }
  return { uploaded, skipped };
}
