// Keyboard focus on the retry controls of a plan's reading: task details, Document, History, the task report history,
// Activity, the change digest, the capture search, the summary dialog, the Map, Insights and Search. On the board and the rail, over the real service with refused replies.
// Each retry is pressed and refused again (focus returns to it), pressed and read (focus lands on the plan's title or the
// part's own heading, said once), and cleared by a background refresh with focus on it and with focus elsewhere. On the rail
// another session is chosen too: focus is not pulled back into the plan. Controls that read without a failure (Older and
// Latest reports, Refresh captures, Compare) keep focus or get it back.
import assert from 'node:assert/strict';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';
import { FULL_HISTORY } from './plan-controls.ts';

interface Part {
  id: string; path: string;
  /** The retry itself, as a selector, and the loading line focus rests on. */
  retry: string; waiting: string;
  /** Hook focus reaches after a successful retry. */
  landing: string;
  view?: 'list' | 'document' | 'history' | 'map';
  /** Shows the part, its read already refused. `loaded`: reads that must be done before replies are refused. */
  loaded?: () => Promise<void>; open?: () => Promise<void>;
  /** What clears the error without a press; absent when only a press can. */
  clears?: 'refresh' | 'report';
  boardOnly?: boolean;
  /** Said by the part itself, not by the hand-off. */
  ownNotice?: boolean;
  /** True once the part is read and drawn, when its retry goes before that. */
  drawn?: string;
  /** Refresh digest is offered again beside the digest, so focus returns to it. */
  stays?: boolean;
}

