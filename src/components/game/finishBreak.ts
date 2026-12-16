// finishBreak.ts — is this result panel the break after a game finished here?
//
// The ad at the break (utils/full/adsService.ts) belongs to finishing a puzzle
// on its game screen, not to the result panel. GameScreen says which puzzle is
// on screen and whether it is over, and notes when the player taps or types
// while it is not over yet. A puzzle that was already over when it came on
// screen (opened from Today or Past, after a reload, through a level chip, or
// still loading) was never played unfinished here, so its panel is never a
// break, however often "See result" reopens it. One finish, one break; a new
// round of the same puzzle ("Try again", "Play again") is a new finish.
// Only one game screen is open at a time; closing it forgets everything.

let onScreen: { puzzle: string; finished: boolean } | null = null;
const playedUnfinished = new Set<string>();

/** GameScreen: the puzzle on screen now. */
export function showPuzzle(puzzle: string, finished: boolean): void {
  onScreen = { puzzle, finished };
}

/** GameScreen: the player tapped or typed. Counts only while the puzzle on screen is not over. */
export function notePlay(): void {
  if (onScreen && !onScreen.finished) playedUnfinished.add(onScreen.puzzle);
}

/** ResultPanel: true once for the puzzle on screen when the player finished it here. */
export function claimFinishBreak(): boolean {
  return !!onScreen && onScreen.finished && playedUnfinished.delete(onScreen.puzzle);
}

/** GameScreen closed: the visit is over. */
export function leaveGameScreen(): void {
  onScreen = null;
  playedUnfinished.clear();
}
