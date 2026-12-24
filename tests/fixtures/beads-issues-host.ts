/** Beads issues on one released OpenChamber web host: update from the previous release, the approval that asks for, then
 * Beads issues in the side panel and on the board as a person uses them, with a store made by the real `bd`, and last a
 * plan reported from an OpenSpec change, with the switch between the two. Started by
 * `scripts/verify-host.ts --beads` inside `scripts/offline.ts`; it refuses to run anywhere else.
 *
 *   beads-issues-host.ts <options.json> <result.json>
 *
 * Every store keeps its bytes while it is read, and no private copy is left. `artifacts` gets the pictures. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { javascriptLiteral as literal } from '../../shared/javascript-literal.ts';
import { readManagedBinding } from '../../shared/managed-binding.ts';
import { BEADS_ROUTES, BEADS_RUN_FOLDER } from '../../shared/beads.ts';
import { RUNTIME_FOLDER } from '../../shared/openspec.ts';
import { Store } from '../../shared/store.ts';
import { snapshot } from '../backend/beads-fixture.ts';
import { releaseRows } from '../browser/beads-fixture.ts';
import { nativeUpdatesBrowser } from '../browser/native-extension-updates-qa.ts';
import { seedRelationships } from './beads/seed.ts';
import { COMPANION, failureText, GIT_SOURCE, offlineRoot, startOfflineHost, wait, type OfflineHostOptions } from './offline-host.ts';

export type BeadsIssuesOptions = OfflineHostOptions & {
  repository: string; candidateBranch: string; previousBranch: string; candidateVersion: string; previousVersion: string;
  chromium: string; artifacts: string;
  /** An official `bd` program of a tested release. */
  bd: string;
};

const options: BeadsIssuesOptions = JSON.parse(fs.readFileSync(process.argv[2]!, 'utf8'));
const { root, env } = offlineRoot('beads', '/tmp/opencode');
fs.mkdirSync(options.artifacts, { recursive: true });
const checks: string[] = [], seen: Record<string, unknown> = {};
let stage = 'stores', host: Awaited<ReturnType<typeof startOfflineHost>> | undefined, browser: Awaited<ReturnType<typeof nativeUpdatesBrowser>> | undefined;
const check = (id: string, holds: boolean) => { assert.ok(holds, id); checks.push(id); };

// The search path of the host, and so of the service, has one folder of its own. `bd` comes and goes there.
const bin = `${root}/bin`, installed = `${bin}/bd`;
fs.mkdirSync(bin);
env.PATH = `${bin}${path.delimiter}${env.PATH}`;
const installBd = () => fs.symlinkSync(options.bd, installed);

/** A person's own command in a project: never the service's, and with a home of its own. */
const person = `${root}/person`;
fs.mkdirSync(person);
fs.writeFileSync(`${person}/.gitconfig`, '[user]\n name = Synthetic\n email = synthetic@example.invalid\n');
function inProject(project: string, command: string, ...args: string[]): string {
  const result = spawnSync(command, args, { cwd: project, encoding: 'utf8', timeout: 300_000, env: { HOME: person, TMPDIR: person, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', BD: options.bd,
    BD_DISABLE_METRICS: '1', BD_DISABLE_EVENT_FLUSH: '1', DOLT_DISABLE_EVENT_FLUSH: '1', DO_NOT_TRACK: '1', GIT_CONFIG_NOSYSTEM: '1' } });
  assert.equal(result.status, 0, `${path.basename(command)} ${args[0]}`);
  return result.stdout;
}
const project = `${root}/project`, worktree = `${root}/offline-notes`, everyCase = `${root}/every-case`, plain = `${root}/plain`;
const stores = [project, everyCase].map(folder => `${folder}/.beads`);

