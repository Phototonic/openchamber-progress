import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';
import { startSearchShell } from './plan-task-search-shell.ts';

type Fixture = Awaited<ReturnType<typeof startSearchShell>>;
type Surface = 'page' | 'panel';

export async function checkReadingSurfaces(
  setup: (fixture: Fixture) => void,
  check: (context: {
    frame: Surface; fx: Fixture; run: (code: string) => Promise<any>;
    guest: (code: string) => Promise<any>; wait: (condition: string) => Promise<void>;
    click: (selector: string) => Promise<void>; hook: (id: string) => string;
    node: (selector: string) => string; label: (id: string, text: string) => string;
    enableTouch: (enabled?: boolean) => Promise<unknown>; tap: (selector: string) => Promise<void>;
    swipe: (selector: string, fromX: number, toX: number, y: number) => Promise<void>;
    key: (value: 'Enter' | 'Escape') => Promise<void>;
    screenshot: (selector?: string | null) => Promise<Buffer>;
    consoleErrors: readonly string[];
  }) => Promise<void>,
  display: { width: number; touch?: boolean } = { width: 650 },
) {
  const fx = await startSearchShell(false, false, 'dependency-map-attribution', false, true);
  const browser = await launchChromium(chromiumPath(process.env.CHROMIUM));
  const c = browser.page;
  try {
    const run = async (expression: string) => {
      const v = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (v.exceptionDetails) throw Error(v.exceptionDetails.exception?.description ?? v.exceptionDetails.text);
      return v.result.value;
    };
    let frame: Surface = 'page';
    const guest = (expr: string) => run(`(()=>{const w=window.frame('${frame}').contentWindow,d=w.document;return (${expr})})()`);
    const wait = async (condition: string) => {
      const until = Date.now() + 15000;
      while (Date.now() < until) {
        if (await guest(condition)) return;
        await new Promise(r => setTimeout(r, 90));
      }
      throw Error(frame + ' timed out: ' + condition + ' · ' + await guest('d.body.innerText.slice(0,900)'));
    };
    const hook = (id: string) => `[data-testid="${id}"]`;
    const node = (selector: string) => 'd.querySelector(' + javascriptLiteral(selector) + ')';
    const click = async (selector: string) => { await wait(node(selector)); await guest(node(selector) + '.click()'); };
    const label = (id: string, text: string) => node(hook(id)) + '?.textContent.includes(' + javascriptLiteral(text) + ')';

    setup(fx);
    await c.send('Page.enable'); await c.send('Runtime.enable');
    if (display.touch) await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await c.send('Emulation.setEmulatedMedia', { features: [{name:'prefers-reduced-motion',value:'reduce'}] });
    await c.send('Page.navigate', { url: `http://127.0.0.1:${fx.port}/` });
    // On a busy machine the address answers before the page has run its scripts.
    await run(`(async()=>{while(document.readyState!=='complete')await new Promise(r=>setTimeout(r,20))})()`);
    await wait('d.body != null');
    await run(`qa.show(['page','panel'],${display.width});qa.railPreferences={'rail-plan:M':'source-alpha/P-map'};qa.reload('panel');qa.context('M')`);
    await click('[data-testid="plan-row-P-map"][data-source="source-alpha"]');
    for (frame of ['page','panel'] as const) {
      await run(`qa.show(['${frame}'],${display.width})`);
      const screenshot = async (selector: string | null = hook('map-host')) => {
        const clip = await guest(selector === null
          ? `(()=>{const f=w.frameElement.getBoundingClientRect();return {x:f.x+w.parent.scrollX,y:f.y+w.parent.scrollY,width:f.width,height:f.height,scale:1}})()`
          : "(()=>{const e=d.querySelector(" + javascriptLiteral(selector) + "),r=e.getBoundingClientRect(),f=w.frameElement.getBoundingClientRect();return {x:Math.max(0,r.x+f.x+w.parent.scrollX),y:Math.max(0,r.y+f.y+w.parent.scrollY),width:Math.min(r.width,f.width),height:Math.min(r.height,650),scale:1}})()");
        const png = await c.send('Page.captureScreenshot', {format:'png',clip,captureBeyondViewport:true});
        return Buffer.from(png.data,'base64');
      };
      const key = async (value: 'Enter' | 'Escape') => {
        for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', {
          type, key: value, code: value, windowsVirtualKeyCode: value === 'Enter' ? 13 : 27,
          ...(type === 'keyDown' && value === 'Enter' ? { text: '\r' } : {}),
        });
      };
      const enableTouch = (enabled = true) => c.send('Emulation.setTouchEmulationEnabled', { enabled, maxTouchPoints: 5 });
      const tap = async (selector: string) => {
        await wait(node(selector));
        const point = await guest(`(()=>{const e=${node(selector)};e.scrollIntoView({block:'center'});
          const r=e.getBoundingClientRect(),f=w.frameElement.getBoundingClientRect();
          return {x:f.x+r.x+r.width/2,y:f.y+r.y+r.height/2}})()`);
        await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      const swipe = async (selector: string, fromX: number, toX: number, y: number) => {
        const box = await guest(`(()=>{const e=${node(selector)};e.scrollIntoView({block:'center'});
          const r=e.getBoundingClientRect(),f=w.frameElement.getBoundingClientRect();
          return {x:f.x+r.x,y:f.y+r.y,width:r.width,height:r.height}})()`);
        const point = (x: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
        await c.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[point(fromX)]});
        for (let step = 1; step <= 6; step++) {
          await c.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[point(fromX + (toX - fromX) * step / 6)]});
        }
        await c.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
      };
      await check({ tap, swipe, enableTouch, key, frame, fx, run, guest, wait, click, hook, node, label, screenshot, consoleErrors: c.errors });
      console.log(frame + ' passed');
    }
  } finally { await browser.stop(); await fx.stop(); }
}
