// Open sheets and panels, newest last, so Back / Escape closes only the top one. No imports.
const stack: { close: () => void }[] = [];

/** Register an open sheet or panel; call the returned function when it closes. */
export function pushOverlay(close: () => void): () => void {
  const entry = { close };
  stack.push(entry);
  return () => {
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Close the top sheet or panel. False when none is open. */
export function closeTopOverlay(): boolean {
  const top = stack.pop();
  if (!top) return false;
  top.close();
  return true;
}

export function hasOverlay(): boolean {
  return stack.length > 0;
}
