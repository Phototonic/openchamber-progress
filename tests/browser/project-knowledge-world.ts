// The page the two project-knowledge drivers share: reported plans in three projects from a disposable service, and a
// synthetic host with its own plans and to-dos for them. No profile or real host.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import type { BlockerItemInput, ItemInput } from '../../shared/progress.ts';
import { createProgressServer } from '../../service/server.ts';
import { productionFixture } from '../fixtures/production.ts';
import { S, setupRead } from './fixtures.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };

/** The studio site and its second checkout answer with the same entries under two project IDs, as OpenChamber does. */
export const PROJECTS = [
  { id: 'path_alpha', name: 'Studio website', directory: '/fixture/Alpha' },
  { id: 'path_alpha_two', name: 'Studio website, review copy', directory: '/fixture/Alpha-two' },
  { id: 'path_beta', name: 'Booking app', directory: '/fixture/Beta' },
  { id: 'path_empty', name: 'Garden notes', directory: '/fixture/Gamma' },
] as const;
export const SESSION = { alpha: S.M, beta: S.U, gamma: 'ses_fixture_gamma' };

/** The host knows the reporting sessions; without them the page rightly says that its counts may be incomplete. */
const HOST_SESSIONS = ([['alpha', 0, 'Website refresh'], ['beta', 2, 'Calendar export'], ['gamma', 3, 'Planting notes']] as const).map(([name, project, title]) => ({
  id: SESSION[name], projectId: PROJECTS[project].id, directory: PROJECTS[project].directory, title, parentId: null, createdAt: 1, updatedAt: 2, archivedAt: null, worktree: null, activity: 'idle', outcome: null, items: [] }));

export interface HostPlan { id: string; title: string; source: 'personal' | 'shared'; createdAt: number; progress: { done: number; total: number } | null; sessionId: string | null }
export interface HostTodo { id: string; text: string; completed: boolean; createdAt: number; planId: string | null; dependsOn: string[] }
export interface Book { plans: HostPlan[]; todos: HostTodo[]; state?: string; complete?: boolean }
export const hostPlan = (id: string, title: string, extra: Partial<HostPlan> = {}): HostPlan => ({ id, title, source: 'personal', createdAt: 1, progress: null, sessionId: null, ...extra });
export const hostTodo = (id: string, text: string, extra: Partial<HostTodo> = {}): HostTodo => ({ id, text, completed: false, createdAt: 1, planId: null, dependsOn: [], ...extra });

/** Dollar signs, markup and other scripts stay literal text. */
export const HOSTILE_TITLE = 'Release <b>plan</b> · План выпуска';

