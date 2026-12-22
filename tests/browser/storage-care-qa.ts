// Setup's Storage part by keyboard: size, compaction, refusals and clean-up backups, in three languages, on the rail
// (280 and 390 px) and the board. Runs the real built service over a private Store in a disposable profile, behind the
// synthetic SDK shell. Long and refused compactions are answered by this driver, because a real one ends too quickly.
// Prerequisite: bun run build:all
// Usage: node --experimental-strip-types tests/browser/storage-care-qa.ts --chromium <path> --artifacts <dir> [--source]
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { contents, storageFixture } from '../fixtures/storage-care.ts';
import { startLanguageFixture } from './interface-language-fixture.ts';
import { chromiumPath, launchChromium } from './phone-cdp.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const artifacts = arg('--artifacts');
if (!artifacts) throw Error('Pass --artifacts <dir>');
fs.mkdirSync(artifacts, { recursive: true }); fs.mkdirSync('/tmp/opencode', { recursive: true });
const results: { id: string; pass: boolean; facts?: unknown }[] = [];
const check = (id: string, pass: boolean, facts?: unknown) => { results.push({ id, pass, facts }); if (!pass) console.error(`FAIL ${id}: ${JSON.stringify(facts)}`); };
const WORDS = {
  en: { compact: 'Compact', kept: 'All plans, revisions and documents are kept.', done: 'Done.', permanent: 'This cannot be undone.', compacting: 'Compacting', corrupt: 'cannot repair it', space: '1.2 GB', nothing: 'There is nothing to free.' },
  ru: { compact: 'Сжать', kept: 'Все планы, ревизии и документы сохранятся.', done: 'Готово.', permanent: 'Это действие нельзя отменить.', compacting: 'Сжатие', corrupt: 'не может её восстановить', space: '1,2 ГБ', nothing: 'Освобождать нечего.' },
  'zh-CN': { compact: '压缩', kept: '所有计划、修订和文档都会保留。', done: '完成。', permanent: '此操作无法撤销。', compacting: '正在压缩', corrupt: '无法修复', space: '1.2 GB', nothing: '没有可释放的空间。' },
} as const;
const TOKEN = 'fixture-only';