/** The pictures' project, a linked worktree of it, a store with every case `bd` can make, and a folder without Beads. */
async function makeProjects() {
  for (const folder of [project, everyCase, plain]) fs.mkdirSync(folder);
  inProject(project, options.bd, 'init', '--prefix', 'app', '--non-interactive');
  inProject(project, options.bd, 'config', 'set', 'status.custom', 'review:wip');
  fs.writeFileSync(`${root}/import.jsonl`, `${releaseRows().map(({ parent: _nesting, ...row }) => JSON.stringify(row)).join('\n')}\n`);
  inProject(project, options.bd, 'import', `${root}/import.jsonl`);
  inProject(project, '/usr/bin/git', '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--quiet', '-b', 'offline-notes', worktree);
  await seedRelationships(args => { inProject(everyCase, options.bd, ...args); });
}

async function journey() {
  seen.bd = inProject(root, options.bd, 'version').trim().split('\n')[0];
  await makeProjects();
  check('the worktree holds no Beads data of its own', !fs.existsSync(`${worktree}/.beads/embeddeddolt`));
  installBd();
  let resting = stores.map(snapshot);
  const unchanged = () => JSON.stringify(stores.map(snapshot)) === JSON.stringify(resting);
  const runs = path.join(env.XDG_STATE_HOME!, RUNTIME_FOLDER.name, BEADS_RUN_FOLDER.parentName);
  const copies = () => fs.existsSync(runs) ? fs.readdirSync(runs) : null;

  stage = `install ${options.previousVersion}`;
  host = await startOfflineHost(options, root, env, [
    { id: 'fixture-project', path: project, label: 'Notes app' }, { id: 'every-case', path: everyCase, label: 'Every case' }, { id: 'plain', path: plain, label: 'Without Beads' }]);
  const { client, service, pluginState, publish, row, report, session } = host;
  await session('Setup fixture');
  publish(options.previousBranch);
  browser = await nativeUpdatesBrowser({ chromium: options.chromium, root, artifacts: options.artifacts, url: host.url });
  const ui = browser, { guestClick, openRail, openBoard, guestContext, evaluate } = ui.nativeControls;
  const active = () => wait(() => pluginState(COMPANION), state => state === 'active', 'companion active');
  await ui.install(GIT_SOURCE);
  await active();
  await ui.configure();
  const main = await session('Managed acceptance');
  await ui.selectSession('Managed acceptance');
  await report(main.id, { op: 'start', plan: 'P-managed', oid: 'start', rev: 0, title: 'Managed acceptance plan', source: 'docs/plans/synthetic.md',
    items: [{ id: 'a', title: 'First task', kind: 'task', status: 'done' }, { id: 'b', title: 'Second task', kind: 'task', status: 'working' }] });
  await ui.view('panel', 1, 2, 1, 'before-update-panel');
  check(`${options.previousVersion} says nothing about Beads`, (await service('/health')).body.beadsIssues === undefined);

  // --- what a person sees when they update, and what stops until they approve ---------------------------------------
  stage = `update to ${options.candidateVersion}`;
  const binding = readManagedBinding(env)!;
  const history = () => { const store = new Store(binding.database, { readOnly: true }); try { return store.history(binding.source.id, 'P-managed').data.length; } finally { store.close(); } };
  const before = await row();
  publish(options.candidateBranch);
  await ui.settings(); await ui.check();
  const pressed = await ui.updateAndWatch();
  await ui.shot('update-review');
  const waiting = await row(), names = (list: string[]) => [...list].sort().join();
  const review = pressed.text.slice(pressed.text.indexOf('wants to:'), pressed.text.indexOf('Allow and enable'));
  seen.approval = { opensByItself: pressed.opened, review: review.split('\n').map(line => line.trim()).filter(Boolean), grantedBefore: before.capabilities.granted, added: waiting.capabilities.requested.filter((name: string) => !before.capabilities.requested.includes(name)), grantedWhileWaiting: waiting.capabilities.granted };
  check('the review opens by itself after Update', waiting.version === options.candidateVersion && pressed.opened);
  check('the review names the program bd', /^Runs:.*\bbd\b/m.test(review.replace(/Runs:\s+/, 'Runs: ')));
  // 1.13.0 asks for everything else already; from an older release the review brings more.
  if (options.previousVersion === '1.13.0') check('nothing else is new', names(waiting.capabilities.requested) === names(before.capabilities.requested));
  await ui.defer(); await ui.close();
  await wait(() => pluginState(COMPANION), state => state !== 'active', 'companion gone until approval');
  const entries = await ui.entries();
  seen.whileWaiting = { entries, companion: await pluginState(COMPANION) };
  await ui.shot('update-not-approved');
  check('nothing of the extension is shown until approval', !Object.values(entries).some(Boolean));
  await report(main.id, { op: 'revise', plan: 'P-managed', oid: 'while-inactive', rev: 1, title: 'Must not be recorded' });
  check('nothing is recorded until approval', history() === 1);
  await ui.settings(); await ui.needsApproval(); await ui.shot('update-needs-approval');
  await ui.approve(); await ui.close(); await active();
  await ui.selectSession('Managed acceptance');
  await ui.view('panel', 1, 2, 1, 'after-update-panel');
  check('the plan and its history are kept', history() === 1 && JSON.stringify(readManagedBinding(env)) === JSON.stringify(binding));
  await report(main.id, { op: 'revise', plan: 'P-managed', oid: 'after-approval', rev: 1, title: 'Managed acceptance plan' });
  check('reports are saved again', history() === 2);
  check('no Beads store was looked into before the view was opened', copies() === null && unchanged());

  // --- the views ----------------------------------------------------------------------------------------------------
  type Surface = 'panel' | 'page';
  const hook = (id: string) => `[data-testid="${id}"]`;
  const read = <T>(surface: Surface, expression: string) => ui.guest<T>(surface, expression);
  const words = async (surface: Surface, id: string) => await read<string[]>(surface, `[...document.querySelectorAll(${literal(hook(id))})].filter(e=>e.checkVisibility()).map(e=>e.innerText.replace(/\\s+/g,' ').trim())`) ?? [];
  const until = (surface: Surface, expression: string, label: string, ms?: number) => wait(async () => !!await read(surface, expression), Boolean, label, ms);
  /** The first command after a start also asks `bd` for its version, and a busy machine is slow. */
  const settled = (surface: Surface) => until(surface, `!!document.querySelector(${literal(hook('tool-plans-list'))}+','+${literal(hook('beads-epic-header'))})&&!document.querySelector('.ap-tool-plans [aria-busy="true"],.ap-tool-plans '+${literal(hook('state-loading'))})`, 'the read has ended', 30_000);
  const press = (surface: Surface, selector: string) => guestClick(surface, selector);
  /** Refresh, then what it must bring: the state before the press can look settled too. */
  const refresh = async (surface: Surface, outcome: string, label: string) => { await press(surface, surface === 'panel' ? hook('beads-epic-refresh') : hook('tool-plans-refresh')); await until(surface, outcome, label, 30_000); await settled(surface); };
  const openBeads = async (surface: Surface) => {
    const half = `${hook(`${surface === 'panel' ? 'reading' : 'plans'}-switch-tool-plans`)} button`;
    if (surface === 'page') { if (await read(surface, `document.querySelector(${literal(half)})?.getAttribute('aria-pressed')!=='true'`)) await press(surface, half); await settled(surface); return; }
    const [trigger, entry] = ['more-trigger', 'more-tool-plans'];
    await guestClick(surface, hook(entry), async () => { if (await read(surface, `document.querySelector(${literal(hook(trigger))})?.getAttribute('aria-expanded')==='false'`)) await guestClick(surface, hook(trigger)); });
    await settled(surface);
  };
  const openEpic = async (surface: Surface, id: string) => { await press(surface, `${hook('tool-plans-row')}[data-focus-key="beads:${id}"]`); await until(surface, `!!document.querySelector(${literal(hook('beads-epic-counts'))})`, `epic ${id} is read`, 30_000); await settled(surface); };
  const show = async (surface: Surface, view: 'map' | 'list') => { await press(surface, `${hook(`plan-view-${view}`)} button`); await until(surface, `!!document.querySelector(${literal(hook(`beads-${view}`))})?.checkVisibility()`, `the ${view}`); };
  const labelled = (title: string) => `[...document.querySelectorAll(${literal(`${hook('beads-row')},.ap-map-card`)})].find(e=>(e.getAttribute('aria-label')??'').startsWith(${literal(title)}))`;
  const label = (surface: Surface, title: string) => read<string>(surface, `(${labelled(title)})?.getAttribute('aria-label')`);
  /** Whole-window pictures, in the theme the host shows, once nothing fades any more. */
  const picture = async (name: string) => {
    for (const theme of ['light', 'dark'] as const) {
      await ui.theme(theme);
      for (const surface of ['panel', 'page'] as const) if (await guestContext(surface)) await until(surface, `document.documentElement.getAttribute('data-oc-theme')===${literal(theme)}`, `${surface} in the ${theme} theme`);
      const still = '!document.getAnimations().some(a=>a.playState==="running"&&Number.isFinite(a.effect?.getComputedTiming().endTime))';
      for (const surface of ['panel', 'page'] as const) if (await guestContext(surface)) await until(surface, still, `${surface} has settled`);
      await wait(() => evaluate(`${still}&&!document.querySelector('[data-sonner-toast]')`), Boolean, 'the window has settled', 30_000);
      await ui.shot(`${name}-${theme}`);
    }
    await ui.theme('light');
  };
  const quiet = async (what: string) => { await wait(async () => copies() ?? [], left => left.length === 0, `${what}: the private copy is removed`); check(`${what}: every store keeps its bytes and no copy is left`, unchanged()); };

  /** Automatic offers Project plans, because a project here uses Beads; then each choice as a person makes it. */
  const planningTools = async (surface: Surface, where: string) => {
    stage = `${where}: planning tools`;
    const trigger = 'more-trigger', open = '[role="menu"]:not([hidden])';
    const expanded = (id: string) => read<boolean>(surface, `document.querySelector(${literal(hook(id))})?.getAttribute('aria-expanded')==='true'`);
    const toggle = async (id: string, to: boolean) => { if (!!await expanded(id) !== to) await press(surface, hook(id)); await wait(async () => !!await expanded(id), now => now === to, `${id} is ${to ? 'open' : 'closed'}`); };
    const offered = async () => {
      // The board has the switch above its plans, the rail a row in More.
      if (surface === 'page') return !!await read<boolean>(surface, `!!document.querySelector(${literal(hook('plans-switch-tool-plans'))})`);
      if (!await read(surface, `!!document.querySelector(${literal(hook(trigger))})`)) return false;
      await toggle(trigger, true);
      const found = await read<boolean>(surface, `!!document.querySelector(${literal(open)}+' [data-testid="more-tool-plans"]')`);
      await toggle(trigger, false);
      return !!found;
    };
    const offers = async (expected: boolean, what: string) => { await wait(offered, found => found === expected, `${where}: ${what}`, 30_000); check(`${where}: ${what}`, true); };
    const settings = async () => {
      if (surface === 'panel') { await toggle(trigger, true); await press(surface, `${open} [data-menu-id="settings"]`); } else await toggle('settings-trigger', true);
      await press(surface, `${open} [data-menu-id="planning-tools"]`);
      await until(surface, `!!document.querySelector('${open} [data-menu-id="planning-beads"]')`, 'the tools');
    };
    const choose = async (tool: string, choice: string) => { await settings(); await press(surface, `${open} [data-menu-id="planning-${tool}"]`); await until(surface, `!!document.querySelector('${open} [data-menu-id="planning-${tool}-${choice}"]:not(:disabled)')`, 'the choices'); await press(surface, `${open} [data-menu-id="planning-${tool}-${choice}"]`); };
    await offers(true, 'Automatic offers Project plans where a tool is used');
    await settings(); await picture(`${surface}-planning-tools`);
    await toggle(surface === 'panel' ? trigger : 'settings-trigger', false);
    await choose('beads', 'hide'); await offers(false, 'Hide takes the entry away');
    await choose('openspec', 'show'); await offers(true, 'Always show offers a tool no project uses');
    await choose('beads', 'auto'); await choose('openspec', 'auto'); await offers(true, 'Automatic again');
    check(`${where}: choosing reads no store`, unchanged());
  };

  // The board comes second, so its issues are what the change made during the first round has freed.
  const rounds = [
    { surface: 'panel', where: 'side panel', ready: 'Store changes made', chosen: 'Send saved changes', cause: 'Store changes made without a connection', finished: 'app-12' },
    { surface: 'page', where: 'board', ready: 'Send in the order', chosen: 'Settle two changes', cause: 'Send in the order they were made', finished: 'app-15' },
  ] as const;
  for (const { surface, where, ready, chosen, cause, finished } of rounds) {
    stage = `${where}: epics`;
    if (surface === 'panel') await openRail(); else await openBoard();
    await planningTools(surface, where);
    await openBeads(surface);
    if (surface === 'page' && !(await words(surface, 'tool-plans-row')).length) seen.boardStartsWith = await words(surface, 'tool-plans-list');
    check(`${where}: the epics of the project`, (await words(surface, 'tool-plans-row')).length === 2);
    seen[`${where} epics`] = await words(surface, 'tool-plans-list');
    await picture(`${surface}-epics`);

    stage = `${where}: Map`;
    await openEpic(surface, 'app-10');
    check(`${where}: Map opens first, with the issues outside the epic`, await read<number>(surface, `document.querySelectorAll('.ap-map-card').length`) === 15);
    check(`${where}: Map says what bd says`, /Ready/.test(await label(surface, ready) ?? '') && /waiting/i.test(await label(surface, chosen) ?? ''));
    await picture(`${surface}-map`);

    stage = `${where}: List and one issue`;
    await show(surface, 'list');
    check(`${where}: List has a group for each state`, (await words(surface, 'beads-group-ready')).length === 1 && (await words(surface, 'beads-group-waiting')).length === 1);
    await picture(`${surface}-list`);
    await press(surface, `[data-testid="beads-row"][aria-label^="${chosen}"]`);
    await until(surface, `!!document.querySelector(${literal(hook('beads-details'))})`, 'details of the chosen issue');
    check(`${where}: details name what is waited for`, (await words(surface, 'beads-waits')).join().includes(cause));
    await picture(`${surface}-list-selected`);
    await show(surface, 'map');
    check(`${where}: Map keeps the chosen issue`, await read<string>(surface, `document.querySelector('.ap-map-card[aria-current="true"]')?.getAttribute('aria-label')`).then(name => !!name?.startsWith(chosen)));
    await picture(`${surface}-map-selected`);
    await quiet(where);

    // A person finishes an issue with their own `bd`; Refresh shows it and keeps the place.
    stage = `${where}: Refresh`;
    inProject(project, options.bd, 'close', finished);
    resting = stores.map(snapshot);
    await refresh(surface, `/Ready/.test((${labelled(chosen)})?.getAttribute('aria-label')??'')`, `${chosen} is ready`);
    check(`${where}: Refresh shows a change made with bd and keeps the chosen issue`, !!await read(surface, `(${labelled(chosen)}).getAttribute('aria-current')==='true'`));
    await quiet(`${where} after a change`);
  }

  // --- other folders, on the board --------------------------------------------------------------------------------
  const scope = async (name: string) => {
    await press('page', `${hook('tool-plans-scope')} button`);
    const option = `[...document.querySelectorAll('.oc-sdk-popup [role="option"]')]`;
    await until('page', `${option}.length>1`, 'the folders');
    const index = await read<number>('page', `${option}.findIndex(e=>e.textContent.includes(${literal(name)}))`);
    seen.folders ??= await read('page', `${option}.map(e=>e.textContent.trim())`);
    assert.ok(typeof index === 'number' && index >= 0, `the board offers ${name}`);
    await guestClick('page', `.oc-sdk-popup [role="option"]:nth-of-type(${index! + 1})`);
    await settled('page');
  };
  stage = 'board: a linked worktree';
  await scope('offline-notes');
  // Where a list was read is behind its information control.
  const about = `${hook('tool-plans-corner')} ${hook('info-trigger')}`;
  await press('page', about);
  await until('page', `document.querySelector(${literal(about)})?.getAttribute('aria-expanded')==='true'`, 'what the list says about itself');
  check('a worktree shows the store of its main checkout and says so', (await words('page', 'tool-plans-row')).length === 2 && (await words('page', 'info-content')).join().includes('Read from the main checkout.'));
  await picture('page-worktree');

  stage = 'board: every case';
  await scope('Every case');
  await openEpic('page', 'tb-epic');
  await show('page', 'list');
  seen.everyCase = await read('page', `[...document.querySelectorAll('[data-testid^="beads-group-"]')].map(e=>[e.dataset.testid.slice(12),e.querySelectorAll('[data-testid="beads-row"]').length])`);
  await show('page', 'map');
  await picture('page-every-case');

  stage = 'board: a folder without Beads';
  await scope('Without Beads');
  check('a folder without Beads says one line', (await words('page', 'tool-plans-none')).length === 1);
  await picture('page-without-beads');

  stage = 'board: bd is missing';
  await scope('Notes app');
  fs.unlinkSync(installed);
  await refresh('page', `!!document.querySelector(${literal(hook('beads-problem'))})`, 'the board says that bd is missing');
  const missing = await words('page', 'beads-problem');
  seen.missing = missing;
  check('without bd the board says what to do and shows no old state as new', missing.length === 1 && /bd/.test(missing[0]!) && (await words('page', 'tool-plans-row')).length === 0);
  await picture('page-without-bd');
  installBd();
  await refresh('page', `!!document.querySelector(${literal(hook('tool-plans-row'))})`, 'the epics are back');
  check('with bd back, Refresh reads again', (await words('page', 'beads-problem')).length === 0 && (await words('page', 'tool-plans-row')).length === 2);
  await quiet('other folders');

  stage = 'the end';
  await ui.selectSession('Managed acceptance');
  // The side panel still shows the epic that was open; the switch returns to the plan.
  await openRail();
  await press('panel', `${hook('reading-switch-plan')} button`);
  await ui.view('panel', 1, 2, 2, 'end-panel');
  check('no Beads state became progress', history() === 2);
  // --- a plan reported from an OpenSpec change, and the switch between the two -------------------------------------
  stage = 'OpenSpec: a plan and its change';
  const changes = `${project}/openspec/changes`;
  for (const [name, files] of Object.entries({
    'keep-drafts': { 'proposal.md': '# Keep drafts\n', 'tasks.md': '## 1. Later\n\n- [ ] 1.1 Keep a draft\n' },
    'save-offline': {
      'proposal.md': '## Why\n\nNotes are lost without a connection.\n', 'design.md': '## Decisions\n\nChanges wait in order.\n',
      'specs/notes/spec.md': '## ADDED Requirements\n\n### Requirement: Saving offline\n\nA note SHALL be saved without a connection.\n',
      'tasks.md': '## 1. Saving\n\n- [x] 1.1 Store changes on the device\n- [ ] 1.2 Send saved changes\n\n## 2. Checks\n\n- [ ] 2.1 Test without a connection\n',
    },
  })) for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(`${changes}/${name}/${file}`), { recursive: true });
    fs.writeFileSync(`${changes}/${name}/${file}`, text);
  }
  const work = await session('Offline work');
  await ui.selectSession('Offline work');
  await report(work.id, { op: 'start', plan: 'P-offline', oid: 'start', rev: 0, title: 'Save notes offline', source: 'openspec/changes/save-offline/tasks.md', items: [
    { id: 'g1', title: '1. Saving', kind: 'group' }, { id: 't1', parent: 'g1', title: '1.1 Store changes on the device', kind: 'task', status: 'done' }, { id: 't2', parent: 'g1', title: '1.2 Send saved changes', kind: 'task', status: 'working' },
    { id: 'g2', title: '2. Checks', kind: 'group' }, { id: 't3', parent: 'g2', title: '2.1 Test without a connection', kind: 'task', status: 'pending' }] });
  const title = (surface: Surface, id: string) => read<string>(surface, `document.querySelector(${literal(hook(id))})?.textContent??''`);
  for (const surface of ['panel', 'page'] as const) {
    const where = surface === 'panel' ? 'side panel' : 'board';
    if (surface === 'panel') await openRail();
    else {
      await openBoard();
      // Opened again, the board starts on its plans.
      await until(surface, `!!document.querySelector(${literal(hook('plan-row-P-offline'))})`, 'the plan is listed', 30_000);
      await press(surface, hook('plan-row-P-offline'));
    }
    const reported = `document.querySelector(${literal(hook('plan-title'))})?.textContent==='Save notes offline'&&!!document.querySelector(${literal(hook('reading-switch-openspec'))})`;
    await until(surface, reported, `${where}: the plan and its switch`, 30_000);
    await picture(`${surface}-plan-of-a-change`);
    await press(surface, `${hook('reading-switch-openspec')} button`);
    await until(surface, `!!document.querySelector(${literal(hook('openspec-map'))})`, `${where}: the change is read`, 30_000);
    check(`${where}: the switch opens the plan's own change`, await title(surface, 'openspec-change-name') === 'save-offline' && !(await words(surface, 'openspec-change-failed')).length);
    await picture(`${surface}-change-of-a-plan`);
    await press(surface, `${hook('reading-switch-plan')} button`);
    await until(surface, `!document.querySelector(${literal(hook('openspec-change'))})&&${reported}`, `${where}: back at the plan`);
    check(`${where}: the switch returns to the plan`, true);
  }

  const store = { directory: project };
  check('the service still answers', (await service(BEADS_ROUTES.roots, store)).status === 200);
  await quiet('the whole journey');
  check('no credentials, no provider and no browser error', (await client.credential.list()).length === 0
    && !fs.readFileSync(`${root}/events.jsonl`, 'utf8').includes('"forbidden-http"') && ui.console().exceptions === 0);
  await ui.stop(); browser = undefined;
  await host.stop(); host = undefined;
  check('after the host has ended no copy is left', !copies()?.length && unchanged());
}

let failure: string | undefined;
try { await journey(); }
catch (error) {
  failure = failureText(error, root);
  await browser?.failure().catch(() => {});
} finally {
  await browser?.stop().catch(() => {});
  await host?.stop();
  fs.rmSync(root, { recursive: true, force: true });
}
// The host writes to standard output too, so the result goes to its own file.
fs.writeFileSync(process.argv[3]!, JSON.stringify({ pass: !failure, openchamber: options.hostVersion, opencode: options.opencodeVersion, from: options.previousVersion, to: options.candidateVersion,
  ...(failure ? { failedAt: stage, failure } : {}), checks, seen }, (_key, value) => typeof value === 'string' ? value.replaceAll(root, '<fixture>') : value, 2));
process.exit(failure ? 1 : 0);
