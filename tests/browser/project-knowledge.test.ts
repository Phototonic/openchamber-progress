// One frame's hold on OpenChamber's own plans (ui/shared/project-knowledge.ts) and the "From plan" wording.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupTodos, ProjectKnowledge, plansOfSession } from '../../ui/shared/project-knowledge.ts';
import { planOpenProblem } from '../../ui/shared/session-plan-link.ts';
import { EMPTY_LIVE, type LiveSnapshot } from '../../ui/shared/live.ts';

const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const A = 'path_synthetic_a', B = 'path_synthetic_b';
const plan = (id: string, sessionId: string | null = null) => ({ id, title: `Plan ${id}`, source: 'personal', createdAt: 1, progress: null, sessionId });
const live = (ids: string[], over: Partial<LiveSnapshot> = {}): LiveSnapshot => ({ ...EMPTY_LIVE, projectsState: 'ready', projects: ids.map(id => ({ id, name: id, directory: `/work/${id}` })) as any, ...over });

function fakeHost(plans: Record<string, object[]>) {
  const h = {
    plans, lists: [] as { id: string; offset: number }[], subs: [] as { id: string; push: (s: any) => void; open: boolean }[],
    hold: null as Promise<void> | null, fail: false, failFrom: Infinity,
    page(id: string, offset = 0) {
      const all = h.plans[id] ?? [], shown = all.slice(offset, offset + 200);
      return { kind: 'knowledge', projectId: id, state: 'ready', plansTotal: all.length, todosTotal: 0, complete: offset + shown.length >= all.length, plans: shown, todos: [] };
    },
    push(id: string) { for (const s of h.subs) if (s.open && s.id === id) s.push(h.page(id)); },
  };
  const host = {
    onKnowledge: async (id: string, push: (s: any) => void) => { const sub = { id, push, open: true }; h.subs.push(sub); queueMicrotask(() => { if (sub.open) push(h.page(id)); }); return () => { sub.open = false; }; },
    listKnowledge: async (id: string, o: any = {}) => { const offset = o.plansOffset ?? 0; h.lists.push({ id, offset }); await h.hold; if (h.fail || offset >= h.failFrom) throw Object.assign(new Error('x'), { code: 'TIMEOUT' }); return h.page(id, offset); },
    listProjects: async () => ({ state: 'ready', projects: Object.keys(h.plans).map(id => ({ id })) }),
    openKnowledgePlan: async () => {},
  } as any;
  return Object.assign(h, { host });
}
const many = (n: number, last: string) => Array.from({ length: n }, (_, i) => plan(`p${i}`, i === n - 1 ? last : null));

test('a session link names every plan that points at it and nothing of another project', async () => {
  const h = fakeHost({ [A]: [plan('a', 'ses_1'), plan('b'), plan('c', 'ses_1')], [B]: [plan('d', 'ses_1')] });
  let changes = 0; const k = new ProjectKnowledge(h.host, () => { changes++; });
  k.follow(A, live([A, B])); assert.deepEqual(k.of(A), { status: 'loading', data: null }); await flush();
  assert.ok(changes > 0);
  assert.deepEqual(plansOfSession(k.of(A), 'ses_1').map(p => p.id), ['a', 'c']);
  assert.deepEqual(plansOfSession(k.of(A), 'ses_2'), []);
  assert.deepEqual(k.of(B), { status: 'loading', data: null });
  k.follow(B, live([A, B])); assert.equal(k.of(A).data, null, 'the previous project is gone at once');
  h.subs[0]!.push(h.page(A)); assert.equal(k.of(B).data, null);
  await flush(); assert.deepEqual(plansOfSession(k.of(B), 'ses_1').map(p => p.id), ['d']);
  k.dispose(); await flush(); assert.deepEqual(h.subs.map(s => s.open), [false, false]);
});

test('only what can look different is reported: a session switch on an unchanged or refusing host repaints nothing', async () => {
  const h = fakeHost({ [A]: [plan('a', 'ses_1')], [B]: [] });
  let changes = 0; const k = new ProjectKnowledge(h.host, () => { changes++; });
  k.follow(A, live([A, B])); assert.equal(changes, 0, 'the paint that follows a project already shows it as loading'); await flush(); assert.equal(changes, 1);
  k.restart(); await flush(); h.push(A); await flush(); assert.equal(changes, 1);
  h.plans[A] = [plan('a', 'ses_2')]; h.push(A); assert.equal(changes, 2);
  const refusing = { ...h.host, onKnowledge: async () => { throw Object.assign(new Error('x'), { code: 'UNSUPPORTED' }); } };
  let said = 0; const old = new ProjectKnowledge(refusing, () => { said++; });
  old.follow(A, live([A, B])); await flush(); said = 0;
  old.restart(); await flush(); old.follow(B, live([A, B])); await flush(); old.follow(null, live([A, B])); await flush();
  assert.equal(said, 0);
});

