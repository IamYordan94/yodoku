import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ResumeBanner from '../components/ResumeBanner';
import type { QuizBank, DailyQuestion } from '../utils/quizLogic';
import {
  CATEGORY_META,
  buildDailyQuiz,
  scoreQuiz,
  verdict,
  getQuizNumber,
  QUIZ_LAUNCH_DATE,
} from '../utils/quizLogic';
import {
  getQuizDone,
  saveQuizDone,
  getQuizProgress,
  saveQuizProgress,
  clearQuizProgress,
} from '../utils/quizStorage';
import { getTodayDateStr } from '../utils/dailySeed';
import { playableDate } from '../utils/calendar';
import { ArchiveGate } from '../components/ArchiveGate';
import { playSound } from '../utils/sound';
import GameScreen from '../components/game/GameScreen';
import ResultPanel, { type ResultSummary } from '../components/game/ResultPanel';
import HowToPlaySheet, { useHelp } from '../components/game/HowToPlaySheet';
import { useFeedback } from '../components/game/useFeedback';
import { markDone } from '../utils/doneLog';
import { starsQuiz } from '../utils/stars';
import { isNativeApp } from '../utils/platform';
import { formatShareDate } from '../utils/shareText';
import { hasOverlay } from '../utils/overlayStack';
import './QuizPage.css';

/** Enter and Space belong to a focused button, link or the like. */
const yieldsToControl = (e: KeyboardEvent) =>
  (e.key === 'Enter' || e.key === ' ') && e.target instanceof Element
  && !!e.target.closest('button, a, input, textarea, select, summary, [role="button"]');

const HELP_STEPS: [ReactNode, ReactNode, ReactNode] = [
  'Read the question. Some come with a hint.',
  'Tap an answer to lock it in. There is no changing it after.',
  'The right answer gets a tick on lime, a wrong pick a red cross, and you see why. Ten questions a day, the same for everyone.',
];

const HELP_STARS = [
  { label: '9–10 right', value: '3 stars' },
  { label: '6–8 right', value: '2 stars' },
  { label: '3–5 right', value: '1 star' },
];

/** Loading and error states: in the app a padded box with a way back (no layout header there). */
function State({ children }: { children: ReactNode }) {
  if (!isNativeApp()) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3" style={{ color: 'var(--qz-ink-soft)' }}>
        {children}
      </div>
    );
  }
  return (
    <div className="yk-qstate">
      <Link to="/" className="yk-qstate__back">← Back</Link>
      {children}
    </div>
  );
}

