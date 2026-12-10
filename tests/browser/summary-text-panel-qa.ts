// The summary dialog's Markdown area is a quiet, read-only code panel: no form-field border, a subdued
// background, wrapped monospace lines, the exact Markdown, its accessible name, selection and scroll.
// Rendered at 320, 375 and 390 CSS pixels in English, Russian and Simplified Chinese, in the default
// colours and in forced colours. Synthetic fixture and a disposable Chromium; no native host.
// Usage: node --experimental-strip-types tests/browser/summary-text-panel-qa.ts [--source] --chromium <path> --artifacts <dir> [--measure-only]
// --measure-only records the measurements and screenshots without failing on the panel look, so the
// same driver can photograph an earlier revision.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw Error('Pass --artifacts <dir>');
const measureOnly = process.argv.includes('--measure-only');
mkdirSync(artifacts, { recursive: true });
const results: { id: string; pass: boolean; facts?: unknown }[] = [], screenshots: string[] = [], measurements: Record<string, unknown> = {};
const failures: string[] = [];
const check = (id: string, pass: boolean, facts?: unknown) => { results.push({ id, pass, facts }); if (!pass) failures.push(id + ': ' + JSON.stringify(facts)); };
let fixture: Awaited<ReturnType<typeof startLanguageFixture>> | undefined;
let browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let failure: string | null = null;
try {
  fixture = await startLanguageFixture({ source: process.argv.includes('--source') });
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(code: string) => evaluate<T>(`(()=>{const w=frame('panel').contentWindow,d=w.document;${code}})()`);
  const wait = async (condition: string) => {
    const ok = await evaluate(`(async()=>{const end=performance.now()+10000;while(performance.now()<end){try{const w=frame('panel').contentWindow,d=w.document;if(${condition})return true}catch{}await new Promise(r=>setTimeout(r,40))}return false})()`);
    if (!ok) throw Error(`Timed out: ${condition}; ` + await guest('return d.body.innerText.slice(0,600)'));
  };
  const click = async (selector: string) => {
    await guest(`d.querySelector(${js(selector)})?.scrollIntoView({block:'center'});return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))`);
    const [x, y] = await guest<[number, number]>(`const n=d.querySelector(${js(selector)});if(!n)throw Error('Missing control ${selector}');const r=n.getBoundingClientRect(),o=w.frameElement.getBoundingClientRect();return [o.x+r.x+r.width/2,o.y+r.y+r.height/2]`);
    for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  const hostTheme = (mode: 'light' | 'dark') => ({ mode, tokens: mode === 'dark' ? { background: '#191b20', elevated: '#24272e', foreground: '#e6e8ee', muted: '#a4a9b4', border: '#414650', hover: '#343944', mutedSurface: '#2d313a', focus: '#90b8ff', primary: '#83aff7', font: 'system-ui, sans-serif' } : { background: '#fafafa', elevated: '#ffffff', foreground: '#202124', muted: '#64676e', border: '#dedfe3', hover: '#f0f1f3', mutedSurface: '#f3f4f6', focus: '#376bc4', primary: '#316ac3', font: 'system-ui, sans-serif' } });
  await c.send('Page.navigate', { url: `http://127.0.0.1:${fixture.port}/` });
  await wait(`!!d.querySelector('[data-testid="more-trigger"]')`);
  await evaluate(`document.querySelector('#outside').hidden=true;document.querySelectorAll('section').forEach(n=>n.style.margin='0');qa.context(${js(fixture.session)});true`);
  const cases: [number, 'en' | 'ru' | 'zh-CN', 'light' | 'dark', boolean][] = [];
  for (const size of [390, 375, 320]) for (const locale of ['en', 'ru', 'zh-CN'] as const) cases.push([size, locale, size === 375 ? 'dark' : 'light', false]);
  for (const size of [390, 320]) cases.push([size, 'en', 'light', true]);
  cases.push([390, 'en', 'dark', false]);
  for (const [size, locale, theme, forced] of cases) {
    const id = `${size}-${locale}-${theme}${forced ? '-forced-colors' : ''}`;
    await c.send('Emulation.setDeviceMetricsOverride', { width: size, height: 844, deviceScaleFactor: 1, mobile: true });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await c.send('Emulation.setEmulatedMedia', { features: forced ? [{ name: 'forced-colors', value: 'active' }] : [] });
    await evaluate(`qa.show('panel',${size});qa.seed(undefined);qa.ready('panel',{locale:${js(locale)},device:{formFactor:'phone',pointer:'coarse',insets:{top:0,right:0,bottom:0,left:0},keyboard:0}});true`);
    await evaluate(`(()=>{const payload={...qa.ctx,surface:'panel',settings:{},item:null,theme:${js(hostTheme(theme))}};frame('panel').contentWindow.postMessage({channel:'openchamber.sdk',v:1,type:'ready',payload},location.origin);return true})()`);
    await wait(`d.documentElement.lang===${js(locale)} && !!d.querySelector('[data-testid="surface-header"]') && !!d.querySelector('.ap-tasks[data-complete]')`);
    await click('[data-testid="more-trigger"]');
    await click('[data-testid="more-summary-progress"]');
    await wait(`!!d.querySelector('[data-testid="summary-text"]')?.value&&d.querySelector('[data-testid="summary-preview"]')?.getAttribute('role')==='dialog'`);
    await guest('return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))');
    const m = await guest<any>(`
      const t=d.querySelector('[data-testid="summary-text"]'),dlg=d.querySelector('[data-testid="summary-preview"]'),body=d.querySelector('[data-testid="summary-body"]'),cs=getComputedStyle(t),ds=getComputedStyle(dlg),r=t.getBoundingClientRect(),dr=dlg.getBoundingClientRect();
      const controls=[...dlg.querySelectorAll('button')].map(b=>{const q=b.getBoundingClientRect();return q.left>=dr.left-0.5&&q.right<=dr.right+0.5&&b.scrollWidth<=b.clientWidth+1});
      return {value:t.value,name:t.getAttribute('aria-label'),readOnly:t.readOnly,
        borderTop:cs.borderTopWidth,borderStyle:cs.borderTopStyle,borderColor:cs.borderTopColor,background:cs.backgroundColor,dialogBackground:ds.backgroundColor,
        font:cs.fontFamily,whiteSpace:cs.whiteSpace,wrap:t.wrap,resize:cs.resize,
        textFits:t.scrollWidth<=t.clientWidth+1,insideDialog:r.left>=dr.left-0.5&&r.right<=dr.right+0.5,docFits:d.documentElement.scrollWidth<=d.documentElement.clientWidth,
        controlsFit:controls.every(Boolean),box:[r.width,r.height],scrollable:t.scrollHeight>t.clientHeight,bodyScrolls:body.scrollHeight>body.clientHeight,docHeight:d.documentElement.scrollHeight};`);
    measurements[id] = m;
    const png = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size, height: 844, scale: 1 } });
    writeFileSync(join(artifacts, `summary-${id}.png`), Buffer.from(png.data, 'base64')); screenshots.push(`summary-${id}.png`);
    // What the dialog already guaranteed.
    check(`${id}:exact-markdown-and-name`, m.readOnly && m.value.length > 20 && !!m.name, { readOnly: m.readOnly, name: m.name });
    check(`${id}:wraps-and-fits`, m.whiteSpace === 'pre-wrap' && m.textFits && m.insideDialog && m.docFits && m.controlsFit, m);
    if (!measureOnly) {
      check(`${id}:monospace`, /mono|courier|consolas/i.test(m.font) || m.font === 'monospace', m.font);
      if (forced) check(`${id}:forced-colours-keeps-an-edge`, m.borderStyle === 'solid' && m.borderTop === '1px', m);
      else check(`${id}:no-form-field-border-subdued-background`, m.borderTop === '0px' && m.background !== m.dialogBackground && m.background !== 'rgba(0, 0, 0, 0)', m);
      check(`${id}:no-resize-grip`, m.resize === 'none', m.resize);
    }
    // Selection and scroll still work: select all with the keyboard, then scroll and keep the selection.
    await click('[data-testid="summary-text"]');
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65, commands: ['selectAll'] });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 });
    const selected = await guest<any>(`const t=d.querySelector('[data-testid="summary-text"]');t.scrollTop=40;return {all:t.selectionStart===0&&t.selectionEnd===t.value.length,focused:d.activeElement===t,scroll:t.scrollTop,canScroll:t.scrollHeight>t.clientHeight}`);
    check(`${id}:select-all-and-scroll`, selected.all && selected.focused && (!selected.canScroll || selected.scroll > 0), selected);
    await click('[data-testid="summary-close"]');
    await wait(`!d.querySelector('[data-testid="summary-preview"]')`);
  }
  await c.send('Emulation.setEmulatedMedia', { features: [] });
  check('no-guest-errors', browser.page.errors.length === 0, browser.page.errors);
} catch (error) { failure = String(error); }
finally {
  await browser?.stop(); await fixture?.stop();
  if (failures.length && !failure) failure = failures.join('\n');
  writeFileSync(join(artifacts, 'results.json'), JSON.stringify({ pass: !failure, failure, measureOnly, results, measurements, screenshots, limits: 'Synthetic host and emulated phone only; no native host or physical phone tested.' }, null, 2));
}
if (failure) { console.error(failure); process.exitCode = 1; }
