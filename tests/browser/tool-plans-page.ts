// Drives Project plans of the synthetic host: one Chromium page and one synthetic project whose Beads issues, OpenSpec changes
// and plan files are answered from beads-fixture.ts and tool-plans-fixture.ts. No service, command, store or model. Used by
// beads-qa.ts and tool-plans-qa.ts.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import type { BeadsWorld } from './beads-fixture.ts';
import type { FilePlansWorld, OpenSpecWorld } from './tool-plans-fixture.ts';
import { DOCUMENT_TEXT, envelope, HEALTH, P1, P1_ITEMS, planPage, plansPage } from './fixtures.ts';
import { PLANNING_TOOLS_ROUTE, type PlanningTool, type PlanningToolsRequest } from '../../shared/planning-tools.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { launchChromium } from './phone-cdp.ts';

export type Locale = 'en' | 'ru' | 'zh-CN';
export type Placement = 'rail' | 'board' | 'board-narrow';
export interface Case { placement: Placement; width: number; height?: number; coarse?: boolean; locale?: Locale; dark?: boolean }
export const SESSION = 'session-main', PROJECT = '/fixture/Alpha', TREE = '/fixture/Alpha-tree';
export const hook = (id: string) => `[data-testid="${id}"]`;
const KEYS: Record<string, { key: string; code: string; vk: number; text?: string }> = {
  Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' }, Tab: { key: 'Tab', code: 'Tab', vk: 9 }, Escape: { key: 'Escape', code: 'Escape', vk: 27 }, Space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 }, ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 }, ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 }, ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 }, Home: { key: 'Home', code: 'Home', vk: 36 },
};

