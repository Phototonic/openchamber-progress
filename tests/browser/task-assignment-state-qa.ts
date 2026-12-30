import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

await checkReadingSurfaces(() => {}, async ({ frame, run, guest, wait, click, hook, node, label, screenshot }) => {
  const sessions = ['M','map-child','map-linked'].map((id,i) => ({ id, title:id, projectId:'alpha', directory:'/fixture/main', parentId: i ? 'M' : null, archivedAt:null, worktree:null, activity:i ? 'running':'idle', outcome:null, items:[], agent:['build','explorer','reviewer'][i] }));
  // A card names the agent in a badge (its first letter; the whole line is its title and in the card's name).
  const badge = (id: string, text: string) => node(hook('map-card-who-' + id)) + '?.title.includes(' + javascriptLiteral(text) + ')';
  const updateLive = (rows: typeof sessions, state = 'ready') => run("qa.sessionCoverage={alpha:[{directory:'/fixture/main',state:" + javascriptLiteral(state) + "}]};qa.setSessions('alpha'," + javascriptLiteral(rows) + ")");
  // The recorded run for B is active, but the host can already report its child idle.
  sessions[1].activity = 'idle';
  await updateLive(sessions);
  await click(hook('plan-view-list') + ' button');
  await wait(label('item-B','Assigned to explorer')); await wait(label('item-C','Assigned to reviewer'));
  // Set ASSIGNMENT_SCREENSHOT to photograph the assigned List row for the guide.
  if (frame === 'page' && process.env.ASSIGNMENT_SCREENSHOT) await writeFile(process.env.ASSIGNMENT_SCREENSHOT, await screenshot(hook('item-C')));
  await click(hook('plan-view-map') + ' button');
  await wait(badge('B','Assigned to explorer')); await wait(badge('C','Assigned to reviewer'));
  await wait(badge('B', 'Assigned to explorer · Idle'));
  const card = node(hook('map-card-B'));
  await wait(card + "?.getAttribute('aria-label')?.includes('Assigned to explorer · Idle')");
  await wait("!(/running|active now/i.test(" + card + ".getAttribute('aria-label')))");
  await wait('!' + node(hook('map-card-live-B')) + ' && !' + card + '.dataset.live');
  await updateLive(sessions.map(s => ({...s,agent:''}))); await wait('!' + badge('B','Assigned to explorer'));
  await updateLive(sessions,'loading'); await wait('!' + badge('C','Assigned to reviewer'));
  await updateLive(sessions.map(s => ({...s,projectId:'other'}))); await wait('!' + badge('C','Assigned to reviewer'));
  await updateLive(sessions); await wait(badge('B','Assigned to explorer'));

  // The latest tool call: text written in place, kept out of the focused control's name, and never on a map card.
  const calling = (name: string, target: string | null) => sessions.map(s => s.id === 'map-linked' ? { ...s, tool: { name, target } } : s);
  const line = hook('task-facts-C') + ' [data-latest-session]', long = 'packages/interface/src/components/layout/navigation/SidebarSessionList.tsx';
  await updateLive(calling('read', 'a.ts'));
  await click(hook('map-card-C')); await wait(node(hook('map-inspector') + ' .ap-latest-line') + "?.textContent==='Assigned to reviewer · RunningLatest: read · a.ts'");
  assert.equal(await guest("[...d.querySelectorAll('.ap-map-card')].some(c=>/Latest/.test(c.textContent+c.getAttribute('aria-label')))"), false);
  await click(hook('plan-view-list') + ' button');
  await wait('!!' + node(hook('item-toggle-C')));
  // A closed row stays one line; its opened facts say the call.
  assert.equal(await guest("d.querySelectorAll('.ap-tasks [data-latest-session]').length"), 0, 'no closed row shows a call');
  if (!await guest(node(hook('item-toggle-B')) + '.open')) await click(hook('item-toggle-B') + ' > summary');
  await click(hook('item-toggle-C') + ' > summary');
  await wait(node(line) + "?.textContent==='Latestread · a.ts'");
  assert.equal(await guest(node(hook('item-B')) + ".querySelector('[data-latest-session]')"), null, 'an idle session has no line');
  // The 30-second age ticker may write its own time labels meanwhile, and which facts begin a line is measured a frame after a paint.
  await guest("w.__seen=[],w.__watch=new w.MutationObserver(all=>w.__seen.push(...all.filter(m=>m.attributeName!=='data-line-start'&&!(m.target.closest?m.target:m.target.parentElement)?.closest('time')).map(m=>[m.type,m.target.className||m.target.tagName]))),w.__watch.observe(d.body,{subtree:true,childList:true,characterData:true,attributes:true}),w.__row=" + node(hook('item-C') + ' summary') + ",w.__row.focus(),true");
  const before = await guest("({top:d.scrollingElement.scrollTop,height:w.__row.offsetHeight})");
  await updateLive(calling('edit', long));
  await wait(node(line) + "?.textContent===" + javascriptLiteral('Latestedit · ' + long));
  const seen: [string, string][] = await guest('w.__seen');
  assert.ok(seen.length > 0 && seen.every(([, target]) => target.startsWith('ap-latest')), 'only the line changes: ' + JSON.stringify(seen));
  assert.deepEqual(await guest("({top:d.scrollingElement.scrollTop,height:w.__row.offsetHeight})"), before);
  assert.equal(await guest("w.__row===" + node(hook('item-C') + ' summary') + "&&d.activeElement===w.__row"), true, 'the same focused row');
  assert.equal(await guest(node(line) + ".querySelector('.ap-latest').title"), long);
  assert.equal(await guest("d.querySelectorAll('[data-latest-session] [aria-live],[aria-live] [data-latest-session]').length"), 0);
  // Another session's call reaches no line, so nothing at all is written.
  await guest('w.__seen.length=0,true');
  await updateLive(calling('edit', long).map(s => s.id === 'M' ? { ...s, title: s.title, tool: { name: 'bash', target: null } } : s));
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.deepEqual(await guest('w.__seen'), []);
  await guest('w.__watch.disconnect(),true');
  await updateLive(calling('edit', long), 'loading'); await wait('!' + node(line));
  await updateLive(sessions); await wait('!!' + node(line));
  assert.equal(await guest(node(line) + '.hidden'), true, 'no call, no line');
});
