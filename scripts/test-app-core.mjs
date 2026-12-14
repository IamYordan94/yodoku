// Shared app rules: game names, stars, share text, done games, open panels.
// Prints ALL CHECKS PASSED on success.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
let eventsDispatched = 0;
globalThis.window = { dispatchEvent: () => { eventsDispatched++; return true; } };

const { GAME_IDS } = await import('../src/utils/playLogCore.ts');
const { GAME_ORDER, GAME_META, gamePath, gameNumber } = await import('../src/utils/gameMeta.ts');
const { starsByHints, starsChangeByOne, starsOrderle, starsFermi, starsQuiz, starsSeven } = await import('../src/utils/stars.ts');
const { formatShareDate, buildShareText } = await import('../src/utils/shareText.ts');
const { readDoneLog, addDone, doneIdsFor, nextUndone, isDone, markDone, helpSeen, markHelpSeen } = await import('../src/utils/doneLog.ts');
const { pushOverlay, closeTopOverlay, hasOverlay } = await import('../src/utils/overlayStack.ts');

const eq = (a, b, label) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    console.log(`FAIL: ${label ?? ''} got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`);
    process.exitCode = 1;
  }
};

// gameMeta
eq(GAME_ORDER, GAME_IDS, 'order');
eq(GAME_META.lettermix.name, 'Clear the String', 'name1'); eq(GAME_META.seven.name, '7 Letters', 'name2');
eq(GAME_META.orderle.kind, 'Put in order', 'kind1'); eq(GAME_META.changebyone.kind, 'Word ladder', 'kind2');
eq(gameNumber('orderle'), 4, 'number');
eq(gamePath('orderle'), '/orderle/play', 'path1'); eq(gamePath('orderle', '2026-12-01'), '/orderle/play?date=2026-12-01', 'path2');
eq(gamePath('lettermix', '2026-12-01'), '/lettermix/play/2026-12-01/easy', 'path3');
eq(gamePath('changebyone', '2026-12-01'), '/changebyone/play/2026-12-01', 'path4');
eq(gamePath('wordpool'), '/wordpool/play', 'path5'); eq(gamePath('wordpool', '2026-12-01'), '/wordpool/2026-12-01', 'path6');
eq(gamePath('seven', '2026-12-01'), '/seven/play?date=2026-12-01', 'path7');
// stars
eq([0, 1, 2, 3, 9].map(starsByHints), [3, 2, 2, 1, 1], 'hints');
eq([5, 7, 8, 9, 12].map((m) => starsChangeByOne(m, 5)), [3, 3, 2, 2, 1], 'cbo');
eq(starsOrderle(true, 3, 3), 3, 'ord1'); eq(starsOrderle(true, 4, 3), 2, 'ord2'); eq(starsOrderle(true, 6, 3), 1, 'ord3'); eq(starsOrderle(false, 6, 3), 0, 'ord4');
eq([1, 2, 3, 4, 5, 6].map((a) => starsFermi(true, a)), [3, 3, 2, 2, 1, 1], 'fermi'); eq(starsFermi(false, 6), 0, 'fermi lost');
eq([10, 9, 8, 6, 5, 3, 2, 0].map((c) => starsQuiz(c, 10)), [3, 3, 2, 2, 1, 1, 0, 0], 'quiz');
eq(['Perfect', 'Mastermind', 'Amazing', 'Great', 'Solid', 'Good', 'Beginner'].map(starsSeven), [3, 3, 2, 2, 1, 1, 0], 'seven');
// shareText
eq(formatShareDate('2026-12-14'), '14 Dec 2026', 'date1'); eq(formatShareDate('2027-01-03'), '3 Jan 2027', 'date2');
eq(buildShareText({ gameName: 'ORDERLE', date: '2026-12-14', stars: 2, resultLine: 'Solved in 4 of 6 tries', streak: 12 }),
  'Yodoku · ORDERLE · 14 Dec 2026\n★★☆ Solved in 4 of 6 tries\n🔥 12 days\nyodoku.app', 'share1');
eq(buildShareText({ gameName: 'FERMI', date: '2026-12-14', stars: 0, resultLine: 'Not solved', streak: 1 }).split('\n')[2], '🔥 1 day', 'share2');
eq(buildShareText({ gameName: 'FERMI', date: '2026-12-14', stars: 0, resultLine: 'Not solved', streak: 0 }).split('\n').length, 3, 'share3');
// doneLog (pure)
eq(readDoneLog(null), {}, 'read1'); eq(readDoneLog('not json'), {}, 'read2'); eq(readDoneLog('{"2026-12-14":["quiz",5]}'), { '2026-12-14': ['quiz'] }, 'read3');
eq(addDone({}, '2026-12-14', 'quiz'), { '2026-12-14': ['quiz'] }, 'add1'); eq(addDone({ '2026-12-14': ['quiz'] }, '2026-12-14', 'quiz'), null, 'add2');
eq(doneIdsFor({ '2026-12-13': ['quiz', 'seven'] }, { '2026-12-13': ['seven', 'fermi'] }, '2026-12-13').sort(), ['fermi', 'quiz', 'seven'], 'ids1');
eq(doneIdsFor({}, {}, '2026-12-13'), [], 'ids2');
eq(nextUndone(GAME_ORDER, ['lettermix', 'changebyone']), 'wordpool', 'next1');
eq(nextUndone(GAME_ORDER, ['wordpool'], 'seven'), 'lettermix', 'next2');
eq(nextUndone(GAME_ORDER, [...GAME_ORDER]), null, 'next3');
// doneLog (storage)
markDone('orderle', '2026-12-13'); eq(isDone('orderle', '2026-12-13'), true, 'done1'); eq(isDone('orderle', '2026-12-14'), false, 'done2');
eq(eventsDispatched, 1, 'event1'); markDone('orderle', '2026-12-13'); eq(eventsDispatched, 1, 'event2');
eq(helpSeen('fermi'), false, 'help1'); markHelpSeen('fermi'); eq(helpSeen('fermi'), true, 'help2');
// overlayStack
const closed = []; const rmA = pushOverlay(() => closed.push('a')); pushOverlay(() => closed.push('b'));
eq(hasOverlay(), true, 'ov1');
eq(closeTopOverlay(), true, 'ov2'); eq(closed, ['b'], 'ov3');
rmA(); eq(closeTopOverlay(), false, 'ov4'); eq(hasOverlay(), false, 'ov5');
eq(nextUndone(GAME_ORDER, [], 'seven'), 'lettermix', 'next4'); eq(nextUndone(['a', 'b'], ['b'], 'a'), null, 'next5');

if (!process.exitCode) console.log('ALL CHECKS PASSED');