const root = fs.mkdtempSync('/tmp/opencode/storage-care-qa-');
let service: ReturnType<typeof spawn> | undefined, fixture: Awaited<ReturnType<typeof startLanguageFixture>> | undefined, browser: Awaited<ReturnType<typeof launchChromium>> | undefined;
let failure: string | null = null;
const served: { method: string; path: string }[] = [];
/** Answers instead of the service, one per matching request. */
let answers: { path: string; status: number; body: unknown }[] = [];
try {
  const f = storageFixture(root), folder = path.dirname(f.database), saved = `${root}/saved.sqlite`;
  fs.copyFileSync(f.database, saved);
  // The service itself keeps run recovery up to date meanwhile, so only what people reported is compared.
  const history = () => {
    const db = new DatabaseSync(f.database, { readOnly: true });
    try { return JSON.stringify(contents(db).tables.filter(t => ['plans', 'revisions', 'captures', 'contributions', 'receipts'].includes(t.name))); } finally { db.close(); }
  };
  const before = history(), real = fs.readdirSync(folder).find(name => name.startsWith('cleanup-backup-'))!;
  const extra = [1, 2].map(n => `cleanup-backup-00000000-0000-4000-8000-00000000000${n}.sqlite`);
  const restore = () => {
    fs.copyFileSync(saved, f.database);
    for (const [i, name] of [...extra, real].entries()) { fs.writeFileSync(`${folder}/${name}`, 'x'.repeat(1_500_000 * (i + 1)), { mode: 0o600 }); fs.utimesSync(`${folder}/${name}`, 1_790_000_000 + i * 86_400, 1_790_000_000 + i * 86_400); }
  };
  fs.writeFileSync(`${folder}/notes.txt`, 'mine');
  const reservation = createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const port = (reservation.address() as { port: number }).port; await new Promise<void>(r => reservation.close(() => r()));
  service = spawn(process.execPath, [path.resolve('build/service/main.js')], { env: { ...f.env, OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: TOKEN }, stdio: 'ignore' });
  const call = (method: string, route: string, query?: Record<string, string>, body?: string) =>
    fetch(`http://127.0.0.1:${port}${route}${query && Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''}`, { method, headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body }) });
  for (const end = Date.now() + 10_000;;) {
    try { if ((await call('GET', '/v1/plans')).ok) break; } catch { /* not listening yet */ }
    if (Date.now() > end) throw Error('Service did not start');
    await new Promise(r => setTimeout(r, 100));
  }
  fixture = await startLanguageFixture({ source: process.argv.includes('--source'), service: async q => {
    served.push({ method: q.method, path: q.path });
    const i = answers.findIndex(a => a.path === q.path);
    if (i >= 0) { const [a] = answers.splice(i, 1); return { status: a!.status, body: JSON.stringify(a!.body) }; }
    const r = await call(q.method, q.path, q.query, q.body);
    return { status: r.status, body: await r.text() };
  } });
  browser = await launchChromium(chromiumPath(arg('--chromium')));
  const c = browser.page;
  await c.send('Runtime.enable'); await c.send('Page.enable'); await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const evaluate = async <T = any>(expression: string): Promise<T> => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  };
  const guest = <T = any>(surface: string, code: string) => evaluate<T>(`(()=>{const w=frame(${js(surface)}).contentWindow,d=w.document,at=id=>d.querySelector('[data-testid="'+id+'"]');${code}})()`);
  const wait = async (surface: string, condition: string) => {
    const ok = await evaluate(`(async()=>{const end=performance.now()+10000;while(performance.now()<end){try{const w=frame(${js(surface)}).contentWindow,d=w.document,at=id=>d.querySelector('[data-testid="'+id+'"]');if(${condition})return true}catch{}await new Promise(r=>setTimeout(r,20))}return false})()`);
    if (!ok) throw Error(`Timed out (${surface}): ${condition}; ` + await guest(surface, "return (at('setup-storage')||at('setup-panel')||d.body).innerText.slice(0,900)+' | focus '+(d.activeElement.closest('[data-testid]')||{dataset:{}}).dataset.testid"));
  };
  const key = async (name: 'Enter' | 'Escape' | 'Tab') => {
    const code = { Enter: 13, Escape: 27, Tab: 9 }[name];
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name, windowsVirtualKeyCode: code, ...(name === 'Enter' ? { text: '\r' } : {}) });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: code });
  };
  const status = "at('storage-status').textContent";
  const focused = (id: string) => `at(${js(id)})?.contains(d.activeElement)`;

  for (const locale of ['en', 'ru', 'zh-CN'] as const) for (const [surface, size] of [['panel', 280], ['panel', 390], ['page', 1180]] as const) {
    const id = `${surface}-${size}-${locale}`, words = WORDS[locale], phone = size <= 390;
    restore(); answers = [];
    await c.send('Page.navigate', { url: `http://127.0.0.1:${fixture.port}/` });
    await c.send('Emulation.setDeviceMetricsOverride', { width: size, height: 1100, deviceScaleFactor: 1, mobile: phone });
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: phone });
    const trigger = surface === 'panel' ? 'more-trigger' : 'settings-trigger';
    await wait(surface, `!!at(${js(trigger)})`);
    const url = await evaluate<string>(`qa.seed(undefined);Object.assign(qa.ctx,{locale:${js(locale)},device:{formFactor:${js(phone ? 'phone' : 'desktop')},pointer:${js(phone ? 'coarse' : 'fine')},insets:{top:0,right:0,bottom:0,left:0}}});qa.show(${js(surface)},${size});qa.reload(${js(surface)});frame(${js(surface)}).style.height='1080px';new URL(frame(${js(surface)}).src).href`);
    await wait(surface, `w.location.href===${js(url)} && d.documentElement.lang===${js(locale)} && !!at(${js(trigger)}) && parent.qa.responses.some(r=>r.surface===${js(surface)}&&r.path==='/health'&&r.status===200)`);
    /** Focuses a control as Tab would and presses Enter. */
    const press = async (control: string) => {
      // Found and focused in one step: a repaint may replace the control in between.
      await wait(surface, `(()=>{const n=at(${js(control)}),b=n&&(n.matches('button,[tabindex]')?n:n.querySelector('button'));if(!b)return false;w.focus();b.focus();return d.activeElement===b})()`);
      await key('Enter');
    };
    const openSetup = async () => {
      // The board closes its panels when its first list arrives.
      if (surface === 'page') await wait(surface, "d.body.innerText.includes('Synthetic P-live')");
      await press(trigger); await wait(surface, `at(${js(trigger)}).getAttribute('aria-expanded')==='true'||at(${js(trigger)}).querySelector('[aria-expanded="true"]')`);
      if (surface === 'panel') await press('more-settings');
      await press('more-setup'); await wait(surface, "!!at('setup-panel')");
      await wait(surface, "!!at('storage-size')");
    };
    const mark = served.length;
    check(`${id}-nothing-read-before-setup-opens`, !served.slice(mark - 4).some(q => q.path.startsWith('/v1/setup/')), served.slice(-6));
    await openSetup();
    const shown = await guest<string>(surface, "return at('setup-storage').innerText");
    check(`${id}-shows-size-and-backups`, shown.includes(words.compact) && (shown.match(/MB|МБ/g) ?? []).length >= 5, shown);
    const measure = async (name: string) => {
      const facts = await guest<any>(surface, `const box=at('setup-storage'),bs=[...box.querySelectorAll('button')];box.scrollIntoView({block:'start'});
        return {fits:d.documentElement.scrollWidth<=d.documentElement.clientWidth,clipped:bs.filter(b=>b.scrollWidth>b.clientWidth+1||b.getBoundingClientRect().right>w.innerWidth+1).map(b=>b.textContent),low:bs.filter(b=>b.getBoundingClientRect().height<43.5).map(b=>b.textContent),names:bs.map(b=>b.getAttribute('aria-label')||b.textContent)}`);
      check(`${id}-${name}-fits`, facts.fits && !facts.clipped.length && (!phone || !facts.low.length), facts);
      check(`${id}-${name}-distinct-names`, new Set(facts.names).size === facts.names.length, facts.names);
      const png = await c.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(artifacts, `${id}-${name}.png`), Buffer.from(png.data, 'base64'));
    };
    await measure('overview');

    await press('storage-compact'); await wait(surface, focused('storage-cancel'));
    const ask = await guest<string>(surface, "return at('storage-compact-confirm').innerText");
    check(`${id}-compact-explains-first`, ask.includes(words.kept) && !served.some(q => q.path === '/v1/setup/compact' && served.indexOf(q) >= mark), ask);
    await measure('compact-confirm');
    await key('Escape'); await wait(surface, `!at('storage-compact-confirm') && ${focused('storage-compact')}`);
    // Tab order: Cancel, then the action.
    await key('Enter'); await wait(surface, focused('storage-cancel')); await key('Tab'); await wait(surface, focused('storage-confirm'));
    const bytes = fs.lstatSync(f.database).size;
    await key('Enter'); await wait(surface, `${status}.includes(${js(words.done)})`);
    check(`${id}-compacted`, fs.lstatSync(f.database).size < bytes && history() === before, fs.lstatSync(f.database).size);
    check(`${id}-focus-stays-in-storage`, await guest<boolean>(surface, "return d.activeElement===at('storage-heading')"));
    check(`${id}-nothing-left-to-free`, await guest<boolean>(surface, `return at('storage-size').textContent.includes(${js(words.nothing)})&&!at('storage-compact')&&at('storage-status').getAttribute('role')==='status'`));

    const one = `storage-remove-${extra[0]}`;
    await press(one); await wait(surface, focused('storage-cancel'));
    check(`${id}-removal-is-permanent`, (await guest<string>(surface, "return at('storage-remove-confirm').innerText")).includes(words.permanent) && fs.existsSync(`${folder}/${extra[0]}`));
    await measure('remove-confirm');
    await key('Escape'); await wait(surface, focused(one));
    await key('Enter'); await wait(surface, focused('storage-cancel')); await key('Tab'); await key('Enter');
    await wait(surface, `!at(${js(one)}) && !at('storage-remove-confirm') && !!at('storage-remove-all')`);
    check(`${id}-only-that-backup-is-gone`, !fs.existsSync(`${folder}/${extra[0]}`) && fs.existsSync(`${folder}/${extra[1]}`) && fs.existsSync(`${folder}/${real}`));
    // A list that changed under the person: nothing goes, and the reason is shown.
    fs.writeFileSync(`${folder}/${extra[1]}`, 'changed', { mode: 0o600 });
    await press('storage-remove-all'); await wait(surface, focused('storage-cancel')); await key('Tab'); await key('Enter');
    await wait(surface, "at('storage-status').className==='ap-doc-warn'");
    check(`${id}-changed-list-is-refused`, fs.existsSync(`${folder}/${extra[1]}`) && fs.existsSync(`${folder}/${real}`));
    await press('storage-remove-all'); await wait(surface, focused('storage-cancel')); await key('Tab'); await key('Enter');
    await wait(surface, "!at('storage-backups')");
    check(`${id}-all-backups-gone-and-nothing-else`, fs.readdirSync(folder).filter(name => !name.startsWith('managed-expectation-')).sort().join() === 'notes.txt,progress.sqlite', fs.readdirSync(folder));

    if (size === 280) continue;
    // A long compaction, then refusals: a new visit forgets the earlier result.
    fs.copyFileSync(saved, f.database);
    const reads = await evaluate<number>('qa.responses.length');
    await evaluate(`qa.reload(${js(surface)});true`); await wait(surface, `!!at(${js(trigger)}) && parent.qa.responses.slice(${reads}).some(r=>r.surface===${js(surface)}&&r.path==='/health'&&r.status===200)`); await openSetup();
    check(`${id}-new-visit-has-no-old-result`, await guest<string>(surface, `return ${status}`) === '', await guest(surface, `return ${status}`));
    const base = JSON.parse(await (await call('GET', '/v1/setup/storage')).text());
    const state = (compaction: object) => ({ status: 200, body: { ...base, compaction } });
    const run = async () => { await press('storage-compact'); await wait(surface, focused('storage-cancel')); await key('Tab'); await key('Enter'); };
    answers = [{ path: '/v1/setup/compact', ...state({ state: 'running', phase: 'compacting' }) }, ...[1, 2].map(() => ({ path: '/v1/setup/storage', ...state({ state: 'running', phase: 'compacting' }) })), { path: '/v1/setup/storage', ...state({ state: 'done', before: 2_000_000, after: 1_000_000 }) }];
    const long = served.length;
    await run(); await wait(surface, `${status}.includes(${js(words.compacting)})`);
    await measure('compacting');
    await evaluate(`qa.tick(${js(surface)});true`);
    await wait(surface, `${status}.includes(${js(words.done)})`);
    const during = served.slice(long).map(q => q.path), last = during.lastIndexOf('/v1/setup/storage');
    check(`${id}-status-waits-for-a-long-compaction`, !during.slice(0, last).includes('/v1/setup'), during);
    for (const [name, compaction, text] of [['corrupt', { state: 'refused', code: 'corrupt' }, words.corrupt], ['space', { state: 'refused', code: 'space', neededBytes: 1_200_000_000 }, words.space]] as const) {
      answers = [{ path: '/v1/setup/compact', ...state(compaction) }];
      await run(); await wait(surface, `${status}.replace(/\\s/g,' ').includes(${js(text)}) && at('storage-status').className==='ap-doc-warn'`);
      await measure(name);
    }
  }
  check('no-guest-errors', browser.page.errors.length === 0, browser.page.errors);
} catch (error) { failure = String(error); }
finally {
  await browser?.stop(); await fixture?.stop();
  if (service && service.exitCode === null) { const exit = once(service, 'exit'); service.kill('SIGTERM'); setTimeout(() => service!.kill('SIGKILL'), 3000).unref(); await exit; }
  fs.rmSync(root, { recursive: true, force: true });
  const pass = !failure && results.every(r => r.pass);
  fs.writeFileSync(path.join(artifacts, 'results.json'), JSON.stringify({ pass, failure, results, limits: 'Real built service, disposable profile, synthetic SDK shell; no native host.' }, null, 2));
  console.log(`${results.filter(r => r.pass).length}/${results.length} checks passed`);
  if (!pass) process.exitCode = 1;
}
if (failure) console.error(failure);
