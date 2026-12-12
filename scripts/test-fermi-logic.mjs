// FERMI: reading numbers, honest feedback, and a scale that never gives the
// answer away. Prints ALL CHECKS PASSED on success.
import { readNumber } from '../src/utils/numberInput.ts';
import { fermiFeedback, fermiScale } from '../src/utils/fermiLogic.ts';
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

console.log('\nALL CHECKS PASSED');