/** `studio`: the tasks of the plan shown first, instead of the usual four. */
export async function knowledgeWorld(name: string, studio?: BlockerItemInput[]) {
  const artifacts = option('--artifacts') ?? '';
  if (!artifacts) throw Error('Pass --artifacts <dir>');
  mkdirSync(artifacts, { recursive: true });
  // A real store and service, so the pictures show the interface as people have it.
  const fixture = productionFixture();
  const report = (plan: string, title: string, sessionId: string, name: string, items: BlockerItemInput[]) => fixture.store.apply({ op: 'start', plan, oid: `start-${plan}`, rev: 0, title, items }, { ...fixture.actor, sessionId, directory: `/fixture/${name}`, projectId: name });
  const task = (id: string, title: string, status: ItemInput['status'] = 'pending'): ItemInput => ({ id, title, kind: 'task', status });
  report('P-garden', 'Collect the planting notes', SESSION.gamma, 'Gamma', [task('a', 'Sort the photos', 'working'), task('b', 'Write the summary')]);
  report('P-booking', 'Add a calendar export', SESSION.beta, 'Beta', [task('a', 'Add the export button', 'done'), task('b', 'Write the calendar file', 'working'), task('c', 'Test it in two calendars')]);
  await new Promise(done => setTimeout(done, 20));
  // The studio site has the newest report, so the page selects it first.
  report('P-studio', 'Refresh the studio website', SESSION.alpha, 'Alpha', studio ?? [task('a', 'Agree on the page structure', 'done'), task('b', 'Build the new pages', 'working'), task('c', 'Check the contact form'), task('d', 'Review the illustrations')]);
  fixture.store.bindReads(fixture.source.id, true); fixture.store.installDelegationControl(); fixture.store.installSubagentRuns();
  // The companion's part: each session's earlier sub-agent work is checked, so the page has no reason to call its counts incomplete.
  for (const root of Object.values(SESSION)) {
    fixture.store.requestRunReconciliation({ storeId: fixture.store.list().storeId, binding: { sourceId: fixture.source.id, verified: true }, source: fixture.source.id, root });
    fixture.store.finishRunRecovery(fixture.store.claimRunRecovery(fixture.source.id, root)!, 'complete');
  }
  const service = createProgressServer(fixture.store, 'fixture-only');
  service.listen(0, '127.0.0.1'); await once(service, 'listening');
  const base = `http://127.0.0.1:${(service.address() as { port: number }).port}`;
  const checks: string[] = [], screenshots: string[] = [], serviceCalls: string[] = [];
  const shell = await startLanguageFixture({ source: process.argv.includes('--source'), async service(q) {
    serviceCalls.push(JSON.stringify(q));
    if (q.path === '/v1/extension-update') return { status: 404, body: '{"error":"not-found"}' };
    if (q.path === '/v1/setup') return { status: 200, body: JSON.stringify(setupRead()) };
    const url = new URL(q.path, base);
    if (q.query) url.search = new URLSearchParams(q.query).toString();
    const r = await fetch(url, { method: q.method, body: q.method === 'GET' ? undefined : q.body, headers: { authorization: 'Bearer fixture-only', 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000) });
    const body = await r.text();
    return { status: r.status, body: q.mode === 'empty' && q.path === '/v1/plans' ? JSON.stringify({ ...JSON.parse(body), data: [], nextCursor: null }) : body };
  } });
  const browser = await launchChromium(chromiumPath(option('--chromium'))).catch(async error => { await shell.stop(); service.close(); fixture.cleanup(); throw error; });
  const c = browser.page;
  let phase = 'startup', surface: 'page' | 'panel' = 'page', width = 1280, height = 850, phone = false;

  async function evaluate<T = unknown>(expression: string): Promise<T> {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  }
  const guest = <T = unknown>(body: string) => evaluate<T>(`(()=>{const w=frame(${js(surface)}).contentWindow,d=w.document;${body}})()`);
  const hook = (id: string) => `[data-testid="${id}"]`;
  const by = (selector: string) => `d.querySelector(${js(selector)})`;
  async function wait(condition: string) {
    const ok = await evaluate(`(async()=>{const end=performance.now()+8000;while(performance.now()<end){
      try{const w=frame(${js(surface)}).contentWindow,d=w.document;if(${condition})return true}catch{}
      await new Promise(r=>requestAnimationFrame(r));}return false})()`);
    assert.ok(ok, `${phase}: ${surface}: ${condition}`);
  }
  const settle = () => evaluate(`new Promise(r=>setTimeout(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))),120))`);
  async function press(key: string, modifiers = 0) {
    const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined, code = key === ' ' ? 'Space' : key;
    const virtual = ({ Enter: 13, ' ': 32, Tab: 9, Escape: 27, ArrowDown: 40, ArrowUp: 38, Home: 36, End: 35 } as Record<string, number>)[key];
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: virtual, modifiers, ...(text ? { text } : {}) });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtual, modifiers });
  }
  async function click(selector: string) {
    await wait(`!!${by(selector)}`);
    const [x, y] = await guest<[number, number]>(`const n=${by(selector)};n.scrollIntoView({block:'center'});const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+r.height/2]`);
    if (phone) {
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  }
  /** Name, role and state as assistive technology gets them. */
  async function accessible() {
    const frames = await c.send('Page.getFrameTree');
    const frameId = frames.frameTree.childFrames.find((entry: any) => entry.frame.url.includes(`/ui/${surface}/index.html`)).frame.id;
    const tree = await c.send('Accessibility.getFullAXTree', { frameId });
    return (tree.nodes as any[]).filter(n => !n.ignored).map(n => ({
      role: String(n.role?.value ?? ''), name: String(n.name?.value ?? ''), description: String(n.description?.value ?? ''),
      state: Object.fromEntries((n.properties ?? []).map((p: any) => [p.name, p.value?.value])) as Record<string, unknown>,
    }));
  }
  return {
    fixture, artifacts, checks, screenshots, serviceCalls, evaluate, guest, hook, by, wait, settle, press, click, accessible, js,
    phase(value: string) { phase = value; },
    text: (selector: string) => guest<string | null>(`return ${by(selector)}?.textContent??null`),
    texts: (selector: string) => guest<string[]>(`return [...d.querySelectorAll(${js(selector)})].map(n=>n.textContent)`),
    focus: async (selector: string) => { await wait(`!!${by(selector)}`); await guest(`${by(selector)}.focus()`); },
    focused: () => guest<string>(`return d.activeElement?.closest('[data-testid]')?.dataset.testid??d.activeElement?.tagName??''`),
    async open(options: { surface: 'page' | 'panel'; width: number; books: Record<string, Book>; locale?: string; session?: string; directory?: string; phone?: boolean; dark?: boolean; mode?: string; projects?: readonly { id: string; name: string; directory: string }[]; before?: string }) {
      ({ surface, width } = options); phone = !!options.phone; height = 850;
      await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: phone });
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: phone });
      await c.send('Page.navigate', { url: `http://127.0.0.1:${shell.port}/` });
      await evaluate(`(async()=>{while(!window.qa||!frame('page'))await new Promise(r=>setTimeout(r,10));
        document.querySelector('#outside').hidden=true;document.querySelectorAll('section').forEach(n=>n.style.margin='0');
        for(const f of document.querySelectorAll('iframe'))if(f.dataset.surface!==${js(surface)})f.src='about:blank';
        window.books=${js(JSON.stringify(options.books))};books=JSON.parse(books);window.projects=${JSON.stringify(options.projects ?? PROJECTS)};window.hostSessions=${JSON.stringify(HOST_SESSIONS)};
        qa.mode=${js(options.mode ?? 'plan')};
        qa.knowledge=(id,o)=>{const b=books[id];if(!b)return null;const a=o.plansOffset||0,t=o.todosOffset||0,plans=b.plans.slice(a,a+200),todos=b.todos.slice(t,t+200);
          return structuredClone({kind:'knowledge',projectId:id,state:b.state||'ready',plansTotal:b.plans.length,todosTotal:b.todos.length,complete:b.complete??(a+plans.length>=b.plans.length&&t+todos.length>=b.todos.length),plans,todos})};
        qa.workspace=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:'ready',worktrees:[]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:[{directory:projects.find(p=>p.id===q.projectId)?.directory,state:'ready'}],sessions:hostSessions.filter(s=>s.projectId===q.projectId)};
        qa.ctx.session=${js(options.session ?? SESSION.alpha)}?{id:${js(options.session ?? SESSION.alpha)},title:'Website refresh',busy:false}:null;
        qa.ctx.directory=${js(options.directory ?? '/fixture/Alpha')};qa.ctx.locale=${js(options.locale ?? 'en')};
        qa.ctx.device={formFactor:${js(phone ? 'phone' : 'desktop')},pointer:${js(phone ? 'coarse' : 'fine')}};
        ${options.before ?? ''};${options.dark ? 'qa.dark();document.body.style.background="#191b20";' : ''}
        qa.show(${js(surface)},${width});qa.reload(${js(surface)});return true})()`);
      await wait(`qa.requests.some(r=>r.surface===${js(surface)})&&!!${by('[data-testid="progress-root"][aria-busy="false"]')}`);
      await settle();
    },
    /** Another selected session, as the host reports it: both facts at once. */
    session: (id: string, directory: string) => evaluate(`qa.ctx.session={id:${js(id)},title:'Website refresh',busy:false};qa.ready(undefined,{directory:${js(directory)}});true`),
    async shot(file: string, options: { full?: boolean } = {}) {
      // Nothing hovers a row in a picture.
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
      await settle();
      const tall = options.full ? Math.min(2400, await guest<number>('return d.documentElement.scrollHeight')) : height;
      if (tall !== height) { await c.send('Emulation.setDeviceMetricsOverride', { width, height: tall, deviceScaleFactor: 1, mobile: phone }); await evaluate(`frame(${js(surface)}).style.height='${tall}px';true`); await settle(); }
      const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height: tall, scale: 1 } });
      writeFileSync(join(artifacts, `${file}.png`), Buffer.from(png.data, 'base64')); screenshots.push(`${file}.png`);
      if (tall !== height) { await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: phone }); await evaluate(`frame(${js(surface)}).style.height='${height}px';true`); await settle(); }
    },
    /** Nothing sticks out of the frame, and every link or button of the view can be hit on a phone. */
    async fits(scope: string) {
      assert.ok(await guest(`return d.documentElement.scrollWidth<=w.innerWidth`), `${phase}: the page scrolls sideways`);
      const small = await guest<string[]>(`return [...d.querySelectorAll(${js(`${scope} :is(button,select,summary)`)})].filter(n=>{const r=n.getBoundingClientRect();return r.width&&(r.right>w.innerWidth+1||r.left<-1${phone ? '||r.height<43.5' : ''})}).map(n=>n.textContent+' '+Math.round(n.getBoundingClientRect().height))`);
      assert.deepEqual(small, [], `${phase}: controls outside the frame or too small`);
    },
    async run(body: () => Promise<void>) {
      try {
        await c.send('Runtime.enable'); await c.send('Page.enable'); await c.send('Accessibility.enable');
        await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
        await body();
        assert.ok(!serviceCalls.some(call => /path_|knowledge/i.test(call)), 'the service never learns a project ID or anything read from OpenChamber');
        const stored = await evaluate<string>(`JSON.stringify([...qa.maps].map(([k,m])=>[k,[...m]]))+JSON.stringify([...qa.instance])`);
        assert.ok(!stored.includes('path_'), 'no project ID is stored');
        assert.deepEqual(c.errors, []);
        writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ chromium: browser.version, checks, screenshots, consoleErrors: 0 }, null, 2) + '\n');
        console.log(`${name} passed (${checks.length} checks, ${screenshots.length} screenshots).`);
      } catch (error) { console.error(`${name} phase: ${phase}`); throw error; }
      finally { await browser.stop(); await shell.stop(); service.closeAllConnections(); service.close(); fixture.cleanup(); }
    },
  };
}