function QuizGame() {
  const [quiz, setQuiz] = useState<DailyQuestion[] | null>(null);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [over, setOver] = useState(false);
  // The panel shows whenever the quiz is over (also on reopening it); closing it
  // leaves the finished quiz on screen, read-only.
  const [panelClosed, setPanelClosed] = useState(false);
  const { helpOpen, openHelp, closeHelp } = useHelp('quiz');
  const { feedback, say } = useFeedback();
  const [loadError, setLoadError] = useState(false);
  const [resumed, setResumed] = useState(false);

  const [searchParams] = useSearchParams();
  // Fixed while the page is open: a quiz started before midnight stays that quiz.
  const [today] = useState(() => getTodayDateStr());
  const [date] = useState(() => playableDate(searchParams.get('date'), QUIZ_LAUNCH_DATE, today));
  const isToday = date === today;
  const quizNum = getQuizNumber(date);

  // Load bank + build today's quiz (restore saved answers if already done)
  useEffect(() => {
    let cancelled = false;
    fetch('/data/quiz-bank.json')
      .then((r) => {
        if (!r.ok) throw new Error('bad status');
        return r.json();
      })
      .then((bank: QuizBank) => {
        if (cancelled) return;
        const daily = buildDailyQuiz(bank, date);
        if (daily.length === 0) {
          setLoadError(true);
          return;
        }
        setQuiz(daily);
        const done = getQuizDone(date);
        if (done) {
          setAnswers(done.answers.slice(0, daily.length));
          setQIndex(daily.length - 1);
          setOver(true);
          // A quiz finished before the update still counts as done.
          markDone('quiz', date);
        } else {
          const progress = getQuizProgress(date);
          if (progress && progress.answers.some((a) => a !== null)) {
            const restored = progress.answers.slice(0, daily.length);
            while (restored.length < daily.length) restored.push(null);
            setAnswers(restored);
            setQIndex(Math.min(Math.max(progress.qIndex, 0), daily.length - 1));
            setResumed(true);
          } else {
            setAnswers(new Array(daily.length).fill(null));
          }
        }
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [date]);

  const finish = useCallback((finalAnswers: (number | null)[]) => {
    // Only the FIRST completion is stored as the day's result; replays don't overwrite it
    if (!getQuizDone(date)) saveQuizDone(date, finalAnswers);
    markDone('quiz', date);
    clearQuizProgress(date);
    playSound('win');
    setOver(true);
  }, [date]);

  const handlePick = (optionIdx: number) => {
    if (!quiz || over) return;
    if (answers[qIndex] !== null) return;
    const next = [...answers];
    next[qIndex] = optionIdx;
    setAnswers(next);
    if (quiz[qIndex].answer === optionIdx) say('Right', 'good');
    else say('Not this one', 'bad');
    // Persist in-progress (even the last answer, until See result) so leaving
    // the site doesn't reset the quiz.
    saveQuizProgress(date, next, qIndex);
  };

  const handleNext = () => {
    if (!quiz) return;
    if (qIndex + 1 < quiz.length) {
      setQIndex(qIndex + 1);
      saveQuizProgress(date, answers, qIndex + 1);
    }
  };

  const handleReplay = () => {
    if (!quiz) return;
    clearQuizProgress(date);
    setResumed(false);
    setPanelClosed(false);
    setAnswers(new Array(quiz.length).fill(null));
    setQIndex(0);
    setOver(false);
  };

  // Physical keys: A-D or 1-4 pick an answer, Enter goes on to the next question or the
  // result. Nothing while a sheet or panel is open, with Ctrl/Meta/Alt held, or for a
  // held-down key (it must not skip a question); Enter on a focused control is that control's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!quiz || over || e.repeat || hasOverlay() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (yieldsToControl(e)) return;
      const answeredNow = answers[qIndex] !== null && answers[qIndex] !== undefined;
      if (e.key === 'Enter') {
        if (!answeredNow) return;
        e.preventDefault();
        if (qIndex + 1 >= quiz.length) finish(answers);
        else handleNext();
        return;
      }
      const k = e.key.toLowerCase();
      const idx = 'abcd'.indexOf(k) >= 0 && k.length === 1 ? 'abcd'.indexOf(k) : '1234'.indexOf(e.key);
      if (idx >= 0 && e.key.length === 1 && idx < quiz[qIndex].options.length) handlePick(idx);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ── Loading / error states ────────────────────────────────────────────────
  if (loadError) {
    return (
      <State>
        <span className="font-bold text-sm">The quiz couldn't load.</span>
        {!isNativeApp() && (
          <Link to="/quiz" className="text-sm font-bold underline" style={{ color: 'var(--qz-ink)' }}>Back</Link>
        )}
      </State>
    );
  }

  if (!quiz) {
    return (
      <State>
        <span className="font-bold text-sm">Loading today's quiz...</span>
      </State>
    );
  }

  const q = quiz[Math.min(qIndex, quiz.length - 1)];
  const picked = answers[qIndex] ?? null;
  const answered = picked !== null;
  const cat = CATEGORY_META[q.category];
  const score = scoreQuiz(quiz, answers);
  const answeredCount = answers.filter((a) => a !== null).length;
  const isLast = qIndex + 1 >= quiz.length;

  // What the old results card explained: the questions missed that came with a reason.
  const missed = quiz.flatMap((m, i) =>
    answers[i] !== m.answer && m.explanation ? [{ m, i }] : []);
  const note = missed.length > 0 ? (
    <>
      {missed.map(({ m, i }) => (
        <p key={i} className="yk-qmissed">
          <strong>{m.question}</strong> {m.options[m.answer]}. {m.explanation}
        </p>
      ))}
    </>
  ) : undefined;

  const summary: ResultSummary = {
    game: 'quiz',
    outcome: 'done',
    stars: starsQuiz(score, quiz.length),
    title: verdict(score, quiz.length),
    resultLine: `${score} of ${quiz.length} right`,
    note,
  };

  return (
    <>
      <GameScreen
        game="quiz"
        date={date}
        puzzle={date}
        finished={over}
        cardTag={cat ? cat.label : 'Quiz'}
        card={
          <>
            <div className="yk-card__main">{q.question}</div>
            {q.hint && !answered && <div className="yk-qhint">Hint: {q.hint}</div>}
            {answered && (
              <div className="yk-qexplain" data-yk-explain>
                <div className="yk-lbl">The answer</div>
                <strong>{q.options[q.answer]}</strong>{q.explanation ? ` — ${q.explanation}` : ''}
              </div>
            )}
            {!isToday && (
              <div className="yk-lbl" style={{ fontSize: 11, marginTop: 8 }}>
                Quiz of {formatShareDate(date)}
              </div>
            )}
          </>
        }
        status={`Question ${qIndex + 1} of ${quiz.length}`}
        pill={`${score} right`}
        feedback={feedback}
        onHelp={openHelp}
        deck={
          <div className="yk-qopts">
            {q.options.map((opt, i) => {
              const right = answered && i === q.answer;
              const wrong = answered && i === picked && i !== q.answer;
              return (
                <button
                  key={i}
                  type="button"
                  data-yk-opt
                  data-haptic
                  className={`yk-qopt${right ? ' is-right' : ''}${wrong ? ' is-wrong' : ''}${answered && !right && !wrong ? ' is-faded' : ''}`}
                  disabled={answered || over}
                  onClick={() => handlePick(i)}
                >
                  <span className="yk-qletter">{String.fromCharCode(65 + i)}</span>
                  <span className="yk-qtext">{opt}</span>
                  {right && <span className="yk-qmark" aria-label="right">✓</span>}
                  {wrong && <span className="yk-qmark" aria-label="wrong">✗</span>}
                </button>
              );
            })}
          </div>
        }
        actions={over ? (panelClosed ? (
          <button type="button" className="yk-btn yk-btn--lime" style={{ flex: 1 }} onClick={() => setPanelClosed(false)}>
            See result
          </button>
        ) : undefined) : (
          <button
            type="button"
            data-haptic
            className="yk-btn yk-btn--lime"
            style={{ flex: 1 }}
            disabled={!answered}
            onClick={isLast ? () => finish(answers) : handleNext}
          >
            {isLast ? 'See result' : 'Next question →'}
          </button>
        )}
        adSlot={over ? 'quiz-results' : undefined}
      >
        {resumed && <ResumeBanner date={`${answeredCount} of ${quiz.length} answered`} accent="#a78bfa" />}
      </GameScreen>

      {over && !panelClosed && (
        <ResultPanel
          summary={summary}
          date={date}
          onClose={() => setPanelClosed(true)}
          shareCard={{ gameId: `quiz-${quizNum}`, title: 'Quiz Master', accentColor: '#a78bfa' }}
          secondary={{ label: 'Play again', onClick: handleReplay }}
        />
      )}
      <HowToPlaySheet game="quiz" open={helpOpen} onClose={closeHelp} steps={HELP_STEPS} stars={HELP_STARS} />
    </>
  );
}

// A puzzle older than 7 days is in the paid library: the gate decides before the
// board starts.
export default function QuizPage() {
  return (
    <ArchiveGate game="Quiz Master" todayPath="/quiz/play">
      <QuizGame />
    </ArchiveGate>
  );
}
