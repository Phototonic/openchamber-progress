import { progressInput, type ProgressDriver } from './progress-qa.ts';
import { boardInput } from './board-qa.ts';

interface Driver extends ProgressDriver {
  evaluate: <T = any>(code: string) => Promise<T>;
  check: (id: string, pass: boolean, ...facts: any[]) => void;
  show: (surfaces: string[], width: number) => Promise<void>;
  openBoard: (plan: string) => Promise<void>;
  stores: [string, string];
}

/**
 * Reading-owned state must survive a benign repaint, but never A→B→A or authority changes.
 * The shipped shell mounts three kinds of it: an open ⓘ explanation inside an expanded task row, the List's
 * Show all / Unfinished choice (docs/ui/shared.md, Repainting) and the Sessions panel opened from
 * More (ui/shared/components.ts, reading-keyed; docs/ui/rail.md, Order and panels). The Task view, order,
 * participant filter, expand/collapse and per-task Copy details are no longer mounted (docs/ui/tasks.md, Progress list ›
 * Not mounted), so they have no state left to retire.
 */
export async function progressRetirementQa(d: Driver) {
  const ui = progressInput(d);
  const boardUi = boardInput(d);
  const state = (kind: string) => kind === 'info' ? '[data-info] [data-testid="info-trigger"][aria-expanded="true"]'
    : kind === 'sessions' ? '[data-testid="surface-panel-sessions"]'
    : '[data-testid="list-filter-unfinished"][aria-pressed="true"]';
  // Choosing a plan and switching to List both close a Sessions panel, so look for a surviving panel after the choice and
  // before the List switch; a survivor is remembered for the iteration's no-resurrection check.
  let panelSurvivedSelect = false;
  const select = async (surface: string, plan: string) => {
    if (surface === 'page') {
      // These source-qualified fixtures can be outside the loaded 500-plan list.
      await d.openBoard(plan);
    }
    else {
      await d.wait(surface, `d.querySelector('[data-testid="plan-selector"] button')?.getAttribute('aria-label')?.includes('of 2:')`, 'linked session picker ready');
      await d.click(surface, '[data-testid="plan-selector"] button');
      await d.wait(surface, `d.querySelector('[role="option"][id$="source-alpha/${plan}"]')`);
      await d.click(surface, `[role="option"][id$="source-alpha/${plan}"]`);
    }
    if (await d.guest(surface, `return !!d.querySelector('[data-testid="surface-panel-sessions"]')`)) panelSurvivedSelect = true;
    await ui.list(surface,{id:plan,source:'source-alpha'});
    await d.wait(surface, `d.querySelector('article[data-source="source-alpha"][data-testid="plan-${plan}"] .ap-tasks[data-complete]')`);
  };
  /** The facts about the report, which hold the ⓘ, stand in a fold of the open row. */
  const openReport = async (surface: string) => {
    const fold = '[data-testid="task-report-T-csv"]';
    await d.wait(surface, `d.querySelector('${fold}')`, 'the fold about the report');
    if (!await d.guest(surface, `return d.querySelector('${fold}').open`)) await d.click(surface, `${fold} > summary`);
    await d.wait(surface, `d.querySelector('${fold}')?.open`, 'the fold about the report opened');
  };
  const switchStore = async (surface: string, index: number) => {
    const expected = d.stores[index];
    const mark = await d.evaluate<number>('qa.replies.length');
    await d.evaluate(`qa.store=${index};true`);
    await d.wait(surface, `parent.qa.replies.slice(${mark}).some(r=>r.frame==='${surface}'&&r.path==='/v1/plans'&&r.storeId===${JSON.stringify(expected)})`, 'new store list received');
    // A first page's reply precedes acceptance of the complete paged list. Do not
    // submit the next search against the previous authority still painted on screen.
    // The shipped shell no longer prints the store identity outside Troubleshooting, so acceptance is the
    // frame's own traffic going quiet (no new request or reply for five frames after the new store's list reply).
    const frameTraffic = `parent.qa.requests.filter(r=>r.frame==='${surface}').length+':'+parent.qa.replies.slice(${mark}).filter(r=>r.frame==='${surface}').length`;
    await d.wait(surface, `(()=>{const k=${frameTraffic};w.__quiet=w.__quiet?.k===k?{k,n:w.__quiet.n+1}:{k,n:0};return w.__quiet.n>=5})()`, 'new store accepted by the frame');
    if(surface==='page') await d.wait(surface, `!d.querySelector('[data-testid="search-results"]')&&d.querySelector('[data-testid="plan-list-heading"]')&&d.querySelector('[data-testid="progress-root"][aria-busy="false"]')`, 'new authority browsing paint ready');
    await d.guest(surface, `return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))`);
  };
  for (const surface of ['page', 'panel']) {
    const session = surface === 'panel' ? 'retirement-reader' : 'M';
    await d.show([surface], surface === 'page' ? 1100 : 360);
    await d.evaluate(`qa.context('${session}');true`);
    if (surface === 'panel') await d.wait(surface, `d.querySelector('[data-testid="plan-selector"] button')?.getAttribute('aria-label')?.includes('of 2:')`, 'linked session list accepted');
    for (const kind of ['info', 'filter', 'sessions']) {
      for (const boundary of ['plan', 'session', 'store']) {
        await select(surface, 'P-export');
        panelSurvivedSelect = false;
        if (kind === 'info') { await ui.expand(surface, 'T-csv'); await openReport(surface); await d.click(surface, 'li[data-testid="item-T-csv"] [data-info] [data-testid="info-trigger"]'); }
        else if (kind === 'sessions') {
          await d.wait(surface, `d.querySelector('[data-testid="more-trigger"]')`, 'More available');
          await d.click(surface, '[data-testid="more-trigger"]');
          await d.wait(surface, `d.querySelector('[data-testid="more-sessions"]')`, 'Sessions item in More');
          await d.click(surface, '[data-testid="more-sessions"]');
        } else {
          await d.click(surface, '[data-testid="list-filter-unfinished"]');
        }
        const selector = state(kind);
        await d.wait(surface, `d.querySelector('${selector}')`, `${kind} open`);
        if (boundary === 'plan') {
          const mark = await d.evaluate<number>('qa.replies.length');
          await d.wait(surface, `parent.qa.replies.slice(${mark}).some(r=>r.frame==='${surface}'&&['/v1/plans','/v1/search-state'].includes(r.path)&&r.status===200)`, 'ordinary poll completes while open');
          d.check(`reading:${surface}:${kind}:poll-retained`, await d.guest(surface, `return !!d.querySelector('${selector}')`));
        }
        await d.evaluate(`qa.theme('dark');true`);
        await d.wait(surface, `getComputedStyle(d.body).backgroundColor!=='rgb(250, 250, 250)'&&d.querySelector('${selector}')`, 'open state survives benign repaint');
        d.check(`reading:${surface}:${kind}:${boundary}:same-reading-retained`, await d.guest(surface, `return !!d.querySelector('${selector}')`));
        if (boundary === 'plan') { await select(surface, 'P-title'); await select(surface, 'P-export'); }
        else if (boundary === 'session') {
          await d.evaluate(`qa.context(null);true`);
          if (surface === 'panel') await d.wait(surface, `d.querySelector('[data-testid="unscoped-state"]')`);
          // Board is host-session independent: its own reading and open state must remain.
          else d.check(`reading:${surface}:${kind}:host-session-independent`, await d.guest(surface, `return !!d.querySelector('${selector}')`));
          await d.evaluate(`qa.context('${session}');true`);
          if (surface === 'page') {
            await boardUi.openFilters();
            // Retire the board reading by changing its explicit scope, not the unrelated host selection.
            await d.wait(surface, `d.querySelector('[data-testid="filter-session"] button')`, 'board scope available after host context repaint');
            await d.guest(surface, `w.focus();d.querySelector('[data-testid="filter-session"] button').focus();return true`);
            await d.key!('Enter');
            await d.wait(surface, `d.querySelector('[role="listbox"]')`);
            await d.key!('Home'); await d.key!('ArrowDown'); await d.key!('Enter');
            await d.wait(surface, `parent.qa.requests.filter(r=>r.frame==='page'&&['/v1/plans','/v1/search'].includes(r.path)).at(-1)?.query?.session`, 'explicit board scope read');
            await boardUi.openFilters();
            await d.wait(surface, `d.querySelector('[data-testid="filter-session"] button')`, 'scoped board repaint complete');
            await d.guest(surface, `w.focus();d.querySelector('[data-testid="filter-session"] button').focus();return true`);
            await d.key!('Enter');
            await d.key!('Home'); await d.key!('Enter');
            await d.wait(surface, `!parent.qa.requests.filter(r=>r.frame==='page'&&['/v1/plans','/v1/search'].includes(r.path)).at(-1)?.query?.session`, 'board scope cleared');
          }
          await select(surface, 'P-export');
        } else {
          await switchStore(surface, 1);
          d.check(`reading:${surface}:${kind}:store:retired-in-new-authority`, await d.guest(surface, `return !d.querySelector('${selector}')`));
          await switchStore(surface, 0);
          await select(surface, 'P-export');
        }
        // A retired reading starts collapsed: open the row again so a surviving explanation could show.
        if (kind === 'info') { await ui.expand(surface, 'T-csv'); await openReport(surface); }
        d.check(`reading:${surface}:${kind}:${boundary}:no-resurrection`, !(kind === 'sessions' && panelSurvivedSelect) && await d.guest(surface, `return !d.querySelector('${selector}')`), { panelSurvivedSelect });
        // The retired filter reading is back on its default choice, not merely collapsed.
        if (kind === 'filter') d.check(`reading:${surface}:${kind}:${boundary}:back-to-show-all`, await d.guest(surface, `return d.querySelector('[data-testid="list-filter-unfinished"]')?.getAttribute('aria-pressed')==='false'`));
        await d.evaluate(`qa.theme('light');true`);
      }
    }
  }
  await d.evaluate(`qa.context(null);true`);
  await d.show(['page'], 1100);
  if(await d.guest('page',`return !!d.querySelector('[data-testid="search-clear"] button')`)) {
    await d.click('page','[data-testid="search-clear"] button');
    await d.wait('page',`!d.querySelector('[data-testid="search-results"]')`);
  }
}
