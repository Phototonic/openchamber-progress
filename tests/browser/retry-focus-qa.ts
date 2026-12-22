// Keyboard focus on the retry controls of a plan's reading: task details, Document, History, the task report history,
// Activity, the change digest, the capture search and the summary dialog. On the board and the rail, over the real service with refused replies.
// Each retry is pressed and refused again (focus returns to it), pressed and read (focus lands on the plan's title or the
// part's own heading, said once), and cleared by a background refresh with focus on it and with focus elsewhere. On the rail
// another session is chosen too: focus is not pulled back into the plan.
import assert from 'node:assert/strict';
import { javascriptLiteral as js } from '../../shared/javascript-literal.ts';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

interface Part {
  id: string; path: string;
  /** The retry itself, as a selector, and the loading line focus rests on. */
  retry: string; waiting: string;
  /** Hook focus reaches after a successful retry. */
  landing: string;
  view?: 'list' | 'document' | 'history';
  /** Shows the part, its read already refused. `loaded`: reads that must be done before replies are refused. */
  loaded?: () => Promise<void>; open?: () => Promise<void>;
  /** What clears the error without a press; absent when only a press can. */
  clears?: 'refresh' | 'report';
  boardOnly?: boolean;
  /** Said by the part itself, not by the hand-off. */
  ownNotice?: boolean;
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
  const view = async (id: string) => { await click(`${hook(`plan-view-${id}`)} button`); };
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
    const expect = async (at: string, when: string) => { await new Promise(r => setTimeout(r, 250)); const is = await focused(); if (is !== at) missed.push(`${frame} ${part.id}: ${when}, focus is on ${is}, not ${at}`); else passed.push(`${frame} ${part.id}: ${when}`); };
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
      await expect(elsewhere ? 'plan-view-list' : part.landing, elsewhere ? 'cleared with focus elsewhere' : 'cleared by itself');
      if (!elsewhere) await said('cleared by itself');
    }
  } catch (error) { missed.push(`${frame} ${part.id}: ${String(error).slice(0, 200)}`); }
  console.log(passed.map(p => `ok   ${p}`).join('\n'));
  assert.deepEqual(missed, []);
}, { width: 1200 });