test('a longer project is read to its last page, again only on a refresh after a change, and a late page of the previous one is dropped', async () => {
  const h = fakeHost({ [A]: many(450, 'ses_1'), [B]: [plan('b', 'ses_1')] });
  const k = new ProjectKnowledge(h.host, () => {});
  let release!: () => void; h.hold = new Promise(r => { release = r; });
  k.follow(A, live([A, B])); await flush();
  assert.deepEqual(k.of(A), { status: 'loading', data: null }, 'no conclusion before the last page');
  release(); await flush();
  assert.deepEqual(plansOfSession(k.of(A), 'ses_1').map(p => p.id), ['p449']);
  assert.equal(k.of(A).data!.coverage, 'unproven');
  assert.deepEqual(h.lists.map(l => l.offset), [0, 200, 400]);
  k.poll(); await flush(); assert.equal(h.lists.length, 3, 'nothing changed');
  h.push(A); h.push(A); await flush(); assert.equal(h.lists.length, 3, 'a change alone reads nothing');
  k.poll(); k.poll(); await flush(); assert.equal(h.lists.length, 6);
  h.push(A); h.fail = true; k.poll(); await flush();
  assert.equal(k.of(A).status, 'failed'); assert.equal(k.of(A).data!.plans.length, 450, 'the last full read stays, as not current');
  h.fail = false; k.poll(); await flush(); assert.equal(k.of(A).status, 'ready', 'asked again on the next refresh');
  h.hold = new Promise(r => { release = r; }); h.push(A); k.poll(); await flush();
  k.follow(B, live([A, B])); release(); await flush();
  assert.deepEqual(k.of(B).data!.plans.map(p => p.id), ['b']);
});

test('a later page that fails keeps the last full read as not current, and is asked for again', async () => {
  const h = fakeHost({ [A]: many(450, 'ses_1') }), k = new ProjectKnowledge(h.host, () => {});
  k.follow(A, live([A])); await flush(); assert.equal(k.of(A).status, 'ready');
  h.push(A); h.failFrom = 200; k.poll(); await flush();
  assert.equal(k.of(A).status, 'failed'); assert.equal(k.of(A).data!.plans.length, 450);
  assert.deepEqual(plansOfSession(k.of(A), 'ses_1').map(p => p.id), ['p449'], 'a link from the last page stays');
  h.failFrom = Infinity; k.poll(); await flush();
  assert.equal(k.of(A).status, 'ready'); assert.equal(k.of(A).data!.plans.length, 450);
  const first = fakeHost({ [A]: many(450, 'ses_1') }), f = new ProjectKnowledge(first.host, () => {});
  first.failFrom = 400; f.follow(A, live([A])); await flush();
  assert.equal(f.of(A).status, 'failed'); assert.equal(f.of(A).data!.plans.length, 400); assert.equal(f.of(A).data!.coverage, 'partial');
});

test('a change past the first page, which the host never announces, is found by a full read once a minute', async t => {
  t.mock.method(performance, 'now', () => clock); let clock = 1000;
  const h = fakeHost({ [A]: many(230, 'ses_1'), [B]: [plan('b', 'ses_1')] }); let changes = 0;
  const k = new ProjectKnowledge(h.host, () => { changes++; }), title = () => plansOfSession(k.of(A), 'ses_1').map(p => p.title);
  k.follow(A, live([A, B])); await flush(); assert.equal(h.lists.length, 2); changes = 0;
  h.plans[A] = h.plans[A]!.map((p, i) => i === 229 ? { ...p, title: 'Renamed' } : p);
  clock += 59_000; k.poll(); await flush(); assert.equal(h.lists.length, 2, 'not on every refresh'); assert.deepEqual(title(), ['Plan p229']);
  k.hidden(); clock += 1000; k.poll(); await flush(); assert.equal(h.lists.length, 2, 'nor while hidden');
  k.visible(); await flush(); assert.equal(h.lists.length, 4); assert.deepEqual(title(), ['Renamed']); assert.equal(changes, 1);
  clock += 60_000; k.poll(); k.poll(); await flush(); assert.equal(h.lists.length, 6); assert.equal(changes, 1, 'nothing new, nothing repainted');
  k.follow(B, live([A, B])); await flush(); clock += 600_000; k.poll(); await flush(); assert.equal(h.lists.length, 6, 'one page is current through its subscription');
});

