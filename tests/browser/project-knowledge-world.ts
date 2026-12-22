// The page the two project-knowledge drivers share: synthetic guests with reported plans in three projects, and
// OpenChamber's own plans and to-dos for them. No service, profile or real host.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { DOCUMENT_TEXT, envelope, HEALTH, P1, P1_ITEMS, planPage, plansPage, S, setupRead, summary } from './fixtures.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };

/** Alpha and its second checkout answer with the same entries under two project IDs, as OpenChamber does. */
export const PROJECTS = [
  { id: 'path_alpha', name: 'Alpha', directory: '/fixture/Alpha' },
  { id: 'path_alpha_two', name: 'Alpha second checkout', directory: '/fixture/Alpha-two' },
  { id: 'path_beta', name: 'Beta', directory: '/fixture/Beta' },
  { id: 'path_empty', name: 'Gamma', directory: '/fixture/Gamma' },
] as const;
export const SESSION = { alpha: S.M, beta: S.U, gamma: 'ses_fixture_gamma' };

export interface HostPlan { id: string; title: string; source: 'personal' | 'shared'; createdAt: number; progress: { done: number; total: number } | null; sessionId: string | null }
export interface HostTodo { id: string; text: string; completed: boolean; createdAt: number; planId: string | null; dependsOn: string[] }
export interface Book { plans: HostPlan[]; todos: HostTodo[]; state?: string; complete?: boolean }
export const hostPlan = (id: string, title: string, extra: Partial<HostPlan> = {}): HostPlan => ({ id, title, source: 'personal', createdAt: 1, progress: null, sessionId: null, ...extra });
export const hostTodo = (id: string, text: string, extra: Partial<HostTodo> = {}): HostTodo => ({ id, text, completed: false, createdAt: 1, planId: null, dependsOn: [], ...extra });

/** Dollar signs, markup and other scripts stay literal text. */
export const HOSTILE_TITLE = 'Release <b>plan</b> · План выпуска';

export async function knowledgeWorld(name: string) {
  const artifacts = option('--artifacts') ?? '';
  if (!artifacts) throw Error('Pass --artifacts <dir>');
  mkdirSync(artifacts, { recursive: true });
  const reported = (id: string, title: string, sessionId: string, directory: string) => summary(id, P1_ITEMS, { title, sessionId, directory, reportedAt: new Date(Date.now() - 60_000).toISOString() });
  // Alpha has the newest report, so the page selects it first.
  const plans = [{ ...P1, reportedAt: new Date().toISOString() }, reported('B1', 'Beta implementation', SESSION.beta, '/fixture/Beta'), reported('G1', 'Gamma implementation', SESSION.gamma, '/fixture/Gamma')];
  const checks: string[] = [], screenshots: string[] = [], serviceCalls: string[] = [];
  const shell = await startLanguageFixture({ source: process.argv.includes('--source'), async service(q) {
    serviceCalls.push(JSON.stringify(q));
    const shown = q.mode === 'empty' ? [] : plans.filter(p => !q.query?.session || p.sessionId === q.query.session);
    const plan = plans.find(p => p.id === q.query?.plan) ?? plans[0]!;
    const body = q.path === '/health' ? HEALTH : q.path === '/v1/plans' ? plansPage(shown)
      : q.path === '/v1/plan' ? planPage(plan, P1_ITEMS, []) : q.path === '/v1/document' ? envelope({ document: P1.document, text: DOCUMENT_TEXT, nextCursor: null })
      : q.path === '/v1/history' ? envelope({ data: [], nextCursor: null }) : q.path === '/v1/setup' ? setupRead() : null;
    return body ? { status: 200, body: JSON.stringify(body) } : { status: 404, body: '{"error":"not-found"}' };
  } });
  const browser = await launchChromium(chromiumPath(option('--chromium'))).catch(async error => { await shell.stop(); throw error; });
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
    artifacts, checks, screenshots, serviceCalls, evaluate, guest, hook, by, wait, settle, press, click, accessible, js,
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
        window.books=${js(JSON.stringify(options.books))};books=JSON.parse(books);window.projects=${JSON.stringify(options.projects ?? PROJECTS)};
        qa.mode=${js(options.mode ?? 'plan')};
        qa.knowledge=(id,o)=>{const b=books[id];if(!b)return null;const a=o.plansOffset||0,t=o.todosOffset||0,plans=b.plans.slice(a,a+200),todos=b.todos.slice(t,t+200);
          return structuredClone({kind:'knowledge',projectId:id,state:b.state||'ready',plansTotal:b.plans.length,todosTotal:b.todos.length,complete:b.complete??(a+plans.length>=b.plans.length&&t+todos.length>=b.todos.length),plans,todos})};
        qa.workspace=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:'ready',worktrees:[]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:[{directory:projects.find(p=>p.id===q.projectId)?.directory,state:'ready'}],sessions:[]};
        qa.ctx.session=${js(options.session ?? SESSION.alpha)}?{id:${js(options.session ?? SESSION.alpha)},title:'Example session',busy:false}:null;
        qa.ctx.directory=${js(options.directory ?? '/fixture/Alpha')};qa.ctx.locale=${js(options.locale ?? 'en')};
        qa.ctx.device={formFactor:${js(phone ? 'phone' : 'desktop')},pointer:${js(phone ? 'coarse' : 'fine')}};
        ${options.before ?? ''};${options.dark ? 'qa.dark();document.body.style.background="#191b20";' : ''}
        qa.show(${js(surface)},${width});qa.reload(${js(surface)});return true})()`);
      await wait(`qa.requests.some(r=>r.surface===${js(surface)})&&!!${by('[data-testid="progress-root"][aria-busy="false"]')}`);
      await settle();
    },
    /** Another selected session, as the host reports it: both facts at once. */
    session: (id: string, directory: string) => evaluate(`qa.ctx.session={id:${js(id)},title:'Example session',busy:false};qa.ready(undefined,{directory:${js(directory)}});true`),
    async shot(file: string, options: { full?: boolean } = {}) {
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
      finally { await browser.stop(); await shell.stop(); }
    },
  };
}
