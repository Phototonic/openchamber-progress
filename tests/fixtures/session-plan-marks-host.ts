/** Focused rendered mark verification; reuse the ordinary managed browser/CDP driver. */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { findPackageJSON } from 'node:module';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OpenCode } from '@opencode/client';
import { expectedHost, expectedOpenCode, hostSelection } from '../../scripts/host-releases.ts';
import { managedBrowser } from '../browser/managed-companion-qa.ts';
import { javascriptLiteral as literal } from '../../shared/javascript-literal.ts';
import type { Actor } from '../../shared/progress.ts';
import { Store } from '../../shared/store.ts';
import { createFixtureBinding, isolatedEnvironment } from './managed.ts';
import { nativeOpenCode } from './native-opencode.ts';
import { requireRuntimeVersion } from './runtime-version.ts';

const moduleFile = process.env.AGENT_PROGRESS_HOST_MODULE;
const binary = process.env.OPENCODE_BINARY;
const chromium = process.env.CHROMIUM;
assert.ok(moduleFile && binary && chromium && process.argv[2], 'source the isolated kit environment and supply an artifact directory');
assert.ok([moduleFile, binary, chromium].every(p => path.isAbsolute(p) && fs.statSync(p).isFile()));
const output = path.resolve(process.argv[2]);
const serverEntry = path.resolve(path.dirname(moduleFile), '../../index.js');
const hostManifest = findPackageJSON(pathToFileURL(moduleFile).href, import.meta.url);
assert.ok(hostManifest);
assert.equal(JSON.parse(fs.readFileSync(hostManifest, 'utf8')).version, expectedHost());
fs.mkdirSync(output, { recursive: true });
const write = (key: string, value: unknown) => fs.writeFileSync(path.join(output, `${key}.json`), JSON.stringify(value, null, 2) + '\n');
const id = 'agent-progress-probe';
const origin = 'https://sidebar-marks-fixture.example/progress.git';
const entries = ['package.json', 'build/service/main.js', 'build/setup/main.js', 'build/companion/index.js',
  'build/companion/package.json', 'build/companion/SKILL.md',
  ...['background', 'ui/panel', 'ui/status', 'ui/page'].flatMap(dir => [`${dir}/index.html`, `${dir}/main.js`])];
function git(repo: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  const run = spawnSync('/usr/bin/git', ['-c', 'core.hooksPath=/dev/null', '-c', 'credential.helper=',
    '-c', 'user.name=Package Fixture', '-c', 'user.email=package-fixture@example.invalid', ...args],
  { cwd: repo, env, timeout: 15_000 });
  assert.equal(run.status, 0, `fixture Git ${args[0]}`);
}

