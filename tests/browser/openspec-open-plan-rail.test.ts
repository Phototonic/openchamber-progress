// The rail's answer to Open plan in an OpenSpec change's History: it shows the plan only when the rail lists it for the
// selected session, and otherwise says why, so the reader is never closed out of OpenSpec with nothing opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admitsQuiet } from '../../ui/shared/quiet-plans.ts';
import { automaticPlanForChoices } from '../../ui/shared/plan-selection.ts';
import { contextScope } from '../../ui/shared/scope.ts';
import { panelFunction } from './page-hooks.ts';

const NOW = Date.parse('2026-06-30T00:00:00.000Z');
const plan = (key: string, owner: string, reportedAt = '2026-06-29T00:00:00.000Z') => ({ key, sourceId: key.split('/')[0], id: key.split('/')[1], ownerSessionId: owner, lifecycle: 'active', reportedAt });

function railFixture(options: { plans?: ReturnType<typeof plan>[]; hide?: boolean; session?: string | null; read?: boolean } = {}) {
  const ui: Record<string, unknown>[] = [];
  const plans = options.plans ?? [plan('src/plan-a', 's1'), plan('src/helped', 's2')];
  const sandbox: Record<string, unknown> = { contextScope, admitsQuiet, automaticPlanForChoices };
  for (const name of ['visibleChoices', 'shownPlan', 'openPlanFromOpenSpec']) panelFunction(name, sandbox);
  const vc = {
    read: options.read === false ? null : { plans },
    session: options.session === null ? null : { id: options.session ?? 's1' },
    directory: '/work',
    quiet: { hide: !!options.hide },
    env: { now: NOW },
    ui: { selected: null as string | null, presentation: 'map' },
    setUi: (patch: Record<string, unknown>) => { ui.push(patch); },
  };
  return { open: (key = 'src/plan-a') => (sandbox.openPlanFromOpenSpec as (vc: unknown, ref: { source: string; plan: string }) => unknown)(vc, { source: key.split('/')[0]!, plan: key.split('/')[1]! }), ui };
}

test('a plan the session lists is the rail\'s selection, shown in List', () => {
  const f = railFixture();
  assert.equal(f.open('src/plan-a'), 'opened');
  assert.equal(JSON.stringify(f.ui), JSON.stringify([{ selected: 'src/plan-a', presentation: 'list' }]));
  const helped = railFixture();
  assert.equal(helped.open('src/helped'), 'opened', 'a plan the session helps with is one of its plans');
});

test('a plan the session does not list (another session\'s, or archived: the rail lists neither) is not opened, and the reader is told', () => {
  const f = railFixture();
  assert.equal(f.open('src/archived-plan'), 'elsewhere');
  assert.equal(f.ui.length, 0);
});

test('a plan hidden by the quiet filter is said to be hidden, not missing, and the choice is not changed', () => {
  const quiet = plan('src/plan-a', 's1', '2026-06-01T00:00:00.000Z');
  const f = railFixture({ plans: [quiet, plan('src/fresh', 's1')], hide: true });
  assert.equal(f.open('src/plan-a'), 'hidden');
  assert.equal(f.ui.length, 0);
  const shown = railFixture({ plans: [quiet], hide: false });
  assert.equal(shown.open('src/plan-a'), 'opened');
});

test('without a session or before the plans are read nothing is opened', () => {
  assert.equal(railFixture({ session: null }).open(), 'elsewhere');
  const unread = railFixture({ read: false });
  assert.equal(unread.open(), 'unread');
  assert.equal(unread.ui.length, 0);
});
