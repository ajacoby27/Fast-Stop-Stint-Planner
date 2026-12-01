// scripts/seed-laps.mjs — DEV TOOL: upload laps from .ibt files to a team, as you.
// PowerShell:
//   $env:SEED_EMAIL="you@example.com"; $env:SEED_PASSWORD="your-password"
//   node --env-file=.env.local scripts/seed-laps.mjs <teamId> "<file.ibt>" ["<file2.ibt>" ...]
// The team id is the last part of the team page URL: /teams/<teamId>
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { buildLapRecords, parseFileDate } from '../desktop/uploader/lap-records.js';
import { uploadSession } from '../desktop/uploader/upload.js';

const [teamId, ...files] = process.argv.slice(2);
const { SEED_EMAIL, SEED_PASSWORD, NEXT_PUBLIC_SUPABASE_URL: URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY } = process.env;

if (!teamId || files.length === 0) {
  console.error('Usage: node --env-file=.env.local scripts/seed-laps.mjs <teamId> <file.ibt> [...]');
  process.exit(1);
}
if (!URL || !KEY) { console.error('Missing Supabase env — run with --env-file=.env.local'); process.exit(1); }
if (!SEED_EMAIL || !SEED_PASSWORD) { console.error('Set SEED_EMAIL and SEED_PASSWORD first.'); process.exit(1); }

const supabase = createClient(URL, KEY, { auth: { persistSession: false } });
const { data, error } = await supabase.auth.signInWithPassword({ email: SEED_EMAIL, password: SEED_PASSWORD });
if (error) { console.error('Sign-in failed:', error.message); process.exit(1); }
const user = data.user;
const driverName = user.user_metadata?.full_name || null;

let failed = false;
for (const f of files) {
  const name = path.basename(f);
  try {
    const drivenAt = parseFileDate(name) || fs.statSync(f).mtime;
    const session = buildLapRecords(fs.readFileSync(f), { fileName: name, drivenAt });
    const res = await uploadSession(supabase, { teamId, userId: user.id, driverName, session });
    console.log(`${name}: ${session.records.length} clean laps -> uploaded ${res.uploaded}, already there ${res.skipped}`);
  } catch (e) {
    failed = true;
    console.error(`${name}: FAILED — ${e.message}`);
  }
}
await supabase.auth.signOut();
process.exit(failed ? 1 : 0);
