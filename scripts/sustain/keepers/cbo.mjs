// scripts/sustain/keepers/cbo.mjs
//
// Change by One (game 2) plays four word pairs a day, one per length, from
// public/cbo-pairs-{4,5,6,7}.json. 353 or more pairs per length is most of a
// year without a repeat, so there is nothing to add: this keeper only proves the
// files are there and deep enough. `npm run cbo:pairs` adds easy pairs (it keeps
// every pair already there). Since 2026-12-17 a pair that can be scheduled must
// start and end on an easy word (scripts/data/answer-easy.txt); validate-cbo.mjs
// also checks its all-easy ladder. Easy 6- and 7-letter ladders are scarce, so
// the minimum is 150 pairs per length (about five months without a repeat).
//
// Usage: node scripts/sustain/keepers/cbo.mjs

import { p, readJson, log, table } from '../lib.mjs';
import { CBO_LENGTHS } from '../../lib/content.mjs';
import { loadEasy } from '../../lib/easy-words.mjs';

export const game = 'Change by One';
const MIN_PAIRS = 150;

export function check() {
  const easy = loadEasy();
  const rows = CBO_LENGTHS.map((length) => {
    const live = readJson(p('public', `cbo-pairs-${length}.json`)).filter((x) => !x.retired);
    const hard = live.filter((x) => !easy.has(x.start_word) || !easy.has(x.end_word)).length;
    const pairs = live.length;
    return { length, pairs, hard, status: hard ? 'HARD WORDS' : pairs >= MIN_PAIRS ? 'OK' : 'THIN' };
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
