// scripts/sustain/sustain-all.mjs
//
// The weekly refill of all seven games. The GitHub job runs this; it works the
// same on your own computer.
//
//   node scripts/sustain/sustain-all.mjs              # report only
//   node scripts/sustain/sustain-all.mjs --apply      # write changes
//   node scripts/sustain/sustain-all.mjs --apply --only=quiz,fermi
//
// Order: write down the coming two weeks, let every keeper add puzzles, write
// down again. New puzzles therefore never move a day that was already planned.
//
// One keeper that fails does not stop the others: each restores its own file,
// so what the others added is still good and is worth publishing. Exit code 1
// means a keeper broke. Whether a game needs new puzzles is for runway.mjs --check.

import { spawnSync } from 'node:child_process';
import { measure, report } from './runway.mjs';
import { log, arg, p } from './lib.mjs';

const KEEPERS = [
  ['lettermix', 'Clear the String', (m, o) => m.topUp(o)],
  ['wordpool', 'Word Pool', (m, o) => m.topUp(o)],
  ['orderle', 'ORDERLE', (m, o) => m.topUp(o)],
  ['fermi', 'FERMI', (m, o) => m.topUp(o)],
  ['seven', '7 Letters', (m, o) => m.topUp(o)],
  ['quiz', 'Quiz Master', (m, o) => m.topUp(o)],
  ['cbo', 'Change by One', (m) => m.check()],
  // Reads the files the others just wrote, so it goes last.
  ['export-dailybrain', 'Calendar export', (m, o) => m.exportDailybrain(o)],
];

function planCalendar(dryRun) {
  const res = spawnSync(process.execPath, [p('scripts', 'plan-calendar.mjs'), ...(dryRun ? ['--check'] : [])], { cwd: p(), encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`the calendar could not be written, so no puzzles were added:\n${res.stderr || res.stdout}`);
}

const dryRun = !arg('apply');
const only = arg('only') ? String(arg('only')).split(',').map((s) => s.trim()) : null;

log(dryRun ? 'REPORT ONLY, nothing is written\n' : 'REFILL\n');
planCalendar(dryRun);

const failed = [];
for (const [key, name, run] of KEEPERS) {
  if (only && !only.includes(key)) continue;
  let res;
  try {
    res = await run(await import(`./keepers/${key}.mjs`), { dryRun });
  } catch (e) {
    res = { ok: false, note: e.message };
  }
  if (!res.ok) failed.push(name);
  log(`${res.ok ? ' ok ' : 'FAIL'} ${name.padEnd(16)} ${res.note}`);
  const rejected = res.rejected ?? [];
  for (const r of rejected.slice(0, 5)) log(`        rejected: ${r}`);
  if (rejected.length > 5) log(`        … and ${rejected.length - 5} more`);
}

planCalendar(dryRun);
log(`\n${report(await measure())}`);
if (failed.length) {
  log(`\nKeepers that failed: ${failed.join(', ')}`);
  process.exitCode = 1;
}
