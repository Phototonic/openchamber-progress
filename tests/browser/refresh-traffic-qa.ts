export interface RefreshRequest {
  method: string;
  path: string;
  plan: string | null;
  source: string | null;
  cursor: boolean;
  relations: boolean;
  durations: boolean;
  at: number;
  status: number | null;
}

/**
 * Inspect a contiguous idle window from a single frame. Ordinary refresh starts
 * with health, then reads the list and may check the shown plan's relations on
 * the same cycle. The relation head shares the detail URL, but asks for no
 * durations and never follows a cursor.
 */
export function idleRefreshTraffic(requests: RefreshRequest[], selected: { plan: string; source: string } | null) {
  const valid = (q: RefreshRequest) => q.method === 'GET' && !q.cursor &&
    (q.path === '/health' || q.path === '/v1/plans' || (q.path === '/v1/plan' &&
      !!selected && q.plan === selected.plan && q.source === selected.source && q.relations && !q.durations));
  const groups: RefreshRequest[][] = [[]]; // The sample may start or end mid-cycle.
  for (const q of requests) {
    if (q.path === '/health') groups.push([]);
    groups.at(-1)!.push(q);
  }
  const shapes = groups.map(group => group.filter(q => q.path !== '/health').map(q => q.path).join(' '));
  const allowed = ['', '/v1/plans', '/v1/plans /v1/plan'];
  const complete = groups.slice(1, -1);
  const times = groups.slice(1).map(group => group[0].at);
  const intervals = times.slice(1).map((t, i) => Math.round(t - times[i]));
  return {
    valid: requests.every(valid),
    // The beginning can contain a head whose list started just before the mark.
    bounded: shapes.every((shape, i) => allowed.includes(shape) || (i === 0 && shape === '/v1/plan')),
    completed: complete.length >= 2 && complete.every(group =>
      group.some(q => q.path === '/v1/plans') && group.every(q => q.status === 200)),
    cadence: intervals.length >= 2 && intervals.every(interval => interval >= 2500),
    intervals,
    shapes,
    requests: requests.map(({method, path, plan, source, cursor, relations, durations, status}) =>
      ({method, path, plan, source, cursor, relations, durations, status})),
  };
}