test('asking the host to look again takes one page, beside the full read of a longer project', async () => {
  const h = fakeHost({ [A]: many(450, 'ses_1') }), k = new ProjectKnowledge(h.host, () => {});
  k.follow(A, live([A])); k.refresh(); await flush();
  assert.deepEqual(h.lists.map(l => l.offset).sort((a, b) => a - b), [0, 0, 200, 400]); assert.equal(k.of(A).data!.plans.length, 450);
  h.fail = true; k.refresh(); await flush(); assert.equal(k.of(A).status, 'ready', 'its own failure says nothing');
});

test('a hidden frame asks for no further page and starts no read; shown again it reads what waited', async () => {
  const h = fakeHost({ [A]: many(450, 'ses_1') }), k = new ProjectKnowledge(h.host, () => {}), offsets = () => h.lists.map(l => l.offset);
  let release!: () => void; const hold = () => { h.hold = new Promise(r => { release = r; }); };
  hold(); k.follow(A, live([A])); await flush(); assert.deepEqual(offsets(), [0]);
  k.hidden(); release(); h.hold = null; await flush(); assert.deepEqual(offsets(), [0], 'no continuation');
  h.push(A); k.poll(); k.refresh(); await flush(); assert.deepEqual(offsets(), [0], 'nor a new read');
  assert.deepEqual(k.of(A), { status: 'loading', data: null });
  k.visible(); await flush(); assert.deepEqual(offsets(), [0, 0, 200, 400]); assert.equal(k.of(A).data!.plans.length, 450);
  k.hidden(); k.visible(); await flush(); assert.equal(h.lists.length, 4, 'nothing waited');
  hold(); h.push(A); k.poll(); await flush(); k.hidden(); k.visible(); release(); h.hold = null; await flush();
  assert.deepEqual(offsets().slice(4), [0, 0, 200, 400], 'the read that was stopped stays stopped'); assert.equal(k.of(A).status, 'ready');
  const late = fakeHost({ [A]: many(201, 'ses_1') }), hidden = new ProjectKnowledge(late.host, () => {}, true);
  hidden.follow(A, live([A])); await flush(); assert.equal(late.lists.length, 0, 'opened hidden');
  hidden.visible(); await flush(); assert.equal(hidden.of(A).data!.plans.length, 201);
});

test('a new account, store or binding ends everything read before, for the same project ID too', async () => {
  for (const size of [2, 450]) {
    const h = fakeHost({ [A]: many(size, 'ses_1') }); let changes = 0;
    const k = new ProjectKnowledge(h.host, () => { changes++; });
    k.projectOf('ses_1', `/work/${A}`, live([A])); k.follow(A, live([A])); await flush();
    // A read of the previous account is still on its way.
    let release!: () => void; h.hold = new Promise(r => { release = r; }); h.push(A); k.poll(); await flush();
    h.plans[A] = many(size, 'ses_2').map(p => ({ ...p, id: `new-${p.id}` })); changes = 0;
    k.reset();
    assert.deepEqual(k.of(A), { status: 'loading', data: null }, 'gone at once'); assert.equal(changes, 1, 'and repainted');
    assert.equal(k.projectOf('ses_1', `/work/${A}`, live([], { projectsState: 'loading' })), null, 'a session is placed anew');
    await flush(); assert.deepEqual(plansOfSession(k.of(A), 'ses_1'), []);
    release(); h.hold = null; await flush();
    assert.equal(k.of(A).status, 'ready'); assert.ok(k.of(A).data!.plans.every(p => p.id.startsWith('new-'))); assert.equal(k.of(A).data!.plans.length, size);
    assert.equal(h.subs.filter(s => s.open).length, 1);
  }
});

test('without a full read the first page stands and says that it is incomplete', async () => {
  const h = fakeHost({ [A]: many(201, 'ses_1') }); h.fail = true;
  const k = new ProjectKnowledge(h.host, () => {});
  k.follow(A, live([A])); await flush();
  assert.equal(k.of(A).status, 'failed'); assert.equal(k.of(A).data!.plans.length, 200); assert.equal(k.of(A).data!.coverage, 'partial');
});

