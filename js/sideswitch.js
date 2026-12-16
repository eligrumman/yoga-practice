// "I'm ready" side switch: pure decision logic (no DOM).
// After the first side of a two-sided pose the player may wait for a tap instead of switching by itself.
export const normManual = (v) => v === true;
export function shouldWaitForSide(manualSide, cur, next) {
  return normManual(manualSide) && !!cur && !!next && cur.sides > 1 && cur.side === 0 && next.pose?.id === cur.pose?.id && next.side === 1;
}

// End of the transition: the next pose starts only once the narrator has finished the clip that END_GRACE let run past the end of the hold,
// so the figure, name and timer of pose B never run while pose A's closing text is still being spoken. Capped (the narrator may hang).
export const TRANS_WAIT_MAX = 25; // s
export function shouldHoldTransition({ busy, paused, waited }) { return !!busy && !paused && waited < TRANS_WAIT_MAX; }
