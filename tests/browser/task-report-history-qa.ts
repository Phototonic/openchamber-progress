import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { writeFile } from 'node:fs/promises';
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

const item = 'notes', reason = 'Waiting for editorial review';
await checkReadingSurfaces(fx => {
  // Keep the last report recent enough for the shell's default Hide quiet filter.
  let reportedAt = Date.now() - 25 * 60_000;
  const report = (request: Record<string, unknown>) => {
    mock.timers.enable({ apis: ['Date'], now: reportedAt });
    try { fx.reportMap('P-map', request); } finally { mock.timers.reset(); }
    reportedAt += 5 * 60_000;
  };
  report({ op: 'revise', items: [{ id: item, kind: 'task', title: 'Draft the release notes', status: 'working' }] });
  const change = (status: string, blocker?: { reason: string }) =>
    report({ op: 'change', changes: [{ id: item, status, ...(blocker ? { blocker } : {}) }] });
  change('blocked', { reason });
  change('working');
  change('working');
  change('done');
  change('working');
}, async ({ frame, run, click, key, wait, guest, hook, node, screenshot }) => {
  const width = frame === 'page' ? 1200 : 360;
  await run(`qa.show(['${frame}'],${width})`);
  await wait(`w.innerWidth === ${width}`);
  const setReporter = (title: string) => run(`qa.setSessions('alpha', [{ id: 'M', title: ${javascriptLiteral(title)}, projectId: 'alpha',
    directory: '/fixture/main', parentId: null, archivedAt: null, worktree: null, activity: 'idle', outcome: null, items: [] }])`);
  await setReporter('Editorial review');
  await click(hook('plan-view-list') + ' button');
  const toggle = hook('item-toggle-' + item);
  await wait(node(toggle));
  if (!await guest(node(toggle) + '.open')) await click(toggle + ' summary');
  await click(hook('task-report-' + item) + ' > summary');
  const opener = node(hook('task-history-' + item) + ' button');
  await wait(opener);
  await guest(opener + '.focus()');
  await key('Enter');
  const panel = hook('task-report-panel'), rows = panel + ' li';
  await wait(node(hook('task-history-select')) + "?.value === 'notes'");
  await wait(node(panel) + "?.textContent.includes('reported directly by Editorial review')");
  const entries = await guest(`[...d.querySelectorAll('${rows}')].map(row => ({
    event: row.firstElementChild.textContent,
    reason: row.querySelector(':scope > span:not([data-testid])')?.textContent ?? null,
    revision: row.querySelector('.ap-task-report-meta').firstElementChild.textContent,
    time: row.querySelector('.ap-task-report-meta').querySelector('time')?.dateTime,
    reporter: row.querySelector('.ap-task-report-meta').textContent.includes('reported directly by Editorial review'),
    ordered: row.querySelector('.ap-task-report-meta').getBoundingClientRect().top >= row.firstElementChild.getBoundingClientRect().bottom,
    weight: +w.getComputedStyle(row.firstElementChild).fontWeight > +w.getComputedStyle(row.querySelector('.ap-task-report-meta').firstElementChild).fontWeight,
  }))`);
  assert.deepEqual(entries.map((r: { event: string }) => r.event), [
    'Done → In progress', 'In progress → Done', 'Reported · In progress', 'Blocked → In progress', 'In progress → Blocked', 'Added · In progress',
  ]);
  assert.equal(entries[4].reason, reason);
  for (const [index, row] of entries.entries()) {
    assert.match(row.revision, /^Revision \d+$/);
    if (index) assert.equal(Number(row.revision.split(' ')[1]), Number(entries[index - 1].revision.split(' ')[1]) - 1);
    assert.ok(Number.isFinite(Date.parse(row.time)) && row.ordered && row.weight);
    // The structural revision that adds a task need not have a task-specific reporter.
    assert.equal(row.reporter, index < entries.length - 1);
  }
  assert.equal(await guest(node(panel) + ".querySelectorAll('li button').length"), 2);
  if (frame === 'page' && process.env.TASK_HISTORY_SCREENSHOT) {
    await guest(node(panel) + ".scrollIntoView({block:'center'})");
    await writeFile(process.env.TASK_HISTORY_SCREENSHOT, await screenshot(panel));
  }
  const longTitle = 'EditorialReview'.repeat(12);
  await setReporter(longTitle);
  await wait(node(panel) + '.textContent.includes(' + javascriptLiteral(longTitle) + ')');
  assert.ok(await guest(`[...d.querySelectorAll('${rows}')].every(r => r.scrollWidth <= r.clientWidth + 1 && r.getBoundingClientRect().right <= w.innerWidth)`));
  const translated = frame === 'page'
    ? { locale: 'ru', reported: 'Статус по отчёту · В работе', revision: 'Ревизия ' }
    : { locale: 'zh-CN', reported: '报告状态 · 进行中', revision: '修订 ' };
  await run(`qa.locale='${translated.locale}';qa.ready()`);
  await wait(node(panel) + '?.textContent.includes(' + javascriptLiteral(translated.reported) + ')');
  await wait(node(panel + ' .ap-history-rev') + '?.textContent.startsWith(' + javascriptLiteral(translated.revision) + ')');
  await run("qa.locale='en';qa.ready()");
});
