// Rebuilds scripts/data/answer-easy.txt, the easy answer words. A one-off, not a
// build step: the committed file is the source of truth and nothing here needs
// the network except step 1.
//
// 1. Scores: word and Zipf per line for english-common.txt. Needs uv and the
//    network once; the command is in scripts/data/PROVENANCE.md.
// 2. node scripts/build-answer-easy.mjs scores.txt
//
// Kept: words of english-common.txt with Zipf >= EASY_LINE, minus the three
// blocklists and minus answer-easy-removed.txt (taken out by hand).

import { readFileSync, writeFileSync } from 'node:fs';
import { EASY_LINE } from './lib/easy-words.mjs';

const list = (file) => readFileSync(`scripts/data/${file}`, 'utf8').split(/\r?\n/)
  .filter((line) => !line.trim().startsWith('#')).join(' ').split(/\s+/)
  .map((w) => w.trim().toLowerCase()).filter(Boolean);
const scoresFile = process.argv[2];
if (!scoresFile) throw new Error('usage: node scripts/build-answer-easy.mjs scores.txt');

const scores = new Map();
for (const line of readFileSync(scoresFile, 'utf8').split(/\r?\n/)) {
  const [w, z] = line.trim().split(/\s+/);
  if (w) scores.set(w, Number(z));
}
const out = new Set([
  ...list('answer-blocklist.txt'), ...list('prune-blocklist.txt'), ...list('safety-blocklist.txt'), ...list('answer-easy-removed.txt'),
]);
const words = [...new Set(list('english-common.txt'))]
  .filter((w) => (scores.get(w) ?? 0) >= EASY_LINE && !out.has(w))
  .sort();
const head = [
  '# Easy answer words: one word and its wordfreq Zipf score per line.',
  '# Made once from wordfreq 3.1.1 by scripts/build-answer-easy.mjs; see scripts/data/PROVENANCE.md.',
  '# Zipf 3.6 means about 4 uses per million words; 4.6 means about 40.',
];
writeFileSync('scripts/data/answer-easy.txt', `${head.join('\n')}\n${words.map((w) => `${w} ${scores.get(w).toFixed(2)}`).join('\n')}\n`);
console.log(`answer-easy.txt: ${words.length} words (Zipf >= ${EASY_LINE})`);
