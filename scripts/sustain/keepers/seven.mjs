// scripts/sustain/keepers/seven.mjs
//
// 7 Letters plays one board a day, the ones nobody has seen first (see
// src/data/calendar/seven.json). This keeper makes new boards so there are
// always DAYS_OF_NEW_BOARDS unseen ones waiting. They come from the shared word
// list through scripts/generate-seven-boards.mjs, so nobody has to write them.
//
// Usage: node scripts/sustain/keepers/seven.mjs [--apply] [--days=90]

import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { p, readJson, log, arg } from '../lib.mjs';
import { readCalendar } from '../../lib/content.mjs';

export const game = '7 Letters';
const FILE = () => p('public', 'data', 'seven-boards.json');
const DAYS_OF_NEW_BOARDS = 90;
const MIN_WORDS = 18;

export function topUp({ dryRun = true, days = Number(arg('days', DAYS_OF_NEW_BOARDS)) } = {}) {
  const boards = readJson(FILE()).boards ?? [];
  const before = boards.length;
  const planned = new Set(readCalendar('seven').days);
  const unseen = boards.filter((b) => !b.retired && !planned.has(String(b.id))).length;
  if (unseen >= days) return { ok: true, added: 0, note: `${unseen} new boards waiting, nothing to do` };
  const target = before + days - unseen;
  if (dryRun) return { ok: true, added: 0, note: `${unseen} new boards waiting, would make ${days - unseen} more` };

  const file = FILE();
  const backup = fs.readFileSync(file, 'utf8');
  const res = spawnSync(process.execPath,
    [p('scripts', 'generate-seven-boards.mjs'), '--append', `--count=${target}`],
    { cwd: p(), encoding: 'utf8', timeout: 600000 });
  if (res.status !== 0) {
    fs.writeFileSync(file, backup, 'utf8');
    return { ok: false, added: 0, note: `generator failed (exit ${res.status}): ${(res.stderr || res.stdout || '').trim().slice(-300)}` };
  }

  const after = readJson(file).boards ?? [];
  const keys = new Set();
  const dupes = [];
  const thin = [];
  for (const b of after) {
    const key = `${[...b.letters].sort().join('')}|${b.center}`;
    if (keys.has(key)) dupes.push(key);
    keys.add(key);
    if ((b.words?.length ?? 0) < MIN_WORDS) thin.push(key);
  }

  if (dupes.length) {
    fs.writeFileSync(file, backup, 'utf8');
    return { ok: false, added: 0, note: `generator produced ${dupes.length} duplicate board(s) — restored the file` };
  }

  const idsOk = after.every((b, i) => b.id === i);
  return {
    ok: thin.length === 0 && idsOk,
    added: after.length - before,
    note: `${before} → ${after.length} boards, ${unseen + after.length - before} new ones waiting`
      + (idsOk ? '' : ' BUT board ids are not sequential')
      + (thin.length ? ` BUT ${thin.length} board(s) have fewer than ${MIN_WORDS} words` : ''),
  };
}

if (process.argv[1]?.endsWith('seven.mjs')) {
  const dryRun = !arg('apply');
  const res = topUp({ dryRun });
  log(`${dryRun ? '[dry-run] ' : ''}seven: ${res.ok ? 'ok' : 'FAILED'} — ${res.note}`);
  if (!res.ok) process.exit(1);
}