await checkReadingSurfaces(fx => {
  fx.reportMap('P-map', { op: 'revise', items: [{ id: 'notes', kind: 'task', title: 'Draft the release notes', status: 'working' }] });
  fx.recordDocument('P-map', '# Plan\n\n- [ ] First\n');
  fx.recordDocument('P-map', '# Plan\n\n- [x] First\n');
}, async ({ frame, fx, run, click, key, wait, guest, hook, node }) => {
  await run(`qa.show(['${frame}'],${frame === 'page' ? 1200 : 360})`);
  const missed: string[] = [], passed: string[] = [];
  let reports = 0;
  const report = () => fx.recordDocument('P-map', `# Plan ${++reports}\n\n- [x] First\n`);
  const view = async (id: string) => { await click(`${hook(`plan-view-${id}`)} button`); if (id === 'history') await wait(FULL_HISTORY); };
  const parts: Part[] = [
    { id: 'task details', path: '/v1/plan', retry: `${hook('detail-loading')} button`, waiting: 'detail-loading', landing: 'plan-title', clears: 'refresh' },
    { id: 'document', path: '/v1/document', view: 'document', retry: `${hook('document-loading')} button`, waiting: 'document-loading', landing: 'plan-title', clears: 'report' },
    { id: 'history', path: '/v1/history', view: 'history', retry: `${hook('history-loading')} button`, waiting: 'history-loading', landing: 'plan-title', clears: 'report' },
    { id: 'task reports', path: '/v1/history', view: 'history', retry: hook('task-history-retry'), waiting: 'task-history-loading', landing: 'plan-title', clears: 'report',
      loaded: () => wait(node(hook('revision-1'))),
      open: async () => { await guest(`(()=>{const s=${node(hook('task-history-select'))};s.value='notes';s.dispatchEvent(new w.Event('change'))})()`); } },
    { id: 'activity', path: '/v1/history', view: 'history', retry: hook('activity-retry'), waiting: 'activity-status', landing: 'activity-toggle',
      loaded: () => wait(node(hook('revision-1'))), open: () => click(hook('activity-toggle')) },
    { id: 'digest', path: '/v1/change-digest', view: 'history', retry: hook('digest-refresh'), waiting: 'digest-loading', landing: 'digest-refresh', boardOnly: true, stays: true, ownNotice: true },
    { id: 'capture search', path: '/v1/document-captures', view: 'document', retry: `${hook('capture-retry')} button`, waiting: 'capture-loading', landing: 'document-heading', boardOnly: true,
      loaded: () => wait(node(hook('document-text'))), open: () => click(`${hook('capture-toggle')} button`) },
    { id: 'summary', path: '/v1/plan', view: 'list', retry: hook('summary-retry'), waiting: 'summary-status', landing: 'summary-heading', ownNotice: true, clears: 'refresh',
      open: async () => { await click(hook('more-trigger')); await click(hook('more-summary-progress')); } },
    { id: 'map', path: '/v1/plan-graph', view: 'map', retry: `${hook('map-retry')} button`, waiting: 'map-state', landing: 'plan-title', clears: 'refresh',
      // The retry goes when the map starts reading; it is drawn as current only by the next refresh, three seconds later.
      drawn: node(`${hook('map-region')}[data-current="true"]`) },
    { id: 'insights', path: '/v1/history', view: 'list', retry: `${hook('insights-retry')} button`, waiting: 'state-loading', landing: 'insights-heading', boardOnly: true,
      loaded: async () => {}, open: async () => { await click(hook('plans-trigger')); await click(hook('board-insights')); } },
    { id: 'search', path: '/v1/search', view: 'list', retry: `${hook('search-retry')} button`, waiting: 'search-results-heading', landing: 'search-results-heading', boardOnly: true,
      loaded: async () => {}, open: async () => { await guest(`(()=>{const i=d.getElementById('ap-search-q');i.value='release';i.dispatchEvent(new w.Event('input',{bubbles:true}));i.focus()})()`); await key('Enter'); } },
  ];
  const focused = () => guest(`(a=>a.closest('[data-testid]')?.dataset.testid??a.tagName)(d.activeElement)`);
  const refuse = (part: Part, on: boolean) => run(`qa.fail=${on ? `[{path:${js(part.path)},frame:${js(frame)}}]` : '[]'}`);
  for (const part of parts) try {
    if (part.boardOnly && frame !== 'page') continue;
    const start = async () => {
      await refuse(part, part.path === '/v1/plan');
      const load = await run(`qa.reload(${js(frame)})`);
      await run(`(async()=>{while(qa.loaded[${js(frame)}]!==${load})await new Promise(r=>setTimeout(r,30))})()`);
      if (frame === 'page') await click('[data-testid="plan-row-P-map"][data-source="source-alpha"]');
      if (part.view) {
        await wait(node(`${hook(`plan-view-${part.view}`)} button`));
        if (!part.loaded) await refuse(part, true);
        await view(part.view);
        await part.loaded?.();
        await refuse(part, true);
        await part.open?.();
      } else await view('list');
      await wait(node(part.retry));
    };
    const focusRetry = () => guest(`${node(part.retry)}.focus()`);
    const onRetry = () => guest(`d.activeElement===${node(part.retry)}`);
    const expect = async (at: string, when: string) => {
      let is = '';
      for (let n = 0; n < 24 && is !== at; n++) { await new Promise(r => setTimeout(r, 250)); is = await focused(); }
      if (is !== at) missed.push(`${frame} ${part.id}: ${when}, focus is on ${is}, not ${at}`); else passed.push(`${frame} ${part.id}: ${when}`);
    };
    const said = async (when: string) => { if (part.ownNotice) return; const note = await guest(`${node(hook('focus-handoff-notice'))}?.textContent??null`); if (!note?.includes('so focus moved to')) missed.push(`${frame} ${part.id}: ${when}, nothing is said (${note})`); };

    await start();
    await focusRetry();
    await run(`qa.locale='ru';qa.ready(${js(frame)})`); await wait(`d.documentElement.lang==='ru'`);
    await run(`qa.locale='en';qa.ready(${js(frame)})`); await wait(`d.documentElement.lang==='en'`);
    if (!await onRetry()) missed.push(`${frame} ${part.id}: a repaint moved focus to ${await focused()}`); else passed.push(`${frame} ${part.id}: repaint`);

    const asked = () => run(`qa.requests.filter(r=>r.frame===${js(frame)}&&r.path===${js(part.path)}).length`);
    const before = await asked();
    await focusRetry();
    await key('Enter');
    await wait(`w.parent.qa.requests.filter(r=>r.frame===${js(frame)}&&r.path===${js(part.path)}).length>${before}`);
    await wait(node(part.retry));
    await new Promise(r => setTimeout(r, 250));
    if (!await onRetry()) missed.push(`${frame} ${part.id}: refused again, focus is on ${await focused()}`); else passed.push(`${frame} ${part.id}: refused again`);

    await focusRetry(); await refuse(part, false);
    await run(`qa.holds.push({tag:'retry',path:${js(part.path)},frame:${js(frame)}})`);
    await key('Enter');
    await wait(`w.parent.qa.held.some(h=>h.tag==='retry'&&h.ready)`);
    await expect(part.waiting, 'while it is read');
    await run(`qa.release('retry')`);
    await wait(part.stays ? node(hook('digest-counts')) : `!${node(part.retry)}`);
    if (part.drawn) await wait(part.drawn);
    await expect(part.landing, 'pressed and read');
    await said('pressed and read');

    if (frame === 'panel') {
      // Another session: focus on the retry goes with it, and nothing pulls it back into the plan.
      await start(); await focusRetry(); await refuse(part, false);
      await run(`qa.context('P')`);
      await wait(`!${node(part.retry)}`);
      await new Promise(r => setTimeout(r, 400));
      const at = await focused();
      if (at !== 'BODY' || await guest(`!!${node(hook('focus-handoff-notice'))}`)) missed.push(`panel ${part.id}: another session pulled focus to ${at}`); else passed.push(`panel ${part.id}: another session`);
      await run(`qa.context('M')`);
    }
    if (!part.clears) continue;
    for (const elsewhere of [false, true]) {
      await start();
      const other = `${hook('plan-view-list')} button`;
      if (elsewhere) await guest(`${node(other)}.focus()`); else await focusRetry();
      await refuse(part, false);
      if (part.clears === 'report') report();
      await wait(`!${node(part.retry)}`);
      if (part.drawn) await wait(part.drawn);
      await expect(elsewhere ? 'plan-view-list' : part.landing, elsewhere ? 'cleared with focus elsewhere' : 'cleared by itself');
      if (!elsewhere) await said('cleared by itself');
    }
  } catch (error) { missed.push(`${frame} ${part.id}: ${String(error).slice(0, 200)}`); }

  // Controls that read again by themselves, with nothing failed. `then`: where focus is once that is read.
  const held = async (name: string, control: string, path: string, meanwhile: string, then: string) => {
    await wait(`${node(control)}&&!${node(control)}.disabled&&${node(control)}.getAttribute('aria-disabled')!=='true'`);
    await guest(`${node(control)}.focus()`);
    await run(`qa.holds.push({tag:'read',path:${js(path)},frame:${js(frame)}})`);
    await key('Enter');
    await wait(`w.parent.qa.held.some(h=>h.tag==='read'&&h.ready)`);
    for (const [at, when] of [[meanwhile, 'while it reads'], [then, 'read']]) {
      await new Promise(r => setTimeout(r, 250));
      const is = await focused();
      if (is !== at) missed.push(`${frame} ${name}: ${when}, focus is on ${is}, not ${at}`); else passed.push(`${frame} ${name}: ${when}`);
      await run(`qa.release('read')`);
    }
  };
  try {
    await run(`qa.fail=[]`);
    // The last frame: more revisions than one window shows, so the task report history has an older page.
    if (frame === 'panel') for (let n = 0; n < 22; n++) report();
    const load = await run(`qa.reload(${js(frame)})`);
    await run(`(async()=>{while(qa.loaded[${js(frame)}]!==${load})await new Promise(r=>setTimeout(r,30))})()`);
    if (frame === 'page') {
      await click('[data-testid="plan-row-P-map"][data-source="source-alpha"]');
      await view('document'); await click(`${hook('capture-toggle')} button`);
      await held('refresh captures', `${hook('capture-refresh')} button`, '/v1/document-captures', 'capture-refresh', 'capture-refresh');
      await held('compare', `${hook('capture-compare')} button`, '/v1/document-comparison', 'capture-compare', 'capture-compare');
    } else {
      await view('history'); await wait(node(hook('task-history-select')));
      await guest(`(()=>{const s=${node(hook('task-history-select'))};s.value='notes';s.dispatchEvent(new w.Event('change'))})()`);
      // The last older page has no further one, and Latest reports goes with its own page: the task picker is what stays.
      await wait(node(hook('task-history-older')));
      const more = `${node(hook('task-history-older'))}`;
      let pages = 0;
      do {
        await guest(`${more}.focus()`);
        await run(`qa.holds.push({tag:'read',path:'/v1/history',frame:'panel'})`);
        await key('Enter'); await wait(`w.parent.qa.held.some(h=>h.tag==='read'&&h.ready)`);
        await new Promise(r => setTimeout(r, 250));
        if (await focused() !== 'task-history-loading') missed.push(`panel older reports: while it reads, focus is on ${await focused()}`);
        await run(`qa.release('read')`); await wait(`!${node(hook('task-history-loading'))}`);
        await new Promise(r => setTimeout(r, 250));
        const at = await guest(`!!${more}`) ? 'task-history-older' : 'task-history-select';
        if (await focused() !== at) missed.push(`panel older reports: read, focus is on ${await focused()}, not ${at}`); else passed.push(`panel older reports: page ${++pages}`);
      } while (pages && pages < 9 && await guest(`!!${more}`));
      await held('latest reports', hook('task-history-latest'), '/v1/history', 'task-history-loading', 'task-history-select');
    }
  } catch (error) { missed.push(`${frame} controls that read: ${String(error).slice(0, 200)}`); }
  console.log(passed.map(p => `ok   ${p}`).join('\n'));
  assert.deepEqual(missed, []);
}, { width: 1200 });
