// How a replay spends its time (docs/ui/document-history.md, Replay): every report that changed something visible gets room to
// be read, the ones between them are passed over, and the last change stays before the plan returns to now. No drawing here.

/** Back to the first report, before the replay goes on from it. */
export const SWEEP_MS = 750;
/** The map moves this long to a card that is out of view, before the card changes. */
export const PAN_MS = 400;
/** The least a change stays, and the least and the most for all of them together. */
const STEP_MS = 500, LEAST_MS = 4200, MOST_MS = 18_000;
/** The most one stretch without a change takes. */
const REACH_MS = 2000;
/** The plan's start and its end stay a little longer. */
const OPENING_MS = 900, HOLD_MS = 1100;

/** Changes shown together: the reports that made them, ascending. */
export interface Beat { ms: number; index: number; position: number; stops: readonly number[]; /** The map moves first. */ pan: boolean }
export interface Pace {
  /** Until the replay is over. */
  total: number;
  /** Where the handle stands on the scale, the report shown, the changes shown last (null: none yet) and those that come next. */
  at(ms: number): { position: number; index: number; now: Beat | null; next: Beat | null };
}

/** Joins the neighbours that lie closest together on the scale until `most` groups are left. */
function gather(groups: number[][], positions: readonly number[], most: number): number[][] {
  const out = groups.map(group => [...group]), span = (i: number) => positions[out[i + 1].at(-1)!] - positions[out[i][0]];
  while (out.length > Math.max(1, most)) {
    let at = 0;
    for (let i = 1; i < out.length - 1; i++) if (span(i) < span(at) || span(i) === span(at) && out[i].length + out[i + 1].length < out[at].length + out[at + 1].length) at = i;
    out.splice(at, 2, [...out[at], ...out[at + 1]]);
  }
  return out;
}

/**
 * From a place on the scale to the end. `positions`: each report's place, 0 to 1. `stops`: the reports that changed something
 * visible, ascending. `pans`: for groups of them in this order, whether the map has to move to show each. The handle moves evenly
 * from stop to stop, so it is always at a true place on the scale. More changes take longer, up to a limit; beyond it the ones
 * that lie closest together are shown as one, so that none of them races past.
 */
export function replayPace(positions: readonly number[], stops: readonly number[], from: { index: number; position: number }, pans: (groups: readonly (readonly number[])[]) => readonly boolean[] = groups => groups.map(() => false)): Pace {
  const last = positions.length - 1, start = !from.index && !from.position;
  let groups = gather(stops.filter(i => i > from.index).map(i => [i]), positions, Math.floor(MOST_MS / STEP_MS));
  let moves: readonly boolean[] = [], least: number[] = [], sum = 0;
  for (let tries = 0; tries < 6; tries++) {
    moves = pans(groups);
    least = groups.map((_, i) => (i || !start ? STEP_MS : OPENING_MS) + (moves[i] ? PAN_MS : 0));
    sum = least.reduce((a, b) => a + b, 0);
    if (sum <= MOST_MS) break;
    groups = gather(groups, positions, Math.min(groups.length - 1, Math.floor(groups.length * MOST_MS / sum)));
  }
  const body = Math.max(sum, Math.min(MOST_MS, Math.max(LEAST_MS * (1 - from.position), groups.length * 700 + moves.filter(Boolean).length * PAN_MS))), spare = body - sum;
  const reach = groups.map((group, i) => Math.sqrt(Math.max(0, positions[group.at(-1)!] - (i ? positions[groups[i - 1].at(-1)!] : from.position)))), all = reach.reduce((a, b) => a + b, 0);
  const beats: Beat[] = [];
  let ms = 0, position = from.position;
  for (const [i, group] of groups.entries()) {
    ms += Math.max(least[i], Math.min(REACH_MS, least[i] + (all ? spare * reach[i] / all : spare / groups.length)));
    position = Math.max(position, positions[group.at(-1)!]);
    beats.push({ ms, index: group.at(-1)!, position, stops: group, pan: !!moves[i] });
  }
  const total = ms + HOLD_MS + 700 * Math.sqrt(Math.max(0, 1 - position));
  return {
    total,
    at(time) {
      let k = 0;
      while (k < beats.length && beats[k].ms <= time) k++;
      const now = beats[k - 1] ?? null, next = beats[k] ?? null, a = now ?? { ms: 0, ...from }, b = next ?? { ms: total, position: 1 };
      const at = Math.min(1, a.position + (b.position - a.position) * Math.min(1, Math.max(0, (time - a.ms) / (b.ms - a.ms))));
      // Reports that changed nothing are passed when the handle reaches them, a change never before its time.
      const end = next ? next.stops[0] : last + 1;
      let index = a.index;
      while (index + 1 < end && positions[index + 1] <= at + 1e-6) index++;
      return { position: at, index, now, next };
    },
  };
}
