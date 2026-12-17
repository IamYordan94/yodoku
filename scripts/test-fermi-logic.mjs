// FERMI: reading numbers, honest feedback, and a scale that never gives the
// answer away. Prints ALL CHECKS PASSED on success.
import { readNumber } from '../src/utils/numberInput.ts';
import { fermiFeedback, fermiRange, fermiScale } from '../src/utils/fermiLogic.ts';
import { FERMI_BANK } from '../src/utils/puzzleGenerator.ts';

const assert = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); };
const close = (a, b) => Math.abs(a / b - 1) < 1e-9;

const READS = {
  '300000': 300000, '300,000': 300000, '300 000': 300000, '300 000': 300000, '300 000': 300000,
  "300'000": 300000, '1,500,000': 1500000, '1.500.000': 1500000, '1 500 000': 1500000, '3,00,000': 300000,
  '12,34,567': 1234567, '5 million': 5e6, '5million': 5e6, '5 Million': 5e6, '5m': 5e6, '5M': 5e6, '300k': 3e5, '2.5bn': 2.5e9,
  '2,5 billion': 2.5e9, '2 trillion': 2e12, '1,500 million': 1.5e9, '1e6': 1e6, '7e-7': 7e-7, '3E8': 3e8,
  '10^6': 1e6, '3x10^8': 3e8, '3 × 10^8': 3e8, '2,5': 2.5, '2.5': 2.5, '0,005': 0.005, '0.0000007': 7e-7,
  '.5': 0.5, '5.': 5, '1,234.5': 1234.5, '1.234,5': 1234.5, '~ 70': 70, ' 42 ': 42, '300.000': 300,
};
for (const [text, want] of Object.entries(READS)) {
  const got = readNumber(text);
  assert(got !== null && close(got, want), `"${text}" read as ${got}, expected ${want}`);
}
const REFUSED = ['', ' ', 'abc', '12abc', '5 apples', '1,2,3', '30 00', '1,23,4', '--5', '-5', '5 million million', '1.2.3', 'million', 'e6', '5 constructor', '1e999', '١٢'];
for (const text of REFUSED) assert(readNumber(text) === null, `"${text}" should be refused, read as ${readNumber(text)}`);
console.log(`numbers: ${Object.keys(READS).length} ways to write one are read, ${REFUSED.length} unclear ones refused`);

// Feedback ranges: the real distance always lies inside the range shown.
const times = (fb) => fb.times;
assert(times(fermiFeedback(290, 100)) === '1.5× to 3×', '2.9× off');
assert(times(fermiFeedback(300, 100)) === '3× to 10×', '3× off');
assert(times(fermiFeedback(100, 299)) === '1.5× to 3×' && fermiFeedback(100, 299).direction === 'higher', 'too low');
assert(times(fermiFeedback(999, 1)) === '100× to 1,000×' && times(fermiFeedback(1e9, 1)) === 'more than 1,000×', 'far off');
assert(times(fermiFeedback(120, 100)) === 'less than 1.5×', 'near miss');
assert(fermiFeedback(105, 100).win && fermiFeedback(95, 100).win && !fermiFeedback(106, 100).win, '±5% wins');
console.log('feedback: ok');

// The scale: the answer always lies in the shaded part, and two games with the
// same feedback get the same scale, so it cannot say more than the feedback.
const guessFor = (n) => ({ guess: n });
let rounds = 0;
for (const { answer, prompt } of FERMI_BANK) {
  for (const factors of [[0.001], [5000], [0.2, 4], [0.01, 30, 0.5], [1.2], [1e-5, 1e5, 0.3, 2, 1.1]]) {
    const guesses = factors.map((f) => guessFor(answer * f)).map(({ guess }) => ({ guess, fb: fermiFeedback(guess, answer) }));
    const s = fermiScale(guesses);
    // 1e-9: a guess of exactly 1,000× off may round either way.
    assert((s.openLow || s.low <= answer * (1 + 1e-9)) && (s.openHigh || answer * (1 - 1e-9) <= s.high), `${prompt}: answer outside the shaded part`);
    assert(s.min <= s.low && s.high <= s.max && s.min < s.max, `${prompt}: scale ends wrong`);
    for (const g of guesses) assert(g.guess >= s.min && g.guess <= s.max, `${prompt}: guess off the scale`);
    rounds++;
  }
}
const a = fermiScale([{ guess: 1000, fb: fermiFeedback(1000, 150) }]);
const b = fermiScale([{ guess: 1000, fb: fermiFeedback(1000, 320) }]);
assert(JSON.stringify(a) === JSON.stringify(b), 'the scale depends on the answer');
const over = fermiScale([{ guess: 10, fb: fermiFeedback(10, 1e9) }], 1e9);
assert(over.max >= 1e9, 'after the game the answer must fit on the scale');
console.log(`scale: ${rounds} rounds, answer always in the shaded part and never shown early`);

// The same range in words: true for every round, and never "Between 600 and 600".
const say = (answer, ...guesses) => fermiRange(fermiScale(guesses.map((guess) => ({ guess, fb: fermiFeedback(guess, answer) }))));
const said = { '200 then 1800 for 600': [say(600, 200, 1800), 'About 600'], '200 for 600': [say(600, 200), 'Between 600 and 2 thousand'],
  '1 for 1e9': [say(1e9, 1), '1 thousand or more'], '1e9 for 1': [say(1, 1e9), '1 million or less'],
  // Exactly 1,000× off: the answer is the edge itself, so the words must include it.
  '1e8 for 1e5': [say(1e5, 1e8), '100 thousand or less'], '100 for 1e5': [say(1e5, 100), '100 thousand or more'] };
for (const [what, [got, want]] of Object.entries(said)) assert(got === want, `range ${what}: "${got}", expected "${want}"`);
const UNITS = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
const value = (t) => { const [n, u] = t.split(' '); return Number(n) * (UNITS[u] ?? 1); };
for (const { prompt, answer } of FERMI_BANK) {
  for (const [x, y] of [[0.2, 4], [0.34, 2.9], [0.7, 1.4], [0.011, 90], [1 / 3, 3], [0.0001, 5000]]) {
    const text = say(answer, answer * x, answer * y);
    const m = text.match(/^Between (.+) and (.+)$/);
    const one = text.match(/^(About) (.+)$/) ?? text.match(/^(.+) or (more|less)$/);
    assert(m || one || text === '', `${prompt}: odd range "${text}"`);
    if (m) assert(value(m[1]) < value(m[2]) && value(m[1]) <= answer * 1.0001 && value(m[2]) >= answer * 0.9999, `${prompt}: "${text}" leaves out ${answer}`);
    if (one?.[1] === 'About') assert(Math.abs(value(one[2]) / answer - 1) < 0.1, `${prompt}: "${text}" for ${answer}`);
  }
}
console.log('range in words: always true, never twice the same number');

console.log('\nALL CHECKS PASSED');
