// desktop/uploader/retention.js
// Deletes the signed-in user's own laps that are not a session best and are
// older than RETENTION_DAYS. Rows go first: a leftover file is harmless,
// but a row pointing at a missing file breaks the compare viewer.
export const RETENTION_DAYS = 30;
const BATCH = 500;

export async function pruneOwnLaps(supabase, userId, nowMs) {
  const cutoff = new Date(nowMs - RETENTION_DAYS * 86400000).toISOString();
  const { data, error } = await supabase
    .from('laps')
    .select('id, storage_path')
    .eq('user_id', userId)
    .eq('is_session_best', false)
    .lt('driven_at', cutoff)
    .limit(BATCH);
  if (error) throw new Error('Could not list old laps: ' + error.message);
  if (!data || data.length === 0) return { deleted: 0 };

  const del = await supabase.from('laps').delete().in('id', data.map((r) => r.id)).select('id');
  if (del.error) throw new Error('Could not delete old laps: ' + del.error.message);
  const gone = new Set((del.data || []).map((r) => r.id));
  const paths = data.filter((r) => gone.has(r.id)).map((r) => r.storage_path);
  if (paths.length > 0) {
    const rm = await supabase.storage.from('laps').remove(paths);
    if (rm.error) throw new Error('Could not delete old lap files: ' + rm.error.message);
  }
  return { deleted: gone.size };
}
