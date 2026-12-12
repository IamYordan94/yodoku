// Quiz results and the streak, with a fake browser storage.
// Prints ALL CHECKS PASSED on success.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const q = await import('../src/utils/quizStorage.ts');
const assert = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Playing an old quiz must not touch today's result or half-finished quiz.
q.saveQuizDone('2026-12-20', [1, 2, 3]);
q.saveQuizProgress('2026-12-20', [1, null], 1);
q.saveQuizDone('2026-12-01', [0, 0, 0]);
q.saveQuizProgress('2026-12-01', [3, null], 1);
assert(same(q.getQuizDone('2026-12-20').answers, [1, 2, 3]), 'archive overwrote today’s result');
assert(same(q.getQuizProgress('2026-12-20').answers, [1, null]), 'archive overwrote today’s progress');
q.clearQuizProgress('2026-12-01');
assert(q.getQuizProgress('2026-12-01') === null && q.getQuizProgress('2026-12-20') !== null, 'clear hit the wrong day');
console.log('each day keeps its own result: ok');

// Results saved by the previous version still count.
store.clear();
store.set('yodoku_quiz_done', JSON.stringify({ date: '2026-12-18', answers: [1] }));
store.set('yodoku_quiz_progress', JSON.stringify({ date: '2026-12-18', answers: [1, null], qIndex: 1 }));
assert(q.getQuizDone('2026-12-18') && !q.getQuizDone('2026-12-19'), 'old result not read');
assert(q.getQuizProgress('2026-12-18'), 'old progress not read');
q.clearQuizProgress('2026-12-18');
assert(q.getQuizProgress('2026-12-18') === null, 'old progress not cleared');
console.log('results from the previous version: ok');

// Storage stays small.
for (let d = 0; d < 100; d++) q.saveQuizDone(new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10), [1]);
assert(Object.keys(JSON.parse(store.get('yodoku_quiz_done_v2'))).length === 45, 'old results are not cleaned up');
console.log('clean-up: ok');

// Streak.
store.clear();
assert(q.bumpStreak('2026-12-20') === 1 && q.bumpStreak('2026-12-21') === 2 && q.bumpStreak('2026-12-21') === 2, 'streak');
assert(q.bumpStreak('2026-12-20') === 2 && q.getStreak() === 2, 'an earlier date must not reset the streak');
assert(q.bumpStreak('2026-12-31') === 1, 'a gap restarts the streak');
console.log('streak: ok');

console.log('\nALL CHECKS PASSED');
