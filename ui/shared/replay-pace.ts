// How a replay spends its time (docs/ui/document-history.md, Replay): every report that changed something visible gets room to
// be read, the ones between them are passed over, and the last change stays before the plan returns to now. No drawing here.

/** Back to the first report, before the replay goes on from it. */
export const SWEEP_MS = 750;
/** The least a change stays, and the least and the most for all of them together. */
const STEP_MS = 500, LEAST_MS = 4200, MOST_MS = 10_000;
/** The most one stretch without a change takes. */
const REACH_MS = 2000;
/** The plan's start and its end stay a little longer. */
const OPENING_MS = 900, HOLD_MS = 1100;

export interface Pace {
  /** Until the replay is over. */
  total: number;
  /** False when the changes follow each other too fast to point at each. */
  pointed: boolean;
  /** Where the handle stands on the scale and the report shown. */
  at(ms: number): { position: number; index: number };
}

/**
 * From a place on the scale to the end. `positions`: each report's place, 0 to 1. `stops`: the reports that changed something
 * visible, ascending. The handle moves evenly from stop to stop, so it is always at a true place on the scale.
 */
export function replayPace(positions: readonly number[], stops: readonly number[], from: { index: number; position: number }): Pace {
  const ahead = stops.filter(i => i > from.index), last = positions.length - 1;
  const knots = [{ ms: 0, ...from }];
  const least = ahead.map((_, i) => i || from.index || from.position ? STEP_MS : OPENING_MS), sum = least.reduce((a, b) => a + b, 0);
  const squeeze = Math.min(1, MOST_MS / Math.max(1, sum));
  const body = Math.min(MOST_MS, Math.max(LEAST_MS * (1 - from.position), ahead.length * 700)), spare = Math.max(0, body - sum);
  const reach = ahead.map((stop, i) => Math.sqrt(Math.max(0, positions[stop] - (i ? positions[ahead[i - 1]] : from.position)))), all = reach.reduce((a, b) => a + b, 0);
  let ms = 0;
  for (const [i, stop] of ahead.entries()) {
    ms += Math.min(REACH_MS, least[i] * squeeze + (all ? spare * reach[i] / all : spare / ahead.length));
    knots.push({ ms, index: stop, position: Math.max(knots.at(-1)!.position, positions[stop]) });
  }
  const rest = 1 - knots.at(-1)!.position;
  const total = ms + HOLD_MS + 700 * Math.sqrt(Math.max(0, rest));
  return {
    total, pointed: !ahead.length || body / ahead.length >= 250,
    at(now) {
      let k = 0;
      while (k + 1 < knots.length && knots[k + 1].ms <= now) k++;
      const a = knots[k], b = knots[k + 1] ?? { ms: total, index: last + 1, position: 1 };
      const position = Math.min(1, a.position + (b.position - a.position) * Math.min(1, Math.max(0, (now - a.ms) / (b.ms - a.ms))));
      // Reports that changed nothing are passed when the handle reaches them, a change never before its time.
      let index = a.index;
      while (index + 1 < b.index && index < last && positions[index + 1] <= position + 1e-6) index++;
      return { position, index };
    },
  };
}
