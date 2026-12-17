// scripts/sustain/keepers/wordpool.mjs
//
// Word Pool (game 3) plays one category a day: new ones first, then the longest
// rested (src/data/calendar/wordpool.json). With 45 categories each one returns
// every 45 days.
//
// This keeper appends new themed categories (6 levels each) from
// scripts/sustain/facts/wordpool-facts.json. A category is rejected if its name
// collides with an existing one or if a level is too thin to be a real puzzle.
// Levels go from broad to very specific on purpose, so a rarer word may be an
// answer; the note lists every answer that is not on the easy answer list
// (scripts/data/answer-easy.txt) so a person can check it is fair.
//
// Usage: node scripts/sustain/keepers/wordpool.mjs [--apply]

import fs from 'node:fs';
import { p, readJson, writeIfChanged, log, arg, norm } from '../lib.mjs';
import { loadEasy } from '../../lib/easy-words.mjs';

export const game = 'Word Pool';
const FILE = () => p('public', 'data', 'wordpool-categories.json');
const MIN_WORDS = 20;
const MIN_LEVELS = 6;

export function validateCategory(cat, existing) {
  const errs = [];
  if (!cat || typeof cat !== 'object') return ['not an object'];
  if (!cat.id || !/^[a-z0-9-]+$/.test(cat.id)) errs.push('id must be lowercase-with-dashes');
  if (!cat.name || cat.name.length < 3) errs.push('missing name');
  if (existing.some((c) => norm(c.name) === norm(cat.name) || c.id === cat.id)) errs.push(`name/id collides with an existing category ("${cat.name}")`);
  if (!Array.isArray(cat.levels) || cat.levels.length < MIN_LEVELS) errs.push(`needs ${MIN_LEVELS} levels`);
  else {
    const seen = new Set();
    for (const lvl of cat.levels) {
      if (!Number.isInteger(lvl.level)) errs.push('level must be an integer');
      if (!Array.isArray(lvl.words) || lvl.words.length < MIN_WORDS) errs.push(`level ${lvl.level} needs ${MIN_WORDS}+ words`);
      else {
        for (const w of lvl.words) {
          if (typeof w !== 'string' || w !== w.toLowerCase().trim()) errs.push(`level ${lvl.level}: "${w}" is not a clean lowercase word`);
          if (seen.has(w)) errs.push(`"${w}" appears twice inside this category`);
          seen.add(w);
        }
      }
    }
  }
  return errs;
}

export function topUp({ dryRun = true } = {}) {
  const factsFile = p('scripts', 'sustain', 'facts', 'wordpool-facts.json');
  if (!fs.existsSync(factsFile)) return { ok: false, added: 0, note: `no facts file at ${factsFile}` };
  const facts = readJson(factsFile);

  const file = FILE();
  const data = readJson(file);
  const existing = data.categories ?? [];
  const before = existing.length;
  const added = [];
  const rejected = [];

  for (const cat of facts) {
    const errs = validateCategory(cat, existing);
    if (errs.length) { rejected.push(`${cat?.name ?? '?'}: ${errs.slice(0, 3).join('; ')}`); continue; }
    existing.push(cat);
    added.push(cat);
  }

  const easy = loadEasy();
  const notEasy = [...new Set(added.flatMap((c) => c.levels.flatMap((l) => l.words)))].filter((w) => !easy.has(w));
  const check = notEasy.length ? ` — check these answers are fair, they are not on the easy list: ${notEasy.join(', ')}` : '';

  if (!added.length || dryRun) {
    return {
      ok: true, added: added.length, rejected,
      note: added.length
        ? `would add ${added.length} categories (${before} → ${before + added.length})${check}`
        : `nothing to add (${rejected.length} rejected)`,
    };
  }

  data.categories = existing;
  const changed = writeIfChanged(file, JSON.stringify(data, null, 2) + '\n');
  return {
    ok: true, added: added.length, rejected,
    note: changed
      ? `${before} → ${existing.length} categories${check}`
      : 'file already up to date',
  };
}

if (process.argv[1]?.endsWith('wordpool.mjs')) {
  const dryRun = !arg('apply');
  const res = topUp({ dryRun });
  log(`${dryRun ? '[dry-run] ' : ''}wordpool: ${res.ok ? 'ok' : 'FAILED'} — ${res.note}`);
  for (const r of res.rejected ?? []) log(`  rejected: ${r}`);
  if (!res.ok) process.exit(1);
}
