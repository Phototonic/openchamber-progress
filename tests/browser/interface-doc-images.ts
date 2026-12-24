// Dark documentation captures from freshly built guests, a synthetic plan and disposable service.
// Output names and where the guide and README use them: rail (README rail and session-selected), rail-needs-you
// (needs-you-dark), board-search (README board and board-search-results), no-session (no-session-draft), map-NN (map-arrows.gif).
// OpenSpec phase (the same plan on a service that advertises OpenSpec reading, the fixture corpus read through the stand-in
// command): rail-more (rail-more-menu-project-plans), board-plans-menu (board-plans-menu-project-plans), rail-openspec-list
// (openspec-change-list-rail), board-openspec-map (openspec-change-map-board).
// Build first; no live profile, host or model. Outputs are reviewed before copying into docs/images.
// Usage: node --experimental-strip-types tests/browser/interface-doc-images.ts --chromium <binary> --artifacts <directory>
// Run it with node: the stand-in command is a Node script found through this runtime's folder. Linux and macOS only.
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Server } from 'node:http';
import { createProgressServer } from '../../service/server.ts';
import { createConfinedReader } from '../../service/openspec-root.ts';
import { createFileRoute } from '../../service/openspec-files.ts';
import { createEvidenceLookup } from '../../service/openspec-evidence.ts';
import { createCommandRunner, type CommandRunner } from '../../service/openspec-cli.ts';
import { createRunFolders } from '../../service/openspec-runfolder.ts';
import { digest } from '../../shared/store.ts';
import { copyRoot, disposableEnv, installStandin, testedReleases } from '../backend/openspec-fixture.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { phoneFixture, startPhoneShell } from './phone-layout-shell.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { internalCopy } from './interface-copy.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw new Error('Pass --artifacts <directory>');
mkdirSync(artifacts, { recursive: true });
let shell: Awaited<ReturnType<typeof startPhoneShell>> | undefined;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let openspecShell: Awaited<ReturnType<typeof startLanguageFixture>> | undefined;
let openspecService: Server | undefined;
let openspecCommand: CommandRunner | undefined;
let openspecFixture: ReturnType<typeof phoneFixture> | undefined;
let scratch: string | undefined;
if (process.platform === 'win32') throw new Error('Run on Linux or macOS: the stand-in command is a script behind a link.');
try {
  shell = await startPhoneShell({ documentation: true });
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('Documentation expression failed');
    return r.result.value;
  };
  const guest = <T = any>(surface: string, code: string) => evaluate<T>(`(()=>{const w=frame(${js(surface)}).contentWindow,d=w.document;${code}})()`);
  const wait = async (surface: string, condition: string) => {
    if (!await guest(surface, `return (async()=>{const end=performance.now()+15000;while(performance.now()<end){if(${condition})return true;await new Promise(r=>requestAnimationFrame(r))}return false})()`)) {
      const observed = await guest(surface, `return {condition:${js(condition)},hasFocus:d.hasFocus(),active:d.activeElement?.dataset,articles:[...d.querySelectorAll('article.ap-plan')].map(n=>n.dataset),toggles:[...d.querySelectorAll('[data-testid^="item-toggle-"]')].map(n=>({id:n.dataset.testid,open:n.open})),text:d.body.innerText,requests:parent.qa.requests.slice(-20)}`);
      writeFileSync(join(artifacts, 'state-failure.json'), JSON.stringify(observed, null, 2));
      const png = await c.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(artifacts, 'state-failure.png'), Buffer.from(png.data, 'base64'));
      throw new Error('Documentation state did not settle: ' + condition);
    }
  };
  const show = async (surface: string, width: number, height: number) => {
    await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await evaluate(`qa.show(${js(surface)},${width},${height})`);
    await wait(surface, `w.innerWidth===${width}&&w.innerHeight===${height}`);
  };
  const shot = async (surface: string, file: string) => {
    await guest(surface, 'w.scrollTo(0,0);return d.fonts.ready');
    const rect = await guest<{ x: number; y: number; width: number; height: number }>(surface, 'const r=w.frameElement.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}');
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale: 1 }, captureBeyondViewport: true });
    writeFileSync(join(artifacts!, file + '.png'), Buffer.from(png.data, 'base64'));
  };
  const click = async (surface: string, selector: string) => {
    await guest(surface, `d.querySelector(${js(selector)}).scrollIntoView({block:'center'});return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    const p = await guest<number[]>(surface, `const r=d.querySelector(${js(selector)}).getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+r.height/2]`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1 });
  };
  await c.send('Page.navigate', { url: `http://127.0.0.1:${shell.port}/` });
  if (!await evaluate(`(async()=>{const end=performance.now()+10000;while(performance.now()<end){if(window.qa)return true;await new Promise(r=>setTimeout(r,25))}return false})()`)) throw new Error('Documentation shell did not load');
  await show('panel', 390, 844);
  await wait('panel', `!!d.querySelector('[data-testid="surface-header"]')`);
  // The page around the frame shows through its scroll gutter.
  await evaluate(`qa.theme('dark');document.documentElement.style.background=document.body.style.background='#191b20';true`);
  for (const language of ['ru', 'zh-CN', 'en']) {
    await evaluate(`qa.setLocale(${js(language)})`);
    for (const surface of ['panel', 'page']) {
      await show(surface, surface === 'panel' ? 390 : 1280, surface === 'panel' ? 844 : 900);
      await wait(surface, `d.documentElement.lang===${js(language)}&&!!d.querySelector('[data-testid="map-card-task-b"]')`);
      const text = await guest<string>(surface, 'return d.body.innerText');
      const tree = await c.send('Page.getFrameTree');
      const frame = tree.frameTree.childFrames.find((n: any) => n.frame.url.includes(`/ui/${surface}/`));
      const ax = await c.send('Accessibility.getFullAXTree', { frameId: frame.frame.id });
      const names = ax.nodes.filter((n: any) => !n.ignored).flatMap((n: any) => [n.name?.value, n.description?.value]).filter(Boolean).join('\n');
      const bad = internalCopy(text + '\n' + names);
      if (bad.length) {
        writeFileSync(join(artifacts, 'copy-failure.json'), JSON.stringify({ surface, language, bad, text, names }, null, 2));
        const all = text + '\n' + ax.nodes.flatMap((n: any) => [n.name?.value, n.description?.value]).filter(Boolean).join('\n');
        const at = all.toLocaleLowerCase().indexOf(bad[0].toLocaleLowerCase());
        throw new Error(`${surface}:${language}: internal map copy ${bad.join(', ')}: ${all.slice(Math.max(0, at - 100), at + 200)}`);
      }
      if (!await guest(surface, 'return d.documentElement.scrollWidth<=d.documentElement.clientWidth+1')) throw new Error('Documentation map overflow');
    }
  }
  await show('panel', 390, 844);
  await wait('panel', `!!d.querySelector('[data-testid="map-card-task-b"]')`);
  // The disposable service records no sub-agents, so the rail may say that counts can be incomplete: put that line away.
  if (await guest('panel', `return !!d.querySelector('[data-testid="incomplete-counts-toggle"]')`)) {
    await click('panel', '[data-testid="incomplete-counts-toggle"]');
    await wait('panel', `d.querySelector('[data-testid="incomplete-counts-toggle"]')?.getAttribute('aria-expanded')==='true'`);
    await click('panel', '[data-testid="incomplete-counts-dismiss"]');
    await wait('panel', `!d.querySelector('[data-testid="incomplete-counts"]')`);
  }
  await shot('panel', 'rail');
  // The footer bar's Needs you entry opens its sheet over the plan; a second press closes it.
  await click('panel', '[data-testid="needs-you-toggle"]');
  await wait('panel', `!!d.querySelector('[data-testid="needs-you-sheet"]')&&!!d.querySelector('[data-testid="needs-you-row"]')`);
  // One item opened, with an answer that waits to be added.
  await click('panel', '[data-testid="needs-you-row"] .ap-inbox-open');
  await wait('panel', `!!d.querySelector('[data-testid="needs-you-reply-field"]')`);
  await click('panel', '[data-testid="needs-you-reply-field"]');
  await c.send('Input.insertText', { text: 'Thursday, please. The texts are ready then.' });
  await wait('panel', `d.querySelector('[data-testid="needs-you-open-session"] button')?.textContent==='Add to chat'`);
  await shot('panel', 'rail-needs-you');
  await click('panel', '[data-testid="needs-you-toggle"]');
  await wait('panel', `!d.querySelector('[data-testid="needs-you-sheet"]')`);
  await click('panel', '[data-testid="map-help-trigger"]');
  await wait('panel', `d.querySelector('[data-testid="map-help"]').open`);
  await shot('panel', 'rail-help');
  await click('panel', '[data-testid="map-help-trigger"]');
  await show('page', 1280, 900);
  await wait('page', `!!d.querySelector('[data-testid="map-card-task-b"]')`);
  await shot('page', 'board');
  // Capture the actual live arrow animation, not reconstructed image frames, on the open board map
  // (no card selected, so no panel covers the arrows and the blocked prerequisite's stop bar).
  for (let i = 0; i < 24; i++) {
    await new Promise(r => setTimeout(r, 100)); // recording cadence, not a readiness wait
    await shot('page', `map-${String(i).padStart(2, '0')}`);
  }
  await click('page', '[data-testid="map-help-trigger"]');
  await wait('page', `d.querySelector('[data-testid="map-help"]').open`);
  await shot('page', 'board-help');
  await click('page', '[data-testid="map-help-trigger"]');
  await click('page', '[data-testid="map-card-task-b"]');
  await wait('page', `d.querySelector('[data-testid="map-inspector"]').dataset.selected==='task-b'`);
  await shot('page', 'board-selected');
  await click('page', '[data-testid="search-query"] input');
  await c.send('Input.insertText', { text: 'pages' });
  await guest('page', `w.__searchAnnouncements=[];new w.MutationObserver(records=>{const n=d.querySelector('[data-testid="search-announcer"]');if(n?.textContent&&records.some(r=>r.target===n||n.contains(r.target)))w.__searchAnnouncements.push(n.textContent)}).observe(d.body,{subtree:true,childList:true,characterData:true});return true`);
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait('page', `!!d.querySelector('[data-testid="search-results"]')`);
  await wait('page', `!!d.querySelector('button.ap-hit-task[data-testid^="search-task-"]')`);
  for (const [language, expected] of [
    ['en', 'Found 1 plan, 1 matching task.'],
    ['ru', 'Найдено планов: 1, подходящих задач: 1.'],
    ['zh-CN', '找到 1 个计划和 1 个匹配任务。'],
  ]) {
    await evaluate(`qa.setLocale(${js(language)})`);
    await wait('page', `d.querySelector('[data-testid="search-counts"]')?.textContent===${js(expected)}&&d.querySelector('[data-testid="search-announcer"]')?.textContent===${js(expected)}`);
    // The persistent live region is outside the rendered root; innerText includes clipped
    // screen-reader-only text, so count visual occurrences inside the root separately.
    const state = await guest('page', `return {visible:d.querySelector('[data-testid="progress-root"]').innerText,count:d.querySelector('[data-testid="search-counts"]').textContent,status:d.querySelector('[data-testid="search-status"]').textContent,qualification:d.querySelector('[data-testid="search-coverage"]').textContent,paging:!!d.querySelector('[data-testid="search-prev"],[data-testid="search-next"]'),announcements:w.__searchAnnouncements.filter(t=>t===${js(expected)}).length}`);
    if (state.visible.split(expected).length !== 2 || state.status || state.qualification || state.paging || state.announcements !== 1) throw new Error('Search should state its result once: ' + JSON.stringify(state));
    const bad = internalCopy(state.visible);
    if (bad.length) throw new Error(`${language}: internal Search copy ${bad.join(', ')}`);
  }
  await evaluate(`qa.setLocale('en')`);
  await wait('page', `d.documentElement.lang==='en'&&d.querySelector('[data-testid="search-counts"]')?.textContent==='Found 1 plan, 1 matching task.'`);
  await click('page', 'button.ap-hit-task[data-testid^="search-task-"]');
  // Search's established reveal opens ancestor folds and focuses the canonical List row;
  // it deliberately does not expand the task's own details (task-rows.ts revealTask).
  await wait('page', `d.activeElement?.dataset.testid==='item-task-b'`);
  await shot('page', 'board-search');
  await evaluate(`qa.session=null;qa.ready()`);
  await show('panel', 390, 500);
  await wait('panel', `!!d.querySelector('[data-testid="unscoped-state"]')`);
  await shot('panel', 'no-session');
  // ---- OpenSpec: the same synthetic plan on a service that advertises OpenSpec reading. The worktree is a copy of the
  // fixture corpus's `basic` root, read through the recording stand-in command; one plan is reported against its change.
  await shell.stop(); shell = undefined;
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'doc-openspec-')));
  openspecFixture = phoneFixture(true);
  const f = openspecFixture;
  const studio = copyRoot('basic', join(scratch, 'roots'), [], 'studio-site');
  const standin = installStandin({ prefix: join(scratch, 'prefix'), record: join(scratch, 'record.jsonl'), release: testedReleases().at(-1)!, roots: { [studio.realRoot]: 'basic' } });
  const env = disposableEnv(join(scratch, 'env'), [standin.searchDir, dirname(process.execPath)]);
  const reader = createConfinedReader();
  openspecCommand = createCommandRunner({ runFolders: createRunFolders({ environment: { platform: 'posix', xdgStateHome: env.XDG_STATE_HOME, home: env.HOME, protectedFolders: [] } }), env, reader });
  const recorded = join(studio.realRoot, 'openspec', 'changes', 'add-export', 'tasks.md');
  f.store.apply({ op: 'start', plan: 'P-export', oid: 'doc-export-0', rev: 0, title: 'Export the reports', source: recorded, items: [
    { id: 'a', title: 'Add the export command', kind: 'task', status: 'done' },
    { id: 'b', title: 'Write the output file', kind: 'task', status: 'working' },
    { id: 'c', title: 'Report errors', kind: 'task', status: 'pending' },
  ] } as never, { ...f.actor, directory: studio.realRoot }, { state: 'captured', path: recorded, canonicalPath: recorded, text: 'plan', hash: digest('plan'), checkedAt: '2026-01-01T00:00:00.000Z' });
  // The studio plan is reported last, so it stays the current plan of the rail and the board.
  // It has a document, so every report brings its reading.
  const text = '# Example plan\n\n- [x] First step\n- [ ] Second step\n';
  f.apply({ op: 'change', changes: [{ id: 'task-b', status: 'working' }] }, f.child, undefined, { state: 'captured', path: '/fixture/plan.md', canonicalPath: '/fixture/plan.md', text, hash: digest(text), checkedAt: new Date().toISOString() });
  openspecService = createProgressServer(f.store, 'fixture-only', undefined, undefined, undefined, undefined, { reader, files: createFileRoute(), command: openspecCommand, evidence: createEvidenceLookup({ store: () => f.store }) });
  openspecService.listen(0, '127.0.0.1'); await once(openspecService, 'listening');
  const base = `http://127.0.0.1:${(openspecService.address() as { port: number }).port}`;
  openspecShell = await startLanguageFixture({ service: async (q) => {
    if (q.path === '/v1/extension-update' || q.path === '/v1/setup') return { status: 404, body: '{"error":"not-found"}' };
    const url = new URL(q.path, base);
    if (q.query) url.search = new URLSearchParams(q.query).toString();
    const r = await fetch(url, { method: q.method, body: q.method === 'GET' ? undefined : q.body, headers: { authorization: 'Bearer fixture-only', 'content-type': 'application/json' }, signal: AbortSignal.timeout(60_000) });
    return { status: r.status, body: await r.text() };
  } });
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const workspace = { projects: [{ id: 'studio', name: 'Studio site', directory: studio.realRoot }], worktrees: {} };
  const PRIVATE = [scratch, tmpdir(), studio.realRoot];
  const LITERALS = ['openspec', 'OpenSpec', 'tasks.md', 'proposal.md', 'design.md', 'Studio site', 'Export the reports', 'Refresh the studio website',
    'add-export', 'trim-notes', 'outline-only', '2026-01-10-retire-old-format', '2026-01-05-fix-typo'];
  for (const change of ['add-export', 'trim-notes', 'archive/2026-01-10-retire-old-format', 'archive/2026-01-05-fix-typo']) {
    for (const line of readFileSync(join(studio.root, 'openspec', 'changes', change, 'tasks.md'), 'utf8').split('\n')) {
      const m = line.match(/^\s*- \[[ xX]\] (?:\d+(?:\.\d+)* )?(.*)$/);
      if (m) LITERALS.push(m[1]); else if (line.startsWith('## ')) LITERALS.push(line.slice(3));
    }
  }
  /** One surface at an exact size; the language fixture's own show helper fixes the frame's height. */
  const place = async (surface: string, width: number, height: number) => {
    await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await evaluate(`qa.show(${js(surface)},${width});frame(${js(surface)}).style.height=${js(height + 'px')}`);
    await wait(surface, `w.innerWidth===${width}&&w.innerHeight===${height}`);
  };
  /** Nothing private is painted or named, and the extension's own words in `region` are plain (the corpus's names are literals). */
  const guard = async (surface: string, region: string, what: string) => {
    const seen = await guest<{ text: string; names: string; words: string }>(surface, `const root=d.querySelector(${js(region)})||d.body,skip=[...root.querySelectorAll('[data-testid="openspec-document-body"]')],parts=[],walk=d.createTreeWalker(root,4);
      for(let t=walk.nextNode();t;t=walk.nextNode())if(!skip.some(s=>s.contains(t)))parts.push(t.textContent);
      return {text:d.body.innerText,names:[...d.querySelectorAll('[title],[aria-label],[aria-description]')].map(n=>[n.title,n.getAttribute('aria-label'),n.getAttribute('aria-description')].join(' ')).join(' '),words:parts.join(' ')}`);
    if (PRIVATE.some(path => (seen.text + seen.names).includes(path))) throw new Error(`${what}: a private folder is shown`);
    const bad = internalCopy(seen.words, LITERALS);
    if (bad.length) {
      writeFileSync(join(artifacts, 'copy-failure.json'), JSON.stringify({ what, bad, words: seen.words }, null, 2));
      throw new Error(`${what}: internal copy ${bad.join(', ')}`);
    }
  };
  /** A capture whose state must still hold afterwards (a menu closes when focus leaves it); `crop` keeps the frame's top left. */
  const keep = async (surface: string, file: string, holds: string, region: string, crop?: { width: number; height: number }) => {
    await guard(surface, region, file);
    if (!await guest(surface, `return ${noDraft}`)) throw new Error(`${file}: a draft was asked for`);
    if (crop) {
      await guest(surface, 'w.scrollTo(0,0);return d.fonts.ready');
      const o = await guest<{ x: number; y: number }>(surface, 'const r=w.frameElement.getBoundingClientRect();return {x:r.x,y:r.y}');
      const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: o.x, y: o.y, ...crop, scale: 1 }, captureBeyondViewport: true });
      writeFileSync(join(artifacts, file + '.png'), Buffer.from(png.data, 'base64'));
    } else await shot(surface, file);
    await wait(surface, holds);
  };
  const hook = (id: string) => `[data-testid="${id}"]`;
  const has = (id: string) => `!!d.querySelector(${js(hook(id))})`;
  /** A press that lands while the frame repaints can be lost, so it is repeated until its effect shows. */
  const press = async (surface: string, selector: string, until: string) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      await click(surface, selector);
      if (await guest(surface, `return (async()=>{const end=performance.now()+2500;while(performance.now()<end){if(${until})return true;await new Promise(r=>setTimeout(r,25))}return false})()`)) return;
    }
    throw new Error(`${selector} did not respond`);
  };
  const stageRead = `${has('tool-plans-row')}&&!d.querySelector('[data-testid="tool-plans-refresh"][aria-busy="true"]')`;
  const changeRead = (name: string) => `(d.querySelector(${js(hook('openspec-change-name'))})?.innerText||'').startsWith(${js(name)})&&!${has('openspec-change-loading')}&&${has('openspec-drafts-change')}`;
  // No draft was asked for: a press that lands on Apply or Archive while the header settles would add one.
  const noDraft = `!d.querySelector('[data-testid="openspec-draft-result"]:not([data-state="none"])')`;
  /** The change header paints in steps (the drafts row follows the read), so a press waits until its layout holds still. */
  const still = (surface: string) => guest(surface, `return (async()=>{let last='',same=0;const end=performance.now()+5000;while(performance.now()<end&&same<10){const r=d.querySelector('[data-testid="plan-view-map"]')?.getBoundingClientRect(),now=r?r.top+','+r.left:'';same=now&&now===last?same+1:0;last=now;await new Promise(q=>requestAnimationFrame(q))}return same>=10})()`);
  const openRow = async (surface: string, name: string) => {
    await press(surface, `[data-testid="tool-plans-row"][aria-label^=${js(name)}]`, changeRead(name));
    if (!await still(surface)) throw new Error(`${name}: the change header did not settle`);
  };
  const view = async (surface: string, name: string) => {
    const shown = `!!d.querySelector(${js(`${hook(`plan-view-${name}`)} button[aria-pressed="true"]`)})&&${has(`openspec-${name}`)}`;
    if (!await guest(surface, `return ${shown}`)) await press(surface, `${hook(`plan-view-${name}`)} button`, shown);
    await wait(surface, noDraft);
  };

  await c.send('Page.navigate', { url: `http://127.0.0.1:${openspecShell.port}/` });
  await evaluate(`(async()=>{while(!window.qa||!frame('panel')||!frame('page'))await new Promise(r=>requestAnimationFrame(r));
    document.querySelector('#outside').hidden=true;document.querySelectorAll('section').forEach(n=>n.style.margin='0');document.body.style.background='#191b20';
    const W=${js(workspace)};
    qa.workspace=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects:W.projects}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:'ready',worktrees:W.worktrees[q.projectId]||[]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:[{directory:${js(studio.realRoot)},state:'ready'}],sessions:[]};
    qa.knowledge=projectId=>({kind:'knowledge',projectId,state:'ready',plansTotal:0,todosTotal:0,complete:true,plans:[],todos:[]});
    qa.context('M');qa.dark();qa.ready(undefined,{locale:'en',directory:${js(studio.realRoot)}});return true})()`);

  // Rail: More with Project plans after Sessions, then a change's List with the agents' lines.
  await place('panel', 390, 844);
  await wait('panel', `${has('more-trigger')}&&!!d.querySelector('[data-testid="map-card-task-b"]')`);
  await press('panel', hook('more-trigger'), has('more-tool-plans'));
  await keep('panel', 'rail-more', has('more-tool-plans'), hook('more-popup'), { width: 390, height: 520 });
  await press('panel', hook('more-tool-plans'), has('tool-plans-list'));
  await wait('panel', stageRead);
  await openRow('panel', 'add-export');
  await view('panel', 'list');
  await wait('panel', `d.querySelectorAll('[data-testid="openspec-agent-line"]').length>=2`);
  await keep('panel', 'rail-openspec-list', has('openspec-list'), hook('surface-panel-tool-plans'), { width: 390, height: 520 });

  // Board: the switch above the plans and the Plans menu with OpenChamber's own plans, which a host that offers them adds; then the list beside an open change's Map.
  await place('page', 1280, 900);
  await wait('page', `${has('plans-trigger')}&&!!d.querySelector('[data-testid="map-card-task-b"]')`);
  await press('page', hook('plans-trigger'), has('board-project-plans'));
  await keep('page', 'board-plans-menu', has('board-project-plans'), '.ap-plan-list .ap-more-popup:not([hidden])', { width: 640, height: 360 });
  await press('page', hook('plans-trigger'), `!${has('board-project-plans')}||d.querySelector('.ap-plan-list .ap-more-popup').hidden`);
  await press('page', `${hook('plans-switch-tool-plans')} button`, has('tool-plans-list'));
  await wait('page', stageRead);
  await openRow('page', 'add-export');
  await view('page', 'map');
  await wait('page', `!!d.querySelector('.ap-map-card[data-card="part"]')&&${stageRead}`);
  await keep('page', 'board-openspec-map', has('openspec-map'), '.ap-tool-plans-board', { width: 1280, height: 900 });
  await guard('page', hook('openspec-change'), 'board-openspec-map change');

  if (c.errors.length) throw new Error('Documentation guest runtime error');
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ passed: true, dark: true, guests: 'built', synthetic: true, nativeHostProof: false }) + '\n');
} finally {
  await browser?.stop(); await shell?.stop(); await openspecShell?.stop();
  await openspecCommand?.shutdown(); openspecService?.close(); openspecService?.closeAllConnections();
  openspecFixture?.cleanup();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
}
