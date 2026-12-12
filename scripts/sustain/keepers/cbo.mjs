// scripts/sustain/keepers/cbo.mjs
//
// Change by One (game 2) plays four word pairs a day, one per length, from
// public/cbo-pairs-{4,5,6,7}.json. 353 or more pairs per length is most of a
// year without a repeat, so there is nothing to add: this keeper only proves the
// files are there and deep enough. `npm run cbo:pairs` makes a fresh set.
//
// Usage: node scripts/sustain/keepers/cbo.mjs

import { p, readJson, log, table } from '../lib.mjs';
import { CBO_LENGTHS } from '../../lib/content.mjs';

export const game = 'Change by One';
const MIN_PAIRS = 300;

export function check() {
  const rows = CBO_LENGTHS.map((length) => {
    const pairs = readJson(p('public', `cbo-pairs-${length}.json`)).filter((x) => !x.retired).length;
    return { length, pairs, status: pairs >= MIN_PAIRS ? 'OK' : 'THIN' };
  });
  return {
    ok: rows.every((r) => r.status === 'OK'),
    rows,
    note: `at least ${Math.min(...rows.map((r) => r.pairs))} pairs for every word length (minimum ${MIN_PAIRS})`,
  };
}

if (process.argv[1]?.endsWith('cbo.mjs')) {
  const res = check();
  log(table(res.rows));
  log(`${res.ok ? 'OK' : 'FAILED'}: ${res.note}`);
  if (!res.ok) process.exit(1);
}
