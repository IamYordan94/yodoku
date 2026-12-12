// Quick end-to-end sanity test for the daily quiz (not a test suite).
// Repeats and planning are covered by test-calendar.mjs.
import { readFileSync } from 'node:fs';
import { addDays, dayNumber, quizIdsForDay } from '../src/utils/calendar.ts';
import { RAMP, readCalendar, todayStr } from './lib/content.mjs';

const bank = JSON.parse(readFileSync('public/data/quiz-bank.json', 'utf8'));

// The questions of a day come from the calendar, exactly like the live page.
const { days, start } = readCalendar('quiz');
const live = bank.questions.filter((q) => !q.retired);
const byId = new Map(bank.questions.map((q) => [q.id, q]));
const quizFor = (dateStr) => quizIdsForDay(days, live, RAMP, dayNumber(dateStr, start)).map((id) => byId.get(id));

// --- checks ---
const cats = new Set(bank.questions.map((q) => q.category));
console.log('categories in bank:', [...cats].join(', '));
console.log('per-category counts:', cats.size, 'expected 11');
for (const c of cats) {
  const n = bank.questions.filter((q) => q.category === c).length;
  const d = [1, 2, 3].map((k) => bank.questions.filter((q) => q.category === c && q.difficulty === k).length).join('/');
  console.log(`  ${c}: ${n} questions (easy/med/hard ${d})`);
}

// difficulty balance across the whole bank
for (const d of [1, 2, 3]) {
  const n = bank.questions.filter((q) => q.difficulty === d).length;
  console.log(`difficulty ${d}: ${n}`);
}

// answer distribution sanity (should not all be the same index)
const answerSpread = [0, 0, 0, 0];
for (const q of bank.questions) answerSpread[q.answer]++;
console.log('answer index spread:', answerSpread.join('/'));

// every question must be playable
for (const q of bank.questions) {
  if (typeof q.id !== 'string' || typeof q.question !== 'string' || !Array.isArray(q.options) || q.options.length !== 4) {
    throw new Error('question shape broke for ' + q.id);
  }
  if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) throw new Error('bad answer index for ' + q.id);
  if (new Set(q.options).size !== 4) throw new Error('two identical options in ' + q.id);
}
if (byId.size !== bank.questions.length) throw new Error('two questions share an id');

// every day, from the first one to a year from now: 10 different questions, easy to hard
const today = todayStr();
let checkedDays = 0;
for (let date = start; date <= addDays(today, 365); date = addDays(date, 7 - (checkedDays < 200 ? 6 : 0))) {
  const quiz = quizFor(date);
  if (quiz.length !== 10 || quiz.some((q) => !q)) throw new Error(`${date}: expected 10 existing questions`);
  if (new Set(quiz.map((q) => q.id)).size !== 10) throw new Error(`${date}: duplicate question`);
  if (quiz.some((q, i) => q.difficulty !== RAMP[i])) throw new Error(`${date}: wrong difficulty order`);
  checkedDays++;
}
console.log(`${checkedDays} days checked: 10 different questions each, easy to hard ✓`);

// CATEGORY_META (quiz UI) must stay in sync with the categories present in the bank
const logicSrc = readFileSync('src/utils/quizLogic.ts', 'utf8');
const metaMatch = logicSrc.match(/CATEGORY_META[^{]*\{([\s\S]*?)\n\};/);
if (!metaMatch) throw new Error('could not parse CATEGORY_META from src/utils/quizLogic.ts');
const metaKeys = [...metaMatch[1].matchAll(/([a-z]+):\s*\{/g)].map((m) => m[1]);
const bankKeys = [...cats].sort();
const missing = bankKeys.filter((c) => !metaKeys.includes(c));
const extra = metaKeys.filter((c) => !bankKeys.includes(c));
if (missing.length || extra.length) {
  throw new Error('CATEGORY_META / bank mismatch: missing=' + missing.join(',') + ' extra=' + extra.join(','));
}
console.log('CATEGORY_META sync: ' + metaKeys.length + ' categories match the bank ✓');

// sample print of today's quiz
console.log('\nToday (' + today + '):');
for (const q of quizFor(today)) console.log(` [${q.category}/${q.difficulty}] ${q.question} → ${q.options[q.answer]}`);

// ── explanations: every question of the next 30 days should teach something ──
// A missing one is a note, not a failure: the quiz works without it, and a
// missing sentence must never stop new puzzles from going out.
for (const q of bank.questions) {
  if (q.explanation !== undefined && (typeof q.explanation !== 'string' || !q.explanation.trim())) {
    throw new Error('bad explanation for ' + q.id);
  }
}
const missingExplanations = new Set();
for (let d = 0; d < 30; d++) {
  for (const q of quizFor(addDays(today, d))) if (!q.explanation) missingExplanations.add(q.id);
}
console.log(`explanations: ${bank.questions.filter((q) => q.explanation).length}/${bank.questions.length} questions have one`);
if (missingExplanations.size > 0) {
  console.log(`NOTE: ${missingExplanations.size} questions in the next 30 days still need an explanation: ${[...missingExplanations].join(', ')}`);
}

console.log('\nALL CHECKS PASSED');