test('a failure stays marked as being asked again until there is an answer, for a longer project too', async () => {
  const h = fakeHost({ [A]: many(201, 'ses_1'), [B]: [plan('b')] }), subscribe = h.host.onKnowledge, seen: string[] = [];
  const k: ProjectKnowledge = new ProjectKnowledge(h.host, () => { seen.push(k.retrying ? 'again' : k.of(id).status); });
  let id = A;
  h.fail = true; k.follow(A, live([A, B])); await flush(); assert.deepEqual(seen.splice(0), ['failed']);
  k.restart(); await flush(); assert.deepEqual(seen.splice(0), ['again', 'failed'], 'the first page alone is no answer');
  h.fail = false; k.restart(); await flush(); assert.deepEqual(seen.splice(0), ['again', 'ready']);
  h.host.onKnowledge = async () => { throw Object.assign(new Error('x'), { code: 'TIMEOUT' }); };
  id = B; k.follow(B, live([A, B])); await flush(); assert.deepEqual(seen.splice(0), ['failed']);
  h.host.onKnowledge = subscribe; k.visible(); await flush(); assert.deepEqual(seen.splice(0), ['again', 'ready'], 'a frame shown again asks by itself');
  k.visible(); await flush(); assert.deepEqual(seen, [], 'and only after a failure');
});

test('a restart of the project list keeps the session’s project and subscription; a removed project ends both', async () => {
  const h = fakeHost({ [A]: [plan('a', 'ses_1')] }), k = new ProjectKnowledge(h.host, () => {});
  const known = live([A]), back = live([], { projectsState: 'loading' });
  assert.equal(k.projectOf('ses_1', `/work/${A}`, known), A);
  k.follow(A, known); await flush();
  assert.equal(k.projectOf('ses_1', `/work/${A}`, back), A, 'the same session, while the list is on its way');
  assert.equal(k.projectOf('ses_2', `/work/${A}`, back), null, 'another session is not guessed');
  k.follow(null, back); assert.equal(h.subs[0]!.open, true);
  assert.equal(k.projectOf('ses_1', `/work/${A}`, live([])), null);
  k.follow(null, live([])); await flush(); assert.equal(h.subs[0]!.open, false);
});

test('a missing project is asked for again once it was off the list and is back, not while it is merely still listed', async () => {
  const h = fakeHost({ [A]: [plan('a')] }), k = new ProjectKnowledge(h.host, () => {});
  const subscribe = h.host.onKnowledge;
  h.host.onKnowledge = async (id: string) => { h.subs.push({ id, push() {}, open: false }); throw Object.assign(new Error('x'), { code: 'NOT_FOUND' }); };
  k.follow(A, live([A])); await flush(); assert.equal(k.of(A).status, 'missing');
  k.follow(A, live([A])); await flush(); assert.equal(h.subs.length, 1);
  k.follow(A, live([B])); h.host.onKnowledge = subscribe;
  k.follow(A, live([A])); await flush();
  assert.equal(k.of(A).status, 'ready');
});

test('a refused opening gives one short reason in each language', () => {
  assert.equal(planOpenProblem('refused', false, 'en'), 'Open a session in that project first.');
  assert.equal(planOpenProblem('no-chat', true, 'en'), 'Open a session in that project first.');
  assert.equal(planOpenProblem('refused', true, 'en'), 'OpenChamber didn’t open the plan.');
  assert.equal(planOpenProblem('missing', true, 'en'), 'That plan no longer exists.');
  for (const locale of ['ru', 'zh-CN'] as const) {
    const said = (['refused', 'missing', 'failed'] as const).map(r => planOpenProblem(r, r !== 'refused', locale));
    assert.equal(new Set(said).size, 3); assert.ok(said.every(s => !/^[\x00-\x7f]*$/.test(s)));
  }
});

test('to-dos group as in OpenChamber: a chain, a join, an unknown ID and a finished blocker', () => {
  const todo = (id: string, dependsOn: string[] = [], completed = false) => ({ id, text: id, completed, createdAt: 1, planId: 'p', dependsOn });
  const named = (g: ReturnType<typeof groupTodos>) => ({ ready: g.ready.map(t => t.id), blocked: g.blocked.map(b => [b.todo.id, b.waits.map(t => t.id)]), done: g.done.map(t => t.id) });
  assert.deepEqual(named(groupTodos([todo('b', ['a']), todo('c', ['b']), todo('a', [], true)])), { ready: ['b'], blocked: [['c', ['b']]], done: ['a'] });
  assert.deepEqual(named(groupTodos([todo('x'), todo('y'), todo('join', ['x', 'y', 'x']), todo('half', ['x', 'z']), todo('z', [], true)])),
    { ready: ['x', 'y'], blocked: [['join', ['x', 'y']], ['half', ['x']]], done: ['z'] });
  assert.deepEqual(named(groupTodos([todo('free', ['nobody'])])), { ready: ['free'], blocked: [], done: [] });
  assert.deepEqual(named(groupTodos([todo('late', ['open'], true), todo('open')])), { ready: ['open'], blocked: [], done: ['late'] }, 'a finished to-do is done whatever it waited for');
});