if (process.argv[3] !== '--worker') {
  const root = fs.mkdtempSync('/tmp/opencode/sidebar-marks-host-');
  let child: ReturnType<typeof spawn> | undefined;
  let succeeded = false;
  try {
    const env = isolatedEnvironment(root);
    assert.ok(!fs.existsSync('/etc/opencode'), 'system configuration disallows fixture');
    for (let d = path.dirname(root); ; d = path.dirname(d)) {
      for (const f of ['opencode.json', 'opencode.jsonc', '.opencode', 'AGENTS.md', 'CLAUDE.md'])
        assert.ok(!fs.existsSync(path.join(d, f)), 'ancestor configuration disallows fixture');
      if (d === path.dirname(d)) break;
    }
    for (const [label, baseline] of [['baseline', true], ['candidate', false]] as const) {
      for (const file of entries) {
        const name = path.join(root, label, file);
        fs.mkdirSync(path.dirname(name), { recursive: true });
        if (!baseline) fs.copyFileSync(file, name);
        else {
          const r = spawnSync('/usr/bin/git', ['show', `v1.8.0:${file}`], { env, maxBuffer: 20_000_000, timeout: 10_000 });
          assert.equal(r.status, 0, `release entry ${file}`);
          fs.writeFileSync(name, r.stdout);
        }
      }
      if (!baseline) {
        // Disambiguate the candidate in the real permission dialog without
        // changing the source version or modifying the built service bytes.
        const file = `${root}/${label}/package.json`;
        const m = JSON.parse(fs.readFileSync(file, 'utf8'));
        m.version = '1.9.0';
        fs.writeFileSync(file, JSON.stringify(m));
      }
    }
    const repo = `${root}/baseline`;
    git(repo, ['init', '--initial-branch=main'], env);
    git(repo, ['add', '.'], env);
    git(repo, ['commit', '-m', 'Released package'], env);
    const observer = `${root}/config/opencode/plugins/managed-fixture`;
    fs.mkdirSync(observer, { recursive: true, mode: 0o700 });
    const built = spawnSync('bun', ['build', 'tests/fixtures/managed-companion-observer.ts', '--target=node',
      '--format=esm', `--outfile=${observer}/index.js`], { env, timeout: 30_000 });
    assert.equal(built.status, 0, 'build the existing credential-free scripted provider');
    fs.writeFileSync(`${observer}/package.json`, JSON.stringify({ name: 'synthetic-managed-observer', type: 'module', exports: { '.': './index.js' } }));
    fs.writeFileSync(`${root}/sdk.mjs`, 'export function createManagedFixture(){return {}}\n');
    fs.writeFileSync(`${root}/events.jsonl`, '');
    // Only the isolated namespace can use this mapping. All subprocess
    // transports are disabled except local file and the logical origin never
    // leaves the namespace. The actual host install/update paths still run.
    const wrapper = `${root}/fixture-git.cjs`;
    fs.writeFileSync(wrapper, `#!${process.execPath}
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const root=${literal(root)}, origin=${literal(origin)}, repo=${literal(`file://${repo}`)};
const args=process.argv.slice(2); let i=0;
while(args[i]==='-c'||args[i]==='--git-dir'){
  if(args[i]==='--git-dir')assert.ok(args[i+1].startsWith(root+'/'));
  i+=2;
}
const cmd=args[i]; assert.ok(['clone','init','remote','fetch','ls-tree','cat-file'].includes(cmd));
if(cmd==='clone'){
  assert.ok(args.includes('http.followRedirects=false'));
  const next=args.indexOf('--')+1;
  assert.equal(args[next],origin); assert.ok(args[next+1].startsWith(root+'/'));
  args[next]=repo;
}else if(cmd==='remote'){
  assert.equal(args[i+1],'add'); assert.equal(args.at(-1),origin); args[args.length-1]=repo;
}
const child=spawnSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-c','credential.helper=',...args],{
  env:{...process.env,GIT_ALLOW_PROTOCOL:'file',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
    GIT_TERMINAL_PROMPT:'0',GIT_ASKPASS:'/bin/false'},stdio:'inherit'});
process.exit(child.status??1);
`, { mode: 0o700 });
    fs.mkdirSync(`${root}/project`);
    for (const dir of [`${root}/home/.config/openchamber`, `${root}/config/openchamber`]) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${dir}/settings.json`, JSON.stringify({ projects: [{ id: 'fixture-marks', path: `${root}/project`,
        label: 'Synthetic project', addedAt: 1, lastOpenedAt: 1 }], activeProjectId: 'fixture-marks' }));
    }
    const log = fs.openSync(`${root}/worker.log`, 'w');
    try {
      child = spawn('/usr/bin/unshare', ['-Urn', '/bin/sh', '-ec',
        '/usr/sbin/ip link set lo up; test -z "$(/usr/sbin/ip route show default)"; exec "$@"', 'marks-fixture',
        process.execPath, '--experimental-strip-types', fileURLToPath(import.meta.url), output, '--worker', root,
        fs.readlinkSync('/proc/self/ns/net')], { detached: true, stdio: ['ignore', log, log],
        env: { ...env, ...hostSelection(), AGENT_PROGRESS_HOST_MODULE: moduleFile, OPENCODE_BINARY: binary, CHROMIUM: chromium,
          OPENCHAMBER_RELAY_HOST: 'off', OPENCHAMBER_GIT_BINARY: wrapper, MANAGED_FIXTURE_ROOT: root,
          GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file' } });
    } finally { fs.closeSync(log); }
    const timer = setTimeout(() => process.kill(-child!.pid!, 'SIGKILL'), 220_000);
    try {
      const [code, signal] = await once(child, 'exit');
      assert.equal(code, 0, `fixture failed${signal ? ` (${signal})` : ''}; see fixed-stage results`);
      succeeded = true;
    } finally { clearTimeout(timer); }
  } finally {
    if (child?.pid) try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e; }
    const pids: number[] = fs.existsSync(`${root}/owned.json`) ? JSON.parse(fs.readFileSync(`${root}/owned.json`, 'utf8')) : [];
    for (const pid of pids) if (fs.existsSync(`/proc/${pid}/environ`)) {
      const items = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
      if (items.length === 1 && !items[0]) continue; // Already exited.
      assert.ok(items.includes(`HOME=${root}/home`), 'refuse uncertain process identity');
      try { process.kill(pid, 'SIGKILL'); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e; }
    }
    const remaining = () => pids.filter(pid => fs.existsSync(`/proc/${pid}/environ`) &&
      fs.readFileSync(`/proc/${pid}/environ`).byteLength > 0);
    for (const end = Date.now() + 3_000; remaining().length && Date.now() < end;) await new Promise(r => setTimeout(r, 25));
    const owned = remaining().length;
    // Keep raw logs out of evidence. On failure only, the caller already has
    // the sanitized phase/result document.
    fs.rmSync(root, { recursive: true, force: true });
    write('cleanup', { succeeded, ownedProcessesRemaining: owned, isolatedProfileRemoved: true, liveProfileUsed: false });
    assert.equal(owned, 0);
  }
} else {
  const root = process.argv[4]!;
  assert.equal(process.env.HOME, `${root}/home`);
  assert.notEqual(fs.readlinkSync('/proc/self/ns/net'), process.argv[5]);
  assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
  assert.equal(requireRuntimeVersion('opencode', spawnSync(binary, ['--version'], { encoding: 'utf8', timeout: 15_000 }).stdout), expectedOpenCode());
  const { binding } = createFixtureBinding(root);
  const store = new Store(binding.database);
  let host: any, browser: Awaited<ReturnType<typeof managedBrowser>> | undefined;
  let blockedCrop = false;
  type HostObservation = { observed: boolean | null; evidence: string; hitTest?: string; input?: 'pointer' | 'enter' };
  const result: { pass: boolean; host: string; stage: string; checks: string[]; screenshots?: string[];
    hostLimitations: Record<'pointerHoverTooltip' | 'markActivation', HostObservation> } = {
    pass: false, host: expectedHost(), stage: 'start', checks: [],
    hostLimitations: {
      pointerHoverTooltip: { observed: null, evidence: 'results.json' },
      markActivation: { observed: null, evidence: 'results.json' },
    },
  };
  const check = (name: string, condition: unknown) => { assert.ok(condition, name); result.checks.push(name); };
  const owned: number[] = [];
  const remember = (pid: number) => {
    assert.ok(Number.isSafeInteger(pid) && pid > 1);
    if (!owned.includes(pid)) owned.push(pid);
    fs.writeFileSync(`${root}/owned.json`, JSON.stringify(owned));
  };
  try {
    const { startWebUiServer } = await import(pathToFileURL(serverEntry).href);
    host = await startWebUiServer({ port: 0, host: '127.0.0.1', apiOnly: false, attachSignals: false });
    for (const end = Date.now() + 90_000; !host.isReady();) {
      assert.ok(Date.now() < end, 'owned host ready');
      await new Promise(r => setTimeout(r, 50));
    }
    const info = nativeOpenCode(host, binary, process.env.HOME!);
    remember(info.pid);
    const password = info.env.OPENCODE_PASSWORD || info.env.OPENCODE_SERVER_PASSWORD;
    assert.ok(password);
    const client = OpenCode.make({ baseUrl: `http://127.0.0.1:${info.port}`,
      headers: { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` } });
    check('no-provider-credentials', (await client.credential.list()).length === 0);
    const location = { directory: `${root}/project` }, url = `http://127.0.0.1:${host.getPort()}`;
    const api = async (route: string, init?: RequestInit) => {
      const response = await fetch(url + route, { signal: AbortSignal.timeout(12_000), ...init });
      assert.ok(response.ok, `${route} responded ${response.status}`);
      return response.json();
    };
    const post = (route: string, body: object) => api(route, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body) });
    const row = async () => (await api('/api/guests')).guests.find((g: any) => g.id === id);
    const hostMarks = async () => (await api('/api/guests/marks')).marks.filter((m: any) => m.guestId === id);
    result.stage = 'approval';
    await post('/api/guests', { url: origin });
    browser = await managedBrowser({ chromium, root, artifacts: output, url });
    const { click, evaluate, text, wait, send, key, guestContext } = browser.nativeControls;
    const settledPermissionDialog = async (open: boolean) => {
      await wait(() => evaluate(`(()=>{
        const button=[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Allow and enable');
        const dialog=button?.closest('[role="dialog"]');
        if(!${open})return !dialog||!dialog.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
        if(!dialog||!dialog.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return false;
        return !dialog.getAnimations({subtree:true}).some(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime));
      })()`), Boolean, `permission dialog ${open ? 'visible and settled' : 'closed'}`);
    };
    const openReview = async () => {
      if (!await evaluate(`!!(${text('Close settings')})`)) await click(text('Settings'));
      if (!await evaluate('document.body.innerText.includes("Add extension")')) await click(text('Extensions'));
      if (!await evaluate(`!!(${text('Review permissions')})`)) await click(`[...document.querySelectorAll('button')]
        .find(e=>e.checkVisibility()&&e.innerText.includes('Agent progress')&&/v[0-9]/.test(e.innerText))`);
      await click(text('Review permissions'));
      await settledPermissionDialog(true);
    };
    await openReview();
    await click(text('Allow and enable'));
    await settledPermissionDialog(false);
    const previous = await wait(row, r => r?.capabilities?.granted.length === 3, 'old release approved');
    assert.deepEqual([...previous.capabilities.granted].sort(), ['opencodePlugin', 'service', 'sessions']);
    await key('Escape');
    for (const entry of entries) fs.copyFileSync(`${root}/candidate/${entry}`, `${root}/baseline/${entry}`);
    git(`${root}/baseline`, ['add', '.']);
    git(`${root}/baseline`, ['commit', '-m', 'Candidate package']);
    await post(`/api/guests/${id}/update`, {});
    const pending = await wait(row, r => r?.version === '1.9.0', 'real host Git replacement');
    // The released service could start no other program. The candidate's may, so the host asks about the service again.
    assert.deepEqual([...pending.capabilities.granted].sort(), ['opencodePlugin', 'sessions']);
    assert.deepEqual([...pending.capabilities.requested].sort(), ['knowledge', 'marks', ...[...previous.capabilities.granted].sort(), 'workflows']);
    check('old-grants-do-not-authorize-marks', (await hostMarks()).length === 0);
    await openReview();
    await wait(() => evaluate<string>('document.body.innerText'), s => s.includes('Show marks in the sidebar'), 'new permission disclosure');
    await browser.shot('permission-review');
    await click(text('Not now'));
    await settledPermissionDialog(false);
    check('defer-keeps-new-files-unapproved', (await row()).version === '1.9.0' && !(await row()).capabilities.granted.includes('marks'));
    await browser.shot('permission-deferred');
    await openReview();
    await click(text('Allow and enable'));
    await settledPermissionDialog(false);
    const approved = await wait(row, r => r?.capabilities?.granted.includes('marks'), 'accepted marks grant');
    check('one-release-approval', approved.capabilities.granted.length === pending.capabilities.requested.length);
    await browser.shot('permission-accepted');
    await key('Escape');
    write('approval', { path: 'actual release Git package to candidate via native update with loopback-only fixture mapping', old: previous.capabilities,
      beforeReview: pending.capabilities, after: approved.capabilities, deferredRetainedCandidate: true });

    result.stage = 'seed';
    await wait(() => client.plugin.list({ location } as any, { signal: AbortSignal.timeout(3_000) }),
      result => result.data.some(p => p.id === 'managed-fixture-observer' && p.state.status === 'active'), 'local scripted provider ready');
    const sessions: Record<string, string> = {};
    for (const title of ['Decision plans', 'Blocked plan', 'Ordinary plan', 'No plan']) {
      const session = await client.session.create({ location, title, agent: 'build',
        model: { providerID: 'managed-fixture', id: 'script' } }, { signal: AbortSignal.timeout(10_000) });
      sessions[title] = session.id;
    }
    const actor = (title: string): Actor => ({ sourceId: binding.source.id, sessionId: sessions[title]!, directory: location.directory,
      projectId: 'fixture-marks', parentId: null, ancestry: [], verifiedSource: true, agent: 'build' });
    const report = (title: string, plan: string, op: Record<string, unknown>) => {
      const rev = store.get(binding.source.id, plan)?.revision ?? 0;
      return store.apply({ plan, rev, oid: `${plan}-${rev}`, ...op }, actor(title));
    };
    const start = (title: string, plan: string, status: string, category?: string) => report(title, plan,
      { op: 'start', title: `${title}: ${plan}`, items: [{ id: 'task', title: 'Synthetic task', kind: 'task', status,
        ...(category ? { blocker: { category, reason: 'Synthetic reason' } } : {}) }] });
    start('Decision plans', 'decision', 'blocked', 'decision');
    start('Decision plans', 'fallback-blocked', 'blocked', 'external');
    start('Decision plans', 'fallback-ordinary', 'working');
    start('Blocked plan', 'blocked', 'blocked', 'external');
    start('Ordinary plan', 'ordinary', 'working');
    const wake = async () => {
      const reply = await api(`/api/guests/${id}/service/request`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method: 'GET', path: '/health' }) });
      // The normal health request wakes the process but neither admits a
      // Store nor computes a projection. Marks must rebuild independently.
      assert.equal(reply.status, 200, `ordinary approved service wake (upstream ${reply.status})`);
    };
    const { stopGuestService, readServicePid } = await import(pathToFileURL(path.join(path.dirname(moduleFile), 'service.js')).href);
    await wake();
    const pid = readServicePid(id);
    assert.ok(pid); remember(pid);
    const rowBox = (title: string) => `[...document.querySelectorAll('[data-session-row-box]')]
      .find(e=>[...e.querySelectorAll('[data-session-row-main]')].some(n=>n.innerText.includes(${literal(title)})))`;
    const selector = `button[type="button"][data-guest-mark="${id}"]`;
    const mark = (title: string, css = selector) => `(${rowBox(title)})?.querySelector(${literal(css)})`;
    const infoOf = (title: string) => evaluate<{ icon: string | null; label: string | null; w: number; scale: number } | null>(
      `(()=>{const e=${mark(title)},s=e?.querySelector('svg');return e?.checkVisibility()&&s ? {
        icon:s.querySelector('use')?.getAttribute('href')??s.getAttribute('data-icon'),label:e.getAttribute('aria-label'),
        w:s.getBoundingClientRect().width,scale:devicePixelRatio}:null})()`);
    const seen = async (title: string, state: string) => wait(() => infoOf(title), m => !!m?.label?.includes(state), `native mark: ${title} / ${state}`);
    const hit = (title: string) => evaluate<{ point: { x: number; y: number } | null; target: string; chain: string[] }>(`(()=>{
      const e=${mark(title)},r=e?.getBoundingClientRect();if(!r)return {point:null,target:'missing',chain:[]};
      const chain=node=>{const out=[];for(let i=0;node&&i<4;i++,node=node.parentElement)
        out.push(node.tagName+':'+(node.getAttribute('data-slot')??'')+':'+(node.getAttribute('class')??'').slice(0,160));return out};
      for(const dx of [.5,.25,.75])for(const dy of [.5,.25,.75]){
        const x=r.x+r.width*dx,y=r.y+r.height*dy,h=document.elementFromPoint(x,y);
        if(e.contains(h))return {point:{x,y},target:getComputedStyle(e).pointerEvents,chain:chain(h)};
      }
      return {point:null,target:getComputedStyle(e).pointerEvents,chain:chain(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
    })()`);
    const tooltip = (copy: string) => evaluate<boolean>(`Array.from(document.querySelectorAll('[role="tooltip"],[data-slot="tooltip-content"]'))
      .some(e=>e.checkVisibility()&&e.textContent.includes(${literal(copy)}))`);
    const focusMark = (title: string) => evaluate(`(()=>{
      const e=${mark(title)};e?.focus();return document.activeElement===e
    })()`);
    result.stage = 'render-desktop';
    await browser.reloadChat();
    await wait(() => evaluate(`!!(${rowBox('Decision plans')})`), Boolean, 'real session row rendered');
    const inventory = await wait(() => evaluate<Array<{ tag: string; type: string | null; role: string | null }>>(
      `Array.from(document.querySelectorAll('[data-guest-mark="${id}"]'), e=>({tag:e.tagName,type:e.getAttribute('type'),role:e.getAttribute('role')}))`),
    v => v.length === 3, 'discover native mark elements before asserting selectors');
    check('real-desktop-button-selector', inventory.every(e => e.tag === 'BUTTON' && e.type === 'button'));
    const decision = await seen('Decision plans', 'Plan reported waiting for you');
    const blocked = await seen('Blocked plan', 'Plan reported blocked');
    const ordinary = await seen('Ordinary plan', 'Plan reported in progress');
    check('three-states-and-no-plan-no-mark', (await hostMarks()).length === 3 &&
      await evaluate(`!!(${rowBox('No plan')})&&!(${mark('No plan')})`));
    await browser.shot('marks-shown');
    check('blocked-native-12px-at-1x', blocked?.w === 12 && blocked.scale === 1 && blocked.icon?.includes('pause'));
    result.stage = 'blocked-row-time';
    const hold = `${root}/hold-children`;
    fs.writeFileSync(`${root}/jobs.json`, '{}'); // Existing observer's bounded local-stream barrier.
    fs.writeFileSync(hold, '');
    const turn = client.session.prompt({ sessionID: sessions['Blocked plan']!,
      text: 'Run the local scripted fixture.' }, { signal: AbortSignal.timeout(22_000) });
    void turn.catch(() => {}); // The fixture still releases the stream on an assertion failure.
    try {
      const blockedRow = await wait(() => evaluate<{ x: number; y: number; width: number; height: number } | null>(
        `(()=>{const row=${rowBox('Blocked plan')},r=row?.getBoundingClientRect();
          if(!r||!Array.from(row.querySelectorAll('.tabular-nums[aria-label]')).some(e=>e.checkVisibility())||!(${mark('Blocked plan')}))return null;
          return {x:Math.max(0,Math.floor(r.x)),y:Math.max(0,Math.floor(r.y)-2),width:Math.ceil(r.width),height:Math.ceil(r.height)+4}
        })()`), Boolean, 'real time text and blocked glyph coexist in one row', 12_000);
      assert.ok(blockedRow);
      const clip = await send('Page.captureScreenshot', { format: 'png', clip: { ...blockedRow, scale: 1 } });
      fs.writeFileSync(path.join(output, 'blocked-row-1x.png'), Buffer.from(clip.data, 'base64'));
      blockedCrop = true;
    } finally { fs.rmSync(hold, { force: true }); }
    await turn;
    await client.session.wait({ sessionID: sessions['Blocked plan']! }, { signal: AbortSignal.timeout(12_000) });
    check('blocked-row-time-at-1x', blockedCrop);
    const nativeEvents = fs.readFileSync(`${root}/events.jsonl`, 'utf8').trim().split('\n').map(line => JSON.parse(line).type);
    check('only-local-scripted-provider', nativeEvents.filter(event => event === 'outgoing').length === 1 &&
      !nativeEvents.includes('forbidden-http'));
    result.stage = 'keyboard-focus';
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', pointerType: 'mouse', x: 400, y: 320 });
    assert.ok(await focusMark('Decision plans'), 'native mark receives focus');
    await wait(() => tooltip('Plan reported waiting for you'), Boolean, 'native tooltip on keyboard focus');
    check('native-keyboard-focus-tooltip', true);
    await browser.shot('keyboard-focus-tooltip');
    await evaluate('document.activeElement?.blur()');
    if (await guestContext('panel')) {
      await click(`[...document.querySelectorAll('button[aria-label="Close panel"]')].findLast(e=>e.checkVisibility())`);
      await wait(() => guestContext('panel'), v => !v, 'panel closed before external writer commits');
    }
    if (await guestContext('status')) {
      await click(`document.querySelector('button[aria-label="Toggle work-status panel"]')`);
      await wait(() => guestContext('status'), v => !v, 'Work Status closed before lifecycle checks');
    }

    result.stage = 'replacement-removal';
    report('Decision plans', 'decision', { op: 'finish', outcome: 'finished', changes: [{ id: 'task', status: 'done' }] });
    await seen('Decision plans', 'Plan reported blocked');
    report('Decision plans', 'fallback-blocked', { op: 'finish', outcome: 'finished', changes: [{ id: 'task', status: 'done' }] });
    await seen('Decision plans', 'Plan reported in progress');
    report('Decision plans', 'fallback-ordinary', { op: 'finish', outcome: 'finished', changes: [{ id: 'task', status: 'done' }] });
    await wait(() => evaluate(`!!(${mark('Decision plans')})`), v => !v, 'final candidate closes and mark is removed');
    check('external-store-commits-replace-and-remove-with-panel-closed', (await hostMarks()).length === 2 && readServicePid(id) === pid);
    await browser.shot('resolved-removed');

    result.stage = 'stop-wake';
    await stopGuestService(id);
    await wait(hostMarks, marks => marks.length === 0, 'host drops stopped token marks');
    await wait(() => evaluate<number>(`document.querySelectorAll('[data-guest-mark="${id}"]').length`), n => n === 0, 'stopped marks removed in sidebar');
    await browser.shot('service-stopped-removed');
    report('Blocked plan', 'blocked', { op: 'finish', outcome: 'finished', changes: [{ id: 'task', status: 'done' }] });
    await wake();
    const woken = readServicePid(id); assert.ok(woken); remember(woken);
    check('fresh-service-process', woken !== pid);
    await seen('Ordinary plan', 'Plan reported in progress');
    check('wake-rebuilds-only-current-target', (await hostMarks()).length === 1 && !await evaluate(`!!(${mark('Blocked plan')})`));
    await browser.shot('woken-current-only');

    // These probes describe the compact host's interaction, not the guest's
    // publication contract. Run them after the desktop lifecycle checks.
    const observe = async (name: keyof typeof result.hostLimitations, probe: (evidence: HostObservation) => Promise<boolean>) => {
      const observation = result.hostLimitations[name];
      try { observation.observed = await probe(observation); } catch { /* Did not establish an outcome. */ }
      const { observed } = observation;
      const evidence = `${name}-${observed === null ? 'unavailable' : observed ? 'observed' : 'not-observed'}`;
      try { await browser!.shot(evidence); observation.evidence = `${evidence}.png`; }
      catch { /* Keep the explicit result even if screenshot capture failed. */ }
    };
    await observe('pointerHoverTooltip', async observation => {
      observation.input = 'pointer';
      await send('Page.bringToFront');
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', pointerType: 'mouse', x: 400, y: 320 });
      const hovered = await hit('Ordinary plan');
      write('hover-hit', hovered);
      observation.hitTest = 'hover-hit.json';
      if (!hovered.point) return false;
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', pointerType: 'mouse', ...hovered.point });
      return wait(() => tooltip('Plan reported in progress'), Boolean, 'native hover tooltip', 4_000).catch(() => false);
    });
    await observe('markActivation', async observation => {
      const target = await hit('Ordinary plan');
      write('activation-hit', target);
      observation.hitTest = 'activation-hit.json';
      observation.input = target.point ? 'pointer' : 'enter';
      if (target.point) await click(mark('Ordinary plan'));
      else {
        assert.ok(await focusMark('Ordinary plan'));
        const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
        await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...enter });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
      }
      return wait(() => browser!.guest('panel', 'document.body.innerText'), s => !!s?.includes('Ordinary plan'),
        'native mark opens Progress for the marked session', 5_000).then(() => true, () => false);
    });

    result.stage = 'render-mobile';
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 840, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    // Select the host's documented web surface rather than resizing the
    // already-mounted desktop frontend.
    await send('Page.navigate', { url: `${url}/?surface=mobile` });
    await click(text('Open sessions and projects'));
    const mobile = await wait(() => evaluate<{ tag: string; role: string; label: string } | null>(`(()=>{
      const e=document.querySelector('[data-guest-mark="${id}"]');
      let row=e;
      for(let i=0;row&&i<6;i++,row=row.parentElement) if(row.innerText?.includes('Ordinary plan')) break;
      return window.__OPENCHAMBER_SURFACE__==='mobile'&&e?.checkVisibility()&&row?.innerText?.includes('Ordinary plan') ?
        {tag:e.tagName,role:e.getAttribute('role'),label:e.getAttribute('aria-label')}:null;
    })()`), Boolean, 'native narrow sidebar mark');
    check('real-mobile-img-selector', mobile?.tag === 'SPAN' && mobile.role === 'img' && mobile.label.includes('Plan reported in progress'));
    await browser.shot('mobile-sidebar-mark');
    write('rendered', { decision, blocked, ordinary, inventory, mobile, consoleExceptions: browser.console().exceptions });
    result.stage = 'complete';
    result.pass = true;
  } catch (error) {
    result.stage += `:${error instanceof Error ? error.message.split('\n')[0]!.replaceAll(root, '<fixture>') : 'unknown'}`;
    if (browser) await browser.shot('failure').catch(() => {});
    throw error;
  } finally {
    result.screenshots = browser?.screenshots();
    if (blockedCrop) result.screenshots?.push('blocked-row-1x.png');
    write('results', result);
    store.close();
    await browser?.stop();
    await host?.stop();
  }
  // Like the other isolated host workers, do not wait for the published
  // host's module-level timers after the owned browser and host have stopped.
  // An assertion or teardown error still throws before this exit.
  process.exit(0);
}