export async function startToolPlansPage(options: { chromium: string; artifacts: string; source: boolean; check(ok: unknown, message: string): asserts ok }) {
  /** What the project holds now, and what answers in its place. A test changes them between presses. */
  const state: { /** The folders that use each tool, as the service would see them. */ uses: Partial<Record<PlanningTool, string[]>>; world: BeadsWorld | null; openspec: OpenSpecWorld | null; files: Pick<FilePlansWorld, 'answer'> | { answer(path: string, body: string): Promise<{ status: number; body: string }> } | null; /** Answers which folders use which tool, in place of `uses`. */ tools: { answer(path: string, body: string): Promise<{ status: number; body: string }> } | null; /** The document of the plan the session reported. */ document: typeof P1.document; health: Record<string, unknown>; answer: ((path: string, body: string) => { status: number; body: string } | null) | null } = { uses: {}, world: null, openspec: null, files: null, tools: null, document: P1.document, health: { beadsIssues: 1 }, answer: null };
  const reported = new Date().toISOString(), plan = () => ({ ...P1, document: state.document, reportedAt: reported });
  const shell = await startLanguageFixture({
    source: options.source,
    service: async q => {
      const reply = (body: unknown) => ({ status: 200, body: JSON.stringify(body) });
      const other = state.answer?.(q.path, q.body ?? '');
      if (other) return other;
      const world = q.path.startsWith('/v1/beads/') ? state.world : q.path.startsWith('/v1/openspec/') ? state.openspec : q.path.startsWith('/v1/project-plans/') ? state.files : null;
      if (world) return world.answer(q.path, q.body ?? '');
      if (q.path === PLANNING_TOOLS_ROUTE) {
        if (state.tools) return state.tools.answer(q.path, q.body ?? '');
        const { directories, tools } = JSON.parse(q.body!) as PlanningToolsRequest;
        return reply({ used: Object.fromEntries(tools.map(tool => [tool, directories.flatMap((folder, place) => state.uses[tool]?.includes(folder) ? [place] : [])])) });
      }
      if (q.path === '/health') return reply({ ...HEALTH, ...state.health });
      if (q.path === '/v1/plans') return reply(plansPage([plan()], null, { captureEnabled: true }));
      if (q.path === '/v1/plan') return reply(planPage(plan(), P1_ITEMS, []));
      if (q.path === '/v1/document') return reply(envelope({ document: state.document, text: DOCUMENT_TEXT, nextCursor: null }));
      if (q.path === '/v1/history') return reply(envelope({ data: [], nextCursor: null }));
      return { status: 404, body: '{"error":"not-found"}' };
    },
  });
  const browser = await launchChromium(options.chromium).catch(async error => { await shell.stop(); throw error; });
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable'); await c.send('Accessibility.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const page = {
    state, browser, errors: c.errors, phase: 'startup', surface: 'panel', placement: 'rail' as Placement, touch: false, width: 0,
    async evaluate<T = unknown>(expression: string): Promise<T> {
      const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text} in ${expression.replace(/\s+/g, ' ').slice(0, 200)}`);
      return r.result.value as T;
    },
    /** Runs in the guest: `w` is its window, `d` its document. */
    guest<T = unknown>(body: string): Promise<T> { return page.evaluate<T>(`(()=>{const w=frame(${js(page.surface)}).contentWindow,d=w.document;${body}})()`); },
    holds(condition: string, ms: number): Promise<boolean> {
      return page.evaluate<boolean>(`(async()=>{const end=performance.now()+${ms};do{try{const w=frame(${js(page.surface)}).contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>setTimeout(r,25))}while(performance.now()<end);return false})()`);
    },
    async wait(condition: string, what = condition, ms = 15_000): Promise<void> {
      const ok = await page.holds(condition, ms);
      options.check(ok, `${page.phase}: ${what}${ok ? '' : ` · ${await page.evaluate(`(()=>{try{return JSON.stringify(frame(${js(page.surface)}).contentDocument.body.innerText.slice(0,500))}catch(e){return String(e)}})()`)}`}`);
    },
    exists: (selector: string) => page.wait(`!!d.querySelector(${js(selector)})`, `${selector} is there`),
    gone: (selector: string) => page.wait(`!d.querySelector(${js(selector)})`, `${selector} is gone`),
    present: (selector: string) => page.guest<boolean>(`return !!d.querySelector(${js(selector)})`),
    text: (selector: string) => page.guest<string | null>(`return d.querySelector(${js(selector)})?.innerText.replace(/\\s+/g,' ').trim()??null`),
    texts: (selector: string) => page.guest<string[]>(`return [...d.querySelectorAll(${js(selector)})].map(n=>n.innerText.replace(/\\s+/g,' ').trim())`),
    /** What has focus: its testid, its key and its name. */
    focused: () => page.guest<{ id: string | null; key: string | null; name: string }>(`const n=d.activeElement,h=n?.closest('[data-testid]');return {id:h?.dataset.testid??null,key:n?.dataset.focusKey??n?.dataset.task??null,name:n?.getAttribute('aria-label')??n?.innerText??''}`),
    spoken: () => page.guest<string>(`return [...d.querySelectorAll('[role="status"],[aria-live]')].map(n=>n.textContent).join(' | ')`),
    async press(name: string, times = 1, shift = false): Promise<void> {
      const k = KEYS[name]!;
      for (let i = 0; i < times; i++) {
        const down = { key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, modifiers: shift ? 8 : 0, ...(k.text ? { text: k.text } : {}) };
        await c.send('Input.dispatchKeyEvent', { type: 'keyDown', ...down });
        await c.send('Input.dispatchKeyEvent', { type: 'keyUp', ...down, text: undefined });
      }
    },
    /** A press that lands while the frame repaints can be lost: with `until`, it is repeated until its effect shows. */
    async click(selector: string, until?: string): Promise<void> {
      for (let attempt = 0; attempt < (until ? 4 : 1); attempt++) {
        await page.exists(selector);
        // Two frames on, a scroll it caused is over: it would close a picker that the press opens.
        const place = await page.guest<[number, number] | null>(`const n=d.querySelector(${js(selector)});if(!n)return null;n.scrollIntoView({block:'center',inline:'center'});return new Promise(done=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>{const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();done(n.isConnected?[o.x+r.x+r.width/2,o.y+r.y+r.height/2]:null)})))`);
        // Taken away by a repaint since it was found.
        if (!place) { attempt--; continue; }
        const [x, y] = place;
        if (page.touch) {
          await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
        if (!until || await page.holds(until, 2500)) return;
      }
      throw Error(`${page.phase}: ${selector} did not respond`);
    },
    wheel: (x: number, y: number, deltaY: number) => c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY }),
    async pick(holder: string, part: string): Promise<void> {
      await page.click(`${holder} button`, `!!d.querySelector('.oc-sdk-popup [role="listbox"]')`);
      const index = await page.guest<number>(`return [...d.querySelectorAll('.oc-sdk-popup [role="option"]')].findIndex(o=>o.textContent.includes(${js(part)}))`);
      options.check(index >= 0, `${page.phase}: option "${part}" in ${holder}`);
      await page.press('Home'); await page.press('ArrowDown', index); await page.press('Enter');
      await page.gone('.oc-sdk-popup [role="listbox"]');
    },
    requests: (path = '/v1/beads/') => page.evaluate<{ path: string; body: string }[]>(`qa.requests.filter(q=>q.path.startsWith(${js(path)})).map(q=>({path:q.path,body:q.body}))`),
    media: (features: Record<string, string>) => c.send('Emulation.setEmulatedMedia', { features: Object.entries(features).map(([name, value]) => ({ name, value })) }),
    async shot(name: string): Promise<void> {
      const image = await c.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(options.artifacts, `${name}.png`), Buffer.from(image.data, 'base64'));
    },
    /** A fresh page on one surface, in a project of two listed folders. The entry is a row of the rail's More menu and a switch on the board. */
    async fresh(at: Case, offered = true): Promise<void> {
      page.placement = at.placement; page.surface = at.placement === 'rail' ? 'panel' : 'page'; page.touch = !!at.coarse; page.width = at.width;
      const locale = at.locale ?? 'en', coarse = !!at.coarse;
      await c.send('Emulation.setDeviceMetricsOverride', { width: at.width, height: at.height ?? 844, deviceScaleFactor: 1, mobile: coarse });
      await c.send('Emulation.setTouchEmulationEnabled', { enabled: coarse });
      await page.evaluate('window.__previous=true');
      await c.send('Page.navigate', { url: `http://127.0.0.1:${shell.port}/` });
      await page.evaluate(`(async()=>{while(window.__previous||!window.qa)await new Promise(r=>requestAnimationFrame(r));
        document.querySelector('#outside').hidden=true;document.querySelectorAll('section').forEach(n=>n.style.margin='0');
        qa.workspace=q=>q.kind==='projects'?{kind:'projects',state:'ready',projects:[{id:'alpha',name:'Alpha',directory:${js(PROJECT)}}]}:q.kind==='worktrees'?{kind:'worktrees',projectId:q.projectId,state:'ready',worktrees:[{directory:${js(TREE)},name:'offline-tree',branch:'offline',status:'ready'}]}:{kind:'sessions',projectId:q.projectId,state:'ready',coverage:[${js(PROJECT)},${js(TREE)}].map(directory=>({directory,state:'ready'})),sessions:[]};
        qa.context(${js(SESSION)});${at.dark ? 'qa.dark();' : ''}
        qa.ready(undefined,{locale:${js(locale)},directory:${js(PROJECT)},device:{formFactor:${js(coarse ? 'phone' : 'desktop')},pointer:${js(coarse ? 'coarse' : 'fine')}}});
        qa.show(${js(page.surface)},${at.width});${at.height ? `frame(${js(page.surface)}).style.height='${at.height}px';` : ''}return true})()`);
      await page.exists(at.placement === 'rail' ? hook('more-trigger') : offered ? page.half('tool-plans') : hook('board-filters-trigger'));
      // The plan that arrives closes an open menu, so nothing is pressed before it is here.
      if (at.placement === 'rail') await page.exists(hook('plan-view'));
      await page.wait(`!d.querySelector('[data-testid="detail-loading"]')`, 'the reported plan was read');
    },
    /** The two halves of the switch between agents' plans and Project plans, wherever the shown surface has it. */
    half: (to: 'plan' | 'tool-plans') => `${hook(`${page.placement === 'rail' ? 'reading-switch' : 'plans-switch'}-${to}`)} button`,
    /** Chooses Project plans: the rail's row in More, the board's switch. */
    async chooseEntry(): Promise<void> {
      if (page.placement === 'rail') { await page.click(hook('more-trigger'), `!!d.querySelector(${js(hook('more-tool-plans'))})`); await page.click(hook('more-tool-plans')); }
      else await page.click(page.half('tool-plans'));
    },
    /** Plan leads back from wherever the reader is, and focus stays on the switch. */
    async leave(): Promise<void> {
      await page.click(page.half('plan'), `!d.querySelector('[data-testid="tool-plans-list"],.ap-tp-head')`);
    },
    async openEntry(): Promise<void> {
      await page.chooseEntry();
      // A project's only unfinished plan opens by itself, about a millisecond after the list is there.
      await page.wait(`!!d.querySelector('[data-testid="tool-plans-list"],[data-testid="beads-epic-name"]')`, 'the list, or the plan that opened by itself');
      await page.settled();
    },
    /** Every tool's list was read, or said why not. */
    settled: () => page.wait(`!d.querySelector('[data-testid="tool-plans-list"] [data-testid="state-loading"],[data-testid="tool-plans-refresh"][aria-busy="true"]')`, 'every list was read'),
    reads: async () => (await Promise.all(['/v1/beads/', '/v1/openspec/', '/v1/project-plans/'].map(path => page.requests(path)))).flat().length,
    /** The first cards have their small maps: nothing more is read by itself. Gives how many reads there were. */
    async drawn(): Promise<number> {
      for (let last = -1, same = 0; same < 4;) { const now = await page.reads(); same = now === last ? same + 1 : 0; last = now; await new Promise(resolve => setTimeout(resolve, 90)); }
      return page.reads();
    },
    /** Opens the ⓘ of a list or a plan by the corner it stands in. */
    about: (corner: string) => page.click(`${hook(corner)} .ap-info button`, `!!d.querySelector('[data-testid="${corner}-about"]')?.getClientRects().length`),
    /** A plan's row, by its tool and the start of its title. */
    planRow: (tool: PlanningTool, title: string) => `${hook('tool-plans-row')}[data-focus-key^="${tool}:"][aria-label^=${js(title)}]`,
    async openPlan(tool: PlanningTool, title: string): Promise<void> {
      // Beside the list another plan may still be open: its own row says when this one is.
      const row = page.planRow(tool, title);
      await page.click(row, `!!d.querySelector('[data-testid="plan-view"]')&&(!d.querySelector(${js(row)})||d.querySelector(${js(row)}).getAttribute('aria-current')==='true')`);
      await page.wait(`!d.querySelector('[data-testid="tool-plans-plan"] [data-testid="state-loading"],[data-testid="openspec-change-loading"]')`, 'the plan was read');
    },
    async openEpic(id: string): Promise<void> {
      // The only unfinished plan was opened by itself.
      if (page.placement !== 'board' && await page.present(hook('beads-epic-name'))) { await page.exists(hook('plan-view')); return; }
      await page.click(`${hook('tool-plans-row')}[data-focus-key="beads:${id}"]`, `!!d.querySelector('[data-testid="beads-epic-name"]')`);
      await page.exists(hook('plan-view'));
    },
    view: (name: 'map' | 'list' | 'document', prefix = 'beads') => page.click(`${hook(`plan-view-${name}`)} button`, `!!d.querySelector('[data-testid="${prefix}-${name}"]')`),
    row: (key: string) => `${hook('beads-row')}[data-focus-key="${key}"]`,
    /** The key a painted row or card has, found by the start of its accessible name. */
    keyOf: (title: string) => page.guest<string | null>(`const n=[...d.querySelectorAll('[data-testid="beads-row"],.ap-map-card')].find(n=>(n.getAttribute('aria-label')||'').startsWith(${js(title)}));return n?.dataset.focusKey??n?.dataset.task??null`),
    async stop(): Promise<void> { await browser.stop(); await shell.stop(); },
  };
  return page;
}
export type ToolPlansPage = Awaited<ReturnType<typeof startToolPlansPage>>;
